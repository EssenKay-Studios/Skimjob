// The content text (design §20): every room, event and role has a line, the
// numbers in the lines match the data, and infoText finds what an InfoTip asks for.
import { describe, expect, it } from "vitest";
import {
  aboutFor,
  BANK_JOB,
  BUST_ROLE_TEXT,
  EVENTS,
  EVENT_TEXT,
  PERK_TEXT,
  ROLES,
  ROLE_TEXT,
  ROLE_WIN,
  ROOM_TEXT,
  TERMS,
  TIPS,
  infoText,
  lineText,
  lineWords,
  termsFor,
  ordinal,
} from "./index";

const oneLine = (s: string) => !s.includes("\n") && s.trim() === s && s.length > 0;

describe("room text — design §20.1", () => {
  it("has a line for every room and no other", () => {
    expect(Object.keys(ROOM_TEXT).sort()).toEqual(Object.keys(BANK_JOB.rooms).sort());
  });

  it("says the room's real coin count", () => {
    for (const [id, room] of Object.entries(BANK_JOB.rooms)) {
      const said = ROOM_TEXT[id]?.match(/^(?:Up to )?(\d) coins?/)?.[1];
      expect(said === undefined ? 0 : Number(said), id).toBe(room.coins);
    }
  });
});

describe("event text — design §20.4", () => {
  it("has a line for every card and no other", () => {
    expect(Object.keys(EVENT_TEXT).sort()).toEqual(Object.keys(EVENTS).sort());
  });

  it("Shift change says the extra coins it really gives", () => {
    const effect = EVENTS.shiftChange?.effect;
    expect(effect?.kind === "roomSurge" ? effect.extraCoins : undefined).toBe(1);
    expect(EVENT_TEXT.shiftChange).toContain("1 extra coin");
  });
});

describe("role text — design §20.2", () => {
  it("covers exactly the roles in play, named as the data does", () => {
    expect(Object.keys(ROLE_TEXT)).toEqual(Object.keys(ROLES));
    for (const [id, role] of Object.entries(ROLES)) expect(ROLE_TEXT[id]?.name, id).toBe(role.name);
  });

  it("the Mole and the Fixer also win on a heist sunk by theft; the rest win like everyone", () => {
    for (const [id, role] of Object.entries(ROLE_TEXT)) expect(role.win, id).toBe(id === "mole" || id === "fixer" ? "sunk" : "crew");
    expect(ROLE_WIN.sunk).toContain("sunk by theft");
    expect(BUST_ROLE_TEXT).toContain("Rooftop");
  });
});

describe("the numbers in the §20.5 lines come from the data", () => {
  it("writes the ordinal and the honesty line as the rulebook does", () => {
    expect([1, 2, 3, 4, 5, 11, 12, 13, 21, 22].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "5th", "11th", "12th", "13th", "21st", "22nd"]);
    expect(lineText(2 / 3)).toBe("⅔");
    expect(lineText(0.7)).toBe("70%");
  });

  it("says the bell's bulb, the bust's stars and the honesty line from the job", () => {
    const { bulbs, bustStars } = BANK_JOB.alarm;
    expect(TIPS.bell.text).toContain(`All ${["zero", "one", "two", "three", "four", "five"][bulbs]} lit is still safe`);
    expect(TERMS.raid.text).toContain(`A ring past the ${ordinal(bulbs)} bulb`);
    expect(TERMS.bust.text).toContain(`Wanted ${bustStars}.`);
    expect(TERMS.wanted.text).toBe(`One star per raid. Three is a bust.`);
    expect(TERMS.honesty.text).toContain(`Line: ${lineText(BANK_JOB.honestyLine)}.`);
  });

  // design §6.2, §5.5, §8.1: every ending with its outcome — bank empty, round cap, bust, the honesty line, and the tie for the biggest stash.
  it("Endings lists every way the heist ends and who wins", () => {
    expect(TERMS.endings.text).toBe(
      `The bank empties or round ${BANK_JOB.roundCap} ends: under ⅔ honesty nobody wins, otherwise everyone tied for the biggest stash wins. A bust (Wanted ${BANK_JOB.alarm.bustStars}) ends it at once: only the Rooftop gets away, and the biggest stash there wins.`,
    );
  });
});

describe("a game's own numbers in the glossary — design §20.5", () => {
  it("termsFor reads the job it is given; TERMS is content's own", () => {
    const odd = termsFor({ alarm: { bulbs: 5, tapedRounds: 2, bustStars: 4 }, honestyLine: 0.7, roundCap: 8 });
    expect(odd.raid.text).toBe("A ring past the 5th bulb: grabs there are seized.");
    expect(odd.wanted.text).toBe("One star per raid. Four is a bust.");
    expect(odd.bust.text).toBe("Wanted 4. Only the Rooftop gets away.");
    expect(odd.honesty.text).toContain("Line: 70%.");
    expect(odd.endings.text).toBe("The bank empties or round 8 ends: under 70% honesty nobody wins, otherwise everyone tied for the biggest stash wins. A bust (Wanted 4) ends it at once: only the Rooftop gets away, and the biggest stash there wins.");
    expect(TERMS).toEqual(termsFor(BANK_JOB));
  });

  it("writes the honesty line in words", () => {
    expect(lineWords(2 / 3)).toBe("two-thirds");
    expect(lineWords(0.75)).toBe("75%");
  });
});

describe("every text is one plain line", () => {
  const all: [string, string][] = [
    ...Object.entries(ROOM_TEXT),
    ...Object.entries(EVENT_TEXT),
    ...Object.entries(ROLE_TEXT).flatMap(([id, r]) => [[`${id}.power`, r.power], [`${id}.spot`, r.spot]] as [string, string][]),
    ...Object.entries(PERK_TEXT).map(([id, p]) => [id, p.text] as [string, string]),
    ...Object.entries(TERMS).map(([id, t]) => [id, t.text] as [string, string]),
    ...Object.entries(TIPS).map(([id, t]) => [id, t.text] as [string, string]),
  ];
  it("has no blank, padded or multi-line text, and no \"table\" (the money words are duffel, share, pocket, stash, kitty)", () => {
    for (const [id, text] of all) {
      expect(oneLine(text), id).toBe(true);
      expect(text, id).not.toMatch(/\btable\b/i);
    }
  });
});

describe("infoText — design §20.5", () => {
  it("finds a term, a tip, a room, a role, a perk and an event", () => {
    expect(infoText({ kind: "term", id: "pocket" })).toEqual(TERMS.pocket);
    expect(infoText({ kind: "tip", id: "bell" })).toEqual(TIPS.bell);
    expect(infoText({ kind: "room", id: "vault" })).toEqual({ name: "Vault", text: ROOM_TEXT.vault });
    expect(infoText({ kind: "role", id: "mole" })).toEqual({ name: "Mole", text: ROLE_TEXT.mole?.power });
    expect(infoText({ kind: "perk", id: "softShoes" })).toEqual(PERK_TEXT.softShoes);
    expect(infoText({ kind: "event", id: "lockdown" })).toEqual({ name: "Lockdown", text: EVENT_TEXT.lockdown });
  });

  it("returns nothing for an id content does not have", () => {
    expect(infoText({ kind: "room", id: "attic" })).toBeUndefined();
    expect(infoText({ kind: "role", id: "muscle" })).toBeUndefined();
    expect(infoText({ kind: "perk", id: "nope" })).toBeUndefined();
    expect(infoText({ kind: "event", id: "nope" })).toBeUndefined();
  });
});

describe("aboutFor — design §1, §6, §8, §15.6", () => {
  it("says what the game is about and how you win and lose, with the job's honesty line", () => {
    const a = aboutFor({ honestyLine: 2 / 3 });
    expect(a.about).toContain("robs one bank");
    expect(a.win).toContain("two-thirds");
    expect(a.win).toContain("biggest stash");
    expect(a.lose).toContain("nobody wins");
    expect(aboutFor({ honestyLine: 0.5 }).win).toContain("50%");
  });
});
