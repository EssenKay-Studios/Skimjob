// QA #344: every lock-in is final (design §3.2 step 5, §9.5, §9.6; owner, 16 Nov).
// Edge cases the builder's tests leave open: a seal left during an open meeting,
// a sealed vote turned skip by protection, refusals that leave the state and
// every view untouched, and replay determinism with refused commands.
import type { PerkId } from "@skimjob/content";
import { describe, expect, it } from "vitest";
import type { ContentOverrides, GameConfig, GameEvent, GameState } from "./types";
import { setupEvents } from "./setup";
import { replay } from "./reduce";
import { handleCommand } from "./handle";
import { viewFor } from "./view";
import { fullGrab } from "./grab.testkit";
import { closeAlibiWindow } from "./result.testkit";

const PINS: ContentOverrides = { rooms: { vault: { coins: 6 }, office: { coins: 6 }, lobby: { coins: 2 } }, bank: { coinsPerPlayer: 100 }, alarm: { bulbs: 1000 } };
const SHOP_NO_BAIL: readonly PerkId[] = ["tail", "softShoes", "plantEvidence"];

function game(players: number): GameState {
  const cfg: GameConfig = {
    seed: "final-lockins-qa",
    players: Array.from({ length: players }, (_, i) => ({ id: `p${i}`, name: `P${i}`, isBot: true })),
    job: "bank",
    eventsEnabled: false,
    voteVisibility: "hiddenThenRevealed",
    contentOverrides: PINS,
  };
  const log = setupEvents(cfg).map((e): GameEvent => (e.type === "shopDealt" ? { ...e, perks: SHOP_NO_BAIL } : e.type === "roleDealt" ? { ...e, role: "lookout" } : e));
  return replay(cfg, log);
}

type Cmd = unknown | ((s: GameState) => unknown);
function run(state: GameState, ...commands: Cmd[]): GameState {
  return commands.reduce<GameState>((s, c) => {
    const r = handleCommand(s, typeof c === "function" ? c(s) : c);
    if (!r.ok) throw new Error(`rejected: ${r.reason}`);
    const closed = closeAlibiWindow(r.state);
    if (!closed.ok) throw new Error(closed.reason);
    return closed.state;
  }, state);
}
/** A refused command changes neither the state nor anyone's view. */
function refused(state: GameState, command: unknown): string {
  const before = JSON.stringify(state);
  const views = state.playerOrder.map((p) => JSON.stringify(viewFor(state, p)));
  const r = handleCommand(state, command);
  if (r.ok) throw new Error("expected a rejection");
  expect(JSON.stringify(state)).toBe(before);
  expect(state.playerOrder.map((p) => JSON.stringify(viewFor(state, p)))).toEqual(views);
  return r.reason;
}

const mv = (player: string, room: string, pocket = 0) => ({ type: "submitMove", player, move: fullGrab(room, pocket, PINS) });
const choice = (target: string | null) => (target === null ? { kind: "skip" } : { kind: "shakedown", target });
const vote = (player: string, target: string | null) => ({ type: "castVote", player, vote: choice(target) });
const seal = (player: string, target: string | null) => ({ type: "sealVote", player, vote: choice(target) });
const ROUND = (s: GameState) => ({ type: "advance", deadline: { kind: "round", round: s.round } });
const EMERGENCY = (player: string) => ({ type: "callEmergency", player });
const OPEN = (s: GameState) => ({ type: "advance", deadline: { kind: "openMeeting", meetingId: s.scheduledMeeting?.meetingId ?? s.pendingEmergency?.meetingId } });
const CLOSE = (s: GameState) => ({ type: "advance", deadline: { kind: "closeMeeting", meetingId: s.meeting?.id } });

/** Round 1 resolved, then an emergency open: the result window allows one. */
const emergencyOpen = (before: Cmd[] = []) => run(game(4), ...before, ROUND, EMERGENCY("p0"), OPEN);

describe("final lock-ins: edges — design §3.2, §9.5 (owner, 16 Nov)", () => {
  it("a second move is refused even when it is invalid, and even after the round's other moves; nothing leaks", () => {
    const s = run(game(3), mv("p0", "vault", 2), mv("p1", "lobby"));
    expect(refused(s, mv("p0", "office"))).toBe("your move is locked in for this round");
    expect(refused(s, { type: "submitMove", player: "p0", move: { room: "nowhere" } })).toBe("your move is locked in for this round");
    // A player who hasn't locked in still can.
    expect(handleCommand(s, mv("p2", "office")).ok).toBe(true);
    // One public moveLocked per player per round.
    expect(s.log.filter((e) => e.type === "moveLocked").map((e) => (e as { player: string }).player)).toEqual(["p0", "p1"]);
  });

  it("a vote sealed while a meeting is open is for the next meeting: it doesn't take this meeting's live vote", () => {
    let s = emergencyOpen();
    s = run(s, seal("p1", "p2"));
    expect(s.meeting?.votes).toEqual({});
    s = run(s, vote("p1", null));
    expect(s.meeting?.votes).toEqual({ p1: { kind: "skip" } });
    expect(refused(s, vote("p1", "p2"))).toBe("your vote in this meeting is final");
    expect(refused(s, seal("p1", null))).toBe("your sealed vote is final");
    expect(s.players.p1?.sealedVote).toEqual({ kind: "shakedown", target: "p2" });
  });

  it("a vote cast live doesn't stop sealing one for the next meeting", () => {
    const s = run(emergencyOpen(), vote("p1", "p2"), seal("p1", null));
    expect(s.players.p1?.sealedVote).toEqual({ kind: "skip" });
    expect(s.meeting?.votes.p1).toEqual({ kind: "shakedown", target: "p2" });
  });

  it("a sealed vote is the player's ballot as the meeting opens: no live vote, even a different one, and it counts in the close", () => {
    let s = emergencyOpen([seal("p3", "p1")]);
    expect(s.meeting?.votes.p3).toEqual({ kind: "shakedown", target: "p1" });
    for (const t of [null, "p1", "p2"]) expect(refused(s, vote("p3", t))).toBe("your vote in this meeting is final");
    s = run(s, CLOSE);
    const closed = s.log.filter((e) => e.type === "meetingClosed").at(-1) as { ballots: unknown };
    expect(closed.ballots).toEqual({ p3: { kind: "shakedown", target: "p1" } });
  });

  it("refused votes and moves don't change the log: same seed and commands, same log", () => {
    const play = () => {
      let s = run(game(3), mv("p0", "vault", 1));
      for (const c of [mv("p0", "office"), mv("p0", "vault", 1)]) expect(handleCommand(s, c).ok).toBe(false);
      s = run(s, ROUND, EMERGENCY("p1"), OPEN, vote("p2", "p0"));
      expect(handleCommand(s, vote("p2", null)).ok).toBe(false);
      return run(s, vote("p1", "p0"), CLOSE).log;
    };
    expect(JSON.stringify(play())).toBe(JSON.stringify(play()));
  });
});
