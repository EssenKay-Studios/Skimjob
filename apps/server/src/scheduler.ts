// Scheduler: turns the game state into wall-clock deadlines and sends each one
// to the engine when it falls due. design §4.1, §11.1; docs/m2-plan.md M2-4
//
// - After every change (inside the game's lock) `reconcile` works out which
//   deadlines the state calls for (`planDeadlines`, one rule per deadline
//   kind) and makes the `deadlines` table match: new ones are inserted with
//   their due time, ones the game has moved past are deleted, and the rest
//   keep the due time they were given. So a restart changes nothing, and a
//   fired deadline is gone once its change is stored.
// - No round or result window runs while a meeting is open: each
//   phase has its own deadlines (design §4.1, §9.3), so nothing needs pausing.
// - A host pause (M2-13, `games.paused_at`) stops every row, `roundEarly`
//   included (`paused_at` is set); on resume each moves on by the pause. The
//   host's extend moves the current phase's rows on (`extendKeys`).
// - `tick` (every TICK_MS in main.ts) sends due deadlines, oldest first,
//   through `live.system`, so bots act and views go out as for any change.
//   Games run side by side: a game whose send is slow (or still running from
//   the last tick) never holds up another's deadlines.
// - The engine refuses a deadline that isn't pending (rounds are named), so
//   even a stale row can't resolve anything twice. A refused row is dropped
//   and the game re-planned; any other failure keeps the row for a retry.
// - The bots' planning has rows of its own (design §17.3, §19.3), from what
//   live.ts says they still need (`BotWaits`): the next bot's turn to plan
//   (`botPlan:<round>:<turn>`) and the hard stop before the round's deadline
//   (`botsLockIn:<round>`). They wake the bots, change no engine state and are
//   left out of the clients' timers.
import { alibisIn, isOver, lockedIn, rulesetOf, voted, type Deadline, type GameState, type SystemCommand } from "@skimjob/engine";
import type { FastifyBaseLogger } from "fastify";
import type { Clock } from "./clock";
import type { Db } from "./db";
import { SystemRefused } from "./live";
import type { SessionLength } from "./settings";
import { scaleTiming, TIMINGS, type Timing } from "./timing";

/** Wakes the bots (live.ts): to plan up to `turn` in the round's plan order, or with `turn` null to lock every bot in now (design §17.3, §19.3). */
export interface BotsWake {
  readonly type: "wakeBots";
  readonly round: number;
  readonly turn: number | null;
}
export type ScheduledCommand = SystemCommand | BotsWake;

/** What the bots still need this round's planning (live.ts): the next turn to plan (null: all have), its seeded gap share in [0, 1), and whether a bot seat has yet to lock in. */
export interface BotWaits {
  readonly turn: number | null;
  readonly gap: number;
  readonly unlocked: boolean;
}

export interface PlannedDeadline {
  /** Unique per game and never reused once fired, e.g. `round:3`, `openMeeting:meeting-1`. */
  readonly key: string;
  readonly command: ScheduledCommand;
  /** When it falls due, if it is new now (an existing row keeps its own). */
  readonly dueAt: number;
}

const advance = (deadline: Deadline): SystemCommand => ({ type: "advance", deadline });

/**
 * The deadlines the host's extend moves on (M2-13, design §15): the round being
 * planned, the alibi window (design §10) and the open vote window, each with its
 * early end (set once everyone has acted, §17.3), or the result window. None in other phases.
 */
export function extendKeys(s: GameState): readonly string[] {
  switch (s.phase.kind) {
    case "planning":
      return [`round:${s.phase.round}`, `roundEarly:${s.phase.round}`, `botsLockIn:${s.phase.round}`];
    case "alibi":
      return [`alibi:${s.phase.round}`, `alibiEarly:${s.phase.round}`];
    case "result":
      return [`result:${s.phase.round}`];
    case "meeting":
      return [`closeMeeting:${s.phase.meetingId}`, `closeMeetingEarly:${s.phase.meetingId}`];
    default:
      return [];
  }
}

/** Every seat is in `done` (has locked in its move, posted its alibi or voted). */
const everyone = (s: GameState, done: readonly string[]): boolean => s.playerOrder.length > 0 && done.length === s.playerOrder.length;
/**
 * An untimed ruleset (Learn the game, owner 19 Nov) puts no clock on its people: a window has no deadline
 * of its own, and its early end starts once every person (bots aside) has acted. design §14, §17.3
 */
const untimed = (s: GameState): boolean => rulesetOf(s.config).untimed === true;
/** The window's early end is due: everyone has acted, or in an untimed game every person has. */
const actedAll = (s: GameState, done: readonly string[]): boolean =>
  untimed(s) ? s.config.players.filter((p) => !p.isBot).every((p) => done.includes(p.id)) : everyone(s, done);

/**
 * The Skip (design §17.3, owner 20 Nov): the command that closes the current window now, exactly as
 * its deadline would, or null while there is nothing to skip. Planning, the alibi window and a vote
 * window only once everyone has acted (`actedAll`, so their early end is set); the result window and
 * a meeting's wait for its locked slot at any time (nobody owes an act there). Never the emergency's
 * notice (no countdown shows it) nor the Bail choice, which always runs its full length (§9.6).
 */
export function skipCommand(s: GameState): SystemCommand | null {
  const p = s.phase;
  switch (p.kind) {
    case "planning":
      return actedAll(s, lockedIn(s)) ? advance({ kind: "round", round: p.round }) : null;
    case "alibi":
      return actedAll(s, alibisIn(s)) ? advance({ kind: "alibi", round: p.round }) : null;
    case "meeting":
      return actedAll(s, voted(s)) ? advance({ kind: "closeMeeting", meetingId: p.meetingId }) : null;
    case "result":
      return s.pendingEmergency ? null : advance({ kind: "result", round: p.round });
    case "awaitingMeeting":
      return s.scheduledMeeting ? advance({ kind: "openMeeting", meetingId: s.scheduledMeeting.meetingId }) : null;
    default:
      return null;
  }
}

/** Strict ISO 8601 with a zone (Date.parse alone reads labels like "meeting-1" loosely). */
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;
/** A slot's time in ms, or NaN if it isn't an ISO time (the engine's slots are opaque labels). */
export const slotTime = (slot: string) => (ISO_TIME.test(slot) ? Date.parse(slot) : NaN);

type Rule = (s: GameState, t: Timing, now: number) => readonly PlannedDeadline[];

/**
 * One rule per deadline kind; the mapped type makes a new engine `Deadline`
 * kind fail typecheck until it has a rule here.
 */
export const DEADLINE_RULES: { readonly [K in Deadline["kind"] | "scheduleMeeting"]: Rule } = {
  // The round being planned. design §4.1
  // Once every seat has locked in, `roundEarly:<n>` resolves it `earlyEndMs` later (owner, 2 Nov; 10 s in
  // every preset, owner 18 Nov): set once, so nothing restarts it; whichever row falls due first
  // resolves the round, and the other one is dropped with it. design §4.1, §5.1, §17.3
  round: (s, t, now) => {
    if (s.phase.kind !== "planning") return [];
    const { round } = s.phase;
    const command = advance({ kind: "round", round });
    const out: PlannedDeadline[] = untimed(s) ? [] : [{ key: `round:${round}`, command, dueAt: now + t.roundMs }];
    if (actedAll(s, lockedIn(s))) out.push({ key: `roundEarly:${round}`, command, dueAt: now + t.earlyEndMs });
    return out;
  },
  // The alibi window after every round's result: planning waits for it; it ends early, as a round does,
  // once every seat has posted an alibi (`alibiEarly:<n>`). design §4.1, §10.1, §17.3
  alibi: (s, t, now) => {
    if (s.phase.kind !== "alibi") return [];
    const { round } = s.phase;
    const command = advance({ kind: "alibi", round });
    const out: PlannedDeadline[] = untimed(s) ? [] : [{ key: `alibi:${round}`, command, dueAt: now + t.alibiMs }];
    if (actedAll(s, alibisIn(s))) out.push({ key: `alibiEarly:${round}`, command, dueAt: now + t.earlyEndMs });
    return out;
  },
  // The result window, when an emergency can be called; once one is, the next round waits for its meeting. design §9.3
  result: (s, t, now) =>
    s.phase.kind === "result" && !s.pendingEmergency
      ? [{ key: `result:${s.phase.round}`, command: advance({ kind: "result", round: s.phase.round }), dueAt: now + t.resultMs }]
      : [],
  // A meeting is due and nobody locked a slot: the server picks one. design §9.4
  // Auto-scheduled presets open it at once whatever the slot, so they name it after the meeting (no wall
  // time in the log, so a retried deadline can't change the game); others pick a time.
  scheduleMeeting: (s, t, now) =>
    s.phase.kind === "awaitingMeeting" && !s.scheduledMeeting
      ? [
          {
            key: `scheduleMeeting:${s.phase.meetingId}`,
            command: { type: "scheduleMeeting", meetingId: s.phase.meetingId, slot: t.autoMeetings ? s.phase.meetingId : new Date(now + t.meetingLeadMs).toISOString() },
            dueAt: now,
          },
        ]
      : [],
  // An emergency after its notice; a due regular meeting or briefing at its slot. design §9.3, §9.4
  openMeeting: (s, t, now) => {
    const out: PlannedDeadline[] = [];
    if (s.pendingEmergency) {
      const meetingId = s.pendingEmergency.meetingId;
      out.push({ key: `openMeeting:${meetingId}`, command: advance({ kind: "openMeeting", meetingId }), dueAt: now + t.emergencyNoticeMs });
    }
    if (s.phase.kind === "awaitingMeeting" && s.scheduledMeeting) {
      const { meetingId, slot } = s.scheduledMeeting;
      const at = slotTime(slot);
      const dueAt = t.autoMeetings || !Number.isFinite(at) ? now : Math.max(now, at);
      out.push({ key: `openMeeting:${meetingId}`, command: advance({ kind: "openMeeting", meetingId }), dueAt });
    }
    return out;
  },
  // The vote window; it ends early, as a round does, once every seat has voted (sealed votes count;
  // `closeMeetingEarly:<id>`). design §9.5, §17.3
  closeMeeting: (s, t, now) => {
    if (s.phase.kind !== "meeting") return [];
    const { meetingId } = s.phase;
    const command = advance({ kind: "closeMeeting", meetingId });
    const out: PlannedDeadline[] = untimed(s) ? [] : [{ key: `closeMeeting:${meetingId}`, command, dueAt: now + t.meetingMs }];
    if (actedAll(s, voted(s))) out.push({ key: `closeMeetingEarly:${meetingId}`, command, dueAt: now + t.earlyEndMs });
    return out;
  },
  // Always the full window: it is set once, here, and a Bail choice doesn't touch it. design §9.6
  resolveShakedown: (s, t, now) =>
    s.phase.kind === "shakedownPending"
      ? [{ key: `resolveShakedown:${s.phase.meetingId}`, command: advance({ kind: "resolveShakedown", meetingId: s.phase.meetingId }), dueAt: now + t.shakedownWindowMs }]
      : [],
};

/** Every deadline the state calls for. An ended game has none. */
export function planDeadlines(s: GameState, t: Timing, now: number): PlannedDeadline[] {
  if (isOver(s.phase)) return [];
  return Object.values(DEADLINE_RULES).flatMap((rule) => rule(s, t, now));
}

/**
 * The bots' rows while planning (design §17.3, §19.3): the next bot's turn to plan, a gap of
 * `botPlanGapMs` after it is planned (so after the turn before it, or after planning starts); and,
 * while a bot seat has not locked in, the hard stop `botsLockInMarginMs` before the round's deadline,
 * set with it (none in an untimed ruleset, whose round has no deadline: the bots wait for the person).
 */
export function botDeadlines(s: GameState, t: Timing, now: number, w: BotWaits): PlannedDeadline[] {
  if (s.phase.kind !== "planning") return [];
  const { round } = s.phase;
  const [min, max] = t.botPlanGapMs;
  const out: PlannedDeadline[] = [];
  if (w.turn !== null) out.push({ key: `botPlan:${round}:${w.turn}`, command: { type: "wakeBots", round, turn: w.turn }, dueAt: now + min + Math.floor(w.gap * (max - min)) });
  if (w.unlocked && !untimed(s)) out.push({ key: `botsLockIn:${round}`, command: { type: "wakeBots", round, turn: null }, dueAt: now + Math.max(0, t.roundMs - t.botsLockInMarginMs) });
  return out;
}

/** The bots' rows wake the bots only: no client counts down to them. */
const forClients = (ts: readonly Timer[]): Timer[] => ts.filter((t) => !t.key.startsWith("bot"));

export interface Scheduler {
  /** Makes the game's `deadlines` rows match its state and what its bots still need. Call inside the game's lock, after every change. */
  reconcile(gameId: string, state: GameState, bots: BotWaits): Promise<void>;
  /** Sends every due deadline (oldest first). Returns how many were sent. */
  tick(): Promise<number>;
  /**
   * Moves the current phase's deadlines (`extendKeys`) on by the preset's
   * `extendMs`. Call inside the game's lock, then `reconcile`. Returns the ms
   * added, or null if nothing in this phase can be extended.
   */
  extend(gameId: string, state: GameState): Promise<number | null>;
  /** Forgets the game's cached timing and timers (its session length or rows changed outside `reconcile`). */
  forget(gameId: string): void;
  start(intervalMs: number): void;
  stop(): void;
  /**
   * The game's deadlines as clients may see them (the HUD countdown): every
   * one comes from public state, so none says anything hidden. An early end
   * shows that the whole crew has acted, which the owner made public (18 Nov,
   * design §17.3), even where ballots are hidden. Oldest first.
   */
  timers(gameId: string): Promise<readonly Timer[]>;
}

/** A deadline for the client: due time in epoch ms and the window's full length (the countdown bar's 100%); `pausedAt` is set while the host has paused the game. */
export interface Timer {
  readonly key: string;
  readonly dueAt: number;
  readonly lengthMs: number;
  readonly pausedAt: number | null;
}

/** Deadlines sent per game per tick at most (a few can fall due together after a round). */
const MAX_PER_TICK = 100;
/** Longest wait before retrying a deadline whose send failed (1 s, 2 s, 4 s … up to this). */
export const MAX_BACKOFF_MS = 60_000;

interface Row {
  key: string;
  paused: boolean;
  due: number;
  paused_ms: number | null;
  length_ms: string;
}

const sortTimers = (ts: Timer[]) => ts.sort((a, b) => a.dueAt - b.dueAt || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

/**
 * What `system` answers when, under the game's lock, the deadline turned out not
 * to be due any more: the host paused the game, it
 * was extended, or it's gone. Nothing was applied; the row stays as it is. M2-13
 */
export const DEADLINE_SKIPPED = "deadline-skipped" as const;

export function createScheduler(deps: {
  readonly db: Db;
  readonly clock: Clock;
  readonly log: FastifyBaseLogger;
  /**
   * Sends deadline `key`'s system command (`live.system`), which first re-checks under the
   * game's lock that the row is still due and nothing is paused (else `DEADLINE_SKIPPED`);
   * throws `SystemRefused` when the engine refuses it.
   */
  readonly system: (gameId: string, command: ScheduledCommand, key: string) => Promise<unknown>;
  /** Re-runs the game's after-change step (`live.settle`), so `reconcile` re-plans its deadlines. */
  readonly resync: (gameId: string) => Promise<unknown>;
  /** TIME_SCALE (config.ts): multiplies every preset's wall times. Default 1. */
  readonly timeScale?: number;
}): Scheduler {
  const { db, clock, log } = deps;
  const timings = new Map<string, Timing>();
  let timer: ReturnType<typeof setInterval> | null = null;
  /** Games whose deadlines are being sent now: a later tick skips them, not the others. */
  const busy = new Set<string>();
  /** Deadlines whose send failed (not refused): retried from `at`. Memory only; a restart retries at once. */
  const retries = new Map<string, { failures: number; at: number }>();
  /** Each game's deadlines as of its last reconcile (memory only; read from the table after a restart). */
  const known = new Map<string, readonly Timer[]>();

  const timingOf = async (gameId: string): Promise<Timing> => {
    const known = timings.get(gameId);
    if (known) return known;
    const [row] = await db.query<{ length: SessionLength | null }>("select settings->>'sessionLength' as length from games where id = $1", [gameId]);
    const timing = scaleTiming(TIMINGS[row?.length ?? "1h"] ?? TIMINGS["1h"], deps.timeScale ?? 1);
    timings.set(gameId, timing);
    return timing;
  };

  /** Sends the game's due deadlines one by one (oldest first), re-reading after each: one may drop another. */
  const tickGame = async (gameId: string): Promise<number> => {
    if (busy.has(gameId)) return 0;
    busy.add(gameId);
    let sent = 0;
    try {
      for (let i = 0; i < MAX_PER_TICK; i++) {
        const now = clock.now();
        const rows = await db.query<{ game_id: string; key: string; command: ScheduledCommand }>(
          `select game_id, key, command from deadlines
           where game_id = $1 and paused_at is null and due_at <= to_timestamp($2::float8 / 1000)
           order by due_at, key limit $3`,
          [gameId, now, MAX_PER_TICK],
        );
        const row = rows.find((r) => (retries.get(`${gameId} ${r.key}`)?.at ?? 0) <= now);
        if (!row) break;
        const id = `${gameId} ${row.key}`;
        try {
          // The select ran outside the game's lock: a pause or an extend may have come in since.
          if ((await deps.system(gameId, row.command, row.key)) === DEADLINE_SKIPPED) {
            retries.delete(id);
            break;
          }
          retries.delete(id);
          sent++;
        } catch (err) {
          if (err instanceof SystemRefused) {
            // Stale or duplicate (the game moved on, e.g. a reconcile after it failed): drop it and
            // re-plan from the state, so the game's real next deadline exists.
            retries.delete(id);
            log.warn({ err, gameId, key: row.key }, "deadline refused; dropped");
            await db.query("delete from deadlines where game_id = $1 and key = $2", [gameId, row.key]);
            known.delete(gameId);
            await deps.resync(gameId).catch((e: unknown) => log.error({ err: e, gameId }, "re-planning deadlines failed"));
          } else {
            // A server failure (database, bots): keep the row and try again later, backing off.
            const failures = (retries.get(id)?.failures ?? 0) + 1;
            retries.set(id, { failures, at: now + Math.min(MAX_BACKOFF_MS, 1000 * 2 ** (failures - 1)) });
            log.error({ err, gameId, key: row.key, failures }, "deadline failed; will retry");
          }
        }
      }
    } catch (err) {
      log.error({ err, gameId }, "scheduler tick failed");
    } finally {
      busy.delete(gameId);
    }
    return sent;
  };

  const scheduler: Scheduler = {
    async reconcile(gameId, state, bots) {
      const now = clock.now();
      const timing = await timingOf(gameId);
      const planned = new Map([...planDeadlines(state, timing, now), ...botDeadlines(state, timing, now, bots)].map((d) => [d.key, d]));
      if (isOver(state.phase)) timings.delete(gameId);
      const timers = await db.transaction(async (tx) => {
        // The host's pause stops every row, whatever its kind. M2-13
        const [game] = await tx.query<{ paused: boolean }>("select paused_at is not null as paused from games where id = $1", [gameId]);
        const hostPaused = game?.paused === true;
        const rows = await tx.query<Row>(
          `select key, paused_at is not null as paused, (extract(epoch from due_at) * 1000)::float8 as due,
             (extract(epoch from paused_at) * 1000)::float8 as paused_ms, length_ms
           from deadlines where game_id = $1`,
          [gameId],
        );
        const have = new Set(rows.map((r) => r.key));
        // What the rows will be, for `timers` (so a view push needs no query of its own).
        const after: Timer[] = [];
        for (const row of rows) {
          const want = planned.get(row.key);
          const dueAt = Math.round(Number(row.due));
          const pausedAt = row.paused_ms === null ? null : Math.round(Number(row.paused_ms));
          const lengthMs = Number(row.length_ms);
          if (!want) {
            await tx.query("delete from deadlines where game_id = $1 and key = $2", [gameId, row.key]);
          } else if (hostPaused && !row.paused) {
            await tx.query("update deadlines set paused_at = to_timestamp($3::float8 / 1000) where game_id = $1 and key = $2", [gameId, row.key, now]);
            after.push({ key: row.key, dueAt, lengthMs, pausedAt: now });
          } else if (!hostPaused && row.paused) {
            await tx.query(
              "update deadlines set due_at = due_at + (to_timestamp($3::float8 / 1000) - paused_at), paused_at = null where game_id = $1 and key = $2",
              [gameId, row.key, now],
            );
            after.push({ key: row.key, dueAt: dueAt + (now - (pausedAt ?? now)), lengthMs, pausedAt: null });
          } else {
            after.push({ key: row.key, dueAt, lengthMs, pausedAt });
          }
        }
        for (const want of planned.values()) {
          if (have.has(want.key)) continue;
          // design §17.3: a hard stop planned after its round's deadline was set (a stand-in late in the round) is due by it, not after.
          const round = want.key.startsWith("botsLockIn:") ? rows.find((r) => r.key === `round:${want.key.slice("botsLockIn:".length)}`) : undefined;
          const d = round ? { ...want, dueAt: Math.max(now, Math.min(want.dueAt, Math.round(Number(round.due)) - timing.botsLockInMarginMs)) } : want;
          const pausedAt = hostPaused ? now : null;
          const lengthMs = Math.max(1, Math.round(d.dueAt - now));
          await tx.query(
            "insert into deadlines (game_id, key, due_at, command, paused_at, length_ms) values ($1, $2, to_timestamp($3::float8 / 1000), $4::json, $5, $6)",
            [gameId, d.key, d.dueAt, JSON.stringify(d.command), pausedAt === null ? null : new Date(now).toISOString(), lengthMs],
          );
          after.push({ key: d.key, dueAt: d.dueAt, lengthMs, pausedAt });
        }
        return after;
      });
      if (isOver(state.phase)) known.delete(gameId);
      else known.set(gameId, sortTimers(forClients(timers)));
    },

    async tick() {
      let games: string[];
      try {
        const due = await db.query<{ game_id: string }>(
          "select distinct game_id from deadlines where paused_at is null and due_at <= to_timestamp($1::float8 / 1000)",
          [clock.now()],
        );
        games = due.map((r) => r.game_id).filter((g) => !busy.has(g));
      } catch (err) {
        log.error({ err }, "scheduler tick failed");
        return 0;
      }
      const sent = await Promise.all(games.map((g) => tickGame(g)));
      return sent.reduce((a, b) => a + b, 0);
    },

    async extend(gameId, state) {
      const keys = extendKeys(state);
      if (keys.length === 0) return null;
      const ms = (await timingOf(gameId)).extendMs;
      const rows = await db.query<{ key: string }>(
        "update deadlines set due_at = due_at + ($3::float8 / 1000) * interval '1 second', length_ms = length_ms + $3::bigint where game_id = $1 and key = any($2::text[]) returning key",
        [gameId, keys, ms],
      );
      if (rows.length === 0) return null;
      known.delete(gameId);
      return ms;
    },

    forget(gameId) {
      timings.delete(gameId);
      known.delete(gameId);
    },

    async timers(gameId) {
      const cached = known.get(gameId);
      if (cached) return cached;
      const rows = await db.query<{ key: string; due: number; paused: number | null; length_ms: string }>(
        `select key, (extract(epoch from due_at) * 1000)::float8 as due, (extract(epoch from paused_at) * 1000)::float8 as paused, length_ms
         from deadlines where game_id = $1 order by due_at, key`,
        [gameId],
      );
      return sortTimers(forClients(rows.map((r) => ({ key: r.key, dueAt: Math.round(Number(r.due)), lengthMs: Number(r.length_ms), pausedAt: r.paused === null ? null : Math.round(Number(r.paused)) }))));
    },

    start(intervalMs) {
      if (timer || !(intervalMs > 0)) return;
      timer = setInterval(() => void scheduler.tick(), intervalMs);
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
  return scheduler;
}
