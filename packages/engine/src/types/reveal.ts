// The end-of-game reveal, worked out from the log (design §8, §15.5). Only in a
// view once the game has ended (`PlayerView.reveal.summary`), and built from
// the same events as `reveal.log`, so it never holds anything that log doesn't.
import type { RoomId } from "@skimjob/content";
import type { PlayerId } from "./config";
import type { DuffelSplit, GameEvent, Outcome, RoundResolved } from "./events";

/** One player's line in the reveal, best first (the final ranking's order). */
export interface RevealSeat {
  readonly player: PlayerId;
  /** 1-based place in the final ranking (tie-broken; a full tie keeps seat order). design §3 */
  readonly place: number;
  readonly stash: number;
  /** Tied for the biggest stash (no tie-break, design §8.5). */
  readonly topGroup: boolean;
  readonly winner: boolean;
}

/** Why the game ended the way it did, and who that makes the winners. design §8 */
export interface RevealEnding {
  readonly result: Outcome["result"];
  /** Null on a success. */
  readonly reason: "bust" | "theft" | null;
  readonly topGroup: readonly PlayerId[];
  readonly winners: readonly PlayerId[];
  /**
   * `success`: the top group wins. `failedTopWins`: a Rooftop escapee won the
   * bust. `failedNobody`: nobody did (every heist sunk by theft, a bust with
   * nobody on the Rooftop), so the ranking is a loss.
   */
  readonly why: "success" | "failedTopWins" | "failedNobody";
}

/** One player's real move in a round: room, the coins grabbed into each bag, and the alibi they posted. design §3.2, §15.5 */
export interface RevealMove {
  readonly player: PlayerId;
  readonly room: RoomId;
  readonly duffel: number;
  readonly pocket: number;
  /** Missed the deadline and got the default move. design §5.1 */
  readonly missed: boolean;
  /** The room in their posted alibi for this round, or null if they posted none. design §10.1 */
  readonly alibi: RoomId | null;
}

/** A line of the timeline: a hidden or public event that matters (raids, event cards). */
export type RevealItem = { readonly kind: "event"; readonly event: GameEvent };

/**
 * Round `round` of the timeline (0: setup). `stashes` is each player's stash
 * once the round is done: the stash over time. design §13
 */
export interface RevealRound {
  readonly round: number;
  /** The event card flipped this round, if any. design §13 */
  readonly card: { readonly id: string; readonly room: RoomId | null } | null;
  /** Everyone's real move, in seat order. */
  readonly moves: readonly RevealMove[];
  /** The public round summary (taken and missing), if the round resolved. design §7.4 */
  readonly resolved: Pick<RoundResolved, "taken" | "missing"> | null;
  /** This round's cut and the share after it, if the duffel was split (not on a bust). design §7.2, §7.3 */
  readonly split: Pick<DuffelSplit, "cut" | "share"> | null;
  readonly items: readonly RevealItem[];
  readonly stashes: Readonly<Record<PlayerId, number>>;
}

export interface RevealSummary {
  readonly ending: RevealEnding;
  /** Every player, in final ranking order. */
  readonly seats: readonly RevealSeat[];
  readonly rounds: readonly RevealRound[];
}
