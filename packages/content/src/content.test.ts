// The content data is self-consistent and matches the design numbers.
// design §3, §5, §6, §7, §13
import { describe, expect, it } from "vitest";
import {
  BANK_JOB,
  EVENTS,
  EVENT_DECK,
  JOBS,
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
        expect(Number.isInteger(def.quietCoins) && def.quietCoins >= 0).toBe(true);
      }
      // design §3.3: a missed move lies low in the default room, a core room that is always in play.
      expect(job.roomTiers[0]!.rooms).toContain(job.defaultRoom);
      expect(Number.isInteger(job.bank.coinsPerPlayer) && job.bank.coinsPerPlayer >= 1).toBe(true);
    });

    it(`${job.id}: a whole round cap of 1 or more and an honesty line between 0 and 1 (design §6.2, §7.5)`, () => {
      expect(Number.isInteger(job.roundCap) && job.roundCap >= 1).toBe(true);
      expect(job.honestyLine > 0 && job.honestyLine < 1).toBe(true);
    });
  }
});

describe("First National Bank rooms — design §3.1", () => {
  const r = BANK_JOB.rooms;

  it("coins per visitor: Lobby 1, Office, Deposit boxes, Manager's office and Server room 2, Vault 3, Security and Rooftop 0", () => {
    const coins = Object.fromEntries(Object.values(r).map((d) => [d.id, d.coins]));
    expect(coins).toEqual({ lobby: 1, office: 2, depositBoxes: 2, managersOffice: 2, serverRoom: 2, vault: 3, security: 0, rooftop: 0 });
  });

  it("3–4 players 5 rooms, 5–8 players 7 rooms (Deposit boxes, Server room), 9–12 players 8 rooms (Manager's office)", () => {
    expect(BANK_JOB.roomTiers).toEqual([
      { minPlayers: 3, rooms: ["vault", "office", "lobby", "security", "rooftop"] },
      { minPlayers: 5, rooms: ["depositBoxes", "serverRoom"] },
      { minPlayers: 9, rooms: ["managersOffice"] },
    ]);
    expect(Object.keys(r)).not.toContain("tellerLine");
  });

  it("Security watches one room; it is the only room that tells you more", () => {
    expect(r.security?.info).toBe("watchRoom");
    for (const d of Object.values(r)) if (d.id !== "security") expect(d.info).toBe("none");
  });

  it("the missed move's room is the Rooftop, to lie low (owner, 19 Nov; design §3.3)", () => {
    expect(BANK_JOB.defaultRoom).toBe("rooftop");
    expect(BANK_JOB.rooms.rooftop?.lieLow).toBe(true);
  });

  it("every coin rings: no room has quiet coins (owner, 19 Nov; design §3.1, §5.2)", () => {
    for (const d of Object.values(BANK_JOB.rooms)) expect(d.quietCoins, d.id).toBe(0);
  });
});

describe("First National Bank bank — design §6.1", () => {
  it("16 coins per player", () => {
    expect(BANK_JOB.bank).toEqual({ coinsPerPlayer: 16 });
  });
});

describe("First National Bank alarm — design §3.1, §5", () => {
  it("5-bulb bells, taped off for 2 rounds, a bust at 3 Wanted stars", () => {
    expect(BANK_JOB.alarm).toEqual({ bulbs: 5, tapedRounds: 2, bustStars: 3 });
  });

  it("noise: every coin rings once, the Lobby's too (owner, 19 Nov); the Rooftop lies low", () => {
    const quiet = Object.fromEntries(Object.values(BANK_JOB.rooms).map((d) => [d.id, d.quietCoins]));
    expect(quiet).toEqual({ vault: 0, office: 0, lobby: 0, security: 0, rooftop: 0, depositBoxes: 0, serverRoom: 0, managersOffice: 0 });
    expect(Object.values(BANK_JOB.rooms).filter((d) => d.lieLow).map((d) => d.id)).toEqual(["rooftop"]);
  });
});

describe("First National Bank endings — design §6.2, §7.5", () => {
  it("12 rounds at most, and the two-thirds honesty line", () => {
    expect(BANK_JOB.roundCap).toBe(12);
    expect(BANK_JOB.honestyLine).toBe(2 / 3);
  });
});

describe("events deck content — design §13", () => {
  it("has three cards with matching ids, and room cards name rooms of the bank", () => {
    expect(EVENT_DECK).toHaveLength(3);
    expect(EVENT_DECK).not.toContain("policePatrol");
    for (const id of EVENT_DECK) {
      const def = EVENTS[id];
      expect(def?.id).toBe(id);
      if (def?.effect.kind === "roomSurge") expect(Object.keys(BANK_JOB.rooms)).toContain(def.effect.room);
    }
    expect(EVENTS.shiftChange?.effect).toEqual({ kind: "roomSurge", room: "vault", extraCoins: 1 }); // design §13: Vault +1 coin
  });
});

describe("rulesets select content — design §14, §19.2 seam 3", () => {
  for (const r of Object.values(RULESETS)) {
    it(`${r.id}: names only cards that exist, and unique guide steps`, () => {
      for (const card of r.events) expect(EVENTS).toHaveProperty(card);
      expect(new Set(r.guide.map((s) => s.id)).size).toBe(r.guide.length);
    });
  }

  it("Learn the game: you plus 3 bots, a small bank, about 6 rounds, no events, a guide", () => {
    const learn = RULESETS.learn!;
    expect(LEARN_SEATS).toBe(4);
    expect(learn.bank!.coinsPerPlayer).toBeLessThan(BANK_JOB.bank.coinsPerPlayer);
    expect(learn.roundCap).toBe(6);
    expect(learn.events).toEqual([]);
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
