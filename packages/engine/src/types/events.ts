// Game events. The game *is* the event log; state is a fold over it. design §17.2
//
// Each event type fixes its own visibility in the type system, so an event that
// must stay secret (a real split) cannot be constructed as public.
// When you add an event type: add it to GameEvent, add a sample to
// `samples.ts`, and make sure viewFor() tests cover it (CLAUDE.md).
import type { JobId, RoomId, RulesetId } from "@skimjob/content";
import type { ContentOverrides, PlayerId, PlayerSeat } from "./config";
import type { Move } from "./commands";
import type { PrivateVisibility, PublicVisibility, RevealVisibility } from "./visibility";

// ---------------------------------------------------------------- setup (core §2)

/** Public game setup. Deliberately excludes the seed. */
export interface GameCreated {
  readonly type: "gameCreated";
  readonly visibility: PublicVisibility;
  readonly players: readonly PlayerSeat[];
  readonly job: JobId;
  /** The game's ruleset (public: the content everyone plays). design §19.2 seam 3 */
  readonly ruleset: RulesetId;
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

/** Rooms in play for this crew size. core §2 */
export interface RoomsSet {
  readonly type: "roomsSet";
  readonly visibility: PublicVisibility;
  readonly rooms: readonly RoomId[];
}

/** The bank's starting pile of coins: coins per player × crew size. Public. core §2 */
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

// ---------------------------------------------------------------- a round's steps (core §3)

/** A new round: its move step is open. core §3.1 */
export interface RoundStarted {
  readonly type: "roundStarted";
  readonly visibility: PublicVisibility;
  readonly round: number;
}

/** Public: a player has locked in their move. Never what they chose. core §4 */
export interface MoveLocked {
  readonly type: "moveLocked";
  readonly visibility: PublicVisibility;
  readonly player: PlayerId;
  readonly round: number;
}

/** A player's move. Only they see it. core §3.1 */
export interface MoveSubmitted {
  readonly type: "moveSubmitted";
  readonly visibility: PrivateVisibility;
  readonly player: PlayerId;
  readonly round: number;
  readonly move: Move;
}

/** Missed the timer: on the Rooftop, hired hands too. core §3.1 */
export interface DefaultMoveAssigned {
  readonly type: "defaultMoveAssigned";
  readonly visibility: PrivateVisibility;
  readonly player: PlayerId;
  readonly round: number;
  readonly move: Move;
}

/** Every move is in: the alibi step is open. Nothing about the round is told. core §3.2 */
export interface MovesClosed {
  readonly type: "movesClosed";
  readonly visibility: PublicVisibility;
  readonly round: number;
}

/** Public: a player has locked in their alibi. Never what they said: that comes with the reveal. core §3.2, §4 */
export interface AlibiLocked {
  readonly type: "alibiLocked";
  readonly visibility: PublicVisibility;
  readonly player: PlayerId;
  readonly round: number;
}

/** A player's alibi, private until the reveal. core §3.2 */
export interface AlibiPosted {
  readonly type: "alibiPosted";
  readonly visibility: PrivateVisibility;
  readonly player: PlayerId;
  readonly round: number;
  readonly room: RoomId;
}

/** Public: a player has voted or skipped. Never which. core §3.4, §4 */
export interface VoteLocked {
  readonly type: "voteLocked";
  readonly visibility: PublicVisibility;
  readonly player: PlayerId;
  readonly round: number;
}

/** A player's vote (`null`: a skip), private until the step ends. core §3.4 */
export interface VoteCast {
  readonly type: "voteCast";
  readonly visibility: PrivateVisibility;
  readonly player: PlayerId;
  readonly round: number;
  readonly target: PlayerId | null;
}

// ---------------------------------------------------------------- the reveal and raids (core §3.3, §5)

/** The round's reveal; the vote step is open. core §3.3 */
export interface RoundRevealed {
  readonly type: "roundRevealed";
  readonly visibility: PublicVisibility;
  readonly round: number;
  /** The coins each player put in the duffel (before any raid). */
  readonly handIns: Readonly<Record<PlayerId, number>>;
  /** The bodies in each room in play: players and hired hands together. core §8 */
  readonly headCounts: Readonly<Record<RoomId, number>>;
  /** The room each player says they were in: true, false, or the real one if they missed the timer (not marked). */
  readonly alibis: Readonly<Record<PlayerId, RoomId>>;
  /** Lit bulbs on every bell with this round's bodies, at most the bell's size. core §5.1 */
  readonly bells: Readonly<Record<RoomId, number>>;
}

/**
 * What a player really took this round, private to them: `lost` holds all of it
 * if their room was raided, and then both bags are 0. core §3.3, §5.2
 */
export interface CoinsTaken {
  readonly type: "coinsTaken";
  readonly visibility: PrivateVisibility;
  readonly player: PlayerId;
  readonly round: number;
  readonly room: RoomId;
  readonly duffel: number;
  readonly pocket: number;
  readonly lost: number;
}

/** `room` was raided. Its bell is back at 0. core §5.2 */
export interface RoomRaided {
  readonly type: "roomRaided";
  readonly visibility: PublicVisibility;
  readonly round: number;
  readonly room: RoomId;
  /** The players in it, in seat order: out of this round's vote. */
  readonly players: readonly PlayerId[];
  /** Their coins, which left the game. */
  readonly lost: number;
  /** The last round the room is closed. */
  readonly closedThrough: number;
  readonly wanted: number;
}

/** `count` of the player's hired hands were in a raided room and sit out the next round. Only the player sees it. core §8 */
export interface HandsArrested {
  readonly type: "handsArrested";
  readonly visibility: PrivateVisibility;
  readonly player: PlayerId;
  readonly round: number;
  readonly count: number;
}

/** Security: the players (never hired hands) who were in the watched coin room, in seat order. core §4 */
export interface RoomWatched {
  readonly type: "roomWatched";
  readonly visibility: PrivateVisibility;
  readonly player: PlayerId;
  readonly round: number;
  readonly room: RoomId;
  readonly seen: readonly PlayerId[];
}

/** Honesty's two counts over the whole game; coins lost in a raid are in neither. core §6.2 */
export interface Honesty {
  readonly handedIn: number;
  readonly taken: number;
}

/**
 * The round's coins, counted for everyone before the vote: totals, never whose.
 * Coins lost in a raid are in its `roomRaided` instead. Absent on a bust, which
 * leaves the round's other coins in the bank. core §3.3
 */
export interface CoinsCounted {
  readonly type: "coinsCounted";
  readonly visibility: PublicVisibility;
  readonly round: number;
  /** Coins taken from the bank this round, and how many of them reached the duffel. */
  readonly taken: number;
  readonly handedIn: number;
  /** Coins left in the bank. */
  readonly bank: number;
  /** The honesty meter so far. */
  readonly honesty: Honesty;
}

// ---------------------------------------------------------------- the vote and the settle (core §3.4, §3.5)

/** One vote. `coins` is what the voter gains (right) or pays the target (wrong). core §3.4 */
export interface RevealedVote {
  readonly voter: PlayerId;
  readonly target: PlayerId;
  readonly right: boolean;
  readonly coins: number;
}

/**
 * The vote step ended: every vote by name, in seat order (skips are left out).
 * `caught` is each thief the crew named: the `coins` they had pocketed, of which
 * `kitty` did not divide among the right voters. The coins move in the
 * `roundSettled` that follows. Absent when fewer than 2 players could vote. core §3.4
 */
export interface VotesRevealed {
  readonly type: "votesRevealed";
  readonly visibility: PublicVisibility;
  readonly round: number;
  readonly votes: readonly RevealedVote[];
  readonly caught: readonly { readonly player: PlayerId; readonly coins: number; readonly kitty: number }[];
}

/** The round's public settling. core §3.5 steps 1 and 2 */
export interface RoundSettled {
  readonly type: "roundSettled";
  readonly visibility: PublicVisibility;
  readonly round: number;
  /** Coins that reached the duffel this round. */
  readonly handedIn: number;
  /** The kitty that joined them. */
  readonly kittyIn: number;
  /** Each player's equal share of the two. */
  readonly cut: number;
  /** Net vote payments of every player they moved coins for; may be negative. */
  readonly payments: Readonly<Record<PlayerId, number>>;
  /** The kitty now: the split's remainder and any coins a right vote left over. */
  readonly kitty: number;
}

/** The player's pocketed coins were settled: `coins` of them were not caught, and `kept` is their hidden total now. core §3.5 step 3 */
export interface PocketKept {
  readonly type: "pocketKept";
  readonly visibility: PrivateVisibility;
  readonly player: PlayerId;
  readonly round: number;
  readonly coins: number;
  readonly kept: number;
}

/** The bells after cooling. core §5.4 */
export interface BellsCooled {
  readonly type: "bellsCooled";
  readonly visibility: PublicVisibility;
  readonly round: number;
  readonly bells: Readonly<Record<RoomId, number>>;
}

/** The bank ran low: its last `coins` went to the duffel and were split with the kitty, `cut` each. The game ends. core §6.1 */
export interface BankSplit {
  readonly type: "bankSplit";
  readonly visibility: PublicVisibility;
  readonly round: number;
  readonly coins: number;
  readonly cut: number;
  readonly kitty: number;
}

// ---------------------------------------------------------------- end of game (core §6)

/** One player's line in the final ranking: highest total first, equal totals in seat order. core §6.2 */
export interface RankEntry {
  readonly player: PlayerId;
  /** `publicTotal + kept`. */
  readonly total: number;
  readonly publicTotal: number;
  readonly kept: number;
}

/** What ended the game: the bank ran low, nobody took a coin, or a bust. core §6.1 */
export type EndedBy = "bankLow" | "nobodyTook" | "bust";

/**
 * How the heist went. `winners` are everyone tied at the top: of the whole crew
 * on a success, of the `escapees` (the round's Rooftop players) on a bust, and
 * nobody on a theft (honesty below the line). core §6.2
 */
export type Outcome = { readonly ranking: readonly RankEntry[]; readonly winners: readonly PlayerId[] } & (
  | { readonly result: "success"; readonly endedBy: Exclude<EndedBy, "bust"> }
  | { readonly result: "failed"; readonly reason: "theft"; readonly endedBy: Exclude<EndedBy, "bust"> }
  | { readonly result: "failed"; readonly reason: "bust"; readonly endedBy: "bust"; readonly escapees: readonly PlayerId[] }
);

/** design §16: the host ended the game early. Nobody wins, nothing is scored and there is no reveal. */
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
  | MovesClosed
  | AlibiLocked
  | AlibiPosted
  | RoundRevealed
  | CoinsTaken
  | RoomRaided
  | HandsArrested
  | RoomWatched
  | CoinsCounted
  | VoteLocked
  | VoteCast
  | VotesRevealed
  | RoundSettled
  | PocketKept
  | BellsCooled
  | BankSplit
  | GameEnded;

export type GameEventType = GameEvent["type"];
export type EventOfType<T extends GameEventType> = Extract<GameEvent, { type: T }>;
