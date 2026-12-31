// The end-of-game reveal summary. core §4, §6.2
import { describe, expect, it } from "vitest";
import { viewFor } from "./view";
import type { ContentOverrides } from "./types";
import { game, move, play, reveal, run, timeout, vote } from "./play.testkit";

/** 3 players with 1 hired hand each, and a bank of 18 that runs low below 9. */
const crewGame = (o?: ContentOverrides) => game(3, { handsPerPlayer: 1, bank: { coinsPerPlayer: 6 }, ...o });

describe("the reveal summary — core §6.2", () => {
  let s = crewGame();
  s = vote(reveal(s, [["vault", 3, ["lobby"]], ["office", 0, ["vault"]], ["lobby", 1, ["rooftop"]]], { p0: "lobby" }), { p1: "p0", p2: "p1" });
  s = vote(timeout(timeout(run(s, move("p0", ["vault", 1, ["office"]]), move("p1", ["vault", 0, ["office"]])))));
  const summary = viewFor(s, "p2").reveal?.summary;

  it("shows every player's place, total and kept coins; equal totals share a place", () => {
    expect(s.phase.kind).toBe("ended");
    expect(summary?.seats.map((x) => [x.player, x.place, x.winner, x.kept])).toEqual([
      ["p1", 1, true, 0],
      ["p0", 2, false, 1],
      ["p2", 3, false, 1],
    ]);
    const tied = play(crewGame(), [["rooftop", 0, ["rooftop"]], ["rooftop", 0, ["rooftop"]], ["rooftop", 0, ["rooftop"]]]);
    expect(viewFor(tied, "p0").reveal?.summary.seats.map((x) => x.place)).toEqual([1, 1, 1]);
  });

  it("shows each round as it was: true rooms, pockets, what was caught, alibis and hired hands", () => {
    expect(summary?.rounds.map((r) => r.round)).toEqual([1, 2]);
    expect(summary?.rounds[0]?.moves).toEqual([
      { player: "p0", room: "vault", duffel: 0, pocket: 3, lost: 0, caught: 3, missed: false, alibi: "lobby", hands: ["lobby"] },
      { player: "p1", room: "office", duffel: 2, pocket: 0, lost: 0, caught: 0, missed: false, alibi: "office", hands: ["vault"] },
      { player: "p2", room: "lobby", duffel: 0, pocket: 1, lost: 0, caught: 0, missed: false, alibi: "lobby", hands: ["rooftop"] },
    ]);
    expect(summary?.rounds[0]?.votes).toHaveLength(2);
    expect(summary?.rounds[1]?.moves[2]).toMatchObject({ room: "rooftop", missed: true, alibi: "rooftop", hands: ["rooftop"] });
  });

  it("the totals after each round end at the final ranking", () => {
    expect(summary?.rounds[0]?.totals).toEqual({ p0: 0, p1: 3 + 1, p2: 1 - 1 });
    expect(summary?.rounds.at(-1)?.totals).toEqual(Object.fromEntries(summary?.seats.map((x) => [x.player, x.total]) ?? []));
  });

  it("a raid's round shows what was lost and who was in it", () => {
    const bust = reveal(crewGame({ alarm: { bulbs: 2, bustStars: 1 } }), [["vault", 2, ["vault"]], ["vault", 0, ["lobby"]], ["rooftop", 0, ["rooftop"]]]);
    const round = viewFor(bust, "p0").reveal?.summary.rounds[0];
    expect(round?.moves[0]).toMatchObject({ duffel: 0, pocket: 0, lost: 3 });
    expect(round?.raids.map((r) => r.players)).toEqual([["p0", "p1"]]);
    expect(round?.settled).toBeNull();
  });
});
