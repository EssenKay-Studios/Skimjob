// QA (#348): in a live game each LLM bot's prompt holds its own notes and never
// another bot's, round after round; the game still replays from its log. design §19.3
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SESSION_COOKIE } from "./auth";
import { fakeClock } from "./clock";
import type { Db } from "./db";
import { fakeAdapter, fakeReply } from "./llm/fake";
import { llmLayer } from "./llm/layer";
import type { LlmRequest } from "./llm/types";
import type { LobbyView } from "./lobby";
import { buildServer } from "./server";
import { createGameStore, type GameStore } from "./store";
import { testDb } from "./testkit";

const seatOf = (r: LlmRequest) => /You play as (\S+?),/.exec(r.system ?? "")![1]!;
const userText = (r: LlmRequest) => r.messages.map((m) => (m.role === "user" ? m.text : "")).join("\n");
const fake = fakeAdapter((r) => ({
  ...fakeReply(""),
  json: { plan: "p", goal: { crew: 1, few: 0, alone: 0 }, notes: `NOTE-OF-${seatOf(r)}`, command: '{"type":"submitMove","move":{"room":"lobby","duffel":1,"pocket":0}}' },
}));

let db: Db;
let app: FastifyInstance;
let store: GameStore;
const clock = fakeClock(Date.UTC(2026, 10, 1));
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

describe("QA: LLM bot notes stay per seat (design §19.3, #348)", () => {
  it("in round 2 each bot's prompt holds its own notes, no other bot's, and the game replays from the log", async () => {
    const host = (await call("/auth/guest", null, { nickname: "Host" })).session!;
    const game = (await call("/games", host, { settings: { talkingBots: true } })).body;
    for (const personality of ["honest", "greedy", "honest"]) await call(`/games/${game.id}/bots`, host, { personality });
    await call(`/games/${game.id}/start`, host);
    await app.live.botsIdle();
    for (let i = 0; i < 10; i++) {
      const s = (await store.load(game.id))!;
      if (s.phase.kind === "planning" && s.phase.round === 2) break;
      const [next] = await app.scheduler.timers(game.id);
      clock.advance(next!.dueAt - clock.now());
      await app.scheduler.tick();
      await app.live.botsIdle();
    }
    const state = (await store.load(game.id))!;
    expect(state.phase).toEqual({ kind: "planning", round: 2 });
    const bots = state.playerOrder.filter((p) => state.players[p]!.isBot);
    const round2 = fake.calls.filter((r) => userText(r).includes('"phase":{"kind":"planning","round":2}'));
    expect(new Set(round2.map(seatOf))).toEqual(new Set(bots));
    for (const r of round2) {
      const me = seatOf(r);
      const text = JSON.stringify(r);
      expect(text).toContain(`NOTE-OF-${me}`);
      for (const other of bots.filter((b) => b !== me)) expect(text).not.toContain(`NOTE-OF-${other}`);
    }
    for (const p of bots) expect(state.moves[p]).toEqual({ room: "lobby", duffel: 1, pocket: 0 });
    expect(app.live.botRefusals).toEqual([]);
    expect(await createGameStore(db).load(game.id)).toEqual(state);
  });
});
