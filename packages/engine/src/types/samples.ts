// One sample of every event and command type, keyed by type.
//
// The `{ [T in ...]: ... }` shapes make the compiler fail when a new event or
// command type is added without a sample here. The viewFor() leak tests
// (STATUS.md task 8) iterate over these, so every event type gets covered.
import type { Command, CommandType } from "./commands";
import type { EventOfType, GameEventType } from "./events";
import { PUBLIC, REVEAL, privateTo } from "./visibility";

const ana = "ana";
const ben = "ben";

export const sampleEvents: { readonly [T in GameEventType]: EventOfType<T> } = {
  gameCreated: {
    type: "gameCreated",
    visibility: PUBLIC,
    players: [
      { id: ana, name: "Ana", isBot: false },
      { id: ben, name: "Ben", isBot: true },
    ],
    job: "bank",
    ruleset: "simplified",
    contentVersion: "0.1.0",
    contentOverrides: { alarm: { bulbs: 5 } },
  },
  rngSeeded: { type: "rngSeeded", visibility: REVEAL, seed: "sample-seed" },
  roomsSet: { type: "roomsSet", visibility: PUBLIC, rooms: ["vault", "office", "lobby", "security", "rooftop"] },
  bankFilled: { type: "bankFilled", visibility: PUBLIC, coins: 64 },
  rngAdvanced: { type: "rngAdvanced", visibility: REVEAL, words: [1, 2, 3, 4] },
  roundStarted: { type: "roundStarted", visibility: PUBLIC, round: 1 },
  moveLocked: { type: "moveLocked", visibility: PUBLIC, player: ana, round: 1 },
  moveSubmitted: { type: "moveSubmitted", visibility: privateTo(ana), player: ana, round: 1, move: { room: "vault", pocket: 2, hands: ["office", "lobby"] } },
  defaultMoveAssigned: {
    type: "defaultMoveAssigned",
    visibility: privateTo(ben),
    player: ben,
    round: 1,
    move: { room: "rooftop", pocket: 0, hands: ["rooftop"] },
  },
  movesClosed: { type: "movesClosed", visibility: PUBLIC, round: 1 },
  alibiLocked: { type: "alibiLocked", visibility: PUBLIC, player: ana, round: 1 },
  alibiPosted: { type: "alibiPosted", visibility: privateTo(ana), player: ana, round: 1, room: "office" },
  roundRevealed: {
    type: "roundRevealed",
    visibility: PUBLIC,
    round: 1,
    handIns: { [ana]: 1, [ben]: 0 },
    headCounts: { vault: 1, office: 1, lobby: 1, security: 0, rooftop: 2 },
    alibis: { [ana]: "office", [ben]: "rooftop" },
    bells: { vault: 1, office: 1, lobby: 1, security: 0 },
  },
  coinsTaken: { type: "coinsTaken", visibility: privateTo(ana), player: ana, round: 1, room: "vault", duffel: 1, pocket: 2, lost: 0 },
  roomRaided: { type: "roomRaided", visibility: PUBLIC, round: 1, room: "vault", players: [ana], lost: 3, closedThrough: 3, wanted: 1 },
  handsArrested: { type: "handsArrested", visibility: privateTo(ben), player: ben, round: 1, count: 1 },
  roomWatched: { type: "roomWatched", visibility: privateTo(ben), player: ben, round: 1, room: "vault", seen: [ana] },
  coinsCounted: { type: "coinsCounted", visibility: PUBLIC, round: 1, taken: 3, handedIn: 1, bank: 61, honesty: { handedIn: 1, taken: 3 } },
  voteLocked: { type: "voteLocked", visibility: PUBLIC, player: ben, round: 1 },
  voteCast: { type: "voteCast", visibility: privateTo(ben), player: ben, round: 1, target: ana },
  votesRevealed: {
    type: "votesRevealed",
    visibility: PUBLIC,
    round: 1,
    votes: [
      { voter: ana, target: ben, right: false, coins: 1 },
      { voter: ben, target: ana, right: true, coins: 2 },
    ],
    caught: [{ player: ana, coins: 2, kitty: 0 }],
  },
  roundSettled: {
    type: "roundSettled",
    visibility: PUBLIC,
    round: 1,
    handedIn: 1,
    kittyIn: 2,
    cut: 1,
    payments: { [ana]: -1, [ben]: 3 },
    kitty: 1,
  },
  pocketKept: { type: "pocketKept", visibility: privateTo(ana), player: ana, round: 1, coins: 2, kept: 5 },
  bellsCooled: { type: "bellsCooled", visibility: PUBLIC, round: 1, bells: { vault: 0, office: 0, lobby: 0, security: 0 } },
  bankSplit: { type: "bankSplit", visibility: PUBLIC, round: 8, coins: 5, cut: 3, kitty: 0 },
  gameAborted: { type: "gameAborted", visibility: PUBLIC },
  gameEnded: {
    type: "gameEnded",
    visibility: PUBLIC,
    outcome: {
      result: "success",
      endedBy: "bankLow",
      ranking: [
        { player: ana, total: 9, publicTotal: 4, kept: 5 },
        { player: ben, total: 4, publicTotal: 4, kept: 0 },
      ],
      winners: [ana],
    },
  },
};

const sampleCommands: { readonly [T in CommandType]: Extract<Command, { type: T }> } = {
  submitMove: { type: "submitMove", player: ana, move: { room: "security", pocket: 0, watch: "vault", hands: ["office"] } },
  postAlibi: { type: "postAlibi", player: ana, round: 1, room: "office" },
  castVote: { type: "castVote", player: ana, round: 1, target: ben },
  abortGame: { type: "abortGame" },
  advance: { type: "advance", deadline: { kind: "alibi", round: 1 } },
};
