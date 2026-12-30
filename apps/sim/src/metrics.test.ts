// Balance metric definitions. design §17.4 "Balance metrics and rough targets"
import { describe, expect, it } from "vitest";
import {
  groupWins,
  bustRate,
  raidMetrics,
  pocketBand,
  rate,
  successRate,
  summarize,
  theftRate,
  wholeCrewWin,
} from "./metrics";
import { gameRec, seat } from "./testkit";

const failed = (reason: "bust" | "theft", over = {}) => gameRec({ result: "failed", reason, ...over });

describe("success, failure, busts and raids — design §21 (success 55–70%, G2 raids, G3 busts 8–20%, G4 stalls)", () => {
  it("success rate is successes ÷ games", () => {
    expect(successRate([gameRec(), gameRec(), failed("theft"), failed("bust")])).toBe(0.5);
    expect(successRate([])).toBeNull();
  });
  it("bust rate is busts ÷ games", () => {
    expect(bustRate([gameRec(), failed("bust"), failed("theft"), gameRec()])).toBe(0.25);
    expect(bustRate([])).toBeNull();
  });
  it("raids per game, games with a raid, and Rooftop stalls per round played", () => {
    const m = raidMetrics([gameRec({ raids: 3, stalls: 1, endedRound: 9 }), gameRec({ raids: 0, stalls: 0, endedRound: 3 }), gameRec({ raids: 1, stalls: 2, endedRound: 6 })]);
    expect(m).toEqual({ perGame: 4 / 3, games: 2 / 3, stalls: 3 / 18 });
    expect(raidMetrics([])).toEqual({ perGame: null, games: null, stalls: null });
  });
  it("rate is null with nothing to divide", () => {
    expect(rate(1, 0)).toBeNull();
    expect(rate(1, 4)).toBe(0.25);
  });
});

describe("pocketing bands — design §17.4 (moderate beats honest, heavy loses)", () => {
  it("bands by pocketed ÷ grabbed: ≤10% honest, ≤40% moderate, more is heavy", () => {
    expect(pocketBand({ grabbed: 0, pocketed: 0 })).toBe("honest");
    expect(pocketBand({ grabbed: 30, pocketed: 3 })).toBe("honest");
    expect(pocketBand({ grabbed: 30, pocketed: 4 })).toBe("moderate");
    expect(pocketBand({ grabbed: 30, pocketed: 12 })).toBe("moderate");
    expect(pocketBand({ grabbed: 30, pocketed: 13 })).toBe("heavy");
  });
});

describe("group win rates — design §17.4 (each personality against 1 ÷ crew)", () => {
  const players = [seat({ id: "a", personality: "greedy" }), seat({ id: "b", personality: "honest" }), seat({ id: "c", personality: "greedy" }), seat({ id: "d", personality: "cautious" })];
  const games = [
    gameRec({ players: 4, playerRecords: players, winners: ["a"] }),
    gameRec({ players: 4, playerRecords: players, winners: ["b", "c"] }),
    failed("theft", { players: 4, playerRecords: players }),
  ];
  const byPersonality = groupWins(games, (p) => p.personality);

  it("counts seats, shares joint wins, and compares successful games with the fair share", () => {
    // greedy: 6 seats (2 per game), credit 1 + 0.5; in successes 4 seats.
    expect(byPersonality.greedy).toEqual({ seats: 6, winRate: 1.5 / 6, successSeats: 4, successWinShare: 1.5 / 4, fairShare: 0.25, deltaPp: 12.5 });
    expect(byPersonality.honest?.successWinShare).toBe(0.25);
    expect(byPersonality.honest?.deltaPp).toBe(0);
    expect(byPersonality.cautious).toMatchObject({ seats: 3, winRate: 0, successWinShare: 0, deltaPp: -25 });
  });

  it("all seats' win shares in successful games add up to one win per game", () => {
    const total = Object.values(byPersonality).reduce((t, g) => t + (g.successWinShare ?? 0) * g.successSeats, 0);
    expect(total).toBeCloseTo(2);
  });

  it("a key of null leaves the seat out", () => {
    const out = groupWins(games, (p) => (p.personality === "cautious" ? null : p.personality));
    expect(Object.keys(out)).toEqual(["greedy", "honest"]);
  });

  it("fair share follows the crew size of each seat's game", () => {
    const g = groupWins([gameRec({ players: 2, playerRecords: [seat({ id: "a" })], winners: ["a"] }), gameRec({ players: 4, playerRecords: [seat({ id: "a" })] })], () => "x");
    expect(g.x?.fairShare).toBeCloseTo((0.5 + 0.25) / 2);
  });
});

describe("sunk by theft and cap stalls — design §21 G4, G8", () => {
  it("theft rate is games sunk by theft ÷ games (reported)", () => {
    expect(theftRate([gameRec(), failed("theft"), failed("bust"), gameRec()])).toBe(0.25);
    expect(theftRate([])).toBeNull();
  });
  it("cap stalls are games that ended at the cap with over a quarter of the bank left ÷ games", () => {
    const s = summarize([gameRec({ capWithBankLeft: true }), gameRec(), gameRec(), gameRec()]);
    expect(s.overall.capStalls).toBe(0.25);
    expect(s.overall.theftRate).toBe(0);
  });
});

describe("event cards — design §13", () => {
  it("is cards flipped ÷ rounds from round 2; null with no such rounds", () => {
    expect(summarize([gameRec({ cards: 3, endedRound: 6 }), gameRec({ cards: 1, endedRound: 6 })]).overall.cardRate).toBe(0.4);
    expect(summarize([gameRec({ endedRound: 1 })]).overall.cardRate).toBeNull();
  });
});

describe("whole-crew wins — design §8.2, §21 G6", () => {
  it("a success every player won is a whole-crew win; the rate is over successful games only", () => {
    const all = gameRec({ players: 3, winners: ["a", "b", "c"] });
    expect([wholeCrewWin(all), wholeCrewWin(gameRec({ players: 3, winners: ["a"] })), wholeCrewWin(failed("bust", { players: 3, winners: ["a", "b", "c"] }))]).toEqual([true, false, false]);
    expect(summarize([all, gameRec({ players: 3, winners: ["a"] }), failed("theft", { players: 3 })]).overall.wholeCrewRate).toBe(0.5);
    expect(summarize([failed("theft")]).overall.wholeCrewRate).toBeNull();
  });
});

describe("summarize — broken down by player count (design §17.4)", () => {
  it("has one entry per player count plus the overall numbers", () => {
    const s = summarize([gameRec({ players: 6 }), gameRec({ players: 2 }), failed("bust", { players: 6 })]);
    expect(Object.keys(s.byPlayers)).toEqual(["2", "6"]);
    expect(s.byPlayers[6]?.successRate).toBe(0.5);
    expect(s.byPlayers[2]?.successRate).toBe(1);
    expect(s.overall.games).toBe(3);
    expect(s.overall.bustRate).toBe(1 / 3);
  });
});

