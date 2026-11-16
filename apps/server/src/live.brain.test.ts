// LLM bots in a live game (Talking bots 4/10, #348; design §19.3): every
// decision goes through the LLM (the fake client here) when Talking bots is
// on, any failure falls back to the mechanical bot, notes stay private, and the
// game still replays from its log.
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SESSION_COOKIE } from "./auth";
import { fakeClock, type FakeClock } from "./clock";
import type { Db } from "./db";
import { fakeAdapter, fakeReply } from "./llm/fake";
import { llmLayer } from "./llm/layer";
import type { LlmReply, LlmRequest } from "./llm/types";
import type { LobbyView } from "./lobby";
import { buildServer } from "./server";
import { createGameStore, type GameStore } from "./store";
import { testDb } from "./testkit";

const LOBBY = '{"type":"submitMove","move":{"room":"lobby","duffel":1,"pocket":0}}';
const pick = (command: string): LlmReply => ({ ...fakeReply(""), json: { plan: "p", goal: { crew: 1, few: 0, alone: 0 }, notes: "SECRET-NOTE", command } });

let db: Db;
let app: FastifyInstance;
let store: GameStore;
let clock: FakeClock;
let answer: (request: LlmRequest) => LlmReply | Promise<LlmReply>;
const fake = fakeAdapter((request) => answer(request));
beforeAll(async () => {
  db = await testDb();
  store = createGameStore(db);
  const config = { off: false, decision: { provider: "anthropic", model: "claude-haiku-5-5", apiKey: "k" }, talk: null } as const;
  clock = fakeClock(Date.UTC(2026, 10, 1));
  app = buildServer({ db, clock, store, llm: llmLayer({ config, db, adapterFor: () => fake, retryDelayMs: 0 }) });
  await app.ready();
}, 30_000);
afterAll(async () => {
  await app.close();
  await db.close();
});
beforeEach(() => {
  fake.calls.length = 0;
});

const call = async (url: string, who: string | null, payload: Record<string, unknown> = {}) => {
  const res = await app.inject({ method: "POST", url, payload, cookies: who ? { [SESSION_COOKIE]: who } : {} });
  return { body: res.json() as LobbyView, session: res.cookies.find((c) => c.name === SESSION_COOKIE)?.value ?? null };
};

/** One signed-in host and three bots, started, with every LLM decision in. */
async function startGame(talkingBots: boolean) {
  const host = (await call("/auth/guest", null, { nickname: "Host" })).session!;
  const game = (await call("/games", host, { settings: { talkingBots } })).body;
  for (let i = 0; i < 3; i++) await call(`/games/${game.id}/bots`, host, { personality: "honest" });
  await call(`/games/${game.id}/start`, host);
  await app.live.botsIdle();
  const state = (await store.load(game.id))!;
  const bots = state.playerOrder.filter((p) => state.players[p]!.isBot);
  return { id: game.id, host, state, bots };
}

describe("LLM bots (design §19.3, #348)", () => {
  it("with Talking bots on, each bot's move is the LLM's pick, its notes kept private", async () => {
    answer = () => pick(LOBBY);
    const { id, host, state, bots } = await startGame(true);
    expect(fake.calls.length).toBeGreaterThanOrEqual(3);
    for (const p of bots) expect(state.moves[p]).toEqual({ room: "lobby", duffel: 1, pocket: 0 });
    const notes = await db.query<{ bot_notes: { text: string } | null }>("select bot_notes from seats where game_id = $1 and player_id = any($2)", [id, bots]);
    expect(notes.map((r) => r.bot_notes?.text)).toEqual(["SECRET-NOTE", "SECRET-NOTE", "SECRET-NOTE"]);
    // Private: not in the lobby reply nor in any prompt (each prompt holds only its own seat's notes, never another's).
    const lobby = await app.inject({ method: "GET", url: `/games/${id}`, cookies: { [SESSION_COOKIE]: host } });
    expect(lobby.body).not.toContain("SECRET-NOTE");
    // Replays are deterministic: the state folds from the log alone.
    expect(await createGameStore(db).load(id)).toEqual(await store.load(id));
  });

  it("after a deadline ends a window, the next round's moves are still the LLM's picks", async () => {
    answer = () => pick(LOBBY);
    const { id, bots } = await startGame(true);
    // The host never moves: each window closes on its deadline (scheduler tick on the fake clock).
    for (let i = 0; i < 10; i++) {
      const s = (await store.load(id))!;
      if (s.phase.kind === "planning" && s.phase.round === 2 && bots.every((p) => s.moves[p])) break;
      const [next] = await app.scheduler.timers(id);
      clock.advance(next!.dueAt - clock.now());
      await app.scheduler.tick();
      await app.live.botsIdle();
    }
    const state = (await store.load(id))!;
    expect(state.phase).toEqual({ kind: "planning", round: 2 });
    for (const p of bots) expect(state.moves[p]).toEqual({ room: "lobby", duffel: 1, pocket: 0 });
    expect(app.live.botRefusals).toEqual([]);
  });

  it("a thought still in flight when a new window opens is superseded: the bot answers the new window", async () => {
    // Every decision before round 2's move is held; round 2's move answers at once.
    const held: (() => void)[] = [];
    const STALE = pick('{"type":"submitMove","move":{"room":"lobby","duffel":0,"pocket":1}}');
    answer = (request) =>
      request.messages.some((m) => m.role === "user" && m.text.includes('"phase":{"kind":"planning","round":2}'))
        ? pick(LOBBY)
        : new Promise((resolve) => held.push(() => resolve(STALE)));
    const host = (await call("/auth/guest", null, { nickname: "Host" })).session!;
    const game = (await call("/games", host, { settings: { talkingBots: true } })).body;
    for (let i = 0; i < 3; i++) await call(`/games/${game.id}/bots`, host, { personality: "honest" });
    await call(`/games/${game.id}/start`, host);
    for (let i = 0; i < 10; i++) {
      const { phase } = (await store.load(game.id))!;
      if (phase.kind === "planning" && phase.round === 2) break;
      const [next] = await app.scheduler.timers(game.id);
      clock.advance(next!.dueAt - clock.now());
      await app.scheduler.tick();
    }
    expect(held.length).toBeGreaterThan(0);
    // The old thoughts land late, with a pick that is listed again in round 2: dropped, not sent.
    // (Earlier tests' games tick too; anything they ask from here on answers at once.)
    answer = () => pick(LOBBY);
    for (const release of held) release();
    await app.live.botsIdle();
    const state = (await store.load(game.id))!;
    expect(state.phase).toEqual({ kind: "planning", round: 2 });
    for (const p of state.playerOrder.filter((p) => state.players[p]!.isBot)) expect(state.moves[p]).toEqual({ room: "lobby", duffel: 1, pocket: 0 });
  });

  it("a failure, an unlisted pick or a wait on a move falls back: no bot misses its move", async () => {
    for (const reply of [() => Promise.reject(new Error("down")), () => pick('{"type":"submitMove","move":{"room":"vault","duffel":99,"pocket":0}}'), () => pick("")]) {
      answer = reply;
      const { state, bots } = await startGame(true);
      for (const p of bots) expect(state.moves[p]).toBeDefined();
    }
    expect(app.live.botRefusals).toEqual([]);
  });

  it("with Talking bots off, the LLM is never called and bots play as before", async () => {
    answer = () => pick(LOBBY);
    const { state, bots } = await startGame(false);
    expect(fake.calls).toEqual([]);
    for (const p of bots) expect(state.moves[p]).toBeDefined();
  });
});
