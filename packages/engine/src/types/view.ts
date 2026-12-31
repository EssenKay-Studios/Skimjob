// What one player is allowed to know: the output of viewFor(state, playerId).
// Clients and bots receive only this. design §13, §17.2, §17.3
import type { RoomId } from "@skimjob/content";
import type { PlayerId, PlayerSeat } from "./config";
import type { Move } from "./commands";
import type { GameEvent, Honesty, Outcome } from "./events";
import type { RevealSummary } from "./reveal";
import type { Phase } from "./state";
import type { PrivateVisibility, PublicVisibility, Visibility } from "./visibility";

/**
 * `E` with its visibility narrowed to `V`, or never if `E` can't have it. Lets
 * the ledger hold only public events and the case file only owned ones, by type.
 */
export type WithVisibility<E extends GameEvent, V extends Visibility> = E extends GameEvent
  ? [Extract<E["visibility"], V>] extends [never]
    ? never
    : E & { readonly visibility: Extract<E["visibility"], V> }
  : never;

/** Events that can appear in the public ledger. design §13 */
export type PublicEvent = WithVisibility<GameEvent, PublicVisibility>;
/** Events that can appear in a case file: private to you. design §13 */
export type CaseFileEvent = WithVisibility<GameEvent, PrivateVisibility>;

/**
 * Phase as a player sees it. Identical to Phase today; kept as its own name so
 * a hidden detail added to Phase later doesn't leak by default.
 */
export type PhaseView = Phase;

/** What everyone sees of a player. core §4 */
export interface PublicPlayer {
  /** Shares plus vote payments; may be negative. */
  readonly total: number;
  /** Wrong votes in a row: the next one costs `wrongVoteCosts[missStreak]` (the last cost repeats). core §3.4 */
  readonly missStreak: number;
}

/** You: the public part, and what only you know. core §4 */
export interface SelfView extends PublicPlayer {
  readonly id: PlayerId;
  /** Your hidden pocketed coins that were not caught. */
  readonly kept: number;
  /** Hired hands you can place this round: arrested ones sit out. core §8 */
  readonly hands: number;
  /** Your move this round (the default one if you missed the timer), until the next round starts. */
  readonly move: Move | null;
  /** The room you claimed this round, if you posted an alibi. */
  readonly alibi: RoomId | null;
  /** Your vote this round, if you cast one; its `target` is null for a skip. */
  readonly vote: { readonly target: PlayerId | null } | null;
}

/**
 * An event with its position in what this player can see, for evidence cards
 * that point at one case-file entry. design §15.2
 *
 * `seq` is *not* the index in the full log: gaps there would let a player count
 * hidden events (e.g. who sat in Security). It is
 * the index among the events this player can see during the game (public, plus
 * private to them), so ledger and case file share one numbering and
 * new events always get higher numbers. The reveal log numbers its own,
 * larger stream the same way. docs/decisions.md
 */
export interface LoggedEvent<E extends GameEvent = GameEvent> {
  readonly seq: number;
  readonly event: E;
}

/** What you see of another player: never their room, pocket, kept coins or hired hands. core §4 */
export type OtherPlayerView = PlayerSeat & PublicPlayer;

export interface PlayerView {
  readonly me: SelfView;
  /** Every *other* player, in seat order. You are in `me`. */
  readonly players: readonly OtherPlayerView[];
  readonly phase: PhaseView;
  /** The latest round started; 0 during setup. Kept because not every phase carries it. */
  readonly round: number;
  readonly rooms: readonly RoomId[];
  /** Coins left in the bank; a round's coins leave it when the round settles. core §4 */
  readonly bank: number;
  /** Coins carried into the next split. core §3.5 */
  readonly kitty: number;
  /** The honesty meter, as of the last settled round. core §6.2 */
  readonly honesty: Honesty;
  /** Bulbs on every bell: one more body and the room is raided. core §5.1 */
  readonly bulbs: number;
  /** Lit bulbs on every bell; the Rooftop has none. core §5.1 */
  readonly bells: Readonly<Record<RoomId, number>>;
  /** Closed rooms, each through this round. core §5.2 */
  readonly closed: Readonly<Record<RoomId, number>>;
  /** Wanted stars. core §5.2 */
  readonly wanted: number;
  /** Hired hands every player started with. core §8 */
  readonly handsPerPlayer: number;
  /** Players raided this round, in seat order: they can't vote or be voted for. core §3.4 */
  readonly raided: readonly PlayerId[];
  /** Who has acted in the open step (move, alibi or vote), in seat order, you included; never what they chose. core §4 */
  readonly lockedIn: readonly PlayerId[];
  /** Public events, oldest first. */
  readonly ledger: readonly LoggedEvent<PublicEvent>[];
  /** Events private to this player, oldest first. */
  readonly caseFile: readonly LoggedEvent<CaseFileEvent>[];
  /**
   * Null until the game ends; then every event (every real room, pocket and
   * hired hand). `seq` numbers this stream (see `LoggedEvent`). `summary` is
   * worked out from this same log (engine `revealSummary`). core §4
   */
  readonly reveal: { readonly outcome: Outcome; readonly log: readonly LoggedEvent[]; readonly summary: RevealSummary } | null;
}
