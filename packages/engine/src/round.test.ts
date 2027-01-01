// The steps of a round: move, alibi, reveal, settle. core §3
import { describe, expect, it } from "vitest";
import type { GameState } from "./types";
import { handleCommand } from "./handle";
import { all, coinsInGame, game, kept, last, move, NO_RAIDS, play, refusal, reveal, run, timeout, totals, vote } from "./play.testkit";

const alibi = (player: string, room: string, round = 1) => ({ type: "postAlibi", player, round, room });
const submit = (player: string, m: Record<string, unknown>) => ({ type: "submitMove", player, move: m });

describe("the move — core §3.1", () => {
  const s = game(4, NO_RAIDS);

  it("the room decides the coins; the pocket is any part of them", () => {
    for (const [room, coins] of [["lobby", 1], ["office", 2], ["vault", 3]] as const) {
      for (let pocket = 0; pocket <= coins; pocket++) expect(handleCommand(s, move("p0", [room, pocket])).ok).toBe(true);
      expect(refusal(s, move("p0", [room, coins + 1]))).toMatch(/can't pocket/);
    }
    for (const room of ["security", "rooftop"]) expect(refusal(s, move("p0", [room, 1]))).toMatch(/can't pocket 1/);
  });

  it("refuses rooms not in this game and pockets that aren't a count", () => {
    expect(refusal(s, move("p0", "serverRoom"))).toBe("room serverRoom is not in this game"); // 5 or more players, core §2
    for (const pocket of [-1, 0.5, "1", null, undefined]) expect(refusal(s, submit("p0", { room: "vault", pocket }))).toMatch(/whole number/);
  });

  it("Security needs a coin room to watch, and no other room may watch", () => {
    for (const watch of [undefined, "security", "rooftop", "nowhere"]) expect(refusal(s, submit("p0", { room: "security", pocket: 0, watch }))).toMatch(/pick a coin room/);
    expect(refusal(s, submit("p0", { room: "vault", pocket: 0, watch: "office" }))).toMatch(/only watch a room from Security/);
  });

  it("a lock-in is final, public as a tick and private as a choice", () => {
    const locked = run(s, move("p0", ["vault", 2]));
    expect(refusal(locked, move("p0", "lobby"))).toMatch(/locked in/);
    expect(last(locked, "moveLocked")).toEqual({ type: "moveLocked", visibility: { kind: "public" }, player: "p0", round: 1 });
    expect(last(locked, "moveSubmitted").visibility).toEqual({ kind: "private", player: "p0" });
  });

  it("the step ends with the last move, and tells nothing about the round", () => {
    const three = run(s, move("p0", "vault"), move("p1", "vault"), move("p2", "vault"));
    expect(three.phase).toEqual({ kind: "move", round: 1 });
    const r = handleCommand(three, move("p3", "office"));
    expect(r.ok && r.state.phase).toEqual({ kind: "alibi", round: 1 });
    expect(r.ok && r.events.map((e) => e.type)).toEqual(["moveLocked", "moveSubmitted", "movesClosed"]);
  });

  it("a player who misses the timer sits on the Rooftop; two misses in a row are counted", () => {
    const missed = timeout(run(s, move("p0", "vault")));
    expect(missed.moves.p1).toEqual({ room: "rooftop", pocket: 0, hands: [] });
    expect(all(missed, "defaultMoveAssigned").map((e) => e.player)).toEqual(["p1", "p2", "p3"]);
    const next = timeout(run(timeout(timeout(missed)), move("p1", "vault")));
    expect(next.playerOrder.map((id) => next.players[id]?.consecutiveMissedMoves)).toEqual([1, 0, 2, 2]);
  });
});

describe("advance names the step it ends — core §3", () => {
  it("refuses any step or round but the open one", () => {
    let s: GameState = game(3, NO_RAIDS);
    const advance = (kind: string, round: number) => ({ type: "advance", deadline: { kind, round } });
    for (const open of ["move", "alibi", "vote"]) {
      if (open === "move") s = run(s, move("p0", "vault")); // somebody takes a coin, so the game goes on
      for (const kind of ["move", "alibi", "vote"]) if (kind !== open) expect(refusal(s, advance(kind, 1))).toMatch(/not pending/);
      expect(refusal(s, advance(open, 2))).toMatch(/not pending/);
      s = run(s, advance(open, 1));
    }
    expect(s.phase).toEqual({ kind: "move", round: 2 });
  });
});

describe("the alibi — core §3.2", () => {
  const moved = run(game(3, NO_RAIDS), move("p0", ["vault", 3]), move("p1", "office"), move("p2", "lobby"));

  it("any room in play, true or false, once, in its own step", () => {
    expect(refusal(moved, alibi("p0", "serverRoom"))).toMatch(/not in this game/);
    expect(refusal(moved, alibi("p0", "lobby", 2))).toMatch(/not open/);
    const said = run(moved, alibi("p0", "rooftop"));
    expect(refusal(said, alibi("p0", "vault"))).toMatch(/already posted/);
    expect(refusal(game(3), alibi("p0", "vault"))).toMatch(/not open/);
  });

  it("is only a tick to the others until the reveal", () => {
    const said = run(moved, alibi("p0", "lobby"));
    expect(last(said, "alibiPosted").visibility).toEqual({ kind: "private", player: "p0" });
    expect(last(said, "alibiLocked")).toEqual({ type: "alibiLocked", visibility: { kind: "public" }, player: "p0", round: 1 });
  });

  it("a player who misses the timer claims their real room", () => {
    const revealed = timeout(run(moved, alibi("p0", "lobby")));
    expect(last(revealed, "roundRevealed").alibis).toEqual({ p0: "lobby", p1: "office", p2: "lobby" });
  });
});

describe("the reveal — core §3.3", () => {
  const s = reveal(game(4, NO_RAIDS), [["vault", 2], "vault", ["office", 1], "rooftop"], { p0: "lobby" });

  it("makes the hand-ins, head-counts and alibis public together, and never who was where", () => {
    expect(last(s, "roundRevealed")).toEqual({
      type: "roundRevealed",
      visibility: { kind: "public" },
      round: 1,
      handIns: { p0: 1, p1: 3, p2: 1, p3: 0 },
      headCounts: { vault: 2, office: 1, lobby: 0, security: 0, rooftop: 1 },
      alibis: { p0: "lobby", p1: "vault", p2: "office", p3: "rooftop" },
      bells: { vault: 2, office: 1, lobby: 0, security: 0 },
    });
    expect(s.phase).toEqual({ kind: "vote", round: 1 });
  });

  it("tells each player only their own coins, and no sightings (core §4)", () => {
    expect(all(s, "coinsTaken").map((e) => [e.visibility, e.room, e.duffel, e.pocket])).toEqual([
      [{ kind: "private", player: "p0" }, "vault", 1, 2],
      [{ kind: "private", player: "p1" }, "vault", 3, 0],
      [{ kind: "private", player: "p2" }, "office", 1, 1],
      [{ kind: "private", player: "p3" }, "rooftop", 0, 0],
    ]);
    expect(all(s, "roomWatched")).toEqual([]);
  });

  it("counts the round's coins for everyone before the vote: the bank and the honesty meter move", () => {
    const honesty = { handedIn: 5, taken: 8 };
    expect(last(s, "coinsCounted")).toEqual({ type: "coinsCounted", visibility: { kind: "public" }, round: 1, taken: 8, handedIn: 5, bank: 56, honesty });
    expect([s.bank, s.honesty, coinsInGame(s)]).toEqual([56, honesty, 64]);
    const settled = vote(s);
    expect([settled.bank, settled.honesty, coinsInGame(settled)]).toEqual([56, honesty, 64]);
  });

  it("Security names the players in the watched room, to the watcher only, in time for the vote (core §4)", () => {
    const watched = reveal(game(4, NO_RAIDS), [["security", 0, [], "vault"], "vault", ["vault", 3], "office"]);
    expect(watched.phase.kind).toBe("vote");
    expect(all(watched, "roomWatched")).toEqual([
      { type: "roomWatched", visibility: { kind: "private", player: "p0" }, player: "p0", round: 1, room: "vault", seen: ["p1", "p2"] },
    ]);
  });
});

describe("settling — core §3.5", () => {
  it("splits the duffel equally, keeps the change in the kitty and adds it to the next split", () => {
    let s = play(game(4, NO_RAIDS), ["vault", "vault", "lobby", "rooftop"]); // 7 handed in
    expect([totals(s), s.kitty]).toEqual([[1, 1, 1, 1], 3]);
    s = play(s, ["office", "vault", "rooftop", "rooftop"]); // 5 and the kitty's 3
    expect(last(s, "roundSettled")).toMatchObject({ handedIn: 5, kittyIn: 3, cut: 2, kitty: 0 });
    expect([totals(s), s.kitty]).toEqual([[3, 3, 3, 3], 0]);
  });

  it("uncaught pocketed coins join the hidden kept total, told only to their owner", () => {
    let s = play(game(3, NO_RAIDS), [["vault", 3], ["office", 1], "rooftop"]);
    s = play(s, [["vault", 2], "rooftop", "lobby"]);
    expect(kept(s)).toEqual([5, 1, 0]);
    expect(all(s, "pocketKept").map((e) => [e.visibility, e.coins, e.kept])).toEqual([
      [{ kind: "private", player: "p0" }, 3, 3],
      [{ kind: "private", player: "p1" }, 1, 1],
      [{ kind: "private", player: "p0" }, 2, 5],
    ]);
    expect(coinsInGame(s)).toBe(48);
  });

  it("logs the steps in order, then starts the next round", () => {
    const before = reveal(game(3, NO_RAIDS), [["vault", 1], "office", "lobby"]);
    const after = vote(before, { p1: "p0" });
    expect(after.log.slice(before.log.length + 2).map((e) => e.type)).toEqual(["votesRevealed", "roundSettled", "pocketKept", "bellsCooled", "roundStarted"]);
    expect([after.phase, after.moves, after.alibis, after.votes]).toEqual([{ kind: "move", round: 2 }, {}, {}, {}]);
  });
});
