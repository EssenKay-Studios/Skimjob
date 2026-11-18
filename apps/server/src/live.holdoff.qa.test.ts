// QA (#350): LLM-timed lock-in edges. A bot holding off its move gets its last
// call exactly when one decision no longer fits, a wait at the last call is the
// mechanical pick (a move is always in before the deadline), and a bot that has
// locked in is never asked again by crew chat (every lock-in is final). design §17.3, §19.3
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SESSION_COOKIE } from "./auth";
import { fakeClock } from "./clock";
import type { Db } from "./db";
import { fakeAdapter, fakeReply } from "./llm/fake";
import { llmLayer } from "./llm/layer";
import type { LlmReply, LlmRequest } from "./llm/types";
import type { LobbyView } from "./lobby";
import { buildServer } from "./server";
import { createGameStore, type GameStore } from "./store";
import { testDb } from "./testkit";

const LOBBY = '{"type":"submitMove","move":{"room":"lobby","duffel":1,"pocket":0}}';
// live.ts BRAIN_MS + BRAIN_MARGIN_MS: below this much time to the deadline, only one decision fits.
const LAST_CALL_MS = 20_000 + 5_000;
const userText = (r: LlmRequest) => r.messages.flatMap((m) => (m.role === "user" ? [m.text] : [])).join("\n");
const pick = (command: string): LlmReply => ({ ...fakeReply(""), json: { plan: "p", goal: { crew: 1, few: 0, alone: 0 }, notes: "n", command } });

let db: Db;
let app: FastifyInstance;
let store: GameStore;
const clock = fakeClock(Date.UTC(2026, 10, 1));
let answer: (r: LlmRequest) => LlmReply = () => pick("");
const fake = fakeAdapter((r) => answer(r));
beforeAll(async () => {
  db = await testDb();
  store = createGameStore(db);
  const config = { off: false, decision: { provider: "anthropic", model: "claude-haiku-5-5", apiKey: "k" }, talk: null } as const;
  app = buildServer({ db, clock, store, llm: llmLayer({ config, db, adapterFor: () => fake, retryDelayMs: 0 }) });
  await app.ready();
}, 30_000);
afterAll(async () => {
  await app.close();
  await db.close();
});

const call = async (url: string, who: string | null, payload: Record<string, unknown> = {}) => {
  const res = await app.inject({ method: "POST", url, payload, cookies: who ? { [SESSION_COOKIE]: who } : {} });
  return { body: res.json() as LobbyView, session: res.cookies.find((c) => c.name === SESSION_COOKIE)?.value ?? null };
};

/** A host and three holding bots; every other running game is ended so no other deadline acts on a tick. */
async function holdingGame() {
  answer = () => pick("");
  for (const g of await db.query<{ id: string }>("select id from games where status = 'running'")) await app.live.abort(g.id);
  const host = (await call("/auth/guest", null, { nickname: "Host" })).session!;
  const game = (await call("/games", host, { settings: { talkingBots: true } })).body;
  for (let i = 0; i < 3; i++) await call(`/games/${game.id}/bots`, host, { personality: "honest" });
  await call(`/games/${game.id}/start`, host);
  await app.live.botsIdle();
  const state = (await store.load(game.id))!;
  const bots = state.playerOrder.filter((p) => state.players[p]!.isBot);
  const due = Math.min(...(await app.scheduler.timers(game.id)).map((t) => t.dueAt));
  const moves = async () => bots.map((p) => store.load(game.id).then((s) => s!.moves[p]));
  return { id: game.id, host, bots, due, moves: async () => Promise.all(await moves()) };
}

const tickAt = async (t: number) => {
  clock.advance(t - clock.now());
  await app.scheduler.tick();
  await app.live.botsIdle();
};

describe("QA: LLM-timed lock-in (#350, design §17.3)", () => {
  it("no last call while a full decision still fits; the first tick inside the window gives it", async () => {
    const g = await holdingGame();
    expect(await g.moves()).toEqual([undefined, undefined, undefined]);
    fake.calls.length = 0;
    answer = () => pick(LOBBY);
    // Exactly BRAIN_MS of decision time left: not the last call yet.
    await tickAt(g.due - LAST_CALL_MS);
    expect(fake.calls).toEqual([]);
    expect(await g.moves()).toEqual([undefined, undefined, undefined]);
    // One ms later it is: every bot is asked, told it is the last call, and locks in.
    await tickAt(g.due - LAST_CALL_MS + 1);
    // Each bot is asked (again when another bot's lock-in changes its view).
    expect(new Set(fake.calls.map((r) => /You play as (\S+?),/.exec(r.system ?? "")?.[1]))).toEqual(new Set(g.bots));
    for (const r of fake.calls) expect(userText(r)).toContain("last call before the deadline");
    expect(await g.moves()).toEqual(g.bots.map(() => ({ room: "lobby", duffel: 1, pocket: 0 })));
    expect((await store.load(g.id))!.phase).toEqual({ kind: "planning", round: 1 });
  });

  it("a wait at the last call is the mechanical pick: every bot has a move in before the deadline", async () => {
    const g = await holdingGame();
    fake.calls.length = 0;
    await tickAt(g.due - LAST_CALL_MS + 1_000);
    expect(fake.calls.length).toBeGreaterThanOrEqual(3);
    for (const r of fake.calls) expect(userText(r)).toContain("last call before the deadline");
    for (const m of await g.moves()) expect(m).toBeDefined();
    expect((await store.load(g.id))!.phase).toEqual({ kind: "planning", round: 1 });
    // Nothing holds on: a later tick asks no one.
    fake.calls.length = 0;
    await tickAt(g.due - 10_000);
    expect(fake.calls).toEqual([]);
  });

  it("a bot that has locked in is not asked again by crew chat (every lock-in is final)", async () => {
    const g = await holdingGame();
    answer = () => pick(LOBBY);
    await tickAt(g.due - LAST_CALL_MS + 1_000);
    const locked = await g.moves();
    fake.calls.length = 0;
    const ws = await app.injectWS(`/games/${g.id}/ws`, { headers: { cookie: `${SESSION_COOKIE}=${g.host}` } });
    const replied = new Promise<void>((resolve) => ws.on("message", (d) => String(d).includes('"id":"q1"') && resolve()));
    ws.send(JSON.stringify({ chat: { text: "let's all hit the Vault" }, id: "q1" }));
    await replied;
    await app.live.botsIdle();
    ws.terminate();
    expect(fake.calls).toEqual([]);
    expect(await g.moves()).toEqual(locked);
  });
});
