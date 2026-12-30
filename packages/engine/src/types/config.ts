// Host setup for one game. design §16 (setup), §8.1.
//
// Only settings that change the *rules* live here. Anything about wall-clock
// time — round deadlines, the alibi window,
// pause/extend — belongs to the server's scheduler, because the engine has no
// clock (CLAUDE.md "Engine rules"; design §4.1).
import type { EventId, JobId, RoomId, RulesetId } from "@skimjob/content";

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
  /** Seat order is significant only for determinism, never for rules. 3–12 seats. */
  readonly players: readonly PlayerSeat[];
  readonly job: JobId;
  /** The content this game plays (Learn the game is one); absent means `DEFAULT_RULESET`. design §14, §19.2 seam 3 */
  readonly ruleset?: RulesetId;
  readonly eventsEnabled: boolean;
  /**
   * Simulator / playtest tuning: replaces some of the job's numbers
   * for this game only. Absent or null plays the content as shipped. Numbers
   * only; it can't add or remove rooms. Checked by `validateConfig`
   * (configs are untrusted JSON). design §17.4 "config overrides"
   */
  readonly contentOverrides?: ContentOverrides | null;
}

/** New numbers for one coin room: `coins` (1 or more) and `quietCoins`. design §3.1, §5.2 */
export interface RoomOverride {
  readonly coins?: number;
  readonly quietCoins?: number;
}

/** Every field is optional; whatever is left out keeps the content value. design §17.4 */
export interface ContentOverrides {
  readonly rooms?: Readonly<Record<RoomId, RoomOverride>>;
  /** design §6.1 */
  readonly bank?: { readonly coinsPerPlayer?: number };
  /** Bells, tape and Wanted. design §5 */
  readonly alarm?: { readonly bulbs?: number; readonly tapedRounds?: number; readonly bustStars?: number };
  /** design §6.2 */
  readonly roundCap?: number;
  /** Event card numbers (balance pass 2). design §13 */
  readonly events?: Readonly<Record<EventId, EventOverride>>;
}

/**
 * New numbers for one event card. A card may only set its own effect's
 * numbers: `extraCoins` (Shift change). design §13
 */
export interface EventOverride {
  readonly extraCoins?: number;
}
