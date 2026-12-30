// The round loop: checking a submitted move, resolving a round when its
// deadline passes, and closing its alibi window. design §3 (rooms, coins and grabs), §4.2, §5 (bells, raids,
// Wanted, the bust, cooling), §6.2 (the end check), §7 (the split, missing and honesty)
//
// Both are pure: they read state and return events (or a rejection reason).
// `handleCommand` (handle.ts) folds the events.
import type { JobDef, RoomId } from "@skimjob/content";
import type { GameEvent, GameState, Move, PlayerId } from "./types";
import { PUBLIC, privateTo } from "./types";
import { ringsOf, roomDef } from "./job";
import { eventsFor, jobFor } from "./overrides";
import { isObject, show } from "./check";
import { endCheck, gameEnded } from "./end";
import { applyEvent } from "./reduce";
import type { Draw } from "./handle";
import { closedRoom, isAudit, roundJob, startRound } from "./deck";
import { coolBells, factVisibility, isTaped, raidedRooms, ringBells } from "./bells";
import { honestyOf, splitDuffel } from "./shares";

/** The job as it plays this round: the card can change a room's coins (Shift change). design §13 */
const roundJobOf = (state: GameState): JobDef => roundJob(jobFor(state.config), state.card, eventsFor(state.config));

const isCount = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

/**
 * Check a submitted move and return it normalised (unknown fields dropped), or
 * the reason it's refused. Commands arrive as untrusted JSON, so the shape is
 * checked too. design §3.2
 */
export function checkMove(state: GameState, raw: unknown): Move | string {
  if (!isObject(raw)) return "move must be an object";
  const { room, duffel, pocket, watch } = raw;
  if (typeof room !== "string" || !state.rooms.includes(room)) return `room ${show(room)} is not open in this game`;
  // design §3.2 step 1, §13 Lockdown: the card names a room closed for this round.
  if (room === closedRoom(state)) return `the ${roomDef(jobFor(state.config), room).name} is closed this round (Lockdown)`;
  // design §3.2 step 1, §5.3: nobody can pick a taped-off room.
  if (isTaped(state, room)) return `the ${roomDef(jobFor(state.config), room).name} is taped off`;
  // design §13: Shift change raises a room's coins this round.
  const def = roomDef(roundJobOf(state), room);
  if (!isCount(duffel) || !isCount(pocket)) return "duffel and pocket must be whole numbers, 0 or more";
  // design §3.2 step 2: grab 1 coin up to the room's limit (0 in Security and on the Rooftop).
  const grab = duffel + pocket;
  if (def.coins === 0 && grab > 0) return `there are no coins to grab in the ${def.name}`;
  if (def.coins > 0 && grab < 1) return `grab at least 1 coin in the ${def.name}`;
  if (grab > def.coins) return `you can grab at most ${def.coins} in the ${def.name}`;

  let move: Move = { room, duffel, pocket };
  if (def.info === "watchRoom") {
    if (typeof watch !== "string" || !state.rooms.includes(watch)) return `pick a room in play to watch from ${def.name}`;
    move = { ...move, watch };
  } else if (watch !== undefined) {
    return `you can only watch a room from a watcher room such as Security`;
  }
  return move;
}

/**
 * design §3.2 short bank: the coins each player really grabs, given what each
 * asked for. When the bank covers every grab, everyone gets theirs; otherwise
 * the coins go out one at a time, round-robin in seat order from a seeded
 * random seat, until the bank is empty. Draws only when the bank runs short.
 */
function grabbed(order: readonly PlayerId[], asked: (id: PlayerId) => number, bank: number, draw: Draw): Map<PlayerId, number> {
  const total = order.reduce((sum, id) => sum + asked(id), 0);
  if (total <= bank) return new Map(order.map((id) => [id, asked(id)]));
  const got = new Map(order.map((id) => [id, 0]));
  const start = draw.int(order.length);
  let left = bank;
  // Each pass hands at least one coin out (some grab still wants more while total > handed out).
  while (left > 0) {
    for (let i = 0; i < order.length && left > 0; i++) {
      const id = order[(start + i) % order.length] as PlayerId;
      const have = got.get(id) as number;
      if (have < asked(id)) {
        got.set(id, have + 1);
        left--;
      }
    }
  }
  return got;
}

/**
 * Every event for resolving the current round, in the end-of-round order of
 * design §4.2: default moves (§3.3);
 * 1. grabs out of the bank (§3.2);
 * 2. rings light bulbs (§5.2, `bellsRung`);
 * 3. raids: every room rung past its last bulb has its visitors' grabs seized, is
 *    taped off, and raises Wanted (§5.3, §5.4, `roomRaided`);
 * 4. the bust check (§5.5): at the bust line the game ends after this round's
 *    public summary, and steps 5–6 don't run;
 * 5. the split: the duffel shared equally, the change into the kitty (§7.2, `duffelSplit`);
 * 6. cooling (§5.6, `bellsCooled`);
 * 7. information: sightings, Security, the round summary (taken, missing and honesty, §7.4, §7.5);
 * 8. the end check (§6.2): the game ends once the bank is empty or this is the
 *    round cap (`endCheck`), and nothing below runs.
 * Otherwise the fold of `roundResolved` opens the alibi window (§10); the next round waits for it (`closeAlibi`).
 */
export function resolveRound(state: GameState, round: number, draw: Draw): GameEvent[] {
  const job = roundJobOf(state);
  const order = state.playerOrder;
  const events: GameEvent[] = [];

  // design §3.3: anyone without a move gets the default.
  // Maps, not objects, because player ids are host-chosen strings (e.g. "__proto__").
  const moves = new Map<PlayerId, Move>();
  // design §3.3 (owner, 19 Nov): a missed move lies low on the Rooftop, grabbing nothing. Nothing can tape the Rooftop off.
  const fallback: Move = { room: job.defaultRoom, duffel: 0, pocket: 0 };
  for (const id of order) {
    const submitted = Object.hasOwn(state.moves, id) ? state.moves[id] : undefined;
    if (submitted) {
      moves.set(id, submitted);
    } else {
      moves.set(id, fallback);
      events.push({ type: "defaultMoveAssigned", visibility: privateTo(id), player: id, round, move: fallback });
    }
  }
  const moveOf = (id: PlayerId): Move => moves.get(id) as Move;

  // Who is where. design §3.4
  const visitors: Record<RoomId, PlayerId[]> = {};
  for (const id of order) (visitors[moveOf(id).room] ??= []).push(id);
  const others = (room: RoomId, self: PlayerId): PlayerId[] => (visitors[room] ?? []).filter((p) => p !== self);

  // §4.2 step 1: grabs come out of the bank, cut by a short bank (§3.2).
  const got = grabbed(order, (id) => moveOf(id).duffel + moveOf(id).pocket, state.bank, draw);
  const rings = new Map<RoomId, number>();
  // design §5.2: rings count the coins actually grabbed.
  for (const id of order) {
    const { room } = moveOf(id);
    rings.set(room, (rings.get(room) ?? 0) + ringsOf(roomDef(job, room), got.get(id) ?? 0));
  }

  // §4.2 step 2: rings light bulbs.
  const { bulbs, tapedRounds, bustStars } = job.alarm;
  const lit = ringBells(state.rooms, state.bells, rings, bulbs);
  events.push({ type: "bellsRung", visibility: factVisibility("bells"), round, bells: lit });

  // §4.2 step 3: a raided room's visitors lose their grab before the split (§5.3).
  const raided = raidedRooms(state.rooms, state.bells, rings, bulbs);
  let handedIn = 0;
  let grabbedCoins = 0;
  let taken = 0;
  for (const id of order) {
    const { room } = moveOf(id);
    const coins = got.get(id) ?? 0;
    grabbedCoins += coins;
    if (raided.includes(room)) {
      events.push({ type: "coinsGrabbed", visibility: privateTo(id), player: id, round, room, duffel: 0, pocket: 0, seized: coins });
      continue;
    }
    // A cut grab loses its pocket-bound coins first, then its duffel-bound ones. design §3.2
    const duffel = Math.min(moveOf(id).duffel, coins);
    // design §7.4: seized coins count as neither taken nor missing.
    taken += coins;
    handedIn += duffel;
    events.push({ type: "coinsGrabbed", visibility: privateTo(id), player: id, round, room, duffel, pocket: coins - duffel, seized: 0 });
  }
  let wanted = state.wanted;
  const raidEvents: GameEvent[] = raided.map((room) => ({
    type: "roomRaided",
    visibility: PUBLIC,
    round,
    room,
    seized: (visitors[room] ?? []).reduce((sum, id) => sum + (got.get(id) ?? 0), 0),
    closedThrough: round + tapedRounds,
    wanted: ++wanted,
  }));
  events.push(...raidEvents);

  // §4.2 step 4: Wanted at the bust line ends the game at once (§5.5); only the Rooftop escapes.
  const lyingLow = order.filter((id) => roomDef(job, moveOf(id).room).lieLow);
  const busted = wanted >= bustStars;
  if (!busted) {
    // §4.2 steps 5–6: the split, then cooling.
    events.push(splitDuffel(state, round, handedIn));
    const afterRaids = raidEvents.reduce(applyEvent, { ...state, bells: lit }).bells;
    events.push({ type: "bellsCooled", visibility: factVisibility("bells"), round, bells: coolBells(state.rooms, afterRaids, lyingLow.length, draw) });
  }

  // §4.2 step 7: room-mates, then Security's feed.
  for (const id of order) {
    const room = moveOf(id).room;
    events.push({ type: "roomSighting", visibility: privateTo(id), player: id, round, room, others: others(room, id) });
  }
  // design §3.1 (owner, 19 Nov): Security's cameras also count the coins taken from the watched room, like an Audit of one room.
  const takenFrom = (room: RoomId): number =>
    events.reduce((n, e) => (e.type === "coinsGrabbed" && e.room === room ? n + e.duffel + e.pocket + e.seized : n), 0);
  for (const id of order) {
    const { room, watch } = moveOf(id);
    if (roomDef(job, room).info === "watchRoom" && watch !== undefined) {
      events.push({ type: "roomWatched", visibility: privateTo(id), player: id, round, room: watch, seen: others(watch, id), taken: takenFrom(watch) });
    }
  }
  // design §13 Audit: how many coins reached the duffel from each room in play (0 from a raided room).
  if (isAudit(state)) {
    const duffel: Record<RoomId, number> = Object.fromEntries(state.rooms.map((r) => [r, 0]));
    for (const e of events) if (e.type === "coinsGrabbed") duffel[e.room] = (duffel[e.room] ?? 0) + e.duffel;
    events.push({ type: "auditReport", visibility: PUBLIC, round, duffel });
  }
  // design §7.4, §7.5: the summary says how many went missing, never who; honesty after the split.
  const bank = state.bank - grabbedCoins;
  const after = events.reduce(applyEvent, state);
  events.push({ type: "roundResolved", visibility: factVisibility("bank", "missing", "honesty"), round, bank, taken, missing: taken - handedIn, honesty: honestyOf({ ...after, bank }) });

  // §4.2 step 8: the end check (a bust has already ended the game).
  const ended = busted ? gameEnded(state, events, "bust", lyingLow) : endCheck(state, events, round);
  if (ended) return [...events, ended];
  // §4.1, §10: the alibi window opens; the next round waits for it to close.
  return events;
}

/**
 * design §4.1, §10: `round`'s alibi window closes. Everyone who played it and posted no alibi is
 * shown in their real room, as a fact; then the next round starts.
 */
export function closeAlibi(state: GameState, round: unknown, draw: Draw): GameEvent[] | string {
  if (state.phase.kind !== "alibi" || round !== state.phase.round) return `the round ${show(round)} alibi window is not open`;
  const posted = new Set(state.log.flatMap((e) => (e.type === "said" && e.statement.round === round ? [e.statement.player] : [])));
  const real = new Map(state.log.flatMap((e) => (e.type === "coinsGrabbed" && e.round === round ? [[e.player, e.room] as const] : [])));
  // Seat order.
  const noAlibi = state.playerOrder.flatMap((p) => (!posted.has(p) && real.has(p) ? [{ player: p, room: real.get(p) as string }] : []));
  const closed: GameEvent = { type: "alibiWindowClosed", visibility: PUBLIC, round, noAlibi };
  return [closed, ...startRound(applyEvent(state, closed), round + 1, draw)];
}
