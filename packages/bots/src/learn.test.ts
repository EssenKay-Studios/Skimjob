// Learn the game (design §14): the bots play a whole guided game by the same
// rules, on its small bank.
import { describe, expect, it } from "vitest";
import type { GameConfig } from "@skimjob/engine";
import { PERSONALITIES } from "./personalities";
import { createBots, runBotGame } from "./run";

const config = (seed: string): GameConfig => ({
  seed,
  players: Array.from({ length: 4 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, isBot: true })),
  job: "bank",
  ruleset: "learn",
});

describe("a Learn the game crew — design §14", () => {
  it("finishes within 6 rounds with no refused command", () => {
    for (let i = 0; i < 20; i++) {
      const c = config(`learn-${i}`);
      const { state, rejections } = runBotGame(c, createBots(c.players, () => PERSONALITIES.light, `bots-${i}`));
      expect(state.phase.kind, c.seed).toBe("ended");
      expect(rejections, c.seed).toEqual([]);
      expect(state.round, c.seed).toBeLessThanOrEqual(6);
    }
  });
});
