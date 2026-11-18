// QA for the talk cap (#383; design §16): edge cases around the one count of
// BOT_LINES_PER_WINDOW per bot and window. A bot's crew and DM threads running
// at once still stop at the cap; the canned off-topic line comes from an
// uncapped bot; people are never capped; a pause is no new window.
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
const json = (j: unknown): LlmReply => ({ ...fakeReply(""), json: j });
const say = (text: string) => json({ say: text, lie: false, opinion: "o", for: ["everyone"] });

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


const crewLines = async (gameId: string, from: string) => (await db.query("select 1 from chat_messages where game_id = $1 and from_player = $2 and whisper is null and to_player is null", [gameId, from])).length;

describe("the talk cap: QA edges (design §16, #383)", () => {
  it("one bot's crew and DM threads talking at the same time still stop at exactly the cap", async () => {
    const { id, host, bots } = await startGame();
    const [talker] = bots as [string];
    talkAnswer = (r) => (r.system!.includes(`You play as ${talker},`) ? say(`The vault, I tell you. ${++said}`) : say(""));
    const socket = await open(id, host);
    // Both threads at once: each pair wakes the talker in its crew thread and its DM thread together
    // (4 pairs: the host's chat rate limit allows 8 messages).
    for (let i = 0; i < 4; i++) {
      await Promise.all([socket.chat({ text: `who took the vault coins ${i}?` }), socket.chat({ to: talker, text: `the vault ${i}?` })]);
    }
    expect(await linesBy(id, [talker])).toEqual([BOT_LINES_PER_WINDOW]);
    expect(await crewLines(id, talker)).toBeGreaterThan(0);
    expect(await crewLines(id, talker)).toBeLessThan(BOT_LINES_PER_WINDOW);
    socket.ws.close();
  });

  it("an off-topic crew message gets its canned line from a bot that isn't capped, and none when every bot is", async () => {
    const { id, host, bots } = await startGame();
    const [talker, second] = bots as [string, string, string];
    talkAnswer = (r) => (r.system!.includes(`You play as ${talker},`) ? say(`Not me, I was in the lobby. ${++said}`) : say(""));
    const socket = await open(id, host);
    for (let i = 0; i < BOT_LINES_PER_WINDOW; i++) await socket.chat({ text: `who took the vault coins ${i}?` });
    expect(await linesBy(id, bots)).toEqual([BOT_LINES_PER_WINDOW, 0, 0]);
    onTopicAnswer = false;
    const before = await lastN(id);
    await socket.chat({ text: "seen the match last night?" });
    const canned = await db.query<{ from_player: string; text: string }>("select from_player, text from chat_messages where game_id = $1 and n > $2 and from_player = ANY($3)", [id, before, bots]);
    expect(canned.map((c) => c.from_player)).toEqual([second]);
    expect(VOICES.map((v) => v.offTopic)).toContain(canned[0]!.text);
    socket.ws.close();

    // Every bot capped: the first off-topic message in a run gets no canned line at all.
    talkAnswer = () => say(`And another thing about the vault. ${++said}`);
    onTopicAnswer = true;
    const g2 = await startGame();
    expect(await linesBy(g2.id, g2.bots)).toEqual([BOT_LINES_PER_WINDOW, BOT_LINES_PER_WINDOW, BOT_LINES_PER_WINDOW]);
    const s2 = await open(g2.id, g2.host);
    onTopicAnswer = false;
    const b2 = await lastN(g2.id);
    await s2.chat({ text: "seen the match last night?" });
    expect(await linesBy(g2.id, g2.bots, b2)).toEqual([0, 0, 0]);
    s2.ws.close();
  });

  it("people are never capped: the host posts more than the cap in one window", async () => {
    const { id, host, hostId } = await startGame();
    const socket = await open(id, host);
    for (let i = 0; i < BOT_LINES_PER_WINDOW + 2; i++) await socket.chat({ text: `line ${i} about the vault` });
    expect(await crewLines(id, hostId)).toBe(BOT_LINES_PER_WINDOW + 2);
    socket.ws.close();
  });

  it("a host pause and resume is no new window: capped bots stay silent", async () => {
    talkAnswer = () => say(`And another thing about the vault. ${++said}`);
    const { id, host, bots } = await startGame();
    expect(await linesBy(id, bots)).toEqual([BOT_LINES_PER_WINDOW, BOT_LINES_PER_WINDOW, BOT_LINES_PER_WINDOW]);
    for (const step of ["pause", "resume"]) {
      const res = await app.inject({ method: "POST", url: `/games/${id}/${step}`, cookies: { [SESSION_COOKIE]: host } });
      expect(res.statusCode).toBe(200);
    }
    await app.live.botsIdle();
    const socket = await open(id, host);
    fake.calls.length = 0;
    const before = await lastN(id);
    await socket.chat({ text: "who took the vault coins?" });
    expect(talkCalls()).toEqual([]);
    expect(await linesBy(id, bots, before)).toEqual([0, 0, 0]);
    socket.ws.close();
  });
});
