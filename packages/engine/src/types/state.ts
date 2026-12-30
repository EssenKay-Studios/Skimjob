// Full, authoritative game state. Server-side only: it contains every secret.
// Clients and bots only ever receive a PlayerView. design §17.2
//
// State is a fold over `log`; every field other than `config` and `log` must be
// derivable by replaying the log from the start. `rng` is set from the seed by
// `rngSeeded` and then by each reveal-only `rngAdvanced` (docs/decisions.md).
import type { EventId, RoomId } from "@skimjob/content";
import type { GameConfig, PlayerId } from "./config";
import type { Move } from "./commands";
import type { GameEvent, Outcome } from "./events";

/**
 * Seeded RNG state: the four unsigned 32-bit words of sfc32 (see `rng.ts`).
 * Plain numbers so state can be stored, replayed and compared. Empty until
 * `rngSeeded` is applied.
 */
export interface RngState {
  readonly words: readonly number[];
}

/**
 * Resting phases of the state machine: Setup → Planning → Resolving (with the
 * end check, design §4.2) → the alibi window (§10) → Planning … → Reveal. design §4.1
 * Resolving and the end check happen inside a single `advance()` and leave
 * only events behind, so they are not resting phases here.
 */
export type Phase =
  | { readonly kind: "setup" }
  /** Players are submitting moves for `round` (1 up to the round cap, design §6.2). */
  | { readonly kind: "planning"; readonly round: number }
  /**
   * The alibi window after `round` resolved: each player may post one alibi for it until it
   * closes (`advance { kind: "alibi", round }`); then the next round. design §4.1, §10
   */
  | { readonly kind: "alibi"; readonly round: number }
  /** Game over; everything is revealed. design §13 */
  | { readonly kind: "ended"; readonly outcome: Outcome }
  /** The host ended the game early: no outcome, no reveal. design §6.2 */
  | { readonly kind: "aborted" };

export interface PlayerState {
  readonly id: PlayerId;
  readonly name: string;
  readonly isBot: boolean;
  /** Private: share received + coins pocketed. design §7.6 */
  readonly stash: number;
  /** For the host's "replace with a bot" prompt after 2 missed rounds. design §15 */
  readonly consecutiveMissedMoves: number;
}

/** The event card flipped for `round`; cleared when the round resolves. design §13 */
export interface ActiveCard {
  readonly round: number;
  readonly id: EventId;
  /** The room Lockdown closes; null for other cards. Public. */
  readonly room: RoomId | null;
}

export interface GameState {
  readonly config: GameConfig;
  readonly rng: RngState;
  readonly phase: Phase;
  /** The latest round started (1 up to the round cap); 0 before round 1. Set by `roundStarted`. */
  readonly round: number;
  /** Rooms in play for this player count. design §3.1 */
  readonly rooms: readonly RoomId[];
  /** Coins left in the bank (public). design §6.1 */
  readonly bank: number;
  /** The bank's starting pile (public). design §6.1 */
  readonly bankStart: number;
  /** Seat order, matching config.players. */
  readonly playerOrder: readonly PlayerId[];
  readonly players: Readonly<Record<PlayerId, PlayerState>>;
  /** The share: each player's equal cut of every split so far (public). design §7.3 */
  readonly share: number;
  /** Leftover change from the last split, carried into the next (public). design §7.2 */
  readonly kitty: number;
  /** Coins that reached the duffel this game, each counted once (public): honesty's numerator. design §7.5 */
  readonly reached: number;
  /**
   * Lit bulbs on each open room's bell (public). A taped-off room's bell is
   * off, so it has no entry; it comes back at 0 when the tape comes off. design §5.1, §5.3
   */
  readonly bells: Readonly<Record<RoomId, number>>;
  /** Taped-off rooms (public): each stays closed through this round. design §5.3 */
  readonly taped: Readonly<Record<RoomId, number>>;
  /** Wanted stars (public); never goes down. design §5.4 */
  readonly wanted: number;
  /** Coins the police have seized this game (public): they left the game. design §5.3, §7.7 */
  readonly seized: number;
  /** This round's event card, if one was flipped (cleared when the round resolves). design §13 */
  readonly card: ActiveCard | null;
  /** Moves submitted so far for the current round (cleared when it resolves). */
  readonly moves: Readonly<Record<PlayerId, Move>>;
  /** The latest round resolved; 0 before any. Alibis are posted for it in its alibi window. design §10 */
  readonly resolvedRound: number;
  readonly log: readonly GameEvent[];
}
