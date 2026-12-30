// Owner decision (2 Nov): lock-ins are public (design §5.1).
import { describe, expect, it } from "vitest";
import type { GameConfig, GameEvent, GameState } from "./types";
import { canSee } from "./types";
import { createGame } from "./setup";
import { handleCommand } from "./handle";
import { closeAlibiWindow } from "./result.testkit";
import { viewFor } from "./view";
import { fullGrab } from "./grab.testkit";

function config(humans: readonly boolean[]): GameConfig {
  return {
    seed: "lockin-seed",
    players: humans.map((human, i) => ({ id: `p${i}`, name: `P${i}`, isBot: !human })),
    job: "bank",
    eventsEnabled: false,
  };
}

function run(state: GameState, ...commands: unknown[]): GameState {
  let s = state;
  for (const c of commands) {
    const r = handleCommand(s, c);
    if (!r.ok) throw new Error(`refused ${JSON.stringify(c)}: ${r.reason}`);
    // design §10: a round's alibi window closes at once (nobody posts); these tests are about what follows it.
    const closed = closeAlibiWindow(r.state);
    if (!closed.ok) throw new Error(closed.reason);
    s = closed.state;
  }
  return s;
}

const move = (player: string, room = "lobby") => ({ type: "submitMove", player, move: fullGrab(room) });
const since = (before: GameState, after: GameState): GameEvent[] => after.log.slice(before.log.length);

describe("public lock-in marks — design §5.1 (owner decision, 2 Nov)", () => {
  it("a player's move emits public moveLocked (no room or split); it is final: a second one is refused (design §3.2)", () => {
    const s0 = createGame(config([true, true, false]));
    const s1 = run(s0, move("p0", "office"));
    const first = since(s0, s1);
    expect(first.map((e) => e.type)).toEqual(["moveLocked", "moveSubmitted"]);
    expect(first[0]).toEqual({ type: "moveLocked", visibility: { kind: "public" }, player: "p0", round: 1 });
    for (const viewer of s1.playerOrder) expect(canSee(first[0]!.visibility, viewer, false)).toBe(true);
    const again = handleCommand(s1, move("p0", "vault"));
    expect(again).toEqual({ ok: false, reason: "your move is locked in for this round" });
  });

  it("every view lists who has locked in this round, in seat order; bots lock in like anyone; the mark clears with the next round", () => {
    let s = run(createGame(config([true, true, false])), move("p2"), move("p0"));
    for (const viewer of s.playerOrder) expect(viewFor(s, viewer).lockedIn).toEqual(["p0", "p2"]);
    // Others never see the move itself.
    expect(JSON.stringify(viewFor(s, "p1"))).not.toContain('"lobby","pocket"');
    s = run(s, move("p1"), { type: "advance", deadline: { kind: "round", round: 1 } });
    expect(s.phase).toEqual({ kind: "planning", round: 2 });
    expect(viewFor(s, "p0").lockedIn).toEqual([]);
    s = run(s, move("p1"));
    expect(s.log.at(-2)).toEqual({ type: "moveLocked", visibility: { kind: "public" }, player: "p1", round: 2 });
  });

  it("a missed move (default at the deadline) never shows as locked in", () => {
    const s = run(createGame(config([true, true, true])), move("p0"), { type: "advance", deadline: { kind: "round", round: 1 } });
    expect(s.log.filter((e) => e.type === "moveLocked").map((e) => (e as { player: string }).player)).toEqual(["p0"]);
  });
});

