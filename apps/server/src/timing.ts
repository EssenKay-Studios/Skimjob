// Elastic timing: what each session-length preset means in wall time. These
// are the server's numbers (the engine has no clock), all in one place.
// design §17; docs/m2-plan.md M2-4
import { ALIBI_WINDOW_MS, BANK_JOB } from "@skimjob/content";
import type { SessionLength } from "./settings";

export interface Timing {
  /** Planning time per round, from the moment the round starts: the session length ÷ the round cap. design §17.1 */
  readonly roundMs: number;
  /**
   * Once the whole crew has acted in a window (every move locked in, every
   * alibi posted, every vote cast), it ends this long after the last one, or at
   * its own deadline if that comes first. Every act is final (design §3.2,
   * §9.5, §10.1), so nothing restarts it. design §17.3 (owner, 18 Nov) [tunable].
   */
  readonly earlyEndMs: number;
  /** The alibi window after every round's result: the same in every preset (content's `ALIBI_WINDOW_MS`, owner 13 Nov). design §10 */
  readonly alibiMs: number;
  /**
   * The result window after a round's result and any meeting it called, when
   * an emergency can be called; skipped when the crew's pool is empty.
   * design §9.3 (owner, 6 Nov) [tunable].
   */
  readonly resultMs: number;
  /** A vote window (a regular meeting, a police briefing or an emergency). */
  readonly meetingMs: number;
  /** An emergency meeting's notice period, from the call to the window opening. */
  readonly emergencyNoticeMs: number;
  /**
   * The Bail choice window after a passed shakedown (design §9.6) [tunable]. Always runs
   * its full length, chosen or not: ending early would show that the target holds a Bail.
   */
  readonly shakedownWindowMs: number;
  /**
   * Auto-scheduled meetings (regular meetings and briefings) open as soon as
   * the round that called them has resolved, whatever slot was
   * locked. Group-scheduled ones open at the locked slot (an ISO time) or, if
   * nobody locked one, `meetingLeadMs` after that (the server picks the slot then).
   * design §9.4
   */
  readonly autoMeetings: boolean;
  readonly meetingLeadMs: number;
  /**
   * How much the host's "extend" adds to the current round's planning, the
   * alibi window, the result window or meeting, each time (M2-13, design §15). Provisional numbers.
   */
  readonly extendMs: number;
  /**
   * The bots plan in turn while planning (design §19.3): each one this long after the one before
   * (the first after planning starts), a seeded share of the way from the first to the second, so
   * their plan lines come in one by one.
   */
  readonly botPlanGapMs: readonly [number, number];
  /** A bot still not locked in locks in its plan this long before the round's deadline, so it never misses the round (design §17.3); a few scheduler ticks. */
  readonly botsLockInMarginMs: number;
}

const S = 1000;
const MIN = 60 * S;
const H = 60 * MIN;

/** design §17.1: the server divides the host's session length by the round cap (§6.2) to get the round deadline. */
const round = (session: number): number => session / BANK_JOB.roundCap;

/** The bots' planning times, the same in every preset (design §17.3, §19.3). */
const BOTS = { botPlanGapMs: [1 * S, 4 * S], botsLockInMarginMs: 5 * S } as const;

/** design §17.1 table and §17.3 early end. "15m" is for playtests and tests. */
export const TIMINGS: { readonly [K in SessionLength]: Timing } = {
  "15m": { roundMs: round(15 * MIN), earlyEndMs: 10 * S, alibiMs: ALIBI_WINDOW_MS, resultMs: 20 * S, meetingMs: 2 * MIN, emergencyNoticeMs: 20 * S, shakedownWindowMs: 15 * S, autoMeetings: true, meetingLeadMs: 0, extendMs: 20 * S, ...BOTS },
  "1h": { roundMs: round(1 * H), earlyEndMs: 10 * S, alibiMs: ALIBI_WINDOW_MS, resultMs: 1 * MIN, meetingMs: 3 * MIN, emergencyNoticeMs: 1 * MIN, shakedownWindowMs: 30 * S, autoMeetings: true, meetingLeadMs: 0, extendMs: 2 * MIN, ...BOTS },
  "3h": { roundMs: round(3 * H), earlyEndMs: 10 * S, alibiMs: ALIBI_WINDOW_MS, resultMs: 2 * MIN, meetingMs: 5 * MIN, emergencyNoticeMs: 5 * MIN, shakedownWindowMs: 1 * MIN, autoMeetings: true, meetingLeadMs: 0, extendMs: 5 * MIN, ...BOTS },
  "1d": { roundMs: round(24 * H), earlyEndMs: 10 * S, alibiMs: ALIBI_WINDOW_MS, resultMs: 30 * MIN, meetingMs: 10 * MIN, emergencyNoticeMs: 30 * MIN, shakedownWindowMs: 5 * MIN, autoMeetings: false, meetingLeadMs: 1 * H, extendMs: 30 * MIN, ...BOTS },
  "3d": { roundMs: round(72 * H), earlyEndMs: 10 * S, alibiMs: ALIBI_WINDOW_MS, resultMs: 1 * H, meetingMs: 20 * MIN, emergencyNoticeMs: 1 * H, shakedownWindowMs: 10 * MIN, autoMeetings: false, meetingLeadMs: 2 * H, extendMs: 1 * H, ...BOTS },
  "1w": { roundMs: round(168 * H), earlyEndMs: 10 * S, alibiMs: ALIBI_WINDOW_MS, resultMs: 2 * H, meetingMs: 20 * MIN, emergencyNoticeMs: 2 * H, shakedownWindowMs: 10 * MIN, autoMeetings: false, meetingLeadMs: 2 * H, extendMs: 2 * H, ...BOTS },
};

/** `t` with every wall time multiplied by `k` (TIME_SCALE, config.ts): fast dev and E2E games. */
export function scaleTiming(t: Timing, k: number): Timing {
  if (k === 1) return t;
  const ms = (x: number) => Math.max(1, Math.round(x * k));
  return {
    ...t,
    roundMs: ms(t.roundMs),
    earlyEndMs: ms(t.earlyEndMs),
    alibiMs: ms(t.alibiMs),
    resultMs: ms(t.resultMs),
    meetingMs: ms(t.meetingMs),
    emergencyNoticeMs: ms(t.emergencyNoticeMs),
    shakedownWindowMs: ms(t.shakedownWindowMs),
    meetingLeadMs: t.meetingLeadMs === 0 ? 0 : ms(t.meetingLeadMs),
    extendMs: ms(t.extendMs),
    botPlanGapMs: [ms(t.botPlanGapMs[0]), ms(t.botPlanGapMs[1])],
    botsLockInMarginMs: ms(t.botsLockInMarginMs),
  };
}

/** How often the scheduler looks for due deadlines (main.ts). */
export const TICK_MS = 1000;

/**
 * The tick for a TIME_SCALE (dev and E2E only; always 1 in production): it
 * shrinks with the deadlines, down to 100 ms, so a scaled-down result window
 * isn't swallowed by a whole-second tick.
 */
export const tickFor = (timeScale: number): number => Math.max(100, Math.round(TICK_MS * Math.min(1, timeScale)));
