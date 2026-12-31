// Host setup for one game. design §16 (setup), §8.1.
//
// Only settings that change the *rules* live here. Anything about wall-clock
// time — the timer of each step, pause/extend — belongs to the server's scheduler, because the engine has no
// clock (CLAUDE.md "Engine rules"; design §4.1).
import type { JobId, RoomId, RulesetId } from "@skimjob/content";

/** Stable id for a seat. Unique within a game. */
export type PlayerId = string;

export interface PlayerSeat {
  readonly id: PlayerId;
  readonly name: string;
  /** Bots and humans play by the same rules; this is informational. design §17.3 */
  readonly isBot: boolean;
}

export interface GameConfig {
  /** Seeds the engine RNG. Never sent to players before the reveal. design §17.2 */
  readonly seed: string;
  /** Seat order is significant only for determinism, never for rules. 3–14 seats (core §2). */
  readonly players: readonly PlayerSeat[];
  readonly job: JobId;
  /** The content this game plays (Learn the game is one); absent means `DEFAULT_RULESET`. design §14, §19.2 seam 3 */
  readonly ruleset?: RulesetId;
  /**
   * Simulator / playtest tuning: replaces some of the job's numbers
   * for this game only. Absent or null plays the content as shipped. Numbers
   * only; it can't add or remove rooms. Checked by `validateConfig`
   * (configs are untrusted JSON). design §17.4 "config overrides"
   */
  readonly contentOverrides?: ContentOverrides | null;
}

/** Every field is optional; whatever is left out keeps the content value. design §17.4 */
export interface ContentOverrides {
  /** Coins per visitor of a coin room, 1 or more. core §2 */
  readonly rooms?: Readonly<Record<RoomId, { readonly coins?: number }>>;
  /** core §2, §6.1 */
  readonly bank?: { readonly coinsPerPlayer?: number; readonly lowCoinsPerPlayer?: number };
  /** Bells, raids, Wanted and cooling. `bulbs` is every bell's size, whatever the crew. core §5 */
  readonly alarm?: {
    readonly bulbs?: number;
    readonly closedRounds?: number;
    readonly bustStars?: number;
    readonly coolPerRound?: number;
    readonly coolPerRooftopBody?: number;
  };
  /** Hired hands per player, whatever the crew. core §8 */
  readonly handsPerPlayer?: number;
  /** What a first, second, … wrong vote in a row costs; the last one repeats. core §3.4 */
  readonly wrongVoteCosts?: readonly number[];
  /** From 0 to 1. core §6.2 */
  readonly honestyLine?: number;
}
