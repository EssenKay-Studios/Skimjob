// The content text (design §20): every room has a line, the
// numbers in the lines match the data, and infoText finds what an InfoTip asks for.
import { describe, expect, it } from "vitest";
import {
  aboutFor,
  BANK_JOB,
  ROOM_TEXT,
  TERMS,
  TIPS,
  infoText,
  lineText,
  lineWords,
  termsFor,
} from "./index";

const oneLine = (s: string) => !s.includes("\n") && s.trim() === s && s.length > 0;

describe("room text — design §20.1", () => {
  it("has a line for every room and no other", () => {
    expect(Object.keys(ROOM_TEXT).sort()).toEqual(Object.keys(BANK_JOB.rooms).sort());
  });

  it("says the room's real coin count", () => {
    for (const [id, room] of Object.entries(BANK_JOB.rooms)) {
      const said = ROOM_TEXT[id]?.match(/^(\d) coins?/)?.[1];
      expect(said === undefined ? 0 : Number(said), id).toBe(room.coins);
    }
  });
});

describe("the glossary's numbers come from the job — design §20.5", () => {
  it("at content's own numbers", () => {
    expect(TERMS.wanted.text).toBe("One star per raid. Three is a bust.");
    expect(TERMS.bust.text).toContain("Wanted 3.");
    expect(TERMS.honesty.text).toContain("Line: 50%.");
    expect(TERMS.vote.text).toContain("1 coin, then 2, then 3.");
    // core §6: every ending with its outcome.
    expect(TERMS.endings.text).toBe(
      "The bank falls below 3 coins per player, or nobody takes a coin: under 50% honesty nobody wins, otherwise the highest total wins. A bust (Wanted 3) ends it at once: the highest total on the Rooftop wins.",
    );
  });

  it("at a game's overridden numbers", () => {
    const odd = termsFor({
      alarm: { ...BANK_JOB.alarm, bustStars: 4 },
      bank: { coinsPerPlayer: 20, lowCoinsPerPlayer: 5 },
      honestyLine: 0.7,
      wrongVoteCosts: [2, 4],
    });
    expect(odd.wanted.text).toBe("One star per raid. Four is a bust.");
    expect(odd.honesty.text).toContain("Line: 70%.");
    expect(odd.vote.text).toContain("2 coins, then 4.");
    expect(odd.endings.text).toContain("below 5 coins per player");
    expect(TERMS).toEqual(termsFor(BANK_JOB));
  });

  it("writes the honesty line as a percentage and in words", () => {
    expect([lineText(0.5), lineWords(0.5), lineWords(0.75)]).toEqual(["50%", "half", "75%"]);
  });
});

describe("every text is one plain line", () => {
  const all: [string, string][] = [
    ...Object.entries(ROOM_TEXT),
    ...Object.entries(TERMS).map(([id, t]) => [id, t.text] as [string, string]),
    ...Object.entries(TIPS).map(([id, t]) => [id, t.text] as [string, string]),
  ];
  it("has no blank, padded or multi-line text, and no \"table\" (the money words are duffel, pocket, kept, total, kitty)", () => {
    for (const [id, text] of all) {
      expect(oneLine(text), id).toBe(true);
      expect(text, id).not.toMatch(/\btable\b/i);
    }
  });
});

describe("infoText — design §20.5", () => {
  it("finds a term, a tip, a room and a recap line", () => {
    expect(infoText({ kind: "term", id: "pocket" })).toEqual(TERMS.pocket);
    expect(infoText({ kind: "tip", id: "bell" })).toEqual(TIPS.bell);
    expect(infoText({ kind: "room", id: "vault" })).toEqual({ name: "Vault", text: ROOM_TEXT.vault });
    expect(infoText({ kind: "recap", id: "cool", alarm: BANK_JOB.alarm })?.text).toBe("Every bell loses 1 bulb a round, and 1 more for each body on the Rooftop.");
  });

  it("returns nothing for an id content does not have", () => {
    expect(infoText({ kind: "room", id: "attic" })).toBeUndefined();
  });
});

describe("aboutFor — core §1, §6", () => {
  it("says what the game is about and how you win and lose, with the job's honesty line", () => {
    const a = aboutFor(BANK_JOB);
    expect(a.about).toContain("robs one bank");
    expect(a.win).toContain("at least half");
    expect(a.win).toContain("highest total");
    expect(a.lose).toContain("nobody wins");
    expect(aboutFor({ honestyLine: 0.6 }).win).toContain("60%");
  });
});
