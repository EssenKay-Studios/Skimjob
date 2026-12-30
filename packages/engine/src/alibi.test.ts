// Alibis, the alibi window and its "no alibi" facts (design §4.1, §10), and the
// round-named deadline (task 4 review).
import { describe, expect, it } from "vitest";
import type { Command, GameConfig, GameEvent, GameState } from "./types";
import { canSee } from "./types";
import { createGame } from "./setup";
import { replay } from "./reduce";
import { handleCommand } from "./handle";
import { viewFor } from "./view";

const cfg: GameConfig = {
  seed: "alibi-seed",
  players: ["p0", "p1", "p2"].map((id) => ({ id, name: id.toUpperCase(), isBot: true })),
  job: "bank",
  eventsEnabled: false,
};

const alibi = (player: string, room: unknown, round: unknown = 1): Command => ({ type: "postAlibi", player, round, room }) as Command;
const roundDeadline = (round: unknown): Command => ({ type: "advance", deadline: { kind: "round", round } }) as Command;
const alibiDeadline = (round: unknown): Command => ({ type: "advance", deadline: { kind: "alibi", round } }) as Command;
const move = (player: string, room: string, duffel = 1): Command => ({ type: "submitMove", player, move: { room, duffel, pocket: 0 } }) as Command;

function ok(state: GameState, command: Command): { state: GameState; events: readonly GameEvent[] } {
  const r = handleCommand(state, command);
  if (!r.ok) throw new Error(`rejected: ${r.reason}`);
  return r;
}
const run = (state: GameState, ...commands: Command[]) => commands.reduce((s, c) => ok(s, c).state, state);

function reason(state: GameState, command: Command): string {
  const before = JSON.stringify(state);
  const r = handleCommand(state, command);
  if (r.ok) throw new Error("expected a rejection");
  expect(JSON.stringify(state)).toBe(before);
  return r.reason;
}

describe("the alibi window — design §4.1, §10", () => {
  const afterRound1 = run(createGame(cfg), roundDeadline(1));

  it("a round resolves into its alibi window; planning starts only when it closes", () => {
    expect(afterRound1.phase).toEqual({ kind: "alibi", round: 1 });
    // Moves wait for planning.
    expect(reason(afterRound1, move("p0", "lobby"))).toMatch(/while a round is being planned/);
    expect(run(afterRound1, alibiDeadline(1)).phase).toEqual({ kind: "planning", round: 2 });
  });

  it("the window's deadline names its round: a stale, future or malformed one is refused", () => {
    for (const round of [0, 2, "1", 1.5, null]) expect(reason(afterRound1, alibiDeadline(round))).toMatch(/alibi window is not open/);
    const closed = run(afterRound1, alibiDeadline(1));
    expect(reason(closed, alibiDeadline(1))).toMatch(/alibi window is not open/);
  });

  it("no window after a round that ends the game (design §6.2)", () => {
    // A bust in round 1 (design §5.5): a one-bulb bell, one star, and a 2-coin Vault grab rings past it.
    const s = run(createGame({ ...cfg, contentOverrides: { alarm: { bulbs: 1, bustStars: 1 } } }), move("p0", "vault", 2), roundDeadline(1));
    expect(s.phase.kind).toBe("ended");
    expect(reason(s, alibi("p0", "lobby"))).toMatch(/over/);
    expect(replay(s.config, s.log)).toEqual(s);
  });
});

describe("alibis — design §10", () => {
  const afterRound1 = run(createGame(cfg), roundDeadline(1));

  it("in the window, a player posts a public said alibi (a room and the round) to the ledger", () => {
    const { state, events } = ok(afterRound1, alibi("p0", "vault"));
    expect(events).toEqual([{ type: "said", visibility: { kind: "public" }, statement: { kind: "alibi", player: "p0", round: 1, room: "vault" } }]);
    for (const viewer of ["p0", "p1", "p2"]) {
      expect(canSee(events[0]!.visibility, viewer, false)).toBe(true);
      expect(viewFor(state, viewer).ledger.at(-1)?.event).toEqual(events[0]);
    }
    expect({ ...state, log: afterRound1.log }).toEqual(afterRound1);
    expect(replay(cfg, state.log)).toEqual(state);
  });

  it("an alibi can be a lie: any room in play is accepted, wherever the player really was", () => {
    // Everyone missed round 1, so lay low on the Rooftop (design §3.3).
    expect(afterRound1.log.filter((e) => e.type === "defaultMoveAssigned").every((e) => e.type === "defaultMoveAssigned" && e.move.room === "rooftop")).toBe(true);
    expect(ok(afterRound1, alibi("p1", "vault")).events[0]).toMatchObject({ statement: { room: "vault" } });
  });

  it("one alibi per player per round, never changed; others still post theirs", () => {
    const s = run(afterRound1, alibi("p0", "office"));
    expect(reason(s, alibi("p0", "lobby"))).toMatch(/already posted an alibi for round 1/);
    expect(ok(s, alibi("p1", "lobby")).events).toHaveLength(1);
  });

  it("only in that round's window: not before, not once it closes, not for an older round (owner, 13 Nov)", () => {
    expect(reason(createGame(cfg), alibi("p0", "lobby"))).toMatch(/alibi window for round 1 is not open/);
    const planning2 = run(afterRound1, alibiDeadline(1));
    expect(reason(planning2, alibi("p0", "lobby"))).toMatch(/not open/);
    expect(reason(planning2, alibi("p0", "lobby", 2))).toMatch(/not open/);
    // Round 2's window takes round 2's alibi, never round 1's.
    const window2 = run(planning2, roundDeadline(2));
    expect(reason(window2, alibi("p0", "lobby", 1))).toMatch(/alibi window for round 1 is not open/);
    expect(ok(window2, alibi("p0", "lobby", 2)).events[0]).toMatchObject({ statement: { round: 2 } });
    for (const round of [0, -1, 1.5, "1", null, {}]) expect(reason(afterRound1, alibi("p0", "lobby", round))).toMatch(/not open/);
  });

  const bad: [string, Command][] = [
    ["unknown player", alibi("zed", "lobby")],
    ["prototype key as player", alibi("__proto__", "lobby")],
    ["missing room", { type: "postAlibi", player: "p0", round: 1 } as unknown as Command],
    ["unknown room", alibi("p0", "kitchen")],
    ["room closed for 3 players", alibi("p0", "depositBoxes")],
    ["prototype key as room", alibi("p0", "constructor")],
    ["room is not a string", alibi("p0", 3)],
  ];
  for (const [name, command] of bad) {
    it(`is refused with state untouched: ${name}`, () => {
      reason(afterRound1, command);
    });
  }
});

describe("no answer is a fact: the window's close — design §10", () => {
  // Round 1: p0 in the Vault, p1 in the Office, p2 misses (the Rooftop, design §3.3).
  const window1 = run(createGame(cfg), move("p0", "vault"), move("p1", "office"), roundDeadline(1));

  it("one public event at the close names everyone without an alibi in the room they were really in, in seat order", () => {
    const s = run(window1, alibi("p1", "lobby"));
    const { events } = ok(s, alibiDeadline(1));
    expect(events[0]).toEqual({
      type: "alibiWindowClosed",
      visibility: { kind: "public" },
      round: 1,
      noAlibi: [
        { player: "p0", room: "vault" },
        { player: "p2", room: "rooftop" },
      ],
    });
    for (const viewer of ["p0", "p1", "p2"]) expect(canSee(events[0]!.visibility, viewer, false)).toBe(true);
  });

  it("a raided room's visitors are shown there too; everyone posted: an empty list", () => {
    const raided = run(createGame({ ...cfg, contentOverrides: { alarm: { bulbs: 1 } } }), move("p0", "vault", 2), roundDeadline(1));
    expect(raided.log.some((e) => e.type === "roomRaided")).toBe(true);
    expect(ok(raided, alibiDeadline(1)).events[0]).toMatchObject({ noAlibi: [{ player: "p0", room: "vault" }, { player: "p1", room: "rooftop" }, { player: "p2", room: "rooftop" }] });
    const all = run(window1, alibi("p0", "lobby"), alibi("p1", "lobby"), alibi("p2", "lobby"));
    expect(ok(all, alibiDeadline(1)).events[0]).toMatchObject({ noAlibi: [] });
  });

  it("the close draws nothing and replays", () => {
    const { state } = ok(window1, alibiDeadline(1));
    expect(state.rng).toEqual(window1.rng);
    expect(replay(cfg, state.log)).toEqual(state);
  });
});

describe("the round deadline names its round — design §5, task 4 review", () => {
  it("a retried or late deadline is refused instead of resolving the next round early", () => {
    const s = run(createGame(cfg), roundDeadline(1), alibiDeadline(1));
    expect(s.phase).toEqual({ kind: "planning", round: 2 });
    expect(reason(s, roundDeadline(1))).toMatch(/round 1 deadline is not pending \(round 2 is\)/);
    expect(handleCommand(s, roundDeadline(3)).ok).toBe(false);
    expect(run(s, roundDeadline(2)).phase).toEqual({ kind: "alibi", round: 2 });
  });

  for (const [name, round] of [["missing", undefined], ["string", "1"], ["fractional", 1.5]] as const) {
    it(`is refused when the round is ${name}`, () => {
      expect(handleCommand(createGame(cfg), roundDeadline(round)).ok).toBe(false);
    });
  }
});
