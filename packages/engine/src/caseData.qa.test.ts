// QA (#378): edge cases of the engine case board — was with you under a power
// cut (design §10.2, §11.1), marks in the liar score (§10.3, §15.4), your own
// take, 3 and 12 seats, and determinism.
import { describe, expect, it } from "vitest";
import { handleCommand, viewFor, type GameConfig, type GameState, type Move, type PlayerCommand, type SystemCommand } from "./index";
import { caseData, caseText, liarOf } from "./caseBoard";
import { createGame } from "./deal.testkit";
import { OLD_NUMBERS } from "./oldNumbers.testkit";

const cfg = (n: number): GameConfig => ({
  seed: "case-data-qa",
  players: Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `N${i + 1}`, isBot: false })),
  job: "bank",
  eventsEnabled: false,
  voteVisibility: "hiddenThenRevealed",
  // The Lobby is these scripts' filler, so they keep the old numbers (oldNumbers.testkit.ts).
  contentOverrides: OLD_NUMBERS,
});

function run(state: GameState, ...commands: (PlayerCommand | SystemCommand)[]): GameState {
  for (const c of commands) {
    const r = handleCommand(state, c);
    if (!r.ok) throw new Error(`${c.type}: ${r.reason}`);
    state = r.state;
  }
  return state;
}
const move = (player: string, m: Move): PlayerCommand => ({ type: "submitMove", player, move: m });
const grab = (room: string, duffel = 1, pocket = 0): Move => ({ room, duffel, pocket });
const close = (s: GameState): GameState =>
  run(s, { type: "advance", deadline: { kind: "alibi", round: s.resolvedRound } }, { type: "advance", deadline: { kind: "result", round: s.resolvedRound } });
const playRound = (s: GameState, moves: Move[], ...alibis: PlayerCommand[]): GameState =>
  close(run(s, ...moves.map((m, i) => move(`p${i + 1}`, m)), { type: "advance", deadline: { kind: "round", round: s.round } }, ...alibis));
const rowOf = (s: GameState, me: string, player: string) => caseData(viewFor(s, me)).grid.find((r) => r.player === player)!;

describe("QA: was with you — design §10.2, §11.1", () => {
  // p5 (Electrician) cuts the Office in round 1; it is dark in round 2. You (p1) and Ben (p3) stand in the Office both rounds.
  const roles = ["lookout", "detective", "hacker", "mole", "electrician"];
  let s = createGame(cfg(5), roles);
  s = playRound(s, [grab("office"), grab("lobby"), grab("office"), grab("lobby"), { ...grab("lobby"), ability: { kind: "blackout", room: "office" } }]);
  s = playRound(s, [grab("office"), grab("lobby"), grab("office"), grab("lobby"), grab("lobby")], { type: "postAlibi", player: "p3", round: 2, room: "vault" });

  it("rings Ben in the lit round, and nobody in the blacked-out one", () => {
    const ben = rowOf(s, "p1", "p3").cells;
    expect(ben[0]!.withYou).toBe(true);
    expect(ben[1]!.withYou).toBe(false);
    // Nobody is ringed in the dark round, and you are never ringed on your own row.
    expect(caseData(viewFor(s, "p1")).grid.flatMap((r) => r.cells.filter((c) => c.round === 2 && c.withYou))).toEqual([]);
    expect(rowOf(s, "p1", "p1").cells.every((c) => !c.withYou)).toBe(true);
  });

  it("is private: Ava (in the Lobby) doesn't see you and Ben ringed together", () => {
    expect(rowOf(s, "p2", "p3").cells[0]!.withYou).toBe(false);
    expect(rowOf(s, "p2", "p1").cells[0]!.withYou).toBe(false);
  });
});

describe("QA: your own take and the grid — design §10.2, §15.4", () => {
  it("shows only your own take, with pocket and duffel, on your own row", () => {
    const s = playRound(createGame(cfg(5)), [grab("office", 1, 1), grab("lobby", 0, 1), grab("lobby"), grab("lobby"), grab("lobby")]);
    const d = caseData(viewFor(s, "p1"));
    expect(d.grid.find((r) => r.player === "p1")!.cells[0]!.take).toMatchObject({ room: "office", took: 2, duffel: 1, pocket: 1 });
    expect(d.grid.filter((r) => r.player !== "p1").every((r) => r.cells.every((c) => c.take === undefined))).toBe(true);
    expect(d.coins).toEqual([{ round: 1, taken: 6, reached: 4 }]);
    expect(caseText(d, viewFor(s, "p1"))).toContain("took 2: 1 duffel, 1 pocket");
    expect(caseText(caseData(viewFor(s, "p3")), viewFor(s, "p3")).split("\n").find((l) => l.startsWith("- N1: R1"))).not.toContain("took");
  });

  it("works at 3 and 12 seats: one row per seat, every round, a score for everyone else", () => {
    for (const n of [3, 12]) {
      let s = createGame(cfg(n));
      for (let r = 0; r < 2; r++) s = playRound(s, Array.from({ length: n }, () => grab("lobby")));
      const d = caseData(viewFor(s, "p1"));
      expect(d.grid.map((r) => r.player)).toEqual(cfg(n).players.map((p) => p.id));
      expect(d.grid.every((r) => r.cells.map((c) => c.round).join() === "1,2")).toBe(true);
      expect(d.scores.map((x) => x.player).sort()).toEqual(cfg(n).players.map((p) => p.id).filter((p) => p !== "p1").sort());
      expect(d.played).toBe(2);
    }
  });

  it("is deterministic: the same view gives the same board and text", () => {
    const s = playRound(createGame(cfg(5)), [grab("office"), grab("vault"), grab("office"), grab("lobby"), grab("lobby")], { type: "postAlibi", player: "p3", round: 1, room: "vault" });
    expect(caseData(viewFor(s, "p1"))).toEqual(caseData(viewFor(s, "p1")));
    expect(caseText(caseData(viewFor(s, "p1")), viewFor(s, "p1"))).toBe(caseText(caseData(viewFor(s, "p1")), viewFor(s, "p1")));
  });
});

describe("QA: marks in the liar score — design §10.3, §15.4", () => {
  // You and Ben in the Office; Ben says the Vault: one ⚠ on Ben.
  const base = playRound(createGame(cfg(5)), [grab("office"), grab("vault"), grab("office"), grab("lobby"), grab("lobby")], { type: "postAlibi", player: "p3", round: 1, room: "vault" });
  const mark = (s: GameState, target: string, m: "liar" | "trusted"): GameState => run(s, { type: "markAlibi", player: "p1", round: 1, target, mark: m } as PlayerCommand);
  const score = (s: GameState, p: string) => caseData(viewFor(s, "p1")).scores.find((x) => x.player === p)!;

  it("a Trusted mark cancels a ⚠: Ben at 0 is nobody's most likely liar", () => {
    expect(score(base, "p3").points).toBe(1);
    const s = mark(base, "p3", "trusted");
    expect(score(s, "p3").points).toBe(0);
    expect(liarOf(caseData(viewFor(s, "p1")))?.player).not.toBe("p3");
  });

  it("a Trusted mark alone goes below 0 and still lists its reason", () => {
    const s = mark(base, "p2", "trusted");
    expect(score(s, "p2")).toMatchObject({ points: -1, reasons: [{ round: 1, points: -1 }] });
  });

  it("only your latest mark counts: Liar then Trusted is −1, not 0", () => {
    const s = mark(mark(base, "p2", "liar"), "p2", "trusted");
    expect(score(s, "p2").points).toBe(-1);
    expect(score(s, "p2").reasons).toHaveLength(1);
  });

  it("is private: your marks don't move anyone else's board", () => {
    const s = mark(base, "p3", "liar");
    expect(caseData(viewFor(s, "p2"))).toEqual(caseData(viewFor(base, "p2")));
  });
});
