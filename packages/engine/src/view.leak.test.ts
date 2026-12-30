// Leak tests over real scripted games: 3, 5, 9 and 12 players, with the events
// deck on (design §13).
// After every command, for every player:
//  - the ledger holds only public events, the case file only their own, and
//    together they are exactly what canSee() allows during the game;
//  - changing, removing or adding anything hidden from them (other players'
//    stashes and moves, the seed and RNG, hidden events) leaves their view
//    identical, so nothing hidden — not even a count — leaks;
//  - after the game the reveal opens everything.
// design §5.1, §13, §18
import { isDeepStrictEqual } from "node:util";
import { describe, expect, it } from "vitest";
import type { GameConfig, GameEvent, GameState, LoggedEvent, Move, PlayerId, PlayerState, PlayerView } from "./types";
import { REVEAL, canSee, privateTo } from "./types";
import { EVENT_DECK, BANK_JOB } from "@skimjob/content";
import { createGame } from "./setup";
import { handleCommand } from "./handle";
import { viewFor } from "./view";
import { fullGrab } from "./grab.testkit";
import { PINNED_NUMBERS } from "./numbers.testkit";

function config(players: number): GameConfig {
  return {
    seed: `scrub-${players}`,
    players: Array.from({ length: players }, (_, i) => ({ id: `p${i}`, name: `P${i}`, isBot: i % 2 === 1 })),
    job: "bank",
    eventsEnabled: true,
    // design §5: bells ring, raids tape rooms off and Wanted rises, but no bust, so the script plays to the end.
    // The script's filler is the Lobby, so it keeps the pinned numbers (PINNED_NUMBERS).
    contentOverrides: { ...PINNED_NUMBERS, alarm: { ...PINNED_NUMBERS.alarm, bustStars: 99 } },
  };
}

const NO_COINS = new Set(["security", "rooftop"]);

/** A scripted game: rooms in turn, some pocketing, a Security watch, a missed move, some alibis true and some false. */
function playGame(players: number): GameState[] {
  let s = createGame(config(players));
  const ids = s.playerOrder;
  const states = [s];
  const over = (): boolean => s.phase.kind === "ended";
  const step = (command: unknown): void => {
    if (over()) return;
    const r = handleCommand(s, command);
    if (!r.ok) throw new Error(`rejected ${JSON.stringify(command)}: ${r.reason}`);
    s = r.state;
    states.push(s);
  };
  for (let round = 1; round <= BANK_JOB.roundCap && !over(); round++) {
    ids.forEach((id, i) => {
      if (round % 2 === 1 && i === ids.length - 1 && players > 2) return; // misses the deadline
      const open = s.rooms.filter((r) => !Object.hasOwn(s.taped, r) && r !== s.card?.room && !NO_COINS.has(r));
      if (i === 0 && s.rooms.includes("security") && s.card?.room !== "security" && !Object.hasOwn(s.taped, "security")) {
        step({ type: "submitMove", player: id, move: { ...fullGrab("security"), watch: open[round % open.length] } });
        return;
      }
      const room = open[(i + round) % open.length] as string;
      step({ type: "submitMove", player: id, move: fullGrab(room, (i + round) % 3 === 0 ? 1 : 0, PINNED_NUMBERS) });
    });
    step({ type: "advance", deadline: { kind: "round", round } });
    if (over()) break;
    // design §10: some post an alibi (every other one a lie), the rest are shown where they were.
    ids.forEach((id, i) => {
      if (i % 3 === 2) return;
      step({ type: "postAlibi", player: id, round, room: s.rooms[(i + round) % s.rooms.length] });
    });
    step({ type: "advance", deadline: { kind: "alibi", round } });
  }
  return states;
}

const owned = (e: GameEvent, viewer: PlayerId): boolean => e.visibility.kind === "private" && e.visibility.player === viewer;

/**
 * The state with everything hidden from `viewer` changed: other players'
 * private fields, their moves, the seed and RNG, and the log's hidden events
 * (removed, and junk ones added). After the game nothing is hidden.
 */
function scrub(state: GameState, viewer: PlayerId): GameState {
  if (state.phase.kind === "ended") return state;
  const other = state.playerOrder.find((id) => id !== viewer) as PlayerId;
  const junk: GameEvent[] = [
    { type: "rngAdvanced", visibility: REVEAL, words: [9, 9, 9, 9] },
    { type: "coinsGrabbed", visibility: privateTo(other), player: other, round: 1, room: "vault", duffel: 0, pocket: 3, seized: 0 },
    { type: "coinsGrabbed", visibility: privateTo(other), player: other, round: 1, room: "vault", duffel: 0, pocket: 0, seized: 3 },
    { type: "roomSighting", visibility: privateTo(other), player: other, round: 1, room: "vault", others: [viewer] },
  ];
  const log = state.log.filter((e) => canSee(e.visibility, viewer, false)).flatMap((e) => [e, ...junk]);
  const players = Object.fromEntries(
    Object.entries(state.players).map(([id, p]): [string, PlayerState] => [id, id === viewer ? p : { ...p, stash: p.stash + 101, consecutiveMissedMoves: 5 }]),
  );
  // Who has locked in is public (owner decision, 2 Nov: `moveLocked`, design §5.1); what they picked is not.
  const moves: Record<PlayerId, Move> = {};
  for (const id of state.playerOrder) {
    if (!Object.hasOwn(state.moves, id)) continue;
    moves[id] = id === viewer ? (state.moves[id] as Move) : { room: "vault", duffel: 0, pocket: 3 };
  }
  return { ...state, config: { ...state.config, seed: "scrubbed" }, rng: { words: [1, 2, 3, 4] }, players, moves, log };
}

/** The same events (equal, since views are copies) in the same order, numbered 0, 1, 2, … */
const sameEvents = (logged: readonly LoggedEvent[], events: readonly GameEvent[]): boolean =>
  logged.length === events.length && logged.every((e, i) => isDeepStrictEqual(e.event, events[i]) && e.seq === i);

function checkView(state: GameState, viewer: PlayerId, view: PlayerView): void {
  // design §13: ledger = public; case file = yours.
  // (One expect per check, not per event: expect() is slow over ~400 states × 12 players.)
  expect(view.ledger.every(({ event }) => event.visibility.kind === "public")).toBe(true);
  expect(view.caseFile.every(({ event }) => owned(event, viewer))).toBe(true);
  // Together exactly what canSee allows during the game, in log order, numbered without gaps.
  const merged = [...view.ledger, ...view.caseFile].sort((a, b) => a.seq - b.seq);
  expect(sameEvents(merged, state.log.filter((e) => canSee(e.visibility, viewer, false)))).toBe(true);
  // Own fields come from your own state.
  expect(view.me.stash).toBe((state.players[viewer] as PlayerState).stash);
  expect(view.players.map((p) => p.id)).toEqual(state.playerOrder.filter((id) => id !== viewer));
  // design §13: the reveal opens every room and split, only once the game has ended.
  if (state.phase.kind !== "ended") expect(view.reveal).toBeNull();
  else expect(sameEvents(view.reveal?.log ?? [], state.log)).toBe(true);
}

describe("no leaks in real games — design §17.2, §13", () => {
  const seenTypes = new Set<string>();
  const seenCards = new Set<string>();

  it.each([3, 5, 9, 12])("%i players", (players) => {
    const states = playGame(players);
    const final = states[states.length - 1] as GameState;
    expect(final.phase.kind).toBe("ended");
    for (const e of final.log) seenTypes.add(e.type);
    for (const e of final.log) if (e.type === "eventFlipped") seenCards.add(e.card);
    for (const state of states) {
      for (const viewer of state.playerOrder) {
        const view = viewFor(state, viewer);
        checkView(state, viewer, view);
        // JSON, not toEqual: same check, much faster over ~400 states × 12 players.
        expect(JSON.stringify(viewFor(scrub(state, viewer), viewer)), `scrubbed view for ${viewer}`).toBe(JSON.stringify(view));
      }
    }
  }, 30_000);

  it("the games above reach every event type and every event card (design §5, §7, §10, §13)", () => {
    for (const t of ["moveSubmitted", "defaultMoveAssigned", "roomWatched", "roomSighting", "said", "alibiWindowClosed", "gameEnded"]) expect(seenTypes, t).toContain(t);
    for (const t of ["bellsRung", "roomRaided", "bellsCooled", "duffelSplit", "roundResolved", "eventFlipped", "auditReport"]) expect(seenTypes, t).toContain(t);
    for (const c of EVENT_DECK) expect(seenCards, c).toContain(c);
  });
});
