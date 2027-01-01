// Job definitions: rooms and crew numbers by crew size, the bank, the alarm
// (bells, raids and Wanted), the vote's costs and the honesty line. core §2, §3.4, §5, §6
//
// The numbers live on the job, and engine helpers take a `JobDef` rather than
// reading these constants, so the simulator's content overrides (design §17.4)
// only need to swap the definition.
import type { JobId, RoomId } from "./index";
import type { RoomDef } from "./rooms";

/** Rooms added once the crew reaches `minPlayers`. Tiers are cumulative. core §2 */
export interface RoomTier {
  readonly minPlayers: number;
  readonly rooms: readonly RoomId[];
}

/** The numbers of one crew size [tunable]. */
export interface CrewRules {
  /** Hired hands each player places. core §8 */
  readonly handsPerPlayer: number;
  /** Every bell has this many bulbs more than there are bodies (players and hired hands). core §5.1 */
  readonly bulbsOverBodies: number;
}

/** Raids, Wanted and cooling. core §5 */
export interface AlarmRules {
  /** Rounds a raided room stays closed [tunable]. core §5.2 */
  readonly closedRounds: number;
  /** Wanted stars that make a bust [tunable]. core §5.3 */
  readonly bustStars: number;
  /** Bulbs every bell loses at the end of a round, and the extra ones for each body on the Rooftop. core §5.4 */
  readonly coolPerRound: number;
  readonly coolPerRooftopBody: number;
}

export interface BankRules {
  /** Coins in the bank per player at the start [tunable]. core §2 */
  readonly coinsPerPlayer: number;
  /** The game ends after a round that leaves fewer coins per player than this [tunable]. core §6.1 */
  readonly lowCoinsPerPlayer: number;
}

export interface JobDef {
  readonly id: JobId;
  readonly name: string;
  /** Ordered by `minPlayers`; the first tier is the core rooms. core §2 */
  readonly roomTiers: readonly RoomTier[];
  /** Every room that appears in `roomTiers`. */
  readonly rooms: Readonly<Record<RoomId, RoomDef>>;
  /** Where a player who misses the move timer sits: the Rooftop. Must be a core room. core §3.1 */
  readonly defaultRoom: RoomId;
  /** By crew size, every size a game can have. */
  readonly crews: Readonly<Record<number, CrewRules>>;
  readonly bank: BankRules;
  readonly alarm: AlarmRules;
  /** What a first, second, … wrong vote in a row costs; the last one repeats [tunable]. core §3.4 */
  readonly wrongVoteCosts: readonly number[];
  /** Below this honesty the heist fails [tunable]. core §6.2 */
  readonly honestyLine: number;
}

/** First National Bank, the starter job. core §2 */
export const BANK_JOB: JobDef = {
  id: "bank",
  name: "First National Bank",
  roomTiers: [
    { minPlayers: 3, rooms: ["vault", "office", "lobby", "security", "rooftop"] },
    { minPlayers: 5, rooms: ["depositBoxes", "serverRoom"] },
    { minPlayers: 9, rooms: ["managersOffice"] },
  ],
  rooms: {
    vault: { id: "vault", name: "Vault", coins: 3, lieLow: false, info: "none" },
    office: { id: "office", name: "Office", coins: 2, lieLow: false, info: "none" },
    lobby: { id: "lobby", name: "Lobby", coins: 1, lieLow: false, info: "none" },
    security: { id: "security", name: "Security", coins: 0, lieLow: false, info: "watchRoom" },
    rooftop: { id: "rooftop", name: "Rooftop", coins: 0, lieLow: true, info: "none" },
    depositBoxes: { id: "depositBoxes", name: "Deposit boxes", coins: 2, lieLow: false, info: "none" },
    serverRoom: { id: "serverRoom", name: "Server room", coins: 2, lieLow: false, info: "none" },
    managersOffice: { id: "managersOffice", name: "Manager's office", coins: 2, lieLow: false, info: "none" },
  },
  defaultRoom: "rooftop",
  crews: {
    3: { handsPerPlayer: 2, bulbsOverBodies: -1 },
    4: { handsPerPlayer: 1, bulbsOverBodies: -1 },
    5: { handsPerPlayer: 1, bulbsOverBodies: -1 },
    6: { handsPerPlayer: 0, bulbsOverBodies: -1 },
    7: { handsPerPlayer: 0, bulbsOverBodies: -1 },
    8: { handsPerPlayer: 0, bulbsOverBodies: -1 },
    9: { handsPerPlayer: 0, bulbsOverBodies: -1 },
    10: { handsPerPlayer: 0, bulbsOverBodies: -1 },
    11: { handsPerPlayer: 0, bulbsOverBodies: -1 },
    12: { handsPerPlayer: 0, bulbsOverBodies: -1 },
    13: { handsPerPlayer: 0, bulbsOverBodies: -1 },
    14: { handsPerPlayer: 0, bulbsOverBodies: -1 },
  },
  bank: { coinsPerPlayer: 16, lowCoinsPerPlayer: 3 },
  alarm: { closedRounds: 2, bustStars: 3, coolPerRound: 1, coolPerRooftopBody: 1 },
  wrongVoteCosts: [1, 2, 3],
  honestyLine: 0.5,
};

export const JOBS: Readonly<Record<JobId, JobDef>> = { bank: BANK_JOB };
