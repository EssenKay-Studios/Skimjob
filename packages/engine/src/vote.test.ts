// The vote. core §3.4
import { describe, expect, it } from "vitest";
import type { GameState } from "./types";
import { all, coinsInGame, game, kept, last, NO_RAIDS, play, refusal, reveal, run, totals, vote } from "./play.testkit";

const cast = (player: string, target: unknown, round = 1) => ({ type: "castVote", player, round, target });

describe("casting a vote — core §3.4", () => {
  const s = reveal(game(4, NO_RAIDS), [["vault", 2], "vault", "office", "rooftop"]);

  it("one other player or a skip, once, in the vote step", () => {
    expect(refusal(s, cast("p0", "p0"))).toMatch(/yourself/);
    expect(refusal(s, cast("p0", "nobody"))).toMatch(/unknown player/);
    expect(refusal(s, cast("p0", undefined))).toMatch(/unknown player/);
    expect(refusal(s, cast("p0", "p1", 2))).toMatch(/not open/);
    expect(refusal(game(4), cast("p0", "p1"))).toMatch(/not open/);
    for (const target of ["p1", null]) expect(refusal(run(s, cast("p0", target)), cast("p0", "p2"))).toMatch(/already voted/);
  });

  it("is secret until the step ends, then public by name; skips are left out", () => {
    const three = run(s, cast("p1", "p0"), cast("p2", null), cast("p3", "p2"));
    expect(all(three, "voteCast").map((e) => e.visibility)).toEqual(["p1", "p2", "p3"].map((player) => ({ kind: "private", player })));
    expect(all(three, "voteLocked").every((e) => !("target" in e))).toBe(true);
    expect(all(three, "votesRevealed")).toEqual([]);
    const done = run(three, cast("p0", null)); // the last player ends the step
    expect(last(done, "votesRevealed").votes).toEqual([
      { voter: "p1", target: "p0", right: true, coins: 2 },
      { voter: "p3", target: "p2", right: false, coins: 1 },
    ]);
    expect(done.round).toBe(2);
  });
});

describe("a right vote — core §3.4", () => {
  it("takes the thief's coins this round and splits them; the remainder goes to the kitty", () => {
    // 5 handed in by p1 and p2, so 1 each and a kitty of 1.
    const s = play(game(4, NO_RAIDS), [["vault", 3], "vault", "office", "rooftop"], { p1: "p0", p3: "p0" });
    expect(last(s, "votesRevealed").caught).toEqual([{ player: "p0", coins: 3, kitty: 1 }]);
    expect(totals(s)).toEqual([1, 2, 1, 2]);
    expect(s.kitty).toBe(1 + 1);
    expect(kept(s)).toEqual([0, 0, 0, 0]);
    expect(coinsInGame(s)).toBe(64);
  });

  it("with more right voters than coins, all of them go to the kitty", () => {
    const s = play(game(4, NO_RAIDS), [["lobby", 1], "lobby", "lobby", "rooftop"], { p1: "p0", p2: "p0" });
    expect(last(s, "votesRevealed").votes.map((v) => [v.right, v.coins])).toEqual([[true, 0], [true, 0]]);
    expect(s.kitty).toBe(2 + 1);
  });

  it("the remainder is shared in the next round's split, not this one's (core §3.5)", () => {
    // 2 handed in + 1 from the vote would make 3 for a crew of 3.
    const s = play(game(3, NO_RAIDS), [["lobby", 1], "lobby", "lobby"], { p1: "p0", p2: "p0" });
    expect([totals(s), s.kitty]).toEqual([[0, 0, 0], 3]);
  });

  it("never touches coins kept in earlier rounds", () => {
    const once = play(game(3, NO_RAIDS), [["vault", 3], "lobby", "lobby"]);
    const caught = play(once, [["vault", 1], "lobby", "lobby"], { p1: "p0" });
    expect(kept(caught)).toEqual([3, 0, 0]);
  });
});

describe("a wrong vote — core §3.4", () => {
  const honest = ["lobby", "lobby", "rooftop"]; // 2 handed in: no share, so totals are vote payments and splits of the kitty
  const paid = (s: GameState) => last(s, "votesRevealed").votes.map((v) => v.coins);

  it("pays the named player 1, 2, then 3 for misses in a row, and may leave a total below zero", () => {
    let s = game(3, NO_RAIDS);
    const costs: number[] = [];
    for (let i = 0; i < 4; i++) {
      s = play(s, ["rooftop", "rooftop", "lobby"], { p0: "p1" });
      costs.push(...paid(s));
    }
    expect(costs).toEqual([1, 2, 3, 3]);
    expect(totals(s)).toEqual([1 - 9, 1 + 9, 1]);
    expect(coinsInGame(s)).toBe(48);
  });

  it("a right vote resets the count; a skip leaves it", () => {
    let s = play(game(3, NO_RAIDS), honest, { p0: "p1" });
    s = play(s, honest); // p0 skips
    expect(s.players.p0?.missStreak).toBe(1);
    s = play(s, honest, { p0: "p1" });
    expect(paid(s)).toEqual([2]);
    s = play(s, ["lobby", ["lobby", 1], "rooftop"], { p0: "p1" });
    expect(s.players.p0?.missStreak).toBe(0);
    s = play(s, honest, { p0: "p1" });
    expect(paid(s)).toEqual([1]);
  });

  it("each wrong voter pays by their own count, and a thief can be wrong too", () => {
    const s = play(game(3, NO_RAIDS), [["vault", 3], "lobby", "lobby"], { p0: "p1", p1: "p0", p2: "p1" });
    // p0 pays p1 and is caught for 3 by p1; p2 pays p1. Nothing divides from the 2 handed in.
    expect(last(s, "roundSettled").payments).toEqual({ p0: -1, p1: 1 + 3 + 1, p2: -1 });
    expect(totals(s)).toEqual([-1, 5, -1]);
  });

  it("the costs come from content", () => {
    let s = game(3, { ...NO_RAIDS, wrongVoteCosts: [0, 5] });
    for (const cost of [0, 5, 5]) {
      s = vote(reveal(s, honest), { p0: "p1" });
      expect(paid(s)).toEqual([cost]);
    }
  });
});
