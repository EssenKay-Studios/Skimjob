// Game events. The game *is* the event log; state is a fold over it. design §17.2
//
// Each event type fixes its own visibility in the type system, so an event that
// must stay secret (a real split) cannot be constructed as public.
// When you add an event type: add it to GameEvent, add a sample to
// `samples.ts`, and make sure viewFor() tests cover it (CLAUDE.md).
import type { EventId, JobId, RoomId, RulesetId } from "@skimjob/content";
import type { ContentOverrides, PlayerId, PlayerSeat } from "./config";
import type { Move } from "./commands";
import type { PrivateVisibility, PublicVisibility, RevealVisibility } from "./visibility";

// ---------------------------------------------------------------- setup (§8.1, §6.2)

/** Public game setup. Deliberately excludes the seed. */
export interface GameCreated {
  readonly type: "gameCreated";
  readonly visibility: PublicVisibility;
  readonly players: readonly PlayerSeat[];
  readonly job: JobId;
  /** The game's ruleset (public: the content everyone plays). design §19.2 seam 3 */
  readonly ruleset: RulesetId;
  readonly eventsEnabled: boolean;
  /** `CONTENT_VERSION` the game was set up with, so an old log can be replayed against the right numbers. design §17.4 */
  readonly contentVersion: string;
  /** The config's content overrides (public: they are the rules everyone plays by), or null. design §17.4 */
  readonly contentOverrides: ContentOverrides | null;
}

/** The RNG seed, kept out of every player's view until the reveal. */
export interface RngSeeded {
  readonly type: "rngSeeded";
  readonly visibility: RevealVisibility;
  readonly seed: string;
}

/** Rooms in play for this player count. design §3.1 */
export interface RoomsSet {
  readonly type: "roomsSet";
  readonly visibility: PublicVisibility;
  readonly rooms: readonly RoomId[];
}

/** The bank's starting pile of coins: coins per player × crew size. Public. design §6.1 */
export interface BankFilled {
  readonly type: "bankFilled";
  readonly visibility: PublicVisibility;
  readonly coins: number;
}

/**
 * The RNG state after the draws made while handling one command. Appended after
 * the events those draws produced, whenever a command consumed randomness, so
 * replaying the log restores `GameState.rng` without re-drawing. Reveal-only:
 * the state would let a player predict future draws. docs/decisions.md
 */
export interface RngAdvanced {
  readonly type: "rngAdvanced";
  readonly visibility: RevealVisibility;
  readonly words: readonly number[];
}

// ---------------------------------------------------------------- rounds (§5)

export interface RoundStarted {
  readonly type: "roundStarted";
  readonly visibility: PublicVisibility;
  readonly round: number;
}

/** A player's (re)submitted move. Only they see it. design §5.1 */
export interface MoveSubmitted {
  readonly type: "moveSubmitted";
  readonly visibility: PrivateVisibility;
  readonly player: PlayerId;
  readonly round: number;
  readonly move: Move;
}

/**
 * Public: a player has locked in a move this round (their first `submitMove`
 * of the round; a later change emits nothing new). Never the room or split.
 * Owner decision (2 Nov): lock-ins are public. design §5.1
 */
export interface MoveLocked {
  readonly type: "moveLocked";
  readonly visibility: PublicVisibility;
  readonly player: PlayerId;
  readonly round: number;
}

/**
 * Missed the deadline: lie low on the Rooftop, grabbing nothing (owner, 19 Nov). design §3.3
 */
export interface DefaultMoveAssigned {
  readonly type: "defaultMoveAssigned";
  readonly visibility: PrivateVisibility;
  readonly player: PlayerId;
  readonly round: number;
  readonly move: Move;
}

/**
 * The coins a player really grabbed this round and which bag each went into
 * (after any short-bank cut, design §3.2). In a raided room the police seize
 * the whole grab before the split: `seized` holds it and both bags are 0
 * (§5.3). Private to them; the full set becomes the per-round breakdown in
 * the reveal. design §3.2, §5.3, §18
 */
export interface CoinsGrabbed {
  readonly type: "coinsGrabbed";
  readonly visibility: PrivateVisibility;
  readonly player: PlayerId;
  readonly round: number;
  readonly room: RoomId;
  readonly duffel: number;
  readonly pocket: number;
  readonly seized: number;
}

/** Who else was in your room. design §5.2 step 5 */
export interface RoomSighting {
  readonly type: "roomSighting";
  readonly visibility: PrivateVisibility;
  readonly player: PlayerId;
  readonly round: number;
  readonly room: RoomId;
  readonly others: readonly PlayerId[];
}

/** Security's cameras: everyone seen in the watched room. design §3.4 */
export interface RoomWatched {
  readonly type: "roomWatched";
  readonly visibility: PrivateVisibility;
  readonly player: PlayerId;
  readonly round: number;
  readonly room: RoomId;
  readonly seen: readonly PlayerId[];
  /** The coins taken from the watched room this round, every visitor's grab together (seized ones too), like an Audit of one room (owner, 19 Nov). design §3.1 */
  readonly taken: number;
}

/** Honesty's two counts over the whole game: coins that reached the duffel and coins taken from the bank (seized ones left out). design §7.5 */
export interface Honesty {
  readonly reached: number;
  readonly taken: number;
}

/**
 * design §4.2 step 7, §7.4, §7.5: the public round summary on the ledger.
 * Public through the fact catalogue (§19 seam 1); it never says who pocketed.
 */
export interface RoundResolved {
  readonly type: "roundResolved";
  readonly visibility: PublicVisibility;
  readonly round: number;
  /** Coins left in the bank after this round's grabs. design §6.1 */
  readonly bank: number;
  /** Coins taken from the bank this round, seized ones left out. design §7.4 */
  readonly taken: number;
  /** "N coins went missing": `taken` less the coins handed in this round. design §7.4 */
  readonly missing: number;
  /** Honesty so far, after this round's split. design §7.5 */
  readonly honesty: Honesty;
}

/**
 * design §4.2 step 5, §7.1–§7.3: the duffel (this round's hand-ins, the coins
 * set aside since the last split and the kitty) split equally among all
 * players: each gets `cut` (this round's cut), the change that doesn't divide
 * evenly is the new `kitty`, and `share` is the share after it. No split on a
 * bust (§5.5). Public through the fact catalogue (§19 seam 1).
 */
export interface DuffelSplit {
  readonly type: "duffelSplit";
  readonly visibility: PublicVisibility;
  readonly round: number;
  readonly handedIn: number;
  /** The kitty carried into this split. */
  readonly kittyIn: number;
  readonly cut: number;
  readonly kitty: number;
  readonly share: number;
}

/**
 * design §5.2 (§4.2 step 2): the round's rings have lit their bulbs. `bells`
 * is every open room's lit bulbs now (at most the bell's size; a taped-off
 * room's bell is off, so it isn't listed). Public through the fact catalogue (§19 seam 1).
 */
export interface BellsRung {
  readonly type: "bellsRung";
  readonly visibility: PublicVisibility;
  readonly round: number;
  readonly bells: Readonly<Record<RoomId, number>>;
}

/**
 * design §5.3 (§4.2 step 3): `room` was rung past its last bulb. Its visitors' grabs
 * (`seized` coins in all) left the game, it is taped off through round
 * `closedThrough` with its bell off, and Wanted is now `wanted`. Public; it
 * never says who was inside.
 */
export interface RoomRaided {
  readonly type: "roomRaided";
  readonly visibility: PublicVisibility;
  readonly round: number;
  readonly room: RoomId;
  readonly seized: number;
  readonly closedThrough: number;
  readonly wanted: number;
}

/**
 * design §5.6 (§4.2 step 6): every room turned off a bulb, then each Rooftop
 * player cooled the hottest. `bells` is every open room's lit bulbs after it. Public.
 */
export interface BellsCooled {
  readonly type: "bellsCooled";
  readonly visibility: PublicVisibility;
  readonly round: number;
  readonly bells: Readonly<Record<RoomId, number>>;
}

// ---------------------------------------------------------------- events deck (§13)

/**
 * The round's event card, flipped for everyone at the start of the round
 * (from round 2, a 4-in-10 chance, when events are on). `room` is the room Lockdown closes, else null. design §13
 */
export interface EventFlipped {
  readonly type: "eventFlipped";
  readonly visibility: PublicVisibility;
  readonly round: number;
  readonly card: EventId;
  readonly room: RoomId | null;
}

/** Audit: the coins that reached the duffel from each room in play this round, 0 where none. design §13 */
export interface AuditReport {
  readonly type: "auditReport";
  readonly visibility: PublicVisibility;
  readonly round: number;
  readonly duffel: Readonly<Record<RoomId, number>>;
}

// ---------------------------------------------------------------- said (§10, §19.2 seam 5)

/** What a player said: talk that changes no rule, possibly false. */
export type Statement =
  /** "I was in the `room` in round `round`", posted in its alibi window (design §10). */
  { readonly kind: "alibi"; readonly player: PlayerId; readonly round: number; readonly room: RoomId };

/** design §19.2 seam 5: every player statement is one public "said" event. design §18 */
export interface Said {
  readonly type: "said";
  readonly visibility: PublicVisibility;
  readonly statement: Statement;
}


/**
 * design §10: `round`'s alibi window closed. Everyone who played the round and posted no alibi is
 * shown in the room they were really in, as a fact (seat order). Public.
 */
export interface AlibiWindowClosed {
  readonly type: "alibiWindowClosed";
  readonly visibility: PublicVisibility;
  readonly round: number;
  readonly noAlibi: readonly { readonly player: PlayerId; readonly room: RoomId }[];
}

// ---------------------------------------------------------------- end of game (§3, §13)

/**
 * One player's line in the final ranking, which the reveal shows (design §8.6, §15.5).
 * Ranked by stash; equal stashes keep seat order, with no tie-break (§8.5).
 */
export interface RankEntry {
  readonly player: PlayerId;
  /** Final stash. design §7.6, §8 */
  readonly stash: number;
}

/**
 * design §8: the top group is everyone tied for the biggest stash (§8.5). A
 * success (bank or round cap, honesty at or above the line, §8.1) is won by the
 * top group, the whole crew when every stash is equal (§8.2); a heist sunk by
 * theft (§8.4) by nobody. The full ranking is always kept,
 * shown as a loss unless someone won (§8.6).
 */
export type Outcome =
  | {
      readonly result: "success";
      readonly ranking: readonly RankEntry[];
      readonly winners: readonly PlayerId[];
      /** The kitty and any unsplit duffel, paid for the getaway car: they leave the game. design §6.3 */
      readonly getaway: number;
    }
  | {
      readonly result: "failed";
      readonly reason: "theft";
      readonly ranking: readonly RankEntry[];
      readonly winners: readonly PlayerId[];
      /** As on a success. design §6.3 */
      readonly getaway: number;
    }
  /**
   * design §5.5: Wanted reached the bust line. Only `escapees` (on the Rooftop
   * that round) get away; `winners` are the escapees tied for the biggest stash
   * among them, and nobody if nobody escaped.
   */
  | {
      readonly result: "failed";
      readonly reason: "bust";
      readonly escapees: readonly PlayerId[];
      readonly ranking: readonly RankEntry[];
      readonly winners: readonly PlayerId[];
    };

/** design §6.2, §16: the host ended the game early. Nobody wins, nothing is scored and there is no reveal. */
export interface GameAborted {
  readonly type: "gameAborted";
  readonly visibility: PublicVisibility;
}

export interface GameEnded {
  readonly type: "gameEnded";
  readonly visibility: PublicVisibility;
  readonly outcome: Outcome;
}

// ---------------------------------------------------------------- union

export type GameEvent =
  | GameCreated
  | GameAborted
  | RngSeeded
  | RoomsSet
  | BankFilled
  | RngAdvanced
  | RoundStarted
  | MoveLocked
  | MoveSubmitted
  | DefaultMoveAssigned
  | CoinsGrabbed
  | RoomSighting
  | RoomWatched
  | RoundResolved
  | DuffelSplit
  | BellsRung
  | RoomRaided
  | BellsCooled
  | EventFlipped
  | AuditReport
  | Said
  | AlibiWindowClosed
  | GameEnded;

export type GameEventType = GameEvent["type"];
export type EventOfType<T extends GameEventType> = Extract<GameEvent, { type: T }>;
