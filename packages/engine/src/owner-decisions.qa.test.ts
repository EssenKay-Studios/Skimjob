// QA (PR #21, owner answers 1 Nov; docs/archive/extension.md): the one vote rule at every
// crew size, rounds resolving straight into meetings and the result window,
// shakedown windows and the last round, and repeating cards (§13).
import { BANK_JOB, EVENTS } from "@skimjob/content";
import { describe, expect, it } from "vitest";
import type { GameConfig, GameEvent, GameState } from "./types";
import { setupEvents, validateConfig } from "./setup";
import { replay } from "./reduce";
import { handleCommand } from "./handle";
import { meetingResult } from "./meeting";
import { roundJob } from "./deck";
import { viewFor } from "./view";
import { R6_COINS } from "./v01-numbers.testkit";
import { fullGrab } from "./grab.testkit";
import { lobbyCoins } from "./oldNumbers.testkit";

const seats = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, isBot: true }));
function config(n: number, extra: Partial<GameConfig> = {}): GameConfig {
  return {
    seed: "qa-owner",
    players: seats(n),
    job: "bank",
    eventsEnabled: false,
    voteVisibility: "hiddenThenRevealed",
    contentOverrides: R6_COINS,
    ...extra,
  };
}
/** Seat i gets roles[i] (a Lookout if missing: its power acts only when used). */
function game(cfg: GameConfig, roles: string[] = []): GameState {
  let seat = 0;
  return replay(cfg, setupEvents(cfg).map((e): GameEvent => (e.type === "roleDealt" ? { ...e, role: roles[seat++] ?? "lookout" } : e)));
}
type Cmd = unknown | ((s: GameState) => unknown);
const exec = (s: GameState, c: Cmd) => handleCommand(s, typeof c === "function" ? (c as (s: GameState) => unknown)(s) : c);
function run(state: GameState, ...cs: Cmd[]): GameState {
  return cs.reduce<GameState>((s, c) => {
    const r = exec(s, c);
    if (!r.ok) throw new Error(`rejected: ${r.reason}`);
    return r.state;
  }, state);
}
function refused(state: GameState, c: Cmd): string {
  const r = exec(state, c);
  if (r.ok) throw new Error("expected a rejection");
  return r.reason;
}
const ROUND = (s: GameState) => ({ type: "advance", deadline: { kind: "round", round: s.round } });
const ALIBI = (s: GameState) => ({ type: "advance", deadline: { kind: "alibi", round: s.resolvedRound } });
const mv = (player: string, room: string, pocket = 0, extra: object = {}) => ({ type: "submitMove", player, move: { ...fullGrab(room, pocket, R6_COINS), ...extra } });
const open = (meetingId: unknown) => ({ type: "advance", deadline: { kind: "openMeeting", meetingId } });
const close = (meetingId: unknown) => ({ type: "advance", deadline: { kind: "closeMeeting", meetingId } });
const RESULT = (s: GameState) => ({ type: "advance", deadline: { kind: "result", round: s.resolvedRound } });
/** The deadlines outside planning, nobody voting: the alibi window (design §10), the meeting a round called (§9.1, §9.2), then the result window (§9.3). */
function pass(s: GameState): GameState {
  if (s.phase.kind === "alibi") return run(s, ALIBI);
  if (s.phase.kind === "result") return run(s, RESULT);
  if (s.phase.kind !== "awaitingMeeting") throw new Error(`unexpected ${s.phase.kind}`);
  const { meetingId } = s.phase;
  return run(s, { type: "scheduleMeeting", meetingId, slot: "x" }, open(meetingId), close(meetingId));
}
const vote = (player: string, target: string | null) => ({ type: "castVote", player, vote: target === null ? { kind: "skip" } : { kind: "shakedown", target } });
const LAST = <T extends GameEvent["type"]>(s: GameState, type: T) => s.log.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type).at(-1);
const m = (entries: [string, number][]) => new Map(entries);

describe("QA the most votes wins, at 8 and 9 players — design §9.5 (owner, 19 Nov)", () => {
  it.each([
    // [name, skipWeight, targets, expected]
    ["8p: 4 of 8 alone on top", 0, m([["a", 4], ["b", 3], ["c", 1]]), "shakedown"],
    ["9p: 3 of 9 alone on top is enough now", 2, m([["a", 3], ["b", 2], ["c", 2]]), "shakedown"],
    ["9p: two absent, 2 of 7 on top", 1, m([["a", 2], ["b", 1], ["c", 1]]), "shakedown"],
    ["9p: 1 vote of 9 cast is enough (no quorum)", 0, m([["a", 1]]), "shakedown"],
    ["12p: 6 and 6", 0, m([["a", 6], ["b", 6]]), "noMajority"],
    ["12p: a player tied with skip", 5, m([["a", 5], ["b", 2]]), "noMajority"],
    ["12p: skip alone on top", 5, m([["a", 4], ["b", 3]]), "skipped"],
    ["9p Smooth Talker: ST + 2 = 4 beats 3", 2, m([["a", 4], ["b", 3]]), "shakedown"],
    ["9p Smooth Talker skipping breaks a 3–3 tie for skip", 4, m([["a", 3], ["b", 3]]), "skipped"],
    ["nobody voted", 0, m([]), "noMajority"],
  ] as const)("%s", (_n, skip, targets, expected) => {
    expect(meetingResult(skip, targets).kind).toBe(expected);
  });

  it("the plurality numbers are gone from content overrides", () => {
    expect(validateConfig(config(9, { contentOverrides: { shakedown: { pluralityFromPlayers: 9 } } as never }))).not.toEqual([]);
  });

  // An emergency meeting called in round 1's result window (design §9.3).
  function emergencyVote(n: number, votes: [string, string | null][]): GameState {
    const roles = [...Array<string>(n - 1).fill("lookout"), "smoothTalker"];
    // Bail in the shop, so a passed shakedown waits for its Bail choice window (design §9.6).
    const g = game(config(n), roles);
    const withBail = replay(g.config, g.log.map((e): GameEvent => (e.type === "shopDealt" ? { ...e, perks: ["tail", "softShoes", "bail"] } : e)));
    let s = run(withBail, ROUND, ALIBI);
    expect(s.phase).toEqual({ kind: "result", round: 1 });
    s = run(s, { type: "callEmergency", player: "p8" }, open("emergency-1"));
    expect(refused(s, RESULT)).toMatch(/no result window is open/);
    expect(refused(s, mv("p0", "lobby"))).toMatch(/only be submitted while a round is being planned/);
    s = run(s, ...votes.map(([p, t]) => vote(p, t)));
    return run(s, close("emergency-1"));
  }
  const ballots: [string, string | null][] = [["p1", "p0"], ["p2", "p0"], ["p3", "p0"], ["p4", "p5"], ["p5", "p4"], ["p6", "p4"], ["p7", null], ["p8", null]];
  const majority: [string, string | null][] = [["p1", "p0"], ["p2", "p0"], ["p3", "p0"], ["p4", "p0"], ["p5", "p0"], ["p6", "p4"], ["p7", null], ["p8", null]];

  it("9p integrated: 5 of 8 passes; the next round waits out the shakedown window, then starts (design §9.3)", () => {
    let s = emergencyVote(9, majority);
    expect(LAST(s, "meetingClosed")?.result).toEqual({ kind: "shakedown", target: "p0" });
    expect(s.phase.kind).toBe("shakedownPending");
    expect(refused(s, RESULT)).toMatch(/no result window/);
    refused(s, ROUND);
    s = run(s, { type: "advance", deadline: { kind: "resolveShakedown", meetingId: "emergency-1" } });
    expect(s.phase).toEqual({ kind: "planning", round: 2 });
    expect(replay(s.config, s.log)).toEqual(s);
  });

  it("8p integrated: 3 votes alone on top is a shakedown now; 3 and 3 is none (owner, 19 Nov)", () => {
    const at8 = () => run(game(config(8)), ROUND, ALIBI, { type: "callEmergency", player: "p7" }, open("emergency-1"));
    const lead = run(at8(), ...ballots.slice(0, 7).map(([p, v]) => vote(p, v)), close("emergency-1"));
    expect(LAST(lead, "meetingClosed")?.result).toEqual({ kind: "shakedown", target: "p0" });
    const tied = run(at8(), ...[...ballots.slice(0, 6), ["p7", "p4"] as [string, string]].map(([p, v]) => vote(p, v)), close("emergency-1"));
    expect(LAST(tied, "meetingClosed")).toMatchObject({ result: { kind: "noMajority" }, tally: { targets: { p0: 3, p4: 3 } } });
    expect(tied.phase).toEqual({ kind: "planning", round: 2 });
  });
});

describe("QA Shift change — design §13", () => {
  it("the Vault gives 1 extra coin and nothing else changes (no crew-size scaling)", () => {
    const surged = roundJob(BANK_JOB, { round: 2, id: "shiftChange", room: null } as never, EVENTS);
    expect(surged.rooms.vault).toEqual({ ...BANK_JOB.rooms.vault, coins: (BANK_JOB.rooms.vault?.coins ?? 0) + 1 });
  });
});

describe("QA alibis only in the alibi window — design §10 (owner, 13 Nov)", () => {
  it("a round resolves into its alibi window, then its result window: an emergency is taken at once, and no alibi after the window (design §9.3, §10)", () => {
    let s = run(game(config(3)), ROUND);
    expect(s.phase).toEqual({ kind: "alibi", round: 1 });
    expect(refused(s, ROUND)).toMatch(/no round deadline/);
    expect(refused(s, { type: "callEmergency", player: "p0" })).toMatch(/between a round's result/);
    s = run(s, { type: "postAlibi", player: "p0", round: 1, room: "lobby" }, ALIBI);
    expect(s.phase).toEqual({ kind: "result", round: 1 });
    expect(refused(s, { type: "postAlibi", player: "p1", round: 1, room: "vault" })).toMatch(/alibi window for round 1 is not open/);
    s = run(s, { type: "callEmergency", player: "p0" });
    expect(refused(s, { type: "postAlibi", player: "p1", round: 1, room: "vault" })).toMatch(/alibi window for round 1 is not open/);
    s = run(s, open("emergency-1"));
    expect(refused(s, { type: "postAlibi", player: "p1", round: 1, room: "vault" })).toMatch(/alibi window for round 1 is not open/);
    s = run(s, close("emergency-1"));
    expect(s.phase).toEqual({ kind: "planning", round: 2 });
  });

  it("a round that calls a meeting: it is awaited as the alibi window closes and opens at its locked slot (design §4.2 step 9, §10)", () => {
    // A bank of 9: round 1's three Lobby coins leave 6, a third gone (design §9.1).
    const small = game(config(3, { contentOverrides: { ...R6_COINS, bank: { coinsPerPlayer: 3 } } }));
    let s = run(small, ...lobbyCoins(small), { type: "proposeMeeting", player: "p0", slot: "x" }, { type: "acceptMeeting", player: "p1", proposalId: "proposal-1" }, ROUND, ALIBI);
    expect(s.phase).toEqual({ kind: "awaitingMeeting", meeting: "regular", meetingId: "meeting-1" });
    expect(refused(s, { type: "callEmergency", player: "p2" })).toMatch(/between a round's result/);
    s = run(s, open("meeting-1"));
    expect(s.phase.kind).toBe("meeting");
  });

  it("last round of the game: the round cap ends it at once, with no result window after it (design §6.2)", () => {
    let s = game(config(3));
    while (s.phase.kind !== "ended") {
      if (s.phase.kind === "planning") s = run(s, ROUND);
      else s = pass(s);
    }
    // Missed moves: 3 Lobby coins a round, so the 48-coin bank outlasts the 12 rounds.
    expect(s.round).toBe(12);
    expect(s.log.at(-1)?.type).toBe("gameEnded");
    expect(refused(s, { type: "postAlibi", player: "p0", round: 12, room: "lobby" })).toMatch(/over/);
  });

  it("3p, all in the Vault every round until a bust: the game ends with the round, and replays (PR #21 QA repro)", () => {
    let s = game(config(3));
    for (let i = 0; i < 12 && s.phase.kind !== "ended"; i++) {
      while (s.phase.kind === "alibi" || s.phase.kind === "awaitingMeeting" || s.phase.kind === "result") s = pass(s);
      s = run(s, mv("p0", "vault"), mv("p1", "vault"), mv("p2", "vault"), ROUND);
    }
    expect(s.phase.kind).toBe("ended");
    expect(replay(s.config, s.log)).toEqual(s);
  });
});

describe("QA repeating cards — design §13", () => {
  function cards(seed: string): string[] {
    let s = game(config(4, { seed, eventsEnabled: true }));
    for (let i = 0; i < 40 && s.phase.kind !== "ended"; i++) {
      if (s.phase.kind === "planning") s = run(s, ROUND);
      else if (s.phase.kind === "alibi" || s.phase.kind === "awaitingMeeting" || s.phase.kind === "result") s = pass(s);
      else break;
    }
    return s.log.flatMap((e) => (e.type === "eventFlipped" ? [e.card] : []));
  }
  it("same seed → same cards; across seeds cards do repeat within a game", () => {
    expect(cards("deck-a")).toEqual(cards("deck-a"));
    const games = Array.from({ length: 30 }, (_, i) => cards(`deck-${i}`));
    expect(games.some((c) => c.length !== new Set(c).size)).toBe(true);
    expect(games.some((c) => c.join() !== games[0]!.join())).toBe(true);
  });
});
