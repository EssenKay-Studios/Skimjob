// The round loop: the move and alibi commands, and what happens as each step
// ends. core §3, §5, §6.1, §8
//
// All pure: they read state and return events (or a rejection reason).
// `handleCommand` (handle.ts) folds the events and ends a step.
import type { RoomDef, RoomId } from "@skimjob/content";
import type { GameEvent, GameState, Move, PlayerId, PlayerState } from "./types";
import { PUBLIC, privateTo } from "./types";
import { roomDef } from "./job";
import { crewFor, jobFor } from "./overrides";
import { isObject, playerFor, show } from "./check";
import { bust, heistOver } from "./end";
import { applyEvent } from "./reduce";
import { coolBells, factVisibility, isClosed, raidedRooms, ringBells } from "./bells";
import { splitEqually } from "./shares";
import { tallyVotes, votersOf } from "./vote";

const defOf = (state: GameState, room: RoomId): RoomDef => roomDef(jobFor(state.config), room);
const moveOf = (state: GameState, id: PlayerId): Move => state.moves[id] as Move;
const sum = (ns: readonly number[]): number => ns.reduce((a, b) => a + b, 0);

// ---------------------------------------------------------------- the move (core §3.1)

/** Why `room` can't be entered this round, or null. core §3.1, §5.2 */
function shut(state: GameState, room: unknown): string | null {
  if (typeof room !== "string" || !state.rooms.includes(room)) return `room ${show(room)} is not in this game`;
  return isClosed(state, room) ? `the ${defOf(state, room).name} is closed after a raid` : null;
}

/**
 * Check a player's submitted move and return it normalised (unknown fields
 * dropped), or the reason it's refused. Commands arrive as untrusted JSON, so
 * the shape is checked too. core §3.1, §8
 */
function checkMove(state: GameState, player: PlayerState, raw: unknown): Move | string {
  if (!isObject(raw)) return "move must be an object";
  const { room, pocket, watch, hands = [] } = raw;
  const closed = shut(state, room);
  if (closed) return closed;
  const def = defOf(state, room as RoomId);
  if (typeof pocket !== "number" || !Number.isInteger(pocket) || pocket < 0) return "pocket must be a whole number, 0 or more";
  if (pocket > def.coins) return `the ${def.name} gives ${def.coins} coins, so you can't pocket ${pocket}`;

  if (!Array.isArray(hands) || hands.length !== player.hands) return `place each of your ${player.hands} hired hands in a room`;
  // Array.from: a hole in a sparse list is a missing room.
  for (const hand of Array.from(hands as unknown[])) {
    const why = shut(state, hand);
    if (why) return why;
  }
  const move: Move = { room: def.id, pocket, hands: [...(hands as RoomId[])] };
  if (def.info === "watchRoom") {
    if (typeof watch !== "string" || !state.rooms.includes(watch) || defOf(state, watch).coins === 0) return `pick a coin room to watch from ${def.name}`;
    return { ...move, watch };
  }
  return watch === undefined ? move : "you can only watch a room from Security";
}

/** core §3.1: a lock-in is final. */
export function submitMove(state: GameState, command: Record<string, unknown>): GameEvent[] | string {
  if (state.phase.kind !== "move") return "moves can only be submitted in a round's move step";
  const player = playerFor(state, command);
  if (typeof player === "string") return player;
  if (Object.hasOwn(state.moves, player.id)) return "your move is locked in for this round";
  const move = checkMove(state, player, command.move);
  if (typeof move === "string") return move;
  const { round } = state.phase;
  return [
    { type: "moveLocked", visibility: PUBLIC, player: player.id, round },
    { type: "moveSubmitted", visibility: privateTo(player.id), player: player.id, round, move },
  ];
}

/** The move step ends: whoever missed it sits on the Rooftop, with their hired hands. core §3.1, §3.2 */
export function closeMoves(state: GameState, round: number): GameEvent[] {
  const room = jobFor(state.config).defaultRoom;
  const missed = state.playerOrder.filter((id) => !Object.hasOwn(state.moves, id));
  return [
    ...missed.map((id): GameEvent => {
      const hands = Array.from({ length: (state.players[id] as PlayerState).hands }, () => room);
      return { type: "defaultMoveAssigned", visibility: privateTo(id), player: id, round, move: { room, pocket: 0, hands } };
    }),
    { type: "movesClosed", visibility: PUBLIC, round },
  ];
}

// ---------------------------------------------------------------- the alibi (core §3.2)

/** core §3.2: one final alibi, any room in play. */
export function postAlibi(state: GameState, command: Record<string, unknown>): GameEvent[] | string {
  const player = playerFor(state, command);
  if (typeof player === "string") return player;
  const { round, room } = command;
  if (state.phase.kind !== "alibi" || round !== state.phase.round) return `the alibi step of round ${show(round)} is not open`;
  if (typeof room !== "string" || !state.rooms.includes(room)) return `room ${show(room)} is not in this game`;
  if (Object.hasOwn(state.alibis, player.id)) return `you already posted an alibi for round ${round}`;
  return [
    { type: "alibiLocked", visibility: PUBLIC, player: player.id, round },
    { type: "alibiPosted", visibility: privateTo(player.id), player: player.id, round, room },
  ];
}

// ---------------------------------------------------------------- the reveal and raids (core §3.3, §5)

/**
 * The alibi step ends: the reveal, then the raids, what Security saw and the coin counts. A
 * bust ends the game here; a round in which nobody could be voted for settles
 * at once. Otherwise the vote step is open. core §3.3, §5
 */
export function closeAlibis(state: GameState, round: number): GameEvent[] {
  const order = state.playerOrder;
  const { alarm } = jobFor(state.config);
  const { bulbs } = crewFor(state.config);
  const inRoom = (room: RoomId): PlayerId[] => order.filter((id) => moveOf(state, id).room === room);
  const coinsOf = (id: PlayerId): number => defOf(state, moveOf(state, id).room).coins;
  const bodies = order.flatMap((id) => [moveOf(state, id).room, ...moveOf(state, id).hands]);
  const headCounts = Object.fromEntries(state.rooms.map((room) => [room, bodies.filter((b) => b === room).length]));
  const raided = raidedRooms(state.bells, headCounts, bulbs);

  const events: GameEvent[] = [
    {
      type: "roundRevealed",
      visibility: factVisibility("handIns", "headCounts", "bells"),
      round,
      handIns: Object.fromEntries(order.map((id) => [id, coinsOf(id) - moveOf(state, id).pocket])),
      headCounts,
      alibis: Object.fromEntries(order.map((id) => [id, state.alibis[id] ?? moveOf(state, id).room])),
      bells: ringBells(state.bells, headCounts, bulbs),
    },
  ];
  for (const id of order) {
    const { room, pocket } = moveOf(state, id);
    const coins = coinsOf(id);
    const bags = raided.includes(room) ? { duffel: 0, pocket: 0, lost: coins } : { duffel: coins - pocket, pocket, lost: 0 };
    events.push({ type: "coinsTaken", visibility: privateTo(id), player: id, round, room, ...bags });
  }
  let { wanted } = state;
  for (const room of raided) {
    const players = inRoom(room);
    events.push({ type: "roomRaided", visibility: PUBLIC, round, room, players, lost: sum(players.map(coinsOf)), closedThrough: round + alarm.closedRounds, wanted: ++wanted });
  }
  for (const id of order) {
    const count = moveOf(state, id).hands.filter((room) => raided.includes(room)).length;
    if (count > 0) events.push({ type: "handsArrested", visibility: privateTo(id), player: id, round, count });
  }
  for (const id of order) {
    const { watch } = moveOf(state, id);
    if (watch !== undefined) events.push({ type: "roomWatched", visibility: privateTo(id), player: id, round, room: watch, seen: inRoom(watch) });
  }

  const after = events.reduce(applyEvent, state);
  if (wanted >= alarm.bustStars) return [...events, bust(after, order.filter((id) => defOf(state, moveOf(state, id).room).lieLow))];
  const { taken, handedIn } = coinsNotLost(after);
  const honesty = { handedIn: state.honesty.handedIn + handedIn, taken: state.honesty.taken + taken };
  const counted: GameEvent = { type: "coinsCounted", visibility: factVisibility("bank", "honesty"), round, taken, handedIn, bank: after.bank - taken, honesty };
  return [...events, counted, ...(votersOf(after).length < 2 ? settle(applyEvent(after, counted), round) : [])];
}

/** The round's coins not lost to a raid: all of them, and those put in the duffel. core §3.3 */
function coinsNotLost(state: GameState): { readonly taken: number; readonly handedIn: number } {
  const moves = votersOf(state).map((id) => moveOf(state, id));
  const taken = sum(moves.map((m) => defOf(state, m.room).coins));
  return { taken, handedIn: taken - sum(moves.map((m) => m.pocket)) };
}

// ---------------------------------------------------------------- the vote's end and the settle (core §3.4, §3.5)

/** The vote step ends: the votes by name, then the settle. core §3.4 */
export function closeVote(state: GameState, round: number): GameEvent[] {
  const tally = tallyVotes(state, round, (id) => moveOf(state, id).pocket);
  return [tally, ...settle(applyEvent(state, tally), round, tally)];
}

/** The settle, in the order of core §3.5, then the game's end (core §6.1) or the next round. */
function settle(state: GameState, round: number, tally?: ReturnType<typeof tallyVotes>): GameEvent[] {
  const job = jobFor(state.config);
  const crew = state.playerOrder.length;
  const { handedIn } = coinsNotLost(state);
  const split = splitEqually(handedIn + state.kitty, crew);

  const payments: Record<PlayerId, number> = {};
  const pay = (id: PlayerId, coins: number): void => void (payments[id] = (payments[id] ?? 0) + coins);
  for (const { voter, target, right, coins } of tally?.votes ?? []) {
    pay(voter, right ? coins : -coins);
    if (!right) pay(target, coins);
  }
  const caught = tally?.caught ?? [];

  const events: GameEvent[] = [
    {
      type: "roundSettled",
      visibility: factVisibility("duffel"),
      round,
      handedIn,
      kittyIn: state.kitty,
      cut: split.cut,
      payments,
      kitty: split.kitty + sum(caught.map((c) => c.kitty)),
    },
  ];
  for (const id of votersOf(state)) {
    const { pocket } = moveOf(state, id);
    if (pocket === 0) continue;
    const coins = caught.some((c) => c.player === id) ? 0 : pocket;
    events.push({ type: "pocketKept", visibility: privateTo(id), player: id, round, coins, kept: (state.players[id] as PlayerState).kept + coins });
  }
  const bodies = state.playerOrder.flatMap((id) => [moveOf(state, id).room, ...moveOf(state, id).hands]);
  const rooftop = bodies.filter((room) => defOf(state, room).lieLow).length;
  events.push({ type: "bellsCooled", visibility: factVisibility("bells"), round, bells: coolBells(state.bells, job.alarm.coolPerRound + job.alarm.coolPerRooftopBody * rooftop) });

  const after = events.reduce(applyEvent, state);
  if (after.bank < job.bank.lowCoinsPerPlayer * crew) {
    const last: GameEvent = { type: "bankSplit", visibility: factVisibility("duffel", "bank"), round, coins: after.bank, ...splitEqually(after.bank + after.kitty, crew) };
    return [...events, last, heistOver(applyEvent(after, last), "bankLow")];
  }
  // Coins lost to a raid were still taken. core §6.1
  if (state.playerOrder.every((id) => defOf(state, moveOf(state, id).room).coins === 0)) return [...events, heistOver(after, "nobodyTook")];
  return [...events, { type: "roundStarted", visibility: PUBLIC, round: round + 1 }];
}
