// The end-of-game reveal summary (design §8, §15.5).
import { describe, expect, it } from "vitest";
import type { GameConfig, GameEvent, Outcome, RankEntry } from "./types";
import { PUBLIC, privateTo } from "./types";
import { revealSummary } from "./reveal";
import { createGame } from "./setup";
import { viewFor } from "./view";

const started = (round: number): GameEvent => ({ type: "roundStarted", visibility: PUBLIC, round });
const rank = (player: string, stash: number): RankEntry => ({ player, stash });

/** A three-seat game. */
const SETUP: GameEvent[] = [
  {
    type: "gameCreated",
    visibility: PUBLIC,
    players: ["p0", "p1", "p2"].map((id) => ({ id, name: id, isBot: true })),
    job: "bank",
    ruleset: "simplified",
    eventsEnabled: false,
    contentVersion: "test",
    contentOverrides: null,
  },
];
const success = (ranking: RankEntry[]): Outcome => ({ result: "success", ranking, winners: [ranking[0]?.player ?? ""], getaway: 0 });

describe("reveal summary — design §13", () => {

  // design §3.3, §15.5: a missed move is played like any other and marked as missed.
  it("marks a default move as missed (design §3.3, §15.5)", () => {
    const grab = (p: string, room: string): GameEvent => ({ type: "coinsGrabbed", visibility: privateTo(p), player: p, round: 2, room, duffel: 1, pocket: 0, seized: 0 });
    const log: GameEvent[] = [
      ...SETUP,
      started(2),
      { type: "defaultMoveAssigned", visibility: privateTo("p2"), player: "p2", round: 2, move: { room: "lobby", duffel: 1, pocket: 0 } },
      grab("p0", "office"),
      grab("p2", "lobby"),
    ];
    const round = revealSummary(log, success([rank("p0", 0)])).rounds.find((r) => r.round === 2);
    expect(round?.moves.map((m) => [m.player, m.room, m.missed])).toEqual([
      ["p0", "office", false],
      ["p2", "lobby", true],
    ]);
  });

  it("says who won and why: the top group on a success, nobody on a failure by theft (design §8)", () => {
    const tied = [rank("p0", 5), rank("p1", 5), rank("p2", 1)];
    expect(revealSummary(SETUP, { result: "success", ranking: tied, winners: ["p0", "p1"], getaway: 0 }).ending).toMatchObject({ topGroup: ["p0", "p1"], why: "success" });
    const nobody = revealSummary(SETUP, { result: "failed", reason: "theft", ranking: tied, winners: [], getaway: 0 });
    expect(nobody.ending).toEqual({ result: "failed", reason: "theft", topGroup: ["p0", "p1"], winners: [], why: "failedNobody" });
    expect(nobody.seats.map((x) => [x.place, x.topGroup, x.winner])).toEqual([
      [1, true, false],
      [2, true, false],
      [3, false, false],
    ]);
  });
});

describe("reveal summary leaks nothing — design §13, §17.2", () => {

  it("is not in any view before the game ends", () => {
    const cfg: GameConfig = {
      seed: "reveal-null",
      players: [0, 1, 2, 3].map((i) => ({ id: `p${i}`, name: `P${i}`, isBot: false })),
      job: "bank",
      eventsEnabled: true,
    };
    const state = createGame(cfg);
    for (const p of state.playerOrder) expect(viewFor(state, p).reveal).toBeNull();
  });
});
