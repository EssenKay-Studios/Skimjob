// Full, authoritative game state. Server-side only: it contains every secret.
// Clients and bots only ever receive a PlayerView. design §17.2
//
// State is a fold over `log`; every field other than `config` and `log` must be
// derivable by replaying the log from the start. `rng` is set from the seed by
// `rngSeeded` and then by each reveal-only `rngAdvanced` (docs/decisions.md).
import type { RoomId } from "@skimjob/content";
import type { GameConfig, PlayerId } from "./config";
import type { Move } from "./commands";
import type { GameEvent, Honesty, Outcome } from "./events";

/**
 * Seeded RNG state: the four unsigned 32-bit words of sfc32 (see `rng.ts`).
 * Plain numbers so state can be stored, replayed and compared. Empty until
 * `rngSeeded` is applied.
 */
export interface RngState {
  readonly words: readonly number[];
}

/**
 * Resting phases of the state machine: setup, then each round's move, alibi and
 * vote steps, then ended. The reveal, the raids and the settle happen inside the
 * command that ends a step and leave only events behind. core §3
 */
export type Phase =
  | { readonly kind: "setup" }
  /** Players are choosing their moves for `round`. core §3.1 */
  | { readonly kind: "move"; readonly round: number }
  /** Players are saying where they were; nothing is revealed yet. core §3.2 */
  | { readonly kind: "alibi"; readonly round: number }
  /** The round is revealed; players who were not raided may vote. core §3.4 */
  | { readonly kind: "vote"; readonly round: number }
  /** Game over; everything is revealed. core §4 */
  | { readonly kind: "ended"; readonly outcome: Outcome }
  /** The host ended the game early: no outcome, no reveal. */
  | { readonly kind: "aborted" };

export interface PlayerState {
  readonly id: PlayerId;
  readonly name: string;
  readonly isBot: boolean;
  /** Public: shares plus vote payments; may be negative. core §3.4, §4 */
  readonly total: number;
  /** Private: pocketed coins that were not caught. core §3.5 */
  readonly kept: number;
  /** Public: wrong votes in a row, which set the next one's cost. core §3.4 */
  readonly missStreak: number;
  /** Private: hired hands they can place this round. core §8 */
  readonly hands: number;
  /** Private: hired hands arrested this round, who sit out the next one. core §8 */
  readonly arrested: number;
  /** For the host's "replace with a bot" prompt after 2 missed rounds. design §15 */
  readonly consecutiveMissedMoves: number;
}

export interface GameState {
  readonly config: GameConfig;
  readonly rng: RngState;
  readonly phase: Phase;
  /** The latest round started; 0 before round 1. */
  readonly round: number;
  /** Rooms in play for this crew size. core §2 */
  readonly rooms: readonly RoomId[];
  /** Coins left in the bank (public). A round's coins leave it when the round settles, or in its raid. core §7 */
  readonly bank: number;
  /** Seat order, matching config.players. */
  readonly playerOrder: readonly PlayerId[];
  readonly players: Readonly<Record<PlayerId, PlayerState>>;
  /** Coins that did not divide equally, carried into the next split (public). core §3.5 */
  readonly kitty: number;
  /** Coins lost to raids, which left the game (public). core §5.2, §7 */
  readonly lost: number;
  /** The honesty meter's counts (public). core §6.2 */
  readonly honesty: Honesty;
  /** Lit bulbs on every bell (public); the Rooftop has none, and a closed room's is 0. core §5.1 */
  readonly bells: Readonly<Record<RoomId, number>>;
  /** Closed rooms (public): each through this round. core §5.2 */
  readonly closed: Readonly<Record<RoomId, number>>;
  /** Wanted stars (public); never goes down. core §5.2 */
  readonly wanted: number;
  /** This round's moves, alibis and votes so far; each is cleared when the next round starts. */
  readonly moves: Readonly<Record<PlayerId, Move>>;
  readonly alibis: Readonly<Record<PlayerId, RoomId>>;
  /** `null` is a skip. */
  readonly votes: Readonly<Record<PlayerId, PlayerId | null>>;
  /** Players raided this round (public), in seat order: they can't vote or be voted for. core §3.4 */
  readonly raided: readonly PlayerId[];
  readonly log: readonly GameEvent[];
}
