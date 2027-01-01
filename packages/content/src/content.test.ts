// The content data is self-consistent and matches the design numbers.
// core §2, §3.4, §5, §6, §8
import { describe, expect, it } from "vitest";
import {
  BANK_JOB,
  JOBS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  RULESETS,
  LEARN_SEATS,
  VOICES,
} from "./index";

describe("job data is consistent", () => {
  for (const job of Object.values(JOBS)) {
    it(`${job.id}: every room in a tier has a definition, and every definition is in exactly one tier`, () => {
      const tiered = job.roomTiers.flatMap((t) => t.rooms);
      expect(new Set(tiered).size).toBe(tiered.length);
      expect(tiered.slice().sort()).toEqual(Object.keys(job.rooms).sort());
      for (const [key, def] of Object.entries(job.rooms)) expect(def.id).toBe(key);
    });

    it(`${job.id}: tiers start at the minimum crew size and go up`, () => {
      expect(job.roomTiers[0]?.minPlayers).toBe(MIN_PLAYERS);
      const mins = job.roomTiers.map((t) => t.minPlayers);
      expect(mins).toEqual(mins.slice().sort((a, b) => a - b));
      expect(new Set(mins).size).toBe(mins.length);
    });

    it(`${job.id}: room numbers are sane`, () => {
      for (const def of Object.values(job.rooms)) {
        expect(Number.isInteger(def.coins) && def.coins >= 0).toBe(true);
      }
      // core §3.1: a missed move sits in the default room, a core room that is always in play.
      expect(job.roomTiers[0]!.rooms).toContain(job.defaultRoom);
      expect(Number.isInteger(job.bank.coinsPerPlayer) && job.bank.coinsPerPlayer >= 1).toBe(true);
    });

    it(`${job.id}: every crew size has its numbers, and its bells have 1 bulb or more (core §5.1, §8)`, () => {
      expect(Object.keys(job.crews).map(Number)).toEqual(Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => MIN_PLAYERS + i));
      for (const [size, crew] of Object.entries(job.crews)) expect(Number(size) * (1 + crew.handsPerPlayer) + crew.bulbsOverBodies).toBeGreaterThanOrEqual(1);
    });

    it(`${job.id}: a low bank still covers a round of the biggest take (core §6.1)`, () => {
      const most = Math.max(...Object.values(job.rooms).map((r) => r.coins));
      expect(job.bank.lowCoinsPerPlayer).toBeGreaterThanOrEqual(most);
      expect(job.bank.coinsPerPlayer).toBeGreaterThanOrEqual(job.bank.lowCoinsPerPlayer);
    });
  }
});

describe("First National Bank — core §2 to §8", () => {
  it("coins per visitor (core §2)", () => {
    const coins = Object.fromEntries(Object.values(BANK_JOB.rooms).map((d) => [d.id, d.coins]));
    expect(coins).toEqual({ lobby: 1, office: 2, depositBoxes: 2, managersOffice: 2, serverRoom: 2, vault: 3, security: 0, rooftop: 0 });
  });

  it("Deposit boxes and the Server room join at 5 players and the Manager's office at 9 (core §2)", () => {
    expect(BANK_JOB.roomTiers).toEqual([
      { minPlayers: 3, rooms: ["vault", "office", "lobby", "security", "rooftop"] },
      { minPlayers: 5, rooms: ["depositBoxes", "serverRoom"] },
      { minPlayers: 9, rooms: ["managersOffice"] },
    ]);
  });

  it("only Security watches a room, and only the Rooftop lies low; a missed move sits there (core §3.1, §4)", () => {
    const rooms = Object.values(BANK_JOB.rooms);
    expect(rooms.filter((d) => d.info === "watchRoom").map((d) => d.id)).toEqual(["security"]);
    expect(rooms.filter((d) => d.lieLow).map((d) => d.id)).toEqual(["rooftop"]);
    expect(BANK_JOB.defaultRoom).toBe("rooftop");
  });

  it("3 to 14 players; 2 hired hands each at 3, 1 at 4 and 5, none from 6; bodies minus 1 bulbs (core §2, §5.1, §8)", () => {
    expect([MIN_PLAYERS, MAX_PLAYERS]).toEqual([3, 14]);
    expect(Object.values(BANK_JOB.crews).map((c) => c.handsPerPlayer)).toEqual([2, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    for (const c of Object.values(BANK_JOB.crews)) expect(c.bulbsOverBodies).toBe(-1);
  });

  it("the bank, the alarm, the vote's costs and the honesty line (core §2, §3.4, §5, §6)", () => {
    expect(BANK_JOB.bank).toEqual({ coinsPerPlayer: 16, lowCoinsPerPlayer: 3 });
    expect(BANK_JOB.alarm).toEqual({ closedRounds: 2, bustStars: 3, coolPerRound: 1, coolPerRooftopBody: 1 });
    expect(BANK_JOB.wrongVoteCosts).toEqual([1, 2, 3]);
    expect(BANK_JOB.honestyLine).toBe(0.5);
  });
});

describe("rulesets select content — design §14, §19.2 seam 3", () => {
  for (const r of Object.values(RULESETS)) {
    it(`${r.id}: unique guide steps`, () => {
      expect(new Set(r.guide.map((s) => s.id)).size).toBe(r.guide.length);
    });
  }

  it("Learn the game: you plus 3 bots, a small bank, a guide", () => {
    const learn = RULESETS.learn!;
    expect(LEARN_SEATS).toBe(4);
    expect(learn.bank!.coinsPerPlayer).toBeLessThan(BANK_JOB.bank.coinsPerPlayer);
    expect(learn.guide.length).toBeGreaterThan(0);
  });
});

describe("bot voices", () => {
  it("are eight distinct voices, each with a name — design §15.2", () => {
    expect(VOICES).toHaveLength(8);
    expect(new Set(VOICES.map((v) => v.id)).size).toBe(VOICES.length);
    for (const v of VOICES) expect(v.name).toBeTruthy();
  });
});
