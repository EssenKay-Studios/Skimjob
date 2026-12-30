// Scheduler and timing. design §4.1, §17
import { ALIBI_WINDOW_MS, BANK_JOB } from "@skimjob/content";
import type { GameState } from "@skimjob/engine";
import type { FastifyInstance } from "fastify";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { SESSION_COOKIE } from "./auth";
import { fakeClock, type FakeClock } from "./clock";
import type { Db } from "./db";
import type { LobbyView } from "./lobby";
import { createScheduler, extendKeys, planDeadlines, skipCommand } from "./scheduler";
import { buildServer } from "./server";
import type { LobbySettings } from "./settings";
import { createGameStore, type GameStore } from "./store";
import { testDb } from "./testkit";
import { scaleTiming, tickFor, TICK_MS, TIMING } from "./timing";

const QUICK = TIMING;

let db: Db;
let clock: FakeClock;
let store: GameStore;
let app: FastifyInstance;

/** A server on the shared database, as a fresh process would build it (its own store and cache). */
async function boot() {
  store = createGameStore(db);
  app = buildServer({ db, clock, store });
  await app.ready();
}
beforeAll(async () => {
  db = await testDb();
  clock = fakeClock(Date.UTC(2026, 10, 1));
  await boot();
}, 30_000);
// Each test's game stops here, so another test's ticks (and boots) only see its own.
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
  return { body: res.json() as LobbyView, session: res.cookies.find((c) => c.name === SESSION_COOKIE)?.value ?? null };
};

/**
 * Host (an absent human: default moves) plus `bots` bots, started.
 * With `guests`, absent humans instead.
 */
async function startGame(bots: number, settings: Partial<LobbySettings>, guests = 0) {
  const host = (await post("/auth/guest", null, { nickname: "Host" })).session!;
  const game = (await post("/games", host, { settings })).body;
  for (let i = 0; i < guests; i++) await post(`/invites/${game.inviteCode}/join`, null, { nickname: `Guest ${i}` });
  for (let i = 0; i < bots; i++) await post(`/games/${game.id}/bots`, host, { personality: i % 2 ? "greedy" : "opportunist" });
  await post(`/games/${game.id}/start`, host);
  return { id: game.id, host };
}

interface DeadlineRow {
  key: string;
  due: number;
  paused: boolean;
}
const deadlines = async (gameId: string) =>
  (
    await db.query<{ key: string; due: number; paused: boolean }>(
      "select key, (extract(epoch from due_at) * 1000)::float8 as due, paused_at is not null as paused from deadlines where game_id = $1 order by key",
      [gameId],
    )
  ).map((r): DeadlineRow => ({ ...r, due: Math.round(r.due) }));
const load = async (id: string) => (await store.load(id))!;
const count = (s: GameState, type: string, pick: (e: Record<string, unknown>) => boolean = () => true) =>
  s.log.filter((e) => e.type === type && pick(e as unknown as Record<string, unknown>)).length;

/** Jumps the clock to the next unpaused deadline and ticks. */
async function step(gameId: string) {
  const next = (await deadlines(gameId)).filter((d) => !d.paused).sort((a, b) => a.due - b.due)[0];
  if (!next) throw new Error("no deadline pending");
  clock.advance(Math.max(0, next.due - clock.now()));
  return app.scheduler.tick();
}

describe("timing (design §17)", () => {
  it("the scheduler tick shrinks with TIME_SCALE (dev and E2E), never below 100 ms", () => {
    expect(tickFor(1)).toBe(TICK_MS);
    expect(tickFor(0.1)).toBe(100);
    expect(tickFor(0.5)).toBe(500);
    expect(tickFor(0.01)).toBe(100);
  });

  it("one live pace (owner, 30 Dec): 5 min a round, with §17.3's 10 s early end", () => {
    expect([TIMING.roundMs, TIMING.earlyEndMs]).toEqual([5 * 60_000, 10_000]);
  });

  it("the alibi window is 20 s, and shrinks with TIME_SCALE (design §10, §17.2)", () => {
    expect(ALIBI_WINDOW_MS).toBe(20_000);
    expect(TIMING.alibiMs).toBe(ALIBI_WINDOW_MS);
    expect(scaleTiming(QUICK, 0.1).alibiMs).toBe(2_000);
  });
});

describe("the alibi window (design §4.1, §10)", () => {
  it("is closed the way a round is: alibi:<n> is planned alibiMs after the round resolves, fires on the tick, then the next round", { timeout: 60_000 }, async () => {
    const { id } = await startGame(0, {}, 2);
    clock.advance(QUICK.roundMs);
    expect(await app.scheduler.tick()).toBe(1);
    expect((await load(id)).phase).toEqual({ kind: "alibi", round: 1 });
    expect(await deadlines(id)).toEqual([{ key: "alibi:1", due: clock.now() + QUICK.alibiMs, paused: false }]);
    clock.advance(QUICK.alibiMs - 1);
    expect(await app.scheduler.tick()).toBe(0);
    clock.advance(1);
    expect(await app.scheduler.tick()).toBe(1);
    const s = await load(id);
    // Nobody posted: every seat that played is shown in its real room.
    expect(s.log.find((e) => e.type === "alibiWindowClosed")).toMatchObject({ round: 1, visibility: { kind: "public" } });
    expect((s.log.find((e) => e.type === "alibiWindowClosed") as unknown as { noAlibi: unknown[] }).noAlibi).toHaveLength(3);
    expect(s.phase).toEqual({ kind: "planning", round: 2 });
    expect(await deadlines(id)).toEqual([{ key: "round:2", due: clock.now() + QUICK.roundMs, paused: false }]);
    // A stale alibi row for a closed window is refused by the engine: dropped, nothing changes.
    await expect(app.live.system(id, { type: "advance", deadline: { kind: "alibi", round: 1 } })).rejects.toThrow(/refused/);
  });
});

describe("all-bot games on a fake clock (M2-4 acceptance)", () => {
  it("a game finishes; deadlines never move without the host, rounds take roundMs", { timeout: 60_000 }, async () => {
    const { id } = await startGame(5, {});
    const started = clock.now();
    const seen = new Map<string, number>();
    for (let i = 0; i < 300 && (await load(id)).phase.kind !== "ended"; i++) {
      for (const d of await deadlines(id)) {
        if (!seen.has(d.key)) {
          seen.set(d.key, d.due);
          if (d.key.startsWith("round:")) expect(d.due - clock.now()).toBe(QUICK.roundMs); // design §17.1
          if (d.key.startsWith("alibi:")) expect(d.due - clock.now()).toBe(QUICK.alibiMs); // design §10
        }
        // A row's due time is fixed when it is made, and only the host pauses a game.
        expect(d.paused).toBe(false);
        expect(d.due).toBe(seen.get(d.key));
      }
      await step(id);
    }
    const end = await load(id);
    expect(end.phase.kind).toBe("ended");
    expect(await deadlines(id)).toEqual([]);
    expect(app.live.botRefusals.filter((r) => r.gameId === id)).toEqual([]);
    for (let r = 1; r <= BANK_JOB.roundCap; r++) if (end.resolvedRound >= r) expect(count(end, "roundResolved", (e) => e.round === r)).toBe(1);
    expect(clock.now() - started).toBeGreaterThanOrEqual(end.resolvedRound * QUICK.roundMs);
  });
});

describe("restarts (M2-4 acceptance)", () => {
  it("killing and rebuilding the server mid-round keeps the deadline: it fires once, on time", { timeout: 60_000 }, async () => {
    const { id } = await startGame(0, {}, 2);
    const [round1] = await deadlines(id);
    expect(round1).toMatchObject({ key: "round:1", paused: false });
    clock.advance(QUICK.roundMs / 2);
    await app.close();
    await boot(); // onReady: bots settle, deadlines reconciled
    expect(await deadlines(id)).toEqual([round1]);
    clock.advance(QUICK.roundMs / 2 - 1);
    expect(await app.scheduler.tick()).toBe(0);
    clock.advance(1);
    expect(await app.scheduler.tick()).toBe(1);
    const s = await load(id);
    expect(count(s, "roundResolved")).toBe(1);
    // design §10: the round opens the alibi window, whose deadline then starts round 2.
    expect(s.phase).toEqual({ kind: "alibi", round: 1 });
    expect(await deadlines(id)).toEqual([{ key: "alibi:1", due: clock.now() + QUICK.alibiMs, paused: false }]);
    clock.advance(QUICK.alibiMs);
    expect(await app.scheduler.tick()).toBe(1);
    expect((await load(id)).phase).toEqual({ kind: "planning", round: 2 });
    expect(await deadlines(id)).toEqual([{ key: "round:2", due: clock.now() + QUICK.roundMs, paused: false }]);
  });

  it("a crash after a deadline was stored but before its row was cleaned up: no double, no skip", { timeout: 60_000 }, async () => {
    const { id } = await startGame(0, {}, 2);
    clock.advance(QUICK.roundMs);
    await app.scheduler.tick();
    // As if the process died between storing round 1's events and reconciling.
    await db.query("delete from deadlines where game_id = $1", [id]);
    await db.query("insert into deadlines (game_id, key, due_at, command, length_ms) values ($1, 'round:1', to_timestamp($2::float8 / 1000), $3::json, 1000)", [
      id,
      clock.now() - 1,
      JSON.stringify({ type: "advance", deadline: { kind: "round", round: 1 } }),
    ]);
    await app.close();
    await boot();
    expect(await deadlines(id)).toEqual([{ key: "alibi:1", due: clock.now() + QUICK.alibiMs, paused: false }]);
    expect(await app.scheduler.tick()).toBe(0);
    expect(count(await load(id), "roundResolved")).toBe(1);
  });
});

describe("failures (PR #22 review)", () => {
  it("a server failure keeps the deadline and retries it with backoff; it fires once it works", { timeout: 60_000 }, async () => {
    const { id } = await startGame(0, {}, 2);
    let failures = 2;
    const sched = createScheduler({
      db,
      clock,
      log: app.log,
      system: async (gameId, command, key) => {
        if (failures-- > 0) throw new Error("database went away");
        return app.live.deadline(gameId, key, command);
      },
      resync: (gameId) => app.live.settle(gameId),
    });
    clock.advance(QUICK.roundMs);
    expect(await sched.tick()).toBe(0); // fails: kept, retry in 1 s
    expect((await deadlines(id)).map((d) => d.key)).toEqual(["round:1"]);
    expect(await sched.tick()).toBe(0); // backing off
    clock.advance(1000);
    expect(await sched.tick()).toBe(0); // fails again: retry in 2 s
    clock.advance(1999);
    expect(await sched.tick()).toBe(0);
    clock.advance(1);
    expect(await sched.tick()).toBe(1);
    const s = await load(id);
    expect(count(s, "roundResolved")).toBe(1);
    expect(await deadlines(id)).toEqual([{ key: "alibi:1", due: clock.now() + QUICK.alibiMs, paused: false }]);
  });

  it("a refused (stale) deadline is dropped and the game's real next deadline is planned", { timeout: 60_000 }, async () => {
    const { id } = await startGame(0, {}, 2);
    clock.advance(QUICK.roundMs);
    await app.scheduler.tick();
    // As if reconcile failed after round 1 resolved: the fired row is left and nothing is planned.
    await db.query("delete from deadlines where game_id = $1", [id]);
    await db.query("insert into deadlines (game_id, key, due_at, command, length_ms) values ($1, 'round:1', to_timestamp($2::float8 / 1000), $3::json, 1000)", [
      id,
      clock.now(),
      JSON.stringify({ type: "advance", deadline: { kind: "round", round: 1 } }),
    ]);
    expect(await app.scheduler.tick()).toBe(0);
    expect(count(await load(id), "roundResolved")).toBe(1);
    expect(await deadlines(id)).toEqual([{ key: "alibi:1", due: clock.now() + QUICK.alibiMs, paused: false }]);
  });
});

describe("planDeadlines", () => {
  it("an ended game has none", async () => {
    const { id } = await startGame(1, {});
    const s = await load(id);
    expect(planDeadlines({ ...s, phase: { kind: "ended", outcome: { kind: "success" } as never } }, QUICK, 0)).toEqual([]);
  });

  it("Learn the game is untimed: no round deadline until the person has acted, then the 10 s early end (owner, 19 Nov; design §14, §17.3)", async () => {
    const { id } = await startGame(2, {});
    const real = await load(id);
    const s: GameState = { ...real, config: { ...real.config, ruleset: "learn" }, phase: { kind: "planning", round: 1 }, moves: {} };
    const person = s.config.players.find((p) => !p.isBot)!.id;
    const bots = s.config.players.filter((p) => p.isBot).map((p) => p.id);
    const move = { room: "rooftop", duffel: 0, pocket: 0 };
    const roundKeys = (st: GameState) => planDeadlines(st, QUICK, 1000).filter((d) => d.key.startsWith("round")).map((d) => [d.key, d.dueAt]);
    expect(roundKeys(s)).toEqual([]);
    // The bots locking in starts nothing; the person locking in starts the early end, bots or not.
    expect(roundKeys({ ...s, moves: Object.fromEntries(bots.map((b) => [b, move])) } as GameState)).toEqual([]);
    expect(roundKeys({ ...s, moves: { [person]: move } } as GameState)).toEqual([["roundEarly:1", 1000 + QUICK.earlyEndMs]]);
    // An ordinary game keeps its clock.
    expect(roundKeys({ ...s, config: real.config })).toEqual([["round:1", 1000 + QUICK.roundMs]]);
  });

});

describe("extendKeys (M2-13, design §15, §17.3)", () => {
  it("the host's extend moves each window's early end with it", () => {
    const at = (phase: GameState["phase"]) => extendKeys({ phase } as GameState);
    // design §17.3: the bots' hard stop moves with the round's deadline.
    expect(at({ kind: "planning", round: 2 })).toEqual(["round:2", "roundEarly:2", "botsLockIn:2"]);
    expect(at({ kind: "alibi", round: 2 })).toEqual(["alibi:2", "alibiEarly:2"]);
  });
});

describe("skipCommand (design §17.3)", () => {
  it("closes the window with the very command its deadline sends, once nobody owes an act", async () => {
    const { id } = await startGame(2, {});
    const real = await load(id);
    const all = real.playerOrder;
    const move = { room: "rooftop", duffel: 0, pocket: 0 };
    /** The command of the window's own deadline (`key`), as the scheduler plans it. */
    const due = (st: GameState, key: string) => planDeadlines(st, TIMING, 0).find((d) => d.key === key)!.command;
    // Planning: hidden until every seat has locked in (bots included: they lock in right after the people).
    const planning: GameState = { ...real, phase: { kind: "planning", round: 1 }, moves: {} };
    expect(skipCommand(planning)).toBeNull();
    expect(skipCommand({ ...planning, moves: { [all[0]!]: move } } as GameState)).toBeNull();
    const locked = { ...planning, moves: Object.fromEntries(all.map((p) => [p, move])) } as GameState;
    expect(skipCommand(locked)).toEqual(due(locked, "round:1"));
    // The alibi window: once everyone has posted. design §10.1
    const alibi: GameState = { ...real, phase: { kind: "alibi", round: 1 } };
    expect(skipCommand(alibi)).toBeNull();
    const said = all.map((p) => ({ type: "said", visibility: "public", statement: { kind: "alibi", player: p, round: 1, room: "rooftop" } }));
    const posted = { ...alibi, log: [...real.log, ...said] } as GameState;
    expect(skipCommand(posted)).toEqual(due(posted, "alibi:1"));
    expect(skipCommand({ ...real, phase: { kind: "aborted" } })).toBeNull();
  });

  it("in Learn the game the person's act is enough: bots aside (design §14)", async () => {
    const { id } = await startGame(2, {});
    const real = await load(id);
    const s: GameState = { ...real, config: { ...real.config, ruleset: "learn" }, phase: { kind: "planning", round: 1 }, moves: {} };
    const person = s.config.players.find((p) => !p.isBot)!.id;
    expect(skipCommand(s)).toBeNull();
    expect(skipCommand({ ...s, moves: { [person]: { room: "rooftop", duffel: 0, pocket: 0 } } } as GameState)).toEqual({ type: "advance", deadline: { kind: "round", round: 1 } });
  });
});
