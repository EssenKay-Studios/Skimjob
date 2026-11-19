// Powers you can see (owner, 19 Nov; design §5.3, §11.1, §15.4, §15.6): the lock-in line, the board's
// public marks on the raid's template, the round card's marks and your private power lines.
import { BANK_JOB } from "@skimjob/content";
import { handleCommand, viewFor, type GameConfig, type GameState, type PlayerCommand, type PlayerView, type SystemCommand } from "@skimjob/engine";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BankCutaway } from "../art/BankCutaway";
import { boardScene, roomMarks } from "./board";
import { createGame } from "./deal.testkit";
import { powerPlan } from "./move";
import { snapshotOf } from "./snapshot";
import { MovePanel } from "../screens/MovePanel";

const config = (): GameConfig => ({
  seed: "powers-test",
  players: Array.from({ length: 4 }, (_, i) => ({ id: `p${i + 1}`, name: ["Ana", "Ben", "Cyd", "Dez"][i]!, isBot: i > 0 })),
  job: "bank",
  eventsEnabled: false,
  voteVisibility: "hiddenThenRevealed",
});
function run(state: GameState, ...commands: (PlayerCommand | SystemCommand)[]): GameState {
  for (const c of commands) {
    const r = handleCommand(state, c);
    if (!r.ok) throw new Error(`${c.type}: ${r.reason}`);
    state = r.state;
  }
  return state;
}
const move = (player: string, room: string, ability?: object): PlayerCommand =>
  ({ type: "submitMove", player, move: { room, duffel: BANK_JOB.rooms[room]?.coins ?? 0, pocket: 0, ...(ability && { ability }) } }) as PlayerCommand;
const advance = (kind: "round" | "alibi" | "result", round: number): SystemCommand => ({ type: "advance", deadline: { kind, round } }) as SystemCommand;

/** Ana, the Electrician, cuts the Vault's power in round 1: it is dark in round 2. */
function cut(): GameState {
  const s = run(createGame(config(), ["electrician"]), move("p1", "office", { kind: "blackout", room: "vault" }), move("p2", "lobby"), move("p3", "lobby"), move("p4", "rooftop"), advance("round", 1));
  return run(s, advance("alibi", 1), advance("result", 1));
}

describe("powers you can see (owner, 19 Nov)", () => {
  it("at lock-in, the power's plan in an \"Only you\" line under your move", () => {
    const s = run(createGame(config(), ["electrician"]), move("p1", "office", { kind: "blackout", room: "vault" }));
    const v = viewFor(s, "p1");
    const out = renderToStaticMarkup(createElement(MovePanel, { view: v, round: 1, timers: [], offset: 0, send: async () => ({ ok: true as const }), pick: { room: null, draft: { wanted: 0, pocket: 0, watch: null, powerRooms: [], powerPlayer: null }, setDraft: () => {} } }));
    expect(out).toContain("Only you · your power");
    expect(out).toContain("Cutting the lights in the Vault next round: nobody there is seen, its cameras go dark.");
    expect(powerPlan({ kind: "reopen", room: "vault" }, v)).toBe("Tearing the tape off the Vault: it reopens next round.");
    expect(powerPlan({ kind: "absolve", target: "p2" }, v)).toBe("Taking back what Ben holds above the share at this round's split.");
  });

  it("the dark round: the board marks the room for everyone, never who did it", () => {
    const s = cut();
    expect(s.phase).toMatchObject({ kind: "planning", round: 2 });
    for (const p of ["p1", "p2"]) {
      const v = viewFor(s, p);
      expect(roomMarks(v, 2)).toEqual({ dark: ["vault"], reopened: [] });
      expect(boardScene(v).dark).toEqual(["vault"]);
    }
    expect(roomMarks(viewFor(s, "p1"), 1).dark).toEqual([]);
    const art = renderToStaticMarkup(createElement(BankCutaway, { dark: ["vault"], reopened: ["office"] }));
    expect(art).toContain(">POWER CUT</text>");
    expect(art).toContain(">REOPENED</text>");
    expect(art).toMatch(/aria-label="Vault, power cut"/);
    expect(art).toMatch(/aria-label="Office, reopened"/);
    // A taped-off room shows CLOSED, whatever else is marked.
    expect(renderToStaticMarkup(createElement(BankCutaway, { taped: { vault: 2 }, dark: ["vault"] }))).not.toContain("POWER CUT");
  });

  it("the round's card: the dark room for everyone; the power line only for the Electrician", () => {
    let s = cut();
    s = run(s, move("p1", "lobby"), move("p2", "office"), move("p3", "office"), move("p4", "rooftop"), advance("round", 2), advance("alibi", 2));
    const card = (p: string) => snapshotOf(viewFor(s, p) as PlayerView, 2)!;
    expect(card("p2").floors.flat().find((r) => r.id === "vault")?.mark).toBe("dark");
    expect(card("p2").powers).toEqual([]);
    expect(card("p1").powers).toEqual(["Round 1: you cut the power in the Vault for round 2: nobody there is seen, its cameras are offline."]);
    expect(snapshotOf(viewFor(s, "p1"), 1)!.powers).toEqual([]);
  });
});
