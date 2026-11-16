// QA edge cases for the plain facts (design §19.3): the next-third count at
// exactly its lines (design §9.1: a third is gone at two-thirds or below), and
// rounds left never below zero at and past the round cap (design §6.2).
import { describe, expect, it } from "vitest";
import { createGame, viewFor, type GameConfig, type GameState } from "@skimjob/engine";
import { factsFor } from "./facts";

const config: GameConfig = {
  seed: "facts-qa",
  players: ["p0", "p1", "p2"].map((id) => ({ id, name: id.toUpperCase(), isBot: true })),
  job: "bank",
  eventsEnabled: false,
  voteVisibility: "hiddenThenRevealed",
};

const factsAt = (patch: Partial<GameState>) => factsFor(viewFor({ ...createGame(config), ...patch }, "p0"));

describe("plain facts QA — design §19.3", () => {
  it("coins to the next third: 1 just above a line, the next line once at it, null at one-third or below (design §9.1)", () => {
    const start = createGame(config).bankStart;
    const twoThirds = Math.floor((start * 2) / 3);
    const oneThird = Math.floor(start / 3);
    // The engine counts a third gone at bank * 3 <= start * 2: the line itself.
    expect(twoThirds * 3 <= start * 2 && (twoThirds + 1) * 3 > start * 2).toBe(true);
    expect(factsAt({ bank: start }).nextMeeting.bankToRegular).toBe(start - twoThirds);
    expect(factsAt({ bank: twoThirds + 1 }).nextMeeting.bankToRegular).toBe(1);
    expect(factsAt({ bank: twoThirds }).nextMeeting.bankToRegular).toBe(twoThirds - oneThird);
    expect(factsAt({ bank: oneThird + 1 }).nextMeeting.bankToRegular).toBe(1);
    expect(factsAt({ bank: oneThird }).nextMeeting.bankToRegular).toBeNull();
    expect(factsAt({ bank: 0 }).nextMeeting.bankToRegular).toBeNull();
  });

  it("rounds left: 0 at the round cap and never negative past it (design §6.2)", () => {
    const cap = createGame({ ...config, contentOverrides: { roundCap: 4 } });
    const at = (round: number) => factsFor(viewFor({ ...cap, round }, "p0")).roundsLeft;
    expect(at(3)).toBe(1);
    expect(at(4)).toBe(0);
    expect(at(5)).toBe(0);
  });
});
