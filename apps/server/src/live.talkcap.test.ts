// The talk cap (#383; design §16): with Talking bots on, each bot posts at most
// BOT_LINES_PER_WINDOW chat lines per window between game events (a phase
// change starts the next), crew chat and DMs to people together; whispers
// don't count. At the cap it makes no talk calls; its move still goes in.
import { BOT_LINES_PER_WINDOW, VOICES } from "@skimjob/content";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { WebSocket } from "ws";
import { SESSION_COOKIE } from "./auth";
import { fakeClock } from "./clock";
import type { Db } from "./db";
import type { ServerMessage } from "./live";
import { fakeAdapter, fakeReply } from "./llm/fake";
import { llmLayer } from "./llm/layer";
import type { LlmReply, LlmRequest } from "./llm/types";
import type { LobbyView } from "./lobby";
import { buildServer } from "./server";
import { createGameStore, type GameStore } from "./store";
import { testDb } from "./testkit";

const LOBBY = JSON.stringify({ type: "submitMove", move: { room: "lobby", duffel: 1, pocket: 0 } });
// live.ts BRAIN_MS + BRAIN_MARGIN_MS: below this much time to the deadline, a holding bot gets its last call.
const LAST_CALL_MS = 20_000 + 5_000;
const json = (j: unknown): LlmReply => ({ ...fakeReply(""), json: j });
const say = (text: string) => json({ say: text, lie: false, opinion: "o", for: ["everyone"] });
const isDm = (r: LlmRequest) => r.system!.includes("private DM with");

let db: Db;
let app: FastifyInstance;
let store: GameStore;
const clock = fakeClock(Date.UTC(2026, 10, 1));
/** The decision's command ("" holds the move while the crew talks). */
let decision: string;
let said = 0;
let talkAnswer: (request: LlmRequest) => LlmReply;
let onTopicAnswer: boolean;
const fake = fakeAdapter((request) => {
  if (request.schema?.name === "decision") return json({ plan: "p", goal: { crew: 1, few: 0, alone: 0 }, notes: "n", command: decision });
  if (request.schema?.name === "topic") return json({ onTopic: onTopicAnswer });
  return talkAnswer(request);
});
const talkCalls = () => fake.calls.filter((c) => c.schema?.name === "talk");

beforeAll(async () => {
  db = await testDb();
  store = createGameStore(db);
  const model = { provider: "anthropic", model: "claude-haiku-5-5", apiKey: "k" } as const;
  app = buildServer({ db, clock, store, llm: llmLayer({ config: { off: false, decision: model, talk: model }, db, adapterFor: () => fake, retryDelayMs: 0 }) });
  await app.ready();
}, 30_000);
afterAll(async () => {
  await app.close();
  await db.close();
});
beforeEach(() => {
  fake.calls.length = 0;
  decision = LOBBY;
  talkAnswer = () => say("");
  onTopicAnswer = true;
});

const call = async (url: string, who: string | null, payload: Record<string, unknown> = {}) => {
  const res = await app.inject({ method: "POST", url, payload, cookies: who ? { [SESSION_COOKIE]: who } : {} });
  return { body: res.json() as LobbyView, session: res.cookies.find((c) => c.name === SESSION_COOKIE)?.value ?? null };
};

/** A started game with Talking bots on: the host and three bots. Every other running game is ended, so ticks act on this one only. */
async function startGame() {
  for (const g of await db.query<{ id: string }>("select id from games where status = 'running'")) await app.live.abort(g.id);
  const host = (await call("/auth/guest", null, { nickname: "Host" })).session!;
  const game = (await call("/games", host, { settings: { talkingBots: true } })).body;
  for (let i = 0; i < 3; i++) await call(`/games/${game.id}/bots`, host);
  await call(`/games/${game.id}/start`, host);
  await app.live.botsIdle();
  const state = (await store.load(game.id))!;
  const bots = state.playerOrder.filter((p) => state.players[p]!.isBot);
  return { id: game.id, host, hostId: state.playerOrder.find((p) => !state.players[p]!.isBot)!, bots };
}

/** Lines each bot posted (crew chat and DMs to people; whispers aside), from message `after` on. */
const linesBy = async (gameId: string, bots: readonly string[], after = 0) => {
  const rows = await db.query<{ from_player: string; n: number }>("select from_player, n from chat_messages where game_id = $1 and whisper is null and n > $2", [gameId, after]);
  return bots.map((b) => rows.filter((r) => r.from_player === b).length);
};
const lastN = async (gameId: string) => (await db.query<{ n: number }>("select coalesce(max(n), 0)::int as n from chat_messages where game_id = $1", [gameId]))[0]!.n;

/** A socket for the host: send chat and wait for its reply and the bots to settle. */
async function open(gameId: string, who: string) {
  const raw: string[] = [];
  const ws: WebSocket = await app.injectWS(`/games/${gameId}/ws`, { headers: { cookie: `${SESSION_COOKIE}=${who}` } }, { onInit: (s) => s.on("message", (d) => raw.push(String(d))) });
  await vi.waitFor(() => expect(raw.some((t) => t.includes('"chatHistory"'))).toBe(true), { interval: 1, timeout: 5000 });
  let n = 0;
  return {
    ws,
    async chat(chat: Record<string, unknown>) {
      const id = `m${++n}`;
      ws.send(JSON.stringify({ chat, id }));
      await vi.waitFor(() => expect(raw.some((t) => (JSON.parse(t) as ServerMessage & { id?: string }).id === id)).toBe(true), { interval: 1, timeout: 5000 });
      await app.live.botsIdle();
    },
  };
}

const tickAt = async (t: number) => {
  clock.advance(t - clock.now());
  await app.scheduler.tick();
  await app.live.botsIdle();
};

describe("the talk cap (design §16, #383)", () => {
  it("bots replying to each other stop at the cap; no talk call after it; a phase change gives a fresh count", async () => {
    // Every talk call says something, so each line wakes the other bots: without a cap this never ends.
    talkAnswer = () => say(`And another thing about the vault. ${++said}`);
    const { id, host, bots } = await startGame();
    expect(await linesBy(id, bots)).toEqual([BOT_LINES_PER_WINDOW, BOT_LINES_PER_WINDOW, BOT_LINES_PER_WINDOW]);
    // Capped: a person's message wakes nobody for talk, so no talk call and no reply.
    const socket = await open(id, host);
    fake.calls.length = 0;
    const before = await lastN(id);
    await socket.chat({ text: "who took the vault coins?" });
    expect(talkCalls()).toEqual([]);
    expect(await linesBy(id, bots, before)).toEqual([0, 0, 0]);
    // The round's deadline: the alibi window is the next window, and the bots talk again, up to the cap.
    const [next] = await app.scheduler.timers(id);
    await tickAt(next!.dueAt);
    expect((await store.load(id))!.phase.kind).toBe("alibi");
    const alibi = await lastN(id);
    await socket.chat({ text: "who took the vault coins?" });
    expect(talkCalls().length).toBeGreaterThan(0);
    expect(await linesBy(id, bots, alibi)).toEqual([BOT_LINES_PER_WINDOW, BOT_LINES_PER_WINDOW, BOT_LINES_PER_WINDOW]);
    socket.ws.close();
  });

  it("crew lines, DMs to people and the canned off-topic line share one count; whispers don't count", async () => {
    const { id, host, hostId, bots } = await startGame();
    const [talker] = bots as [string];
    // The round's whispers are out (one from the talker) and are no lines of its count.
    expect((await db.query("select 1 from chat_messages where game_id = $1 and from_player = $2 and whisper is not null", [id, talker])).length).toBe(1);
    expect(await linesBy(id, [talker])).toEqual([0]);
    talkAnswer = (r) => (!r.system!.includes(`You play as ${talker},`) ? say("") : isDm(r) ? say(`In the DM: deal ${++said}.`) : say(`In the crew: not me ${++said}.`));
    const socket = await open(id, host);
    // 1: the canned off-topic line, in the talker's DM.
    onTopicAnswer = false;
    await socket.chat({ to: talker, text: "seen the match last night?" });
    expect(VOICES.map((v) => v.offTopic)).toContain((await db.query<{ text: string }>("select text from chat_messages where game_id = $1 and from_player = $2 and whisper is null", [id, talker]))[0]!.text);
    onTopicAnswer = true;
    // 2 and 3: crew lines.
    await socket.chat({ text: "who took the vault coins?" });
    await socket.chat({ text: "who was in the office?" });
    // 4 and 5: DM replies; the third DM finds it capped and makes no talk call.
    await socket.chat({ to: talker, text: "vault together?" });
    await socket.chat({ to: talker, text: "the office then?" });
    fake.calls.length = 0;
    await socket.chat({ to: talker, text: "still there?" });
    expect(talkCalls()).toEqual([]);
    const lines = await db.query<{ to_player: string | null; text: string }>("select to_player, text from chat_messages where game_id = $1 and from_player = $2 and whisper is null order by n", [id, talker]);
    expect(lines.map((l) => [l.to_player, l.text])).toEqual([
      [hostId, expect.any(String)],
      [null, expect.stringContaining("In the crew: not me")],
      [null, expect.stringContaining("In the crew: not me")],
      [hostId, expect.stringContaining("In the DM: deal")],
      [hostId, expect.stringContaining("In the DM: deal")],
    ]);
    expect(lines).toHaveLength(BOT_LINES_PER_WINDOW);
    socket.ws.close();
  });

  it("a capped bot holding its move still locks in before the deadline (design §17.3)", async () => {
    decision = ""; // every bot holds its move while the crew talks
    talkAnswer = () => say(`Hold on, let's talk the vault through. ${++said}`);
    const { id, bots } = await startGame();
    expect(await linesBy(id, bots)).toEqual([BOT_LINES_PER_WINDOW, BOT_LINES_PER_WINDOW, BOT_LINES_PER_WINDOW]);
    const state = (await store.load(id))!;
    expect(bots.map((b) => state.moves[b])).toEqual([undefined, undefined, undefined]);
    const due = Math.min(...(await app.scheduler.timers(id)).map((t) => t.dueAt));
    await tickAt(due - LAST_CALL_MS + 1);
    const after = (await store.load(id))!;
    expect(after.phase).toEqual({ kind: "planning", round: 1 });
    for (const b of bots) expect(after.moves[b]).toBeDefined();
  });
});
