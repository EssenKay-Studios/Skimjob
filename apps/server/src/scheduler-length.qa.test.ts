// QA (#361, PR #362): a deadline's length (the countdown bar's 100%) through a host pause, an
// Extend while paused and the resume, and the same length from the stored row, the cached timers
// and the uncached query a reconnect reads. design §15, §15.6
import type { FastifyInstance } from "fastify";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { SESSION_COOKIE } from "./auth";
import { fakeClock, type FakeClock } from "./clock";
import type { Db } from "./db";
import type { LobbyView } from "./lobby";
import { buildServer } from "./server";
import { createGameStore } from "./store";
import { testDb } from "./testkit";
import { TIMINGS } from "./timing";

const H1 = TIMINGS["1h"];
let db: Db;
let clock: FakeClock;
let app: FastifyInstance;

beforeAll(async () => {
  db = await testDb();
  clock = fakeClock(Date.UTC(2026, 10, 16, 9));
  app = buildServer({ db, clock, store: createGameStore(db) });
  await app.ready();
}, 30_000);
afterEach(async () => {
  await db.query("delete from deadlines");
  await db.query("update games set status = 'ended' where status = 'running'");
});
afterAll(async () => {
  await app.close();
  await db.close();
});

const post = async (url: string, who: string | null, payload: Record<string, unknown> = {}) => {
  const res = await app.inject({ method: "POST", url, payload, cookies: who ? { [SESSION_COOKIE]: who } : {} });
  return { status: res.statusCode, body: res.json() as LobbyView, session: res.cookies.find((c) => c.name === SESSION_COOKIE)?.value ?? null };
};
async function startGame() {
  const host = (await post("/auth/guest", null, { nickname: "Host" })).session!;
  const game = (await post("/games", host, { settings: { sessionLength: "1h" } })).body;
  await post(`/invites/${game.inviteCode}/join`, null, { nickname: "Guest" });
  await post(`/invites/${game.inviteCode}/join`, null, { nickname: "Guest 2" });
  expect((await post(`/games/${game.id}/start`, host)).status).toBe(200);
  return { id: game.id, host };
}
const stored = async (id: string) =>
  (await db.query<{ key: string; length: string }>("select key, length_ms as length from deadlines where game_id = $1 order by key", [id])).map((r) => ({ key: r.key, lengthMs: Number(r.length) }));
const round1 = async (id: string) => (await app.scheduler.timers(id)).find((t) => t.key === "round:1")!;

describe("deadline length through pause, Extend and resume (#361)", () => {
  it("a pause keeps it, an Extend while paused adds extendMs, the resume keeps that; every read agrees", async () => {
    const { id, host } = await startGame();
    const start = await round1(id);
    expect(start.lengthMs).toBe(H1.roundMs);
    clock.advance(H1.roundMs / 2);
    expect((await post(`/games/${id}/pause`, host)).status).toBe(200);
    const paused = await round1(id);
    expect(paused).toMatchObject({ lengthMs: H1.roundMs, dueAt: start.dueAt });
    expect(paused.pausedAt).not.toBeNull();
    clock.advance(60_000);
    expect((await post(`/games/${id}/extend`, host)).status).toBe(200);
    expect((await round1(id)).lengthMs).toBe(H1.roundMs + H1.extendMs);
    clock.advance(60_000);
    expect((await post(`/games/${id}/resume`, host)).status).toBe(200);
    const resumed = await round1(id);
    expect(resumed).toMatchObject({ lengthMs: H1.roundMs + H1.extendMs, pausedAt: null });
    // The bar after the resume: half the round plus the extension left, over the extended length.
    expect((resumed.dueAt - clock.now()) / resumed.lengthMs).toBeCloseTo((H1.roundMs / 2 + H1.extendMs) / (H1.roundMs + H1.extendMs), 6);
    // A reconnect reads the rows afresh: same lengths as the cached timers.
    app.scheduler.forget(id);
    expect((await app.scheduler.timers(id)).map((t) => ({ key: t.key, lengthMs: t.lengthMs }))).toEqual(await stored(id));
  });
});
