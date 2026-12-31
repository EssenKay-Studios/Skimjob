// The end of the game and who wins. core §6
import { describe, expect, it } from "vitest";
import type { ContentOverrides, GameState } from "./types";
import { all, coinsInGame, game, last, move, NO_RAIDS, play, run, timeout, totals } from "./play.testkit";

const outcome = (s: GameState) => last(s, "gameEnded").outcome;
/** 3 players, 14 coins: one round of 6 or more leaves fewer than 9. */
const small: ContentOverrides = { ...NO_RAIDS, bank: { coinsPerPlayer: 5 } };

describe("how it ends — core §6.1", () => {
  it("the bank below 3 per player: its last coins are split with the kitty, and count nothing in honesty", () => {
    const s = play(game(3, small), ["vault", "office", "office"]); // 15 - 7 = 8 left, kitty 1
    expect(last(s, "bankSplit")).toMatchObject({ coins: 8, cut: 3, kitty: 0 });
    expect([s.bank, s.kitty, totals(s)]).toEqual([0, 0, [5, 5, 5]]);
    expect(s.honesty).toEqual({ handedIn: 7, taken: 7 });
    expect(outcome(s)).toMatchObject({ result: "success", endedBy: "bankLow", winners: ["p0", "p1", "p2"] });
  });

  it("exactly 3 per player plays on", () => {
    const s = play(game(3, small), ["vault", "office", "lobby"]);
    expect([s.bank, s.phase.kind]).toEqual([9, "move"]);
  });

  it("a round in which no player took a coin; the bank stays as it is", () => {
    const s = play(game(3), ["rooftop", "security", "rooftop"]);
    expect(outcome(s)).toMatchObject({ result: "success", endedBy: "nobodyTook", winners: ["p0", "p1", "p2"] });
    expect([s.bank, all(s, "bankSplit")]).toEqual([48, []]);
    // Everyone missing every timer ends it the same way.
    expect(outcome(timeout(timeout(timeout(game(4))))).endedBy).toBe("nobodyTook");
  });

  it("coins lost to a raid were taken, so the game goes on", () => {
    expect(play(game(3), ["vault", "vault", "vault"]).phase).toEqual({ kind: "move", round: 2 });
  });

  it("there is no round cap", () => {
    let s = game(3, { ...NO_RAIDS, bank: { coinsPerPlayer: 16 } });
    for (let i = 0; i < 30; i++) s = play(s, ["lobby", "rooftop", "rooftop"]);
    expect([s.round, s.phase.kind]).toEqual([31, "move"]);
  });

  it("the game takes no command after its end", () => {
    const s = play(game(3), ["rooftop", "rooftop", "rooftop"]);
    expect(() => run(s, move("p0", "vault"))).toThrow(/game is over/);
  });
});

describe("who wins — core §6.2", () => {
  it("the highest total, kept coins included; everyone tied at the top", () => {
    const s = play(game(4, { ...NO_RAIDS, bank: { coinsPerPlayer: 5 } }), [["office", 1], ["office", 1], "vault", "vault"]);
    expect(outcome(s)).toMatchObject({ result: "success", winners: ["p0", "p1"] });
    expect(outcome(s).ranking).toEqual([
      { player: "p0", total: 5, publicTotal: 4, kept: 1 },
      { player: "p1", total: 5, publicTotal: 4, kept: 1 },
      { player: "p2", total: 4, publicTotal: 4, kept: 0 },
      { player: "p3", total: 4, publicTotal: 4, kept: 0 },
    ]);
  });

  it("honesty below 50% sinks the heist; exactly 50% does not", () => {
    // 3 of 6 handed in, then nobody takes a coin.
    const half = play(play(game(3, NO_RAIDS), [["vault", 3], "vault", "rooftop"]), ["rooftop", "rooftop", "rooftop"]);
    expect(outcome(half)).toMatchObject({ result: "success", winners: ["p0"] });
    const under = play(play(game(3, NO_RAIDS), [["vault", 3], ["vault", 1], "rooftop"]), ["rooftop", "rooftop", "rooftop"]);
    expect(outcome(under)).toMatchObject({ result: "failed", reason: "theft", endedBy: "nobodyTook", winners: [] });
    expect(outcome(under).ranking).toHaveLength(3);
  });

  it("a pocketed coin counts against honesty even if a vote takes it", () => {
    const s = play(game(3, NO_RAIDS), [["vault", 3], "lobby", "rooftop"], { p1: "p0" });
    expect(s.honesty).toEqual({ handedIn: 1, taken: 4 });
  });

  it("the line comes from content", () => {
    const s = play(play(game(3, { ...NO_RAIDS, honestyLine: 0.2 }), [["vault", 2], "rooftop", "rooftop"]), ["rooftop", "rooftop", "rooftop"]);
    expect(outcome(s).result).toBe("success");
    expect(coinsInGame(s)).toBe(48);
  });
});
