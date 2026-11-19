// Bot role claims and bluffs, and claims in the suspicion model. docs/roles-v2.md §4; design §11.3, §15.4, §19.3
import { describe, expect, it } from "vitest";
import { handleCommand, viewFor, type GameState, type PlayerCommand } from "@skimjob/engine";
import { PERSONALITIES, type Personality } from "./personalities";
import { decide, type Random } from "./bot";
import { accused, bluffFor, chooseClaim, publicSuspicion } from "./claims";
import { suspicion } from "./suspicion";
import { closeAlibi, game, round, run } from "./testkit";

/** A personality with no noise or misreading at votes, so a test can pin its behaviour. */
const exact = (base: Personality, change: Partial<Personality> = {}): Personality => ({ ...base, noise: 0, misread: 0, hunch: 0, ...change });
const rolls = (...values: number[]): Random => () => values.shift() ?? 0.5;

const withRole = (s: GameState, player: string, role: string): GameState => {
  const me = s.players[player] as GameState["players"][string];
  return { ...s, players: { ...s.players, [player]: { ...me, role } } };
};
/** Ana is the target of a shakedown that has just passed (the shakedown window). */
const pending = (s: GameState, target = "ana"): GameState => ({ ...s, phase: { kind: "shakedownPending", meetingId: "meeting-1", target } });
/** A regular meeting is due: claims are made now (v2 §4), but nobody accuses ana. */
const awaiting = (s: GameState): GameState => ({ ...s, phase: { kind: "awaitingMeeting", meeting: "regular", meetingId: "meeting-1" } });
const claims = (cmds: PlayerCommand[]) => cmds.filter((c) => c.type === "claimRole");
/** One of each role: the Exact role list holds each once. */
const CREW = { ana: "lookout", ben: "auditor", carl: "detective", dee: "priest", eve: "hacker" };
const crew = (roles: Record<string, string> = {}) => game(5, { ...CREW, ...roles });

describe("bot claims — docs/roles-v2.md §4", () => {
  it("a crew bot claims its true role when accused, with chance 1 − its lie", () => {
    const s = pending(withRole(crew(), "ana", "lookout"));
    expect(accused(viewFor(s, "ana"))).toBe("shakedown");
    expect(chooseClaim(viewFor(s, "ana"), exact(PERSONALITIES.honest), rolls(0.99))).toBe("lookout"); // lie 0: always
    expect(chooseClaim(viewFor(s, "ana"), exact(PERSONALITIES.opportunist), rolls(0.05))).toBe("lookout"); // lie 0.9: 10%
    expect(chooseClaim(viewFor(s, "ana"), exact(PERSONALITIES.opportunist), rolls(0.2))).toBeNull();
    // Not accused: no claim (the Lookout's own line is "truthfully, with its sightings").
    expect(chooseClaim(viewFor(awaiting(withRole(crew(), "ana", "lookout")), "ana"), exact(PERSONALITIES.honest), rolls(0))).toBeNull();
  });

  it("claims only around meetings, once between meetings, and the engine accepts the claim", () => {
    const s = pending(crew());
    const cmds = claims(decide(viewFor(s, "ana"), exact(PERSONALITIES.honest), rolls(0), "test-crew"));
    expect(cmds).toEqual([{ type: "claimRole", player: "ana", role: "lookout" }]);
    const after = run(s, ...cmds);
    expect(claims(decide(viewFor(after, "ana"), exact(PERSONALITIES.honest), rolls(0), "test-crew"))).toEqual([]);
    // Planning, no meeting coming: never.
    expect(chooseClaim(viewFor(crew(), "ana"), exact(PERSONALITIES.honest), rolls(0))).toBeNull();
  });

  it("per-role lines: the Lookout, Auditor, Fixer and Priest don't claim unprompted", () => {
    const free = (role: string) => chooseClaim(viewFor(awaiting(withRole(crew(), "ana", role)), "ana"), exact(PERSONALITIES.honest), rolls(0));
    expect(free("lookout")).toBeNull();
    expect(free("auditor")).toBeNull();
    expect(free("fixer")).toBeNull();
    expect(free("priest")).toBeNull();
  });

  it("the Priest claims only after its own vote", () => {
    const s = withRole(crew(), "ana", "priest");
    const meeting: GameState = { ...pending(s), phase: { kind: "meeting", meetingId: "meeting-1" } } as GameState;
    // Accused through an open-mode ballot isn't needed here: a pending shakedown has no vote to wait for.
    expect(chooseClaim(viewFor(pending(s), "ana"), exact(PERSONALITIES.honest), rolls(0), true)).toBeNull();
    expect(chooseClaim(viewFor(meeting, "ana"), exact(PERSONALITIES.honest), rolls(0), false)).toBeNull();
  });

  // design §19.3: the Mole, the Fixer and evidence-leaving roles bluff a passive role on the role list nobody else claimed.
  it("the Mole bluffs a safe role when accused, never one someone else claimed", () => {
    // The Exact role list holds the Mole, a Smooth Talker and a Locksmith.
    const listed = { ana: "mole", dee: "smoothTalker", eve: "locksmith" };
    const mole = pending(crew(listed));
    expect(chooseClaim(viewFor(mole, "ana"), exact(PERSONALITIES.greedy), rolls(0))).toBe("smoothTalker");
    const taken = run(mole, { type: "claimRole", player: "ben", role: "smoothTalker" });
    expect(bluffFor(viewFor(taken, "ana"))).toBe("locksmith");
    expect(bluffFor(viewFor(run(taken, { type: "claimRole", player: "carl", role: "locksmith" }), "ana"))).toBeNull();
    for (const role of ["fixer", "hacker", "electrician"]) expect(bluffFor(viewFor(pending(crew({ ...listed, ana: role })), "ana")), role).toBe("smoothTalker");
    // Not on the role list: never bluffed.
    expect(bluffFor(viewFor(pending(crew({ ana: "mole" })), "ana"))).toBeNull();
    // Not accused: it keeps quiet.
    expect(chooseClaim(viewFor(awaiting(crew(listed)), "ana"), exact(PERSONALITIES.greedy), rolls(0))).toBeNull();
    // It sticks to its story in later stretches.
    const told = run(mole, { type: "claimRole", player: "ana", role: "fixer" });
    expect(bluffFor(viewFor(told, "ana"))).toBe("fixer");
  });

  it("someone else claiming my (unique) role counts as an accusation, and I know they lie", () => {
    const s = run(awaiting(withRole(crew(), "ana", "lookout")), { type: "claimRole", player: "ben", role: "lookout" });
    expect(accused(viewFor(s, "ana"))).toBe("suspected");
    const scores = suspicion(viewFor(s, "ana"));
    // design §15.4 Over-claimed role: one ⚠, one point on the board.
    expect(scores.get("ben")).toBe(1);
    expect(chooseClaim(viewFor(s, "ana"), exact(PERSONALITIES.honest), rolls(0))).toBe("lookout"); // the counter-claim
  });
});

describe("claims in the board's liar score — v2 §4, design §15.4", () => {
  it("a role claimed by more players than the Exact list holds raises suspicion of every claimant — design §15.4", () => {
    const s = run(
      crew({ ana: "auditor", ben: "hacker", carl: "priest", dee: "lookout", eve: "lookout" }),
      { type: "claimRole", player: "ben", role: "detective" },
      { type: "claimRole", player: "carl", role: "detective" },
      { type: "claimRole", player: "dee", role: "lookout" },
      { type: "claimRole", player: "eve", role: "lookout" },
    );
    const scores = suspicion(viewFor(s, "ana"));
    for (const id of ["ben", "carl"]) expect(scores.get(id)).toBe(1);
    // Two Lookouts dealt (a repeat, design §11.3): two claims add up.
    for (const id of ["dee", "eve"]) expect(scores.get(id)).toBe(0);
    const pub = publicSuspicion(viewFor(s, "ana"));
    expect(pub.get("ben")).toBeGreaterThan(pub.get("dee") ?? 0);
  });
});

describe("public suspicion — design §7.4, §10.1, §15.4", () => {
  it("a missing alibi is a fact, not a mark against them: their real room weighs as it is, and a no-coin room clears them — design §10.1", () => {
    // Ana pockets 2 of the Vault's 6; Ben (Office) and Dee (Rooftop) post no alibi, so the window's close shows them there.
    const s = round(game(4), { ana: { room: "vault", pocket: 2 }, ben: { room: "office", alibi: null }, carl: { room: "rooftop" }, dee: { room: "rooftop", alibi: null } });
    const pub = publicSuspicion(viewFor(s, "ana"));
    // The 2 missing coins, by room limit, +1 for an alibi (it may be a lie): Vault 7, Office 4, Rooftop said 1, Rooftop fact 0.
    expect(pub.get("ana")).toBeCloseTo((2 * 7) / 12);
    expect(pub.get("ben")).toBeCloseTo((2 * 4) / 12);
    expect(pub.get("carl")).toBeCloseTo((2 * 1) / 12);
    expect(pub.get("dee")).toBe(0);
    // With nothing missing, nobody is suspected, alibi or not.
    const clean = round(game(4), { ana: { room: "vault" }, ben: { room: "office", alibi: null }, carl: { room: "rooftop" }, dee: { room: "rooftop", alibi: null } });
    expect([...publicSuspicion(viewFor(clean, "ana")).values()]).toEqual([0, 0, 0, 0]);
  });

  it("a quiet grab is no theft: only the round's missing coins count, not the room's limit — design §7.4, §15.4", () => {
    // Everyone takes 1 coin from the Vault (limit 6) and hands it in.
    let s = run(game(3), ...["ana", "ben", "carl"].map((player) => ({ type: "submitMove", player, move: { room: "vault", duffel: 1, pocket: 0 } })), { type: "advance", deadline: { kind: "round", round: 1 } });
    s = closeAlibi(run(s, ...["ana", "ben", "carl"].map((player) => ({ type: "postAlibi", player, round: 1, room: "vault" }))));
    expect([...publicSuspicion(viewFor(s, "ana")).values()]).toEqual([0, 0, 0]);
  });
});
