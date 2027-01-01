// describeEvent: one line for every event type.
import type { GameEvent } from "./index";
import { describe, expect, it } from "vitest";
import { sampleEvents } from "./types/samples";
import { describeEvent } from "./describe";

const NAMES: Record<string, string> = { ana: "Ana", ben: "Ben" };
const asAna = { me: "ana", name: (p: string) => NAMES[p] ?? p };
const asCyd = { me: "cyd", name: (p: string) => NAMES[p] ?? p };

/**
 * A line is a real sentence: capitalised, no leaked placeholders, and not the
 * exhaustive switch's fallback (the bare type or kind name, one word).
 */
function expectSentence(text: string) {
  expect(text.length).toBeGreaterThan(8);
  expect(text).toMatch(/^[A-Z0-9]/);
  expect(text).toMatch(/ /);
  expect(text).toMatch(/[.!]$/);
  expect(text).not.toMatch(/undefined|null|NaN|\[object|\bana\b|\bben\b/);
}

describe("describeEvent", () => {
  // Every event a ledger, case file or reveal can hold has a line.
  it.each(Object.values(sampleEvents) as GameEvent[])("describes $type", (event) => {
    expectSentence(describeEvent(event, asAna));
    expectSentence(describeEvent(event, asCyd));
  });

  it("speaks to the viewer as you", () => {
    expect(describeEvent(sampleEvents.coinsTaken, asAna)).toBe("Round 1, Vault: you took 3 coins, 1 to the duffel and 2 pocketed.");
    expect(describeEvent(sampleEvents.coinsTaken, asCyd)).toBe("Round 1, Vault: Ana took 3 coins, 1 to the duffel and 2 pocketed.");
    expect(describeEvent({ ...sampleEvents.coinsTaken, duffel: 0, pocket: 0, lost: 3 }, asAna)).toBe("Round 1, Vault: you lost 3 coins to the raid.");
    expect(describeEvent(sampleEvents.moveSubmitted, asAna)).toBe("You picked the Vault for round 1, pocketing 2, hired hands in the Office and the Lobby.");
    expect(describeEvent(sampleEvents.alibiPosted, asCyd)).toBe("Ana says they were in the Office in round 1.");
    expect(describeEvent(sampleEvents.voteCast, asAna)).toBe("Ben voted for you in round 1.");
    expect(describeEvent({ ...sampleEvents.voteCast, target: null }, asAna)).toBe("Ben skipped round 1's vote.");
  });

  // core §4: a tick never says what was chosen, a skipped vote included.
  it("the ticks say only that a player has acted", () => {
    expect(describeEvent(sampleEvents.moveLocked, asCyd)).toBe("Ana locked in a move for round 1.");
    expect(describeEvent(sampleEvents.alibiLocked, asCyd)).toBe("Ana locked in an alibi for round 1.");
    expect(describeEvent(sampleEvents.voteLocked, asCyd)).toBe("Ben locked in a vote for round 1.");
  });

  it("describes the reveal, Security's report and a raid (core §3.3, §5.2)", () => {
    expect(describeEvent(sampleEvents.roundRevealed, asCyd)).toBe("Round 1: handed in: Ana 1 and Ben 0. Bodies: Vault 1, Office 1, Lobby 1, Security 0 and Rooftop 2.");
    expect(describeEvent(sampleEvents.roomWatched, { ...asAna, me: "ben" })).toBe("Round 1, on the cameras: Ana in the Vault.");
    expect(describeEvent({ ...sampleEvents.roomWatched, seen: [] }, { ...asAna, me: "ben" })).toBe("Round 1, on the cameras: nobody in the Vault.");
    expect(describeEvent(sampleEvents.roomRaided, asCyd)).toBe("Raid! The police hit the Vault in round 1, caught Ana and took 3 coins. It is closed through round 3. Wanted 1.");
    expect(describeEvent(sampleEvents.handsArrested, asCyd)).toBe("Ben's hired hand was arrested in round 1 and will sit out the next one.");
  });

  it("describes the votes and the settle (core §3.4, §3.5)", () => {
    expect(describeEvent(sampleEvents.votesRevealed, asAna)).toBe("Round 1 votes: you named Ben (wrong, paid 1) and Ben named you (right, won 2).");
    expect(describeEvent({ ...sampleEvents.votesRevealed, votes: [], caught: [] }, asAna)).toBe("Round 1: nobody named anyone.");
    expect(describeEvent(sampleEvents.roundSettled, asAna)).toBe("Round 1: 1 handed in, 1 each. Kitty 1.");
    expect(describeEvent(sampleEvents.coinsCounted, asAna)).toBe("Round 1: 3 coins taken from the bank, 1 reached the duffel. 61 coins left in the bank.");
    expect(describeEvent(sampleEvents.pocketKept, asAna)).toBe("Round 1: you kept 2 coins, 5 in all.");
    expect(describeEvent({ ...sampleEvents.pocketKept, coins: 0 }, asCyd)).toBe("Round 1: the coins Ana pocketed were caught.");
    expect(describeEvent(sampleEvents.bellsCooled, asCyd)).toBe("After round 1 the bells cooled: all dark.");
  });

  // core §6.2
  it("describes every ending", () => {
    const end = sampleEvents.gameEnded;
    expect(describeEvent(end, asCyd)).toBe("Job done! The crew got away with it: Ana wins.");
    expect(describeEvent(end, asAna)).toBe("Job done! The crew got away with it: you win.");
    const { ranking } = end.outcome;
    const bust = (players: string[]): GameEvent => ({ ...end, outcome: { result: "failed", reason: "bust", endedBy: "bust", escapees: players, ranking, winners: players } });
    expect(describeEvent(bust([]), asAna)).toBe("Busted: Wanted hit the bust line and the heist failed; nobody was on the Rooftop; nobody wins.");
    expect(describeEvent(bust(["ana"]), asCyd)).toBe("Busted: Wanted hit the bust line and the heist failed; Ana got away over the Rooftop; Ana wins.");
    expect(describeEvent({ ...end, outcome: { result: "failed", reason: "theft", endedBy: "bankLow", ranking, winners: [] } }, asAna)).toBe(
      "The heist was sunk by theft: the crew handed in too little of what it took; nobody wins.",
    );
  });
});
