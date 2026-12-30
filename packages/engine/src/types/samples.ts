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
    eventsEnabled: false,
    contentVersion: "0.1.0",
    contentOverrides: { alarm: { bulbs: 5 } },
  },
  rngSeeded: { type: "rngSeeded", visibility: REVEAL, seed: "sample-seed" },
  roomsSet: { type: "roomsSet", visibility: PUBLIC, rooms: ["vault", "office", "lobby", "security", "rooftop"] },
  bankFilled: { type: "bankFilled", visibility: PUBLIC, coins: 64 },
  rngAdvanced: { type: "rngAdvanced", visibility: REVEAL, words: [1, 2, 3, 4] },
  roundStarted: { type: "roundStarted", visibility: PUBLIC, round: 1 },
  moveLocked: { type: "moveLocked", visibility: PUBLIC, player: ana, round: 1 },
  moveSubmitted: {
    type: "moveSubmitted",
    visibility: privateTo(ana),
    player: ana,
    round: 1,
    move: { room: "vault", duffel: 1, pocket: 2 },
  },
  defaultMoveAssigned: {
    type: "defaultMoveAssigned",
    visibility: privateTo(ben),
    player: ben,
    round: 1,
    move: { room: "rooftop", duffel: 0, pocket: 0 },
  },
  coinsGrabbed: {
    type: "coinsGrabbed",
    visibility: privateTo(ana),
    player: ana,
    round: 1,
    room: "vault",
    duffel: 1,
    pocket: 2,
    seized: 0,
  },
  roomSighting: { type: "roomSighting", visibility: privateTo(ana), player: ana, round: 1, room: "vault", others: [] },
  roomWatched: {
    type: "roomWatched",
    visibility: privateTo(ben),
    player: ben,
    round: 1,
    room: "vault",
    seen: [ana],
    taken: 3,
  },
  roundResolved: { type: "roundResolved", visibility: PUBLIC, round: 1, bank: 58, taken: 6, missing: 1, honesty: { reached: 5, taken: 6 } },
  duffelSplit: { type: "duffelSplit", visibility: PUBLIC, round: 1, handedIn: 5, kittyIn: 0, cut: 2, kitty: 1, share: 2 },
  bellsRung: { type: "bellsRung", visibility: PUBLIC, round: 1, bells: { vault: 4, lobby: 0, security: 0, rooftop: 0 } },
  roomRaided: { type: "roomRaided", visibility: PUBLIC, round: 1, room: "vault", seized: 3, closedThrough: 3, wanted: 1 },
  bellsCooled: { type: "bellsCooled", visibility: PUBLIC, round: 1, bells: { office: 0, lobby: 0, security: 0, rooftop: 0 } },
  eventFlipped: { type: "eventFlipped", visibility: PUBLIC, round: 2, card: "lockdown", room: "vault" },
  auditReport: { type: "auditReport", visibility: PUBLIC, round: 6, duffel: { vault: 4, office: 0, lobby: 0, security: 0, rooftop: 0 } },
  said: {
    type: "said",
    visibility: PUBLIC,
    statement: {
      kind: "alibi",
      player: ana,
      round: 1,
      room: "office",
    },
  },
  alibiWindowClosed: { type: "alibiWindowClosed", visibility: PUBLIC, round: 1, noAlibi: [{ player: ben, room: "vault" }] },
  gameAborted: { type: "gameAborted", visibility: PUBLIC },
  gameEnded: {
    type: "gameEnded",
    visibility: PUBLIC,
    outcome: {
      result: "success",
      ranking: [
        { player: ana, stash: 9 },
        { player: ben, stash: 4 },
      ],
      winners: [ana],
      getaway: 1,
    },
  },
};

const sampleCommands: { readonly [T in CommandType]: Extract<Command, { type: T }> } = {
  submitMove: { type: "submitMove", player: ana, move: { room: "security", duffel: 0, pocket: 0, watch: "vault" } },
  postAlibi: { type: "postAlibi", player: ana, round: 1, room: "office" },
  abortGame: { type: "abortGame" },
  advance: { type: "advance", deadline: { kind: "alibi", round: 1 } },
};
