// Content overrides on the game config: validation (untrusted JSON) and their
// effect on the rules. design §17.4 "config overrides"
import { describe, expect, it } from "vitest";
import { BANK_JOB, CONTENT_VERSION } from "@skimjob/content";
import type { ContentOverrides } from "./types";
import { createGame, setupEvents, validateConfig } from "./setup";
import { crewFor, jobFor, overrideJob, validateOverrides } from "./overrides";
import { viewFor } from "./view";
import { config, game, move, play, refusal, reveal } from "./play.testkit";

describe("validateOverrides — configs are untrusted JSON (design §17.4)", () => {
  const errs = (raw: unknown) => validateOverrides(raw, BANK_JOB);

  it("accepts no overrides and a full, valid override", () => {
    for (const none of [undefined, null, {}]) expect(errs(none)).toEqual([]);
    const full: Required<ContentOverrides> = {
      rooms: { vault: { coins: 4 } },
      bank: { coinsPerPlayer: 20, lowCoinsPerPlayer: 4 },
      alarm: { bulbs: 5, closedRounds: 3, bustStars: 4, coolPerRound: 0, coolPerRooftopBody: 2 },
      handsPerPlayer: 0,
      wrongVoteCosts: [0, 2],
      honestyLine: 0.4,
    };
    expect(errs(full)).toEqual([]);
  });

  it("rejects non-objects and unknown sections", () => {
    expect(errs(5)).toEqual(["contentOverrides must be an object"]);
    expect(errs([])).toEqual(["contentOverrides must be an object"]);
    expect(errs({ rooms: [] })).toEqual(["contentOverrides.rooms must be an object"]);
    expect(errs({ alarm: "loud" })).toEqual(["contentOverrides.alarm must be an object"]);
    // Out of the game: core §9.
    for (const gone of ["roundCap", "events"]) expect(errs({ [gone]: 9 })).toEqual([`contentOverrides.${gone} is not an overridable section`]);
  });

  it("rejects rooms the job doesn't have, including prototype keys from JSON.parse", () => {
    expect(errs({ rooms: { depositBoxes: { coins: 2 } } })).toEqual(["contentOverrides.rooms.depositBoxes: job bank has no such room"]);
    expect(errs(JSON.parse('{"rooms":{"__proto__":{"coins":3}}}'))).toHaveLength(1);
    expect(errs({ rooms: { toString: { coins: 3 } } })).toHaveLength(1);
  });

  it("rejects bad numbers", () => {
    expect(errs({ rooms: { vault: { coins: 6.5 } } })).toEqual(["contentOverrides.rooms.vault.coins must be a whole number, 1 or more"]);
    for (const coins of [0, -1, "2", Number.NaN]) expect(errs({ rooms: { vault: { coins } } })).toHaveLength(1);
    for (const alarm of [{ bulbs: 0 }, { bulbs: Infinity }, { closedRounds: 0 }, { bustStars: 1.5 }, { coolPerRound: -1 }]) expect(errs({ alarm })).toHaveLength(1);
    for (const handsPerPlayer of [-1, 0.5, "1", null]) expect(errs({ handsPerPlayer })).toHaveLength(1);
    for (const wrongVoteCosts of [[], 1, [1, -1], ["1"], null]) expect(errs({ wrongVoteCosts })).toHaveLength(1);
    for (const honestyLine of [-0.1, 1.1, Number.NaN, "half", null]) expect(errs({ honestyLine })).toHaveLength(1);
  });

  it("rejects unknown fields, and coins for a room that gives none", () => {
    expect(errs({ alarm: { bulb: 3 } })).toHaveLength(1);
    expect(errs({ rooms: { vault: { name: "Big vault" } } })).toHaveLength(1);
    expect(errs({ rooms: { rooftop: { coins: 2 } } })).toEqual(["contentOverrides.rooms.rooftop.coins is not an overridable field"]);
  });

  it("the bank must always cover a round of the biggest take (core §6.1)", () => {
    expect(errs({ rooms: { vault: { coins: 4 } } })).toEqual(["bank.lowCoinsPerPlayer must be at least 4, the most coins a room gives"]);
    expect(errs({ bank: { coinsPerPlayer: 2 } })).toHaveLength(1);
    // The Learn the game ruleset's smaller bank counts too.
    expect(validateConfig(config(4, { rooms: { vault: { coins: 11 } }, bank: { lowCoinsPerPlayer: 11 } }))).toEqual([]);
    expect(validateConfig(config(4, { rooms: { vault: { coins: 11 } }, bank: { lowCoinsPerPlayer: 11 } }, { ruleset: "learn" }))).toHaveLength(1);
  });

  it("validateConfig reports override errors, and setupEvents refuses them", () => {
    expect(validateConfig(config(4, { alarm: { bulbs: "4" } } as never))).toEqual(["contentOverrides.alarm.bulbs must be a whole number, 1 or more"]);
    expect(() => setupEvents(config(4, { rooms: { moon: {} } }))).toThrow(/no such room/);
  });
});

describe("merging overrides (design §17.4)", () => {
  it("changes only the named numbers and never the shipped content", () => {
    const before = JSON.stringify(BANK_JOB);
    const job = overrideJob(BANK_JOB, { rooms: { vault: { coins: 9 } }, bank: { coinsPerPlayer: 5 }, alarm: { bustStars: 2, bulbs: 4 } });
    expect(job).toEqual({
      ...BANK_JOB,
      rooms: { ...BANK_JOB.rooms, vault: { ...BANK_JOB.rooms.vault, coins: 9 } },
      bank: { ...BANK_JOB.bank, coinsPerPlayer: 5 },
      alarm: { ...BANK_JOB.alarm, bustStars: 2 },
    });
    expect(JSON.stringify(BANK_JOB)).toBe(before);
  });

  it("no overrides plays the shipped content", () => {
    expect(jobFor(config(4))).toBe(BANK_JOB);
    expect(jobFor({ ...config(4), contentOverrides: null })).toBe(BANK_JOB);
  });
});

describe("overrides in play (design §17.4)", () => {
  it("gameCreated is public and carries the content version and overrides", () => {
    const overrides: ContentOverrides = { alarm: { bulbs: 6 } };
    const s = createGame(config(3, overrides));
    expect(viewFor(s, "p0").ledger[0]?.event).toMatchObject({ type: "gameCreated", contentVersion: CONTENT_VERSION, contentOverrides: overrides });
  });

  it("the room's coins, the bank and cooling change the round", () => {
    let s = game(3, { rooms: { vault: { coins: 5 } }, bank: { coinsPerPlayer: 40, lowCoinsPerPlayer: 5 }, alarm: { bulbs: 9, coolPerRound: 0, coolPerRooftopBody: 2 } });
    expect(refusal(s, move("p0", ["vault", 6]))).toMatch(/gives 5 coins/);
    s = play(s, [["vault", 5], "vault", "vault"]);
    expect([s.bank, s.players.p0?.kept, s.bells.vault]).toEqual([120 - 15, 5, 3]);
    expect(play(s, ["office", "office", "rooftop"]).bells).toMatchObject({ vault: 1, office: 0 });
  });

  it("closedRounds sets how long a raided room stays closed", () => {
    expect(reveal(game(3, { alarm: { bulbs: 1, closedRounds: 4 } }), ["vault", "vault", "lobby"]).closed).toEqual({ vault: 5 });
  });

  it("hired hands change the bodies, and the bells with them; `bulbs` sets the bells outright (core §5.1)", () => {
    expect(crewFor(config(6, { handsPerPlayer: 1 }))).toEqual({ handsPerPlayer: 1, bulbs: 11 });
    expect(crewFor(config(3, { handsPerPlayer: 0 }))).toEqual({ handsPerPlayer: 0, bulbs: 2 });
    expect(crewFor(config(3, { alarm: { bulbs: 4 } }))).toEqual({ handsPerPlayer: 2, bulbs: 4 });
  });
});
