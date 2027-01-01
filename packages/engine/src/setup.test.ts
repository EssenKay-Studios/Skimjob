// Deterministic setup: rooms by player count, config validation, RNG on replay.
// core §2, design §17.2
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GameConfig, GameEvent } from "./types";
import { canSee } from "./types";
import { createGame, roomsFor, setupEvents, validateConfig } from "./setup";
import { applyEvent, initialState, replay } from "./reduce";
import { seedRng } from "./rng";

function config(players: number, overrides: Partial<GameConfig> = {}): GameConfig {
  return {
    seed: "test-seed",
    players: Array.from({ length: players }, (_, i) => ({ id: `p${i}`, name: `P${i}`, isBot: i > 0 })),
    job: "bank",
    ...overrides,
  };
}

const CORE = ["vault", "office", "lobby", "security", "rooftop"];

afterEach(() => vi.restoreAllMocks());

describe("rooms by crew size — core §2", () => {
  it("adds Deposit boxes and the Server room at 5 players and the Manager's office at 9", () => {
    for (const n of [3, 4]) expect(roomsFor("bank", n)).toEqual(CORE);
    for (const n of [5, 8]) expect(roomsFor("bank", n)).toEqual([...CORE, "depositBoxes", "serverRoom"]);
    for (const n of [9, 14]) expect(roomsFor("bank", n)).toEqual([...CORE, "depositBoxes", "serverRoom", "managersOffice"]);
  });

  it("the game state holds the rooms for its crew, and 16 coins a player", () => {
    const s = createGame(config(6));
    expect(s.rooms).toHaveLength(7);
    expect(s.bank).toBe(96);
  });
});

describe("config validation — core §2", () => {
  it("rejects fewer than 3 or more than 14 players", () => {
    expect(() => setupEvents(config(2))).toThrow();
    expect(() => setupEvents(config(15))).toThrow();
    for (const n of [3, 14]) expect(validateConfig(config(n))).toEqual([]);
  });

  it("rejects duplicate or empty player ids", () => {
    const dup = config(3);
    expect(() => setupEvents({ ...dup, players: [dup.players[0]!, dup.players[0]!, dup.players[1]!] })).toThrow(/unique/);
    expect(() => setupEvents({ ...dup, players: [{ id: "", name: "x", isBot: false }, ...dup.players.slice(1)] })).toThrow();
  });

  it("rejects an unknown job", () => {
    expect(() => setupEvents(config(3, { job: "casino" }))).toThrow(/job/);
  });

  // QA reproductions from PR #2: configs arrive as untrusted JSON (M2 server).
  it("returns errors instead of throwing, and [] for a valid config", () => {
    expect(validateConfig(config(6))).toEqual([]);
    expect(validateConfig(null)).toEqual(["config must be an object"]);
    expect(validateConfig({ ...config(1), job: "casino" })).toHaveLength(2);
  });

  it("looks jobs up by own key only (toString, __proto__ are unknown jobs)", () => {
    for (const job of ["toString", "__proto__", "constructor"]) {
      expect(validateConfig({ ...config(6), job })).toEqual([`unknown job ${job}`]);
      expect(() => roomsFor(job, 6)).toThrow(/unknown job/);
    }
  });

  it("rejects a non-boolean isBot and other wrong types", () => {
    const players = config(3).players.map((p) => ({ ...p, isBot: "no" }));
    expect(validateConfig({ ...config(3), players })).toEqual([expect.stringMatching(/isBot/)]);
    expect(validateConfig({ ...config(3), seed: 42 })).toEqual(["seed must be a string"]);
    expect(validateConfig({ ...config(3), players: "abc" })).toEqual(["players must be an array"]);
  });
});

describe("setup events and visibility — design §17.2", () => {
  it("emits gameCreated, rngSeeded, roomsSet, bankFilled and roundStarted", () => {
    const events = setupEvents(config(3));
    expect(events.map((e) => e.type)).toEqual(["gameCreated", "rngSeeded", "roomsSet", "bankFilled", "roundStarted"]);
  });

  it("no player can see the seed or RNG state during the game", () => {
    const cfg = config(5, { seed: "very-secret-seed" });
    const events = setupEvents(cfg);
    const finalWords = createGame(cfg).rng.words;
    for (const viewer of cfg.players.map((p) => p.id)) {
      const visible = events.filter((e) => canSee(e.visibility, viewer, false));
      expect(visible.some((e) => e.type === "rngSeeded" || e.type === "rngAdvanced")).toBe(false);
      const json = JSON.stringify(visible);
      expect(json).not.toContain("very-secret-seed");
      for (const w of finalWords) expect(json).not.toContain(String(w));
    }
  });
});

describe("determinism and replay — design §17.2", () => {
  it("same config, same events", () => {
    expect(setupEvents(config(9))).toEqual(setupEvents(config(9)));
  });

  it("uses no Math.random or Date.now", () => {
    vi.spyOn(Math, "random").mockImplementation(() => {
      throw new Error("Math.random used");
    });
    vi.spyOn(Date, "now").mockImplementation(() => {
      throw new Error("Date.now used");
    });
    expect(() => createGame(config(14))).not.toThrow();
  });

  it("replaying the log rebuilds the same state, RNG included", () => {
    const cfg = config(7);
    const state = createGame(cfg);
    const rebuilt = replay(cfg, JSON.parse(JSON.stringify(state.log)) as GameEvent[]);
    expect(rebuilt).toEqual(state);
  });

  it("rngSeeded sets the RNG from the seed; rngAdvanced replaces it", () => {
    const cfg = config(3);
    const seeded = applyEvent(initialState(cfg), { type: "rngSeeded", visibility: { kind: "reveal" }, seed: "x" });
    expect(seeded.rng).toEqual(seedRng("x"));
    const advanced = applyEvent(seeded, { type: "rngAdvanced", visibility: { kind: "reveal" }, words: [9, 8, 7, 6] });
    expect(advanced.rng.words).toEqual([9, 8, 7, 6]);
    expect(advanced.log).toHaveLength(2);
  });

  it("after setup, round 1's move step is open — core §3.1", () => {
    const state = createGame(config(3));
    expect(state.phase).toEqual({ kind: "move", round: 1 });
    expect(state.round).toBe(1);
  });
});
