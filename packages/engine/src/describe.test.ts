// describeEvent: one line for every event type. design §13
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
  // design §13: every event a ledger, case file or reveal can hold has a line.
  it.each(Object.values(sampleEvents) as GameEvent[])("describes $type", (event) => {
    expectSentence(describeEvent(event, asAna));
    expectSentence(describeEvent(event, asCyd));
  });

  it("speaks to the viewer as you", () => {
    expect(describeEvent(sampleEvents.coinsGrabbed, asAna)).toBe("Round 1, Vault: you grabbed 3 coins, 1 to the duffel and 2 pocketed.");
    // design §3.1 (owner, 19 Nov): Security's cameras name who was there and count the coins taken.
    expect(describeEvent(sampleEvents.roomWatched, { ...asAna, me: "ben" })).toBe("Round 1, on the cameras: Ana in the Vault, 3 coins taken.");
    expect(describeEvent({ ...sampleEvents.roomWatched, seen: [], taken: 1 }, { ...asAna, me: "ben" })).toBe("Round 1, on the cameras: nobody in the Vault, 1 coin taken.");
    expect(describeEvent(sampleEvents.coinsGrabbed, asCyd)).toBe("Round 1, Vault: Ana grabbed 3 coins, 1 to the duffel and 2 pocketed.");
    // design §10: alibis are said entries, true or not.
    const said = (statement: Extract<GameEvent, { type: "said" }>["statement"]): GameEvent => ({ type: "said", visibility: { kind: "public" }, statement });
    const alibi = said({ kind: "alibi", player: "ana", round: 1, room: "lobby" });
    expect(describeEvent(alibi, asAna)).toBe("You say you were in the Lobby in round 1.");
    expect(describeEvent(alibi, asCyd)).toBe("Ana says they were in the Lobby in round 1.");
    // design §10: the alibi window's close.
    expect(describeEvent(sampleEvents.alibiWindowClosed, asCyd)).toBe("Round 1's alibis are in.");
  });

  // design §5.1: a missed deadline shows the default move.
  it("says when the default move was made", () => {
    expect(describeEvent(sampleEvents.defaultMoveAssigned, { ...asAna, me: "ben" })).toBe(
      "You missed round 1's deadline: you lay low on the Rooftop, grabbing nothing.",
    );
  });

  it("gives the round summary, the split and the card (design §7.2–§7.4)", () => {
    expect(describeEvent(sampleEvents.roundResolved, asAna)).toBe("Round 1: 6 taken, 1 coin went missing, 58 coins left in the bank.");
    expect(describeEvent({ ...sampleEvents.roundResolved, missing: 2 }, asAna)).toBe("Round 1: 6 taken, 2 coins went missing, 58 coins left in the bank.");
    expect(describeEvent(sampleEvents.duffelSplit, asAna)).toBe("Round 1: the duffel split 2 each (share now 2, kitty 1).");
    expect(describeEvent(sampleEvents.eventFlipped, asAna)).toBe("Round 2 event: Lockdown (the Vault is closed).");
    expect(describeEvent(sampleEvents.auditReport, asAna)).toBe("Audit of round 6: Vault 4 reached the duffel.");
    expect(describeEvent({ ...sampleEvents.auditReport, duffel: { vault: 0, office: 0 } }, asAna)).toBe("Audit of round 6: no coins reached the duffel."); // design §13
  });

  // design §5: the public lines never name who acted.
  it("describes bells and raids", () => {
    expect(describeEvent(sampleEvents.bellsRung, asCyd)).toBe("Round 1 bells: Vault 4 bulbs.");
    expect(describeEvent({ ...sampleEvents.bellsRung, bells: { vault: 4, office: 1 } }, asCyd)).toBe("Round 1 bells: Vault 4 bulbs and Office 1 bulb.");
    expect(describeEvent(sampleEvents.roomRaided, asCyd)).toBe("Raid! The police hit the Vault in round 1 and seized 3 coins. It is taped off through round 3. Wanted 1.");
    expect(describeEvent(sampleEvents.bellsCooled, asCyd)).toBe("After round 1 the bells cooled: all dark.");
    expect(describeEvent({ ...sampleEvents.coinsGrabbed, duffel: 0, pocket: 0, seized: 3 }, asAna)).toBe("Round 1, Vault: you grabbed 3 coins, and the police seized them all.");
  });

  // design §3: every ending.
  it("describes every ending", () => {
    expect(describeEvent(sampleEvents.gameEnded, asCyd)).toBe("Job done! The crew got away with it: Ana wins.");
    expect(describeEvent(sampleEvents.gameEnded, asAna)).toBe("Job done! The crew got away with it: you win.");
    const ranking = sampleEvents.gameEnded.outcome.ranking;
    // design §5.5: a bust; only the Rooftop gets away.
    expect(describeEvent({ ...sampleEvents.gameEnded, outcome: { result: "failed", reason: "bust", escapees: [], ranking, winners: [] } }, asAna)).toBe(
      "Busted: Wanted hit the bust line and the heist failed; nobody was on the Rooftop; nobody wins.",
    );
    expect(describeEvent({ ...sampleEvents.gameEnded, outcome: { result: "failed", reason: "bust", escapees: ["ana"], ranking, winners: ["ana"] } }, asCyd)).toBe(
      "Busted: Wanted hit the bust line and the heist failed; Ana got away over the Rooftop; Ana wins.",
    );
    expect(describeEvent({ ...sampleEvents.gameEnded, outcome: { result: "failed", reason: "theft", ranking, winners: [], getaway: 0 } }, asAna)).toBe(
      "The heist was sunk by theft: under two-thirds of the coins taken reached the crew; nobody wins.",
    );
  });

});
