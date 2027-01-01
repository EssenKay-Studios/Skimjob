// Leak tests over real scripted games: 3, 5, 9 and 14 players.
// After every command, for every player:
//  - the ledger holds only public events, the case file only their own, and
//    together they are exactly what canSee() allows during the game;
//  - changing, removing or adding anything hidden from them (scrub.testkit.ts)
//    leaves their view identical, so nothing hidden — not even a count — leaks;
//  - after the game the reveal opens everything.
// core §4
import { isDeepStrictEqual } from "node:util";
import { describe, expect, it } from "vitest";
import type { GameEvent, GameState, LoggedEvent, PlayerId, PlayerState, PlayerView } from "./types";
import { canSee } from "./types";
import { createGame } from "./setup";
import { handleCommand } from "./handle";
import { isClosed } from "./bells";
import { viewFor } from "./view";
import { config, game, move, NO_RAIDS, reveal, run, type Play } from "./play.testkit";
import { scrub } from "./scrub.testkit";

/** A scripted game: rooms in turn, some pocketing, a Security watch, hired hands, missed steps, lies, right and wrong votes, raids. */
function playGame(players: number): GameState[] {
  // Raids happen, but no bust, so the script plays until the bank runs low.
  let s = createGame(config(players, { alarm: { bulbs: Math.max(4, players - 2), bustStars: 99 } }));
  const states = [s];
  const step = (command: unknown): void => {
    const r = handleCommand(s, command);
    if (!r.ok) throw new Error(`refused ${JSON.stringify(command)}: ${r.reason}`);
    s = r.state;
    states.push(s);
  };
  while (s.phase.kind !== "ended") {
    const { round } = s;
    const open = s.rooms.filter((r) => !isClosed(s, r));
    const coinRooms = open.filter((r) => r !== "security" && r !== "rooftop");
    /** Everyone acts in the open step, then its timer runs out if anyone is missing; the last seat misses its timer every few rounds. */
    const each = (kind: "move" | "alibi" | "vote", missEvery: number, command: (id: PlayerId, i: number) => unknown): void => {
      s.playerOrder.forEach((id, i) => {
        if (s.phase.kind !== kind || s.round !== round || s.raided.includes(id)) return;
        if (i === players - 1 && round % missEvery === 0) return;
        step(command(id, i));
      });
      if (s.phase.kind === kind && s.round === round) step({ type: "advance", deadline: { kind, round } });
    };
    each("move", 3, (id, i) => {
      const hands = Array.from({ length: s.players[id]?.hands ?? 0 }, (_, h) => open[(i + h + round) % open.length] as string);
      if (i === 0 && round % 2 === 1 && open.includes("security")) return move(id, ["security", 0, hands, coinRooms[round % coinRooms.length] as string]);
      return move(id, [coinRooms[(i + round) % coinRooms.length] as string, (i + round) % 3 === 0 ? 1 : 0, hands]);
    });
    each("alibi", 4, (id, i) => ({ type: "postAlibi", player: id, round, room: i % 2 === 0 ? s.moves[id]?.room : s.rooms[(i + round) % s.rooms.length] }));
    each("vote", 5, (id, i) => {
      const targets = s.playerOrder.filter((p) => p !== id && !s.raided.includes(p));
      return { type: "castVote", player: id, round, target: i % 4 === 3 ? null : targets[(i + round) % targets.length] };
    });
  }
  return states;
}

const owned = (e: GameEvent, viewer: PlayerId): boolean => e.visibility.kind === "private" && e.visibility.player === viewer;

/** The same events (equal, since views are copies) in the same order, numbered 0, 1, 2, … */
const sameEvents = (logged: readonly LoggedEvent[], events: readonly GameEvent[]): boolean =>
  logged.length === events.length && logged.every((e, i) => isDeepStrictEqual(e.event, events[i]) && e.seq === i);

function checkView(state: GameState, viewer: PlayerId, view: PlayerView): void {
  // One expect per check, not per event: expect() is slow over many states × players.
  expect(view.ledger.every(({ event }) => event.visibility.kind === "public")).toBe(true);
  expect(view.caseFile.every(({ event }) => owned(event, viewer))).toBe(true);
  // Together exactly what canSee allows during the game, in log order, numbered without gaps.
  const merged = [...view.ledger, ...view.caseFile].sort((a, b) => a.seq - b.seq);
  expect(sameEvents(merged, state.log.filter((e) => canSee(e.visibility, viewer, false)))).toBe(true);
  // Own fields come from your own state.
  const me = state.players[viewer] as PlayerState;
  expect([view.me.total, view.me.kept, view.me.hands]).toEqual([me.total, me.kept, me.hands]);
  expect(view.players.map((p) => p.id)).toEqual(state.playerOrder.filter((id) => id !== viewer));
  // core §4: everything is revealed only at the end.
  if (state.phase.kind !== "ended") expect(view.reveal).toBeNull();
  else expect(sameEvents(view.reveal?.log ?? [], state.log)).toBe(true);
}

describe("no leaks in real games — core §4", () => {
  const seenTypes = new Set<string>();

  it.each([3, 5, 9, 14])("%i players", (players) => {
    const states = playGame(players);
    for (const e of states.at(-1)?.log ?? []) seenTypes.add(e.type);
    for (const state of states) {
      for (const viewer of state.playerOrder) {
        const view = viewFor(state, viewer);
        checkView(state, viewer, view);
        // JSON, not toEqual: same check, much faster.
        expect(JSON.stringify(viewFor(scrub(state, viewer), viewer)), `scrubbed view for ${viewer}`).toBe(JSON.stringify(view));
      }
    }
  }, 30_000);

  it("the games above reach every event a round can log", () => {
    expect([...seenTypes].sort()).toEqual(
      [
        "gameCreated", "rngSeeded", "roomsSet", "bankFilled", "roundStarted",
        "moveLocked", "moveSubmitted", "defaultMoveAssigned", "movesClosed", "alibiLocked", "alibiPosted",
        "roundRevealed", "coinsTaken", "roomRaided", "handsArrested", "roomWatched", "coinsCounted",
        "voteLocked", "voteCast", "votesRevealed", "roundSettled", "pocketKept", "bellsCooled", "bankSplit", "gameEnded",
      ].sort(),
    );
  });
});

describe("two different rounds that look the same — core §4", () => {
  /** p0's view before the vote and after a round of `plays`, p1 and p2 claiming the same rooms either way. */
  const views = (plays: readonly Play[], handsPerPlayer = 0): PlayerView[] => {
    const revealed = reveal(game(4, { ...NO_RAIDS, handsPerPlayer }), plays, { p1: "vault", p2: "vault" });
    const settled = run(revealed, { type: "advance", deadline: { kind: "vote", round: 1 } });
    return [viewFor(revealed, "p0"), viewFor(settled, "p0")];
  };
  it("who was in which room, and so who pocketed", () => {
    const one = views(["lobby", ["vault", 1], "office", "rooftop"]);
    const two = views(["lobby", "office", ["vault", 1], "rooftop"]);
    expect(one).toEqual(two);
    // The totals are public before the vote: a coin is missing, but not whose.
    expect(one[0]?.ledger.slice(-2).map((e) => e.event)).toMatchObject([
      { type: "roundRevealed", handIns: { p1: 2, p2: 2 } },
      { type: "coinsCounted", taken: 6, handedIn: 5 },
    ]);
    expect(one[0]).toMatchObject({ bank: 58, honesty: { handedIn: 5, taken: 6 } });
  });

  it("whose hired hand stood where, or that a body is a hired hand", () => {
    const one = views([["lobby", 0, ["lobby"]], ["office", 0, ["vault"]], ["office", 0, ["lobby"]], ["rooftop", 0, ["rooftop"]]], 1);
    const two = views([["lobby", 0, ["lobby"]], ["office", 0, ["rooftop"]], ["office", 0, ["vault"]], ["rooftop", 0, ["lobby"]]], 1);
    expect(one).toEqual(two);
  });

  it("before the reveal: nothing but the ticks", () => {
    const before = (play: Play, alibi: string) => viewFor(run(game(3), move("p0", "lobby"), move("p2", "lobby"), move("p1", play), { type: "postAlibi", player: "p1", round: 1, room: alibi }), "p0");
    expect(before(["vault", 3], "office")).toEqual(before("rooftop", "rooftop"));
    expect(before("vault", "vault").lockedIn).toEqual(["p1"]);
  });

  it("a vote's target, until the step ends", () => {
    const open = reveal(game(3, NO_RAIDS), ["lobby", "vault", "vault"]);
    const after = (target: string | null) => viewFor(run(open, { type: "castVote", player: "p1", round: 1, target }), "p0");
    expect(after("p2")).toEqual(after(null));
  });
});
