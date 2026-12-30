// The action button's moments, from real engine views (owner, 16 Nov). design §3.2, §10, §15.6
import { createGame, handleCommand, viewFor, type GameState, type PlayerCommand, type SystemCommand } from "@skimjob/engine";
import { describe, expect, it } from "vitest";
import { nextStep } from "./nextStep";

const config = {
  seed: "next-step",
  players: ["Ana", "Max", "Cy", "Dee", "Eve"].map((name, i) => ({ id: `p${i + 1}`, name, isBot: false })),
  job: "bank" as const,
  eventsEnabled: false,
};
function run(state: GameState, ...commands: (PlayerCommand | SystemCommand)[]): GameState {
  for (const c of commands) {
    const r = handleCommand(state, c);
    if (!r.ok) throw new Error(`${c.type}: ${r.reason}`);
    state = r.state;
  }
  return state;
}
const game = (): GameState => createGame(config);
const ROUND: SystemCommand = { type: "advance", deadline: { kind: "round", round: 1 } };
const step = (s: GameState, me = "p1", picked: string | null = null) => nextStep(viewFor(s, me), picked);

describe("the action button and its countdown (design §15.6)", () => {
  it("planning: \"Pick a room\", then \"Grab from <Room>\", then once locked in (final) \"Grabbed from <Room>\" and the round's countdown", () => {
    expect(step(game())).toEqual({ label: "No room picked", action: { text: "Pick a room" }, timer: null });
    expect(step(game(), "p1", "vault")).toEqual({ label: "Vault", action: { text: "Grab from Vault" }, timer: null });
    const locked = run(game(), { type: "submitMove", player: "p1", move: { room: "vault", duffel: 2, pocket: 1 } });
    expect(step(locked, "p1", "office")).toEqual({ label: "Grabbed from Vault", action: null, timer: { key: "round:1", label: "round ends in" } });
  });

  it("the alibi window: the phase and its countdown until you post, then \"You said: <Room>\" (design §10)", () => {
    const s = run(game(), ROUND);
    expect(step(s)).toEqual({ label: "Alibis", action: null, timer: { key: "alibi:1", label: "closes in" } });
    const said = run(s, { type: "postAlibi", player: "p1", round: 1, room: "vault" });
    expect(step(said)).toEqual({ label: "You said: Vault", action: null, timer: { key: "alibi:1", label: "closes in" } });
  });
});
