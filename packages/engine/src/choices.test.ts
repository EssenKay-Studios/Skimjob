// The choices layer at single decision points (design §19.3): a decision that
// is locked in lists nothing more (owner, 16 Nov: every lock-in is final),
// buying a perk stays open while planning, and every player command has text
// an LLM can read. The random-game property test is choices.prop.test.ts.
import { describe, expect, it } from "vitest";
import { BANK_JOB, type PerkId } from "@skimjob/content";
import type { GameConfig, GameEvent, GameState, PlayerId } from "./types";
import { setupEvents } from "./setup";
import { replay } from "./reduce";
import { handleCommand } from "./handle";
import { giveBail } from "./perks.testkit";
import { fullGrab } from "./grab.testkit";
import { COMMAND_TEXT, choicesFor, isListed, type Choice } from "./choices";
import { sampleCommands } from "./types/samples";

const config: GameConfig = {
  seed: "choices",
  players: ["p0", "p1", "p2"].map((id) => ({ id, name: id.toUpperCase(), isBot: true })),
  job: "bank",
  eventsEnabled: false,
  voteVisibility: "hiddenThenRevealed",
};

/** Round 1 being planned, with `shop` as the black market. */
function game(shop: readonly PerkId[] = ["tail", "softShoes", "bail"]): GameState {
  return replay(
    config,
    setupEvents(config).map((e): GameEvent => (e.type === "shopDealt" ? { ...e, perks: shop } : e)),
  );
}

const coins = (room: string): number => BANK_JOB.rooms[room]?.coins ?? 0;

type Step = unknown | ((s: GameState) => unknown);
function run(state: GameState, ...steps: Step[]): GameState {
  return steps.reduce<GameState>((s, step) => {
    const command = typeof step === "function" ? step(s) : step;
    const r = handleCommand(s, command);
    if (!r.ok) throw new Error(`refused ${JSON.stringify(command)}: ${r.reason}`);
    return r.state;
  }, state);
}

const types = (state: GameState, player: PlayerId): Choice["type"][] => [...new Set(choicesFor(state, player).map((c) => c.type))];
const mv = (player: PlayerId, room = "lobby") => ({ type: "submitMove", player, move: fullGrab(room) });
const ROUND = (s: GameState) => ({ type: "advance", deadline: { kind: "round", round: s.round } });
const ALIBI = (s: GameState) => ({ type: "advance", deadline: { kind: "alibi", round: s.resolvedRound } });
const OPEN = (s: GameState) => ({ type: "advance", deadline: { kind: "openMeeting", meetingId: s.pendingEmergency?.meetingId } });
const CLOSE = (s: GameState) => ({ type: "advance", deadline: { kind: "closeMeeting", meetingId: s.meeting?.id } });
const vote = (player: PlayerId, target: PlayerId) => ({ type: "castVote", player, vote: { kind: "shakedown", target } });

/** An emergency meeting open after round 1. */
const meeting = (state: GameState) => run(state, mv("p0"), mv("p1"), mv("p2"), ROUND, ALIBI, { type: "callEmergency", player: "p0" }, OPEN);

describe("choices at each decision point — design §19.3", () => {
  it("the move is listed until it is locked in, then not; a perk can still be bought while planning (design §3.2, §12)", () => {
    const s = game();
    const listed = choicesFor(s, "p0").find((c) => c.type === "submitMove");
    // design §3.1, §3.2: every room in play, 1 up to a coin room's limit, 0 in Security (with a room to watch) and on the Rooftop.
    expect(listed).toMatchObject({
      rooms: [
        { room: "vault", minGrab: 1, maxGrab: coins("vault"), watch: [] },
        { room: "office", minGrab: 1, maxGrab: coins("office"), watch: [] },
        { room: "lobby", minGrab: 1, maxGrab: coins("lobby"), watch: [] },
        { room: "security", minGrab: 0, maxGrab: 0, watch: s.rooms },
        { room: "rooftop", minGrab: 0, maxGrab: 0, watch: [] },
      ],
    });
    const rich = { ...s, players: { ...s.players, p0: { ...(s.players.p0 as GameState["players"][string]), stash: 5 } } };
    const moved = run(rich, mv("p0"));
    expect(types(moved, "p0")).not.toContain("submitMove");
    expect(types(moved, "p0")).toContain("buyPerk");
    expect(types(moved, "p1")).toContain("submitMove");
  });

  it("a perk is listed only when the stash covers it (design §12)", () => {
    const s = game();
    expect(types(s, "p0")).not.toContain("buyPerk");
    const one = { ...s, players: { ...s.players, p0: { ...(s.players.p0 as GameState["players"][string]), stash: 1 } } };
    expect(choicesFor(one, "p0").filter((c) => c.type === "buyPerk").map((c) => c.type === "buyPerk" && c.perk.kind)).toEqual(s.rooms.map(() => "tail"));
  });

  it("a vote and a sealed vote are listed until cast, then not; never a vote against yourself (design §9.5)", () => {
    const s = meeting(game());
    const votes = choicesFor(s, "p0").filter((c) => c.type === "castVote");
    expect(votes.map((c) => c.type === "castVote" && c.vote)).toEqual([{ kind: "skip" }, { kind: "shakedown", target: "p1" }, { kind: "shakedown", target: "p2" }]);
    const voted = run(s, vote("p0", "p1"), { type: "sealVote", player: "p0", vote: { kind: "skip" } });
    expect(types(voted, "p0")).not.toContain("castVote");
    expect(types(voted, "p0")).not.toContain("sealVote");
    expect(types(voted, "p1")).toEqual(expect.arrayContaining(["castVote", "sealVote"]));
  });

  it("only the shakedown's target holding Bail is offered the Bail answer, until it answers (design §9.6)", () => {
    const s = run(giveBail(meeting(game()), "p1"), vote("p0", "p1"), vote("p2", "p1"), CLOSE);
    expect(s.phase.kind).toBe("shakedownPending");
    expect(choicesFor(s, "p1").filter((c) => c.type === "chooseBail")).toEqual([
      { type: "chooseBail", player: "p1", use: true },
      { type: "chooseBail", player: "p1", use: false },
    ]);
    expect(types(s, "p0")).not.toContain("chooseBail");
    expect(types(run(s, { type: "chooseBail", player: "p1", use: true }), "p1")).not.toContain("chooseBail");
  });

  it("the game over: nothing is listed", () => {
    const s = run(game(), { type: "abortGame" });
    expect(choicesFor(s, "p0")).toEqual([]);
  });

  it("a move is listed in any split, with a power only when the role can use it now (design §3.2, §11.1)", () => {
    const s = replay(
      config,
      setupEvents(config).map((e): GameEvent => (e.type === "roleDealt" ? { ...e, role: e.player === "p0" ? "lookout" : "auditor" } : e)),
    );
    const choices = choicesFor(s, "p0");
    const move = (m: object) => ({ type: "submitMove" as const, player: "p0", move: { room: "vault", duffel: 1, pocket: coins("vault") - 1, ...m } });
    expect(isListed(choices, move({}))).toBe(true);
    expect(isListed(choices, move({ pocket: 0, duffel: coins("vault") }))).toBe(true);
    expect(isListed(choices, move({ duffel: 2 }))).toBe(false);
    expect(isListed(choices, move({ ability: { kind: "lookout", rooms: ["office"] } }))).toBe(true);
    expect(isListed(choices, move({ ability: { kind: "hide", room: "office" } }))).toBe(false);
    expect(isListed(choices, move({ watch: "office" }))).toBe(false);
    expect(isListed(choicesFor(s, "p1"), { ...move({}), player: "p1" })).toBe(true);
    expect(isListed(choicesFor(s, "p1"), { ...move({ ability: { kind: "lookout", rooms: ["office"] } }), player: "p1" })).toBe(false);
  });

  it("every player command has plain text an LLM reads (the compiler enforces it)", () => {
    const system = ["abortGame", "advance", "scheduleMeeting"];
    expect(Object.keys(COMMAND_TEXT).sort()).toEqual(Object.keys(sampleCommands).filter((t) => !system.includes(t)).sort());
    for (const text of Object.values(COMMAND_TEXT)) expect(text.length).toBeGreaterThan(20);
  });
});
