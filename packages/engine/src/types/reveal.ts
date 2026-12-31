// The end-of-game reveal, worked out from the log (core §4, §6.2). Only in a
// view once the game has ended (`PlayerView.reveal.summary`), and built from
// the same events as `reveal.log`, so it never holds anything that log doesn't.
import type { RoomId } from "@skimjob/content";
import type { PlayerId } from "./config";
import type { Move } from "./commands";
import type { RankEntry, RevealedVote, RoomRaided, RoundSettled } from "./events";

/** One player's line in the reveal, best first (the final ranking's order). core §6.2 */
export interface RevealSeat extends RankEntry {
  /** 1-based; players with equal totals share a place. */
  readonly place: number;
  readonly winner: boolean;
}

/** One player's real round. core §6.2 */
export interface RevealMove {
  readonly player: PlayerId;
  readonly room: RoomId;
  /** Coins handed in and pocketed; both 0 if the room was raided. */
  readonly duffel: number;
  readonly pocket: number;
  /** Coins lost to a raid. */
  readonly lost: number;
  /** Pocketed coins a vote took. */
  readonly caught: number;
  /** Missed the move timer. */
  readonly missed: boolean;
  /** The room they claimed. */
  readonly alibi: RoomId;
  /** Where their hired hands stood. core §8 */
  readonly hands: Move["hands"];
}

export interface RevealRound {
  readonly round: number;
  /** Everyone's real round, in seat order. */
  readonly moves: readonly RevealMove[];
  readonly raids: readonly RoomRaided[];
  readonly votes: readonly RevealedVote[];
  /** Null on a bust, which settles nothing. */
  readonly settled: RoundSettled | null;
  /** Each player's total, kept coins included, once the round is done. */
  readonly totals: Readonly<Record<PlayerId, number>>;
}

export interface RevealSummary {
  /** Every player, in final ranking order. */
  readonly seats: readonly RevealSeat[];
  readonly rounds: readonly RevealRound[];
}
