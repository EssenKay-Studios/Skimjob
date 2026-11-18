// Who a bot's crew line wakes (#386; design §16): only the bots it names, every
// other bot when it is for everyone, none when it is for nobody in particular;
// a person's crew line wakes every bot. Fake client only, no real LLM calls.
import { BOT_LINES_PER_WINDOW } from "@skimjob/content";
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
const say = (text: string, forWho: readonly string[] = []) => json({ say: text, lie: false, opinion: "o", for: forWho });

let db: Db;
let app: FastifyInstance;
let store: GameStore;
const clock = fakeClock(Date.UTC(2026, 10, 1));
/** The decision's command ("" holds the move while the crew talks). */
let decision: string;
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



/** The talk calls (by bot) whose crew chat shows `text`: the bots that were woken by that line. */
const wokenBy = (text: string) => [...new Set(talkCalls().filter((c) => c.messages[0]!.role === "user" && c.messages[0]!.text.includes(text)).map((c) => /You play as (\w+),/.exec(c.system!)![1]!))].sort();

describe("what a bot's crew line wakes (design §16, #386)", () => {
  /** Bot 0 says `LINE` once, aimed at `forWho(bots)`; every other call stays silent. Returns the game and who woke. */
  async function botSpeaks(forWho: (bots: string[]) => string[]) {
    const g = await startGame();
    const [speaker] = g.bots as [string];
    let spoke = false;
    talkAnswer = (r) => {
      if (spoke || !r.system!.includes(`You play as ${speaker},`)) return say("");
      spoke = true;
      return say(LINE, forWho(g.bots));
    };
    const socket = await open(g.id, g.host);
    fake.calls.length = 0;
    await socket.chat({ text: "who took the vault coins?" });
    socket.ws.close();
    return { ...g, speaker, woken: wokenBy(LINE) };
  }
  const LINE = "Psst, quiet one in the Lobby.";

  it("a line naming one bot wakes only that bot", async () => {
    const { bots, woken } = await botSpeaks((b) => [b[2]!]);
    expect(woken).toEqual([bots[2]]);
  });

  it("a line for everyone wakes every other bot", async () => {
    const { bots, speaker, woken } = await botSpeaks(() => ["everyone"]);
    expect(woken).toEqual(bots.filter((b) => b !== speaker).sort());
  });

  it("a line for nobody in particular wakes no bot", async () => {
    expect((await botSpeaks(() => [])).woken).toEqual([]);
  });

  it("a person's line wakes every bot", async () => {
    const g = await startGame();
    talkAnswer = () => say("");
    const socket = await open(g.id, g.host);
    fake.calls.length = 0;
    await socket.chat({ text: "who took the vault coins?" });
    socket.ws.close();
    expect(wokenBy("who took the vault coins?")).toEqual([...g.bots].sort());
  });

  it("bot-to-bot wakes per window: bots aimed at nobody never chain, and stop short of the cap", async () => {
    // Every talk call says something new, aimed at nobody: only the round's opening and the person's line wake bots.
    let n = 0;
    talkAnswer = () => say(`Another view of the vault ${++n}`);
    const g = await startGame();
    const rows = await db.query<{ from_player: string }>("select from_player from chat_messages where game_id = $1 and whisper is null", [g.id]);
    // One line per bot from the round's opening; a line for nobody wakes nobody, so no replies follow.
    expect(rows.map((r) => r.from_player).sort()).toEqual([...g.bots].sort());
    expect(rows.length).toBeLessThan(g.bots.length * BOT_LINES_PER_WINDOW);
  });
});
