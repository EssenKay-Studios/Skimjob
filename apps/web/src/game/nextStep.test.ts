// The action button's moments, from real engine views (owner, 16 Nov). design §3.2, §9.5, §9.6, §10, §15.6
import { applyEvent, handleCommand, privateTo, viewFor, type GameState, type PlayerCommand, type SystemCommand } from "@skimjob/engine";
import { describe, expect, it } from "vitest";
import { createGame } from "./deal.testkit";
import { nextStep } from "./nextStep";

const config = {
  seed: "next-step",
  players: ["Ana", "Max", "Cy", "Dee", "Eve"].map((name, i) => ({ id: `p${i + 1}`, name, isBot: false })),
  job: "bank" as const,
  eventsEnabled: false,
  voteVisibility: "hiddenThenRevealed" as const,
};
function run(state: GameState, ...commands: (PlayerCommand | SystemCommand)[]): GameState {
  for (const c of commands) {
    const r = handleCommand(state, c);
    if (!r.ok) throw new Error(`${c.type}: ${r.reason}`);
    state = r.state;
  }
  return state;
}
const game = (shop: GameState["shop"] = ["tail", "softShoes", "plantEvidence"]): GameState => ({ ...createGame(config), shop });
const ROUND: SystemCommand = { type: "advance", deadline: { kind: "round", round: 1 } };
const ALIBI: SystemCommand = { type: "advance", deadline: { kind: "alibi", round: 1 } };
const step = (s: GameState, me = "p1", picked: string | null = null) => nextStep(viewFor(s, me), picked);
/** Round 1 into its result window, an emergency called by p3 and opened. */
const voting = (s: GameState) => run(s, ROUND, ALIBI, { type: "callEmergency", player: "p3" }, { type: "advance", deadline: { kind: "openMeeting", meetingId: "emergency-1" } });
const shake = (player: string, target: string): PlayerCommand => ({ type: "castVote", player, vote: { kind: "shakedown", target } });

describe("the action button and its countdown (design §15.6)", () => {
  it("planning: \"Pick a room\", then \"Grab from <Room>\", then once locked in (final) \"Grabbed from <Room>\" and the round's countdown", () => {
    expect(step(game())).toEqual({ label: "No room picked", action: { text: "Pick a room", opens: "round" }, timer: null });
    expect(step(game(), "p1", "vault")).toEqual({ label: "Vault", action: { text: "Grab from Vault", opens: "round" }, timer: null });
    const locked = run(game(), { type: "submitMove", player: "p1", move: { room: "vault", duffel: 2, pocket: 1 } });
    expect(step(locked, "p1", "office")).toEqual({ label: "Grabbed from Vault", action: null, timer: { key: "round:1", label: "round ends in" } });
  });

  it("the alibi window: the phase and its countdown until you post, then \"You said: <Room>\" (design §10)", () => {
    const s = run(game(), ROUND);
    expect(step(s)).toEqual({ label: "Alibis", action: null, timer: { key: "alibi:1", label: "closes in" } });
    const said = run(s, { type: "postAlibi", player: "p1", round: 1, room: "vault" });
    expect(step(said)).toEqual({ label: "You said: Vault", action: null, timer: { key: "alibi:1", label: "closes in" } });
  });

  it("the result window, then an emergency called: no button, the moment's name and its countdown (design §9.3)", () => {
    const s = run(game(), ROUND, ALIBI);
    expect(step(s)).toEqual({ label: "Round 1 result", action: null, timer: { key: "result:1", label: "next round in" } });
    const called = run(s, { type: "callEmergency", player: "p3" });
    expect(step(called)).toEqual({ label: "Emergency meeting", action: null, timer: { key: "openMeeting:emergency-1", label: "opens in" } });
  });

  it("a meeting: \"Vote now\" opens the vote dialog; once voted (final) \"Voted: <name>\" or \"Voted: skip\" and the votes' countdown (design §9.5)", () => {
    const s = voting(game());
    expect(step(s)).toEqual({ label: "Emergency meeting", action: { text: "Vote now", opens: "vote" }, timer: null });
    const after = { key: "closeMeeting:emergency-1", label: "votes close in" };
    expect(step(run(s, shake("p1", "p2")))).toEqual({ label: "Voted: Max", action: null, timer: after });
    expect(step(run(s, { type: "castVote", player: "p1", vote: { kind: "skip" } }))).toEqual({ label: "Voted: skip", action: null, timer: after });
  });

  it("a passed shakedown: the Bail holder gets \"Use your Bail?\", then \"Bail: used\" or \"Bail: kept\"; everyone else the name and countdown (design §9.6)", () => {
    const withBail = applyEvent(game(["bail", "tail", "softShoes"]), { type: "perkBought", visibility: privateTo("p2"), player: "p2", round: 1, perk: { kind: "bail" }, cost: 0 });
    const s = run(voting(withBail), shake("p1", "p2"), shake("p3", "p2"), shake("p4", "p2"), { type: "advance", deadline: { kind: "closeMeeting", meetingId: "emergency-1" } });
    expect(s.phase.kind).toBe("shakedownPending");
    const lands = { key: "resolveShakedown:emergency-1", label: "lands in" };
    expect(step(s, "p2")).toEqual({ label: "Shakedown on you", action: { text: "Use your Bail?", opens: "round" }, timer: null });
    expect(step(run(s, { type: "chooseBail", player: "p2", use: true }), "p2")).toEqual({ label: "Bail: used", action: null, timer: lands });
    expect(step(run(s, { type: "chooseBail", player: "p2", use: false }), "p2")).toEqual({ label: "Bail: kept", action: null, timer: lands });
    expect(step(s, "p1")).toEqual({ label: "Shakedown on Max", action: null, timer: lands });
  });
});
