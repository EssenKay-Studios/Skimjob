// The choices layer: every legal option a seat has right now, for a bot's
// brain (and later an LLM) to pick from. design §19.3, §18
//
// The engine decides what is legal, so each option comes from the command
// handlers themselves: a list of candidate commands per command type, kept
// only when `refusal` (handle.ts) says the engine would accept it. A rule
// change shows up here by itself. The candidates are the seat's public and
// own facts (rooms in play, the crew, the shop, open proposals), so the list
// says nothing the seat's view doesn't.
import { MAX_SLOT_LENGTH, PERK_IDS, type RoomId } from "@skimjob/content";
import type { AbilityUse, GameState, InstantAbility, Move, PerkUse, PlayerCommand, PlayerId, VoteChoice } from "./types";
import { refusal } from "./handle";
import { roomDef } from "./job";
import { rolesFor } from "./overrides";
import { roundJobOf } from "./round";

type PlayerCommandType = PlayerCommand["type"];
type CommandOf<T extends PlayerCommandType> = Extract<PlayerCommand, { type: T }>;

/** A room you can pick this round: grab `minGrab` to `maxGrab` coins, split any way between duffel and pocket. design §3.2 */
export interface RoomChoice {
  readonly room: RoomId;
  readonly minGrab: number;
  readonly maxGrab: number;
  /** A watcher room (Security): the rooms you can watch, one of which you must name; empty elsewhere. design §3.1 */
  readonly watch: readonly RoomId[];
}

/**
 * One option. A move is one option covering every room, grab, split, watch and
 * role power you can send (the move is the lock-in, design §3.2: once it is
 * in, there is none); proposing a meeting takes any slot not yet proposed.
 * Every other option is the exact command to send.
 */
export type Choice =
  | {
      readonly type: "submitMove";
      readonly player: PlayerId;
      readonly rooms: readonly RoomChoice[];
      /** Role powers you can add to the move (or leave out). design §11.1 */
      readonly abilities: readonly AbilityUse[];
    }
  | {
      readonly type: "proposeMeeting";
      readonly player: PlayerId;
      /** Slots already proposed: any other label for a time, up to `MAX_SLOT_LENGTH` characters, is new. design §9.4 */
      readonly taken: readonly string[];
    }
  | Exclude<PlayerCommand, { type: "submitMove" | "proposeMeeting" }>;

/**
 * What each player command does, in plain words a bot's LLM reads with its
 * options. The mapped type makes the compiler fail when a command type is
 * added without one, as `samples.ts` does for samples.
 */
export const COMMAND_TEXT: { readonly [T in PlayerCommandType]: string } = {
  submitMove:
    "Lock in your move for this round: one room, how many coins to grab there, and how many of them go to the crew duffel (shared equally) or your own pocket. Final once sent. In Security, also name the room to watch. Your role power may go with it.",
  postAlibi: "Say which room you were in during the round that just resolved (true or not). Once per round, only in its alibi window.",
  markAlibi: "Privately mark another player's alibi for a played round as trusted or a liar, or clear the mark. Only you ever see it.",
  claimRole: "Say publicly that you hold a role (true or not). Changes no rule. Once between regular meetings.",
  proposeMeeting: "Propose a time for the next meeting; you back it yourself.",
  acceptMeeting: "Back a proposed time for the next meeting.",
  callEmergency: "Spend one of the crew's emergency meetings now, after a round's result. Everyone sees who called it.",
  castVote: "Vote in the open meeting: shake down one other player (their stash opens) or skip. Final once cast.",
  sealVote: "Leave a vote in advance for the next meeting that opens. Final once sealed.",
  useAbility: "Use your role's power now (Auditor: a room's duffel coins last round; Detective: a player's grab last round).",
  buyPerk: "Buy one of this game's black-market perks with coins from your stash and use it now. One per round, while planning.",
  chooseBail: "A shakedown passed against you and you hold Bail: use it (the shakedown falls through) or not. Final once answered.",
};

/** Every non-empty set of `items`, in their order. */
function subsets<T>(items: readonly T[]): T[][] {
  return items.reduce<T[][]>((sets, item) => [...sets, ...sets.map((s) => [...s, item]), [item]], []);
}

/**
 * Every role power a move might carry, for any role: `submitMove` keeps only
 * the ones this seat's role can use now. design §11.1
 */
function moveAbilities(state: GameState): AbilityUse[] {
  const rooms = state.rooms;
  return [
    ...subsets(rooms).map((r): AbilityUse => ({ kind: "lookout", rooms: r })),
    ...rooms.flatMap((room): AbilityUse[] => (["hide", "blackout", "ring", "reopen"] as const).map((kind) => ({ kind, room }))),
    ...state.playerOrder.map((target): AbilityUse => ({ kind: "absolve", target })),
  ];
}

/** The move option: each room with the grabs and watches the engine accepts there, and the powers that can go with them. */
function moveChoice(state: GameState, player: PlayerId): Choice[] {
  const job = roundJobOf(state);
  const accepts = (move: Move) => refusal(state, { type: "submitMove", player, move }) === null;
  const rooms: RoomChoice[] = [];
  for (const room of state.rooms) {
    const grabs: number[] = [];
    const watch = new Set<RoomId>();
    for (let grab = 0; grab <= roomDef(job, room).coins; grab++) {
      for (const w of [undefined, ...state.rooms]) {
        if (!accepts({ room, duffel: grab, pocket: 0, ...(w !== undefined && { watch: w }) })) continue;
        if (!grabs.includes(grab)) grabs.push(grab);
        if (w !== undefined) watch.add(w);
      }
    }
    if (grabs.length > 0) rooms.push({ room, minGrab: Math.min(...grabs), maxGrab: Math.max(...grabs), watch: state.rooms.filter((r) => watch.has(r)) });
  }
  const base = rooms[0];
  if (!base) return [];
  const move: Move = { room: base.room, duffel: base.minGrab, pocket: 0, ...(base.watch[0] !== undefined && { watch: base.watch[0] }) };
  return [{ type: "submitMove", player, rooms, abilities: moveAbilities(state).filter((ability) => accepts({ ...move, ability })) }];
}

/** The first slot label not yet proposed, to ask the engine whether a proposal is open at all. */
function freeSlot(taken: readonly string[]): string {
  let n = 1;
  while (taken.includes(`slot-${n}`)) n++;
  return `slot-${n}`;
}

function proposeChoice(state: GameState, player: PlayerId): Choice[] {
  const taken = state.proposals.map((p) => p.slot);
  return refusal(state, { type: "proposeMeeting", player, slot: freeSlot(taken) }) === null ? [{ type: "proposeMeeting", player, taken }] : [];
}

const votes = (state: GameState): VoteChoice[] => [{ kind: "skip" }, ...state.playerOrder.map((target): VoteChoice => ({ kind: "shakedown", target }))];

/** Every perk use with every room or player it could name; `buyPerk` keeps those on this game's black market and affordable. design §12 */
function perkUses(state: GameState): PerkUse[] {
  const { rooms, playerOrder } = state;
  const uses: { readonly [K in PerkUse["kind"]]: PerkUse[] } = {
    tail: rooms.map((room) => ({ kind: "tail", room })),
    ballot: playerOrder.map((target) => ({ kind: "ballot", target })),
    softShoes: [{ kind: "softShoes" }],
    blackout: rooms.map((room) => ({ kind: "blackout", room })),
    bail: [{ kind: "bail" }],
    plantEvidence: playerOrder.flatMap((target) => rooms.map((room): PerkUse => ({ kind: "plantEvidence", target, room }))),
  };
  return PERK_IDS.flatMap((id) => uses[id]);
}

/**
 * The candidate commands of each type for one seat; the mapped type makes the
 * compiler fail when a player command type is added without its candidates.
 */
const CANDIDATES: { readonly [T in Exclude<PlayerCommandType, "submitMove" | "proposeMeeting">]: (state: GameState, player: PlayerId) => CommandOf<T>[] } = {
  postAlibi: (state, player) => {
    const { phase } = state;
    return phase.kind === "alibi" ? state.rooms.map((room) => ({ type: "postAlibi", player, round: phase.round, room })) : [];
  },
  markAlibi: (state, player) =>
    Array.from({ length: state.resolvedRound }, (_, i) => i + 1).flatMap((round) =>
      state.playerOrder.flatMap((target) => (["trusted", "liar", null] as const).map((mark) => ({ type: "markAlibi" as const, player, round, target, mark }))),
    ),
  claimRole: (state, player) => Object.keys(rolesFor(state.config)).map((role) => ({ type: "claimRole", player, role })),
  acceptMeeting: (state, player) => state.proposals.map((p) => ({ type: "acceptMeeting", player, proposalId: p.id })),
  callEmergency: (_state, player) => [{ type: "callEmergency", player }],
  castVote: (state, player) => votes(state).map((vote) => ({ type: "castVote", player, vote })),
  sealVote: (state, player) => votes(state).map((vote) => ({ type: "sealVote", player, vote })),
  useAbility: (state, player) =>
    [...state.rooms.map((room): InstantAbility => ({ kind: "audit", room })), ...state.playerOrder.map((target): InstantAbility => ({ kind: "detect", target }))].map(
      (ability) => ({ type: "useAbility", player, ability }),
    ),
  buyPerk: (state, player) => perkUses(state).map((perk) => ({ type: "buyPerk", player, perk })),
  chooseBail: (_state, player) => [true, false].map((use) => ({ type: "chooseBail", player, use })),
};

/**
 * Every legal option `player` has now: each one the engine accepts, and
 * nothing it would refuse. Empty once the game is over, and for a decision
 * already locked in (a move, a vote, a sealed vote, a Bail answer). design §19.3
 */
export function choicesFor(state: GameState, player: PlayerId): Choice[] {
  const listed: Choice[] = [...moveChoice(state, player), ...proposeChoice(state, player)];
  for (const candidates of Object.values(CANDIDATES)) {
    for (const command of candidates(state, player)) if (refusal(state, command) === null) listed.push(command);
  }
  return listed;
}

/** Plain data equal: same keys and values all the way down. */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** A move's power with the Lookout's rooms in one order: the engine takes them in any. */
const sorted = (ability: AbilityUse): AbilityUse => (ability.kind === "lookout" ? { ...ability, rooms: [...ability.rooms].sort() } : ability);

/** Is `move` one of the option's rooms, grabs, splits, watches and powers? */
function moveListed(choice: Extract<Choice, { type: "submitMove" }>, move: Move): boolean {
  const room = choice.rooms.find((r) => r.room === move.room);
  if (!room) return false;
  const whole = (n: number) => Number.isInteger(n) && n >= 0;
  const grab = move.duffel + move.pocket;
  if (!whole(move.duffel) || !whole(move.pocket) || grab < room.minGrab || grab > room.maxGrab) return false;
  if (room.watch.length > 0 ? move.watch === undefined || !room.watch.includes(move.watch) : move.watch !== undefined) return false;
  const ability = move.ability;
  return ability === undefined || choice.abilities.some((a) => same(sorted(a), sorted(ability)));
}

/** Is `command` one of `choices`? */
export function isListed(choices: readonly Choice[], command: PlayerCommand): boolean {
  return choices.some((choice) => {
    if (choice.type !== command.type || choice.player !== command.player) return false;
    if (choice.type === "submitMove") return command.type === "submitMove" && moveListed(choice, command.move);
    if (choice.type === "proposeMeeting")
      return command.type === "proposeMeeting" && command.slot !== "" && command.slot.length <= MAX_SLOT_LENGTH && !choice.taken.includes(command.slot);
    return same(choice, command);
  });
}
