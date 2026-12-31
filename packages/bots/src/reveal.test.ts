// The end-of-game reveal summary over whole bot games (core §6.2): it adds
// up to the final ranking and shows every raid.
import { describe, expect, it } from "vitest";
import { revealSummary, viewFor, type GameConfig, type GameEvent } from "@skimjob/engine";
import { PERSONALITIES, type PersonalityId } from "./personalities";
import { createBots, runBotGame } from "./run";

const IDS: PersonalityId[] = ["careful", "light", "greedy"];

function config(n: number, seed: string, extra: Partial<GameConfig> = {}): GameConfig {
  return {
    seed,
    players: Array.from({ length: n }, (_, i) => ({ id: `r${i}`, name: `R${i}`, isBot: true })),
    job: "bank",
    ...extra,
  };
}

const play = (c: GameConfig) => runBotGame(c, createBots(c.players, (_, i) => PERSONALITIES[IDS[i % IDS.length] as PersonalityId], c.seed)).state;
const count = (log: readonly GameEvent[], f: (e: GameEvent) => boolean) => log.filter(f).length;

describe("reveal summary in whole bot games — core §6.2", () => {
  it("adds up to the ranking and shows every raid, for every viewer", () => {
    for (const [n, seed] of [
      [3, "rv-a"],
      [5, "rv-b"],
      [8, "rv-c"],
      [12, "rv-d"],
      [5, "rv-5-12"],
      [8, "rv-8-4"],
    ] as const) {
      const state = play(config(n, seed));
      expect(state.phase.kind).toBe("ended");
      for (const viewer of state.playerOrder) {
        const reveal = viewFor(state, viewer).reveal;
        if (!reveal) throw new Error("no reveal after the game");
        const log = reveal.log.map((e) => e.event);
        const { summary } = reveal;
        // core §6.2: built only from the viewer's own reveal log (so it can't leak past it).
        expect(summary).toEqual(revealSummary(log, reveal.outcome));
        // The totals over time end at each player's final total.
        const last = summary.rounds.at(-1)?.totals ?? {};
        for (const seat of summary.seats) expect(last[seat.player], `${seed} ${viewer} ${seat.player}`).toBe(seat.total);
        expect(summary.seats.map((s) => s.player)).toEqual(reveal.outcome.ranking.map((r) => r.player));
        expect(summary.rounds.flatMap((r) => r.raids).length).toBe(count(log, (e) => e.type === "roomRaided"));
      }
    }
  }, 120_000);
});
