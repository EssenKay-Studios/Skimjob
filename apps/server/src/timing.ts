// Timing: the game's wall times. These are the server's numbers (the engine has
// no clock), all in one place. design §17
import { ALIBI_WINDOW_MS } from "@skimjob/content";

export interface Timing {
  /** Planning time per round, from the moment the round starts. design §17.1 */
  readonly roundMs: number;
  /**
   * Once the whole crew has acted in a window (every move locked in, every
   * alibi posted), it ends this long after the last one, or at
   * its own deadline if that comes first. Every act is final (design §3.2,
   * §10.1), so nothing restarts it. design §17.3 (owner, 18 Nov) [tunable].
   */
  readonly earlyEndMs: number;
  /** The alibi window after every round's result (content's `ALIBI_WINDOW_MS`, owner 13 Nov). design §10 */
  readonly alibiMs: number;
  /**
   * How much the host's "extend" adds to the current round's planning or the
   * alibi window, each time (M2-13, design §15). Provisional number.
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

/** One live pace (owner, 30 Dec): a game is one sitting, so every game has these timings. design §17 */
export const TIMING: Timing = {
  roundMs: 5 * MIN,
  earlyEndMs: 10 * S,
  alibiMs: ALIBI_WINDOW_MS,
  extendMs: 2 * MIN,
  botPlanGapMs: [1 * S, 4 * S],
  botsLockInMarginMs: 5 * S,
};

/** `t` with every wall time multiplied by `k` (TIME_SCALE, config.ts): fast dev and E2E games. */
export function scaleTiming(t: Timing, k: number): Timing {
  if (k === 1) return t;
  const ms = (x: number) => Math.max(1, Math.round(x * k));
  return {
    roundMs: ms(t.roundMs),
    earlyEndMs: ms(t.earlyEndMs),
    alibiMs: ms(t.alibiMs),
    extendMs: ms(t.extendMs),
    botPlanGapMs: [ms(t.botPlanGapMs[0]), ms(t.botPlanGapMs[1])],
    botsLockInMarginMs: ms(t.botsLockInMarginMs),
  };
}

/** How often the scheduler looks for due deadlines (main.ts). */
export const TICK_MS = 1000;

/**
 * The tick for a TIME_SCALE (dev and E2E only; always 1 in production): it
 * shrinks with the deadlines, down to 100 ms, so a scaled-down alibi window
 * isn't swallowed by a whole-second tick.
 */
export const tickFor = (timeScale: number): number => Math.max(100, Math.round(TICK_MS * Math.min(1, timeScale)));
