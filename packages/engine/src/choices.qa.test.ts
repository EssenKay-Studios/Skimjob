// QA edge cases for the choices layer (design §19.3, §18): boundaries of the
// listed ranges, taped-off rooms, the slot length cap, purity (no fold, no
// draw), and that one seat's options never move with another seat's secrets.
import { describe, expect, it } from "vitest";
import { BANK_JOB, MAX_SLOT_LENGTH, type RoleId } from "@skimjob/content";
import type { GameConfig, GameEvent, GameState, PlayerId, PlayerState } from "./types";
import { setupEvents } from "./setup";
import { replay } from "./reduce";
import { handleCommand } from "./handle";
import { fullGrab } from "./grab.testkit";
import { choicesFor, isListed, type Choice } from "./choices";

const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);
const configOf = (n: number): GameConfig => ({
  seed: `choices-qa-${n}`,
  players: ids(n).map((id) => ({ id, name: id.toUpperCase(), isBot: true })),
  job: "bank",
  eventsEnabled: false,
  voteVisibility: "hiddenThenRevealed",
});

/** Round 1 being planned, with p0 dealt `role` and everyone else an Auditor. */
function game(role: RoleId = "auditor", n = 3): GameState {
  const config = configOf(n);
  return replay(
    config,
    setupEvents(config).map((e): GameEvent => (e.type === "roleDealt" ? { ...e, role: e.player === "p0" ? role : "auditor" } : e)),
  );
}

const coins = (room: string): number => BANK_JOB.rooms[room]?.coins ?? 0;
const moveOf = (choices: Choice[]) => choices.find((c): c is Extract<Choice, { type: "submitMove" }> => c.type === "submitMove");
const accepted = (s: GameState, command: unknown) => handleCommand(s, command).ok;
const withPlayer = (s: GameState, id: PlayerId, patch: Partial<PlayerState>): GameState => ({
  ...s,
  players: { ...s.players, [id]: { ...(s.players[id] as PlayerState), ...patch } },
});

describe("choices QA — design §19.3", () => {
  it("grab edges: 0 and max+1 are neither listed nor accepted; 1 and max are both (design §3.2)", () => {
    const s = game();
    const choices = choicesFor(s, "p0");
    const mv = (duffel: number, pocket: number) => ({ type: "submitMove", player: "p0", move: { room: "vault", duffel, pocket } }) as const;
    for (const [d, p, ok] of [
      [1, 0, true],
      [0, 1, true],
      [0, coins("vault"), true],
      [0, 0, false],
      [coins("vault"), 1, false],
      [-1, 2, false],
      [0.5, 0.5, false],
    ] as const) {
      expect(isListed(choices, mv(d, p)), `${d}+${p}`).toBe(ok);
      expect(accepted(s, mv(d, p)), `${d}+${p}`).toBe(ok);
    }
  });

  it("a taped-off room is not a room to pick; the Fixer is offered to reopen it and only it (design §5.3, §11.1)", () => {
    const s = { ...game("fixer"), taped: { vault: 2 } };
    const move = moveOf(choicesFor(s, "p0"));
    expect(move?.rooms.map((r) => r.room)).not.toContain("vault");
    expect(move?.abilities).toEqual([{ kind: "reopen", room: "vault" }]);
    expect(accepted(s, { type: "submitMove", player: "p0", move: fullGrab("vault") })).toBe(false);
    // With nothing taped there is nothing to reopen.
    expect(moveOf(choicesFor(game("fixer"), "p0"))?.abilities).toEqual([]);
  });

  it("the Hacker can't hide, nor the Mole ring, a taped-off room; the Mole never the Rooftop (design §5.3, §5.5, §11.1)", () => {
    const hacker = moveOf(choicesFor({ ...game("hacker"), taped: { vault: 2 } }, "p0"));
    expect(hacker?.abilities.map((a) => a.kind === "hide" && a.room)).not.toContain("vault");
    expect(hacker?.abilities.length).toBeGreaterThan(0);
    const mole = moveOf(choicesFor({ ...game("mole"), taped: { vault: 2 } }, "p0"));
    const rung = mole?.abilities.map((a) => a.kind === "ring" && a.room);
    expect(rung).not.toContain("vault");
    expect(rung).not.toContain("rooftop");
  });

  it("the Lookout is offered exactly its extra-room count, never more, and no room twice (design §11.1)", () => {
    const s = game("lookout");
    const move = moveOf(choicesFor(s, "p0"));
    expect(move?.abilities.every((a) => a.kind === "lookout" && a.rooms.length === 1)).toBe(true);
    expect(move?.abilities).toHaveLength(s.rooms.length);
    const choices = choicesFor(s, "p0");
    const withAbility = (ability: object) => ({ type: "submitMove", player: "p0", move: { ...fullGrab("lobby"), ability } }) as const;
    for (const rooms of [["vault", "office"], ["vault", "vault"], []]) {
      const command = withAbility({ kind: "lookout", rooms });
      expect(isListed(choices, command as never)).toBe(false);
      expect(accepted(s, command)).toBe(false);
    }
  });

  it("a slot of exactly MAX_SLOT_LENGTH is listed and accepted; one more is neither (design §9.4)", () => {
    const s = game();
    const choices = choicesFor(s, "p0");
    const at = { type: "proposeMeeting", player: "p0", slot: "x".repeat(MAX_SLOT_LENGTH) } as const;
    const over = { ...at, slot: "x".repeat(MAX_SLOT_LENGTH + 1) };
    expect(isListed(choices, at)).toBe(true);
    expect(accepted(s, at)).toBe(true);
    expect(isListed(choices, over)).toBe(false);
    expect(accepted(s, over)).toBe(false);
  });

  it("once a slot is locked in, nobody is offered to propose or back one (design §9.4)", () => {
    // 3 bots: a proposal is backed by 1 of 3; a second backer locks it.
    let s = game();
    for (const command of [
      { type: "proposeMeeting", player: "p0", slot: "tonight" },
      { type: "acceptMeeting", player: "p1", proposalId: "proposal-1" },
    ]) {
      const r = handleCommand(s, command);
      if (!r.ok) throw new Error(r.reason);
      s = r.state;
    }
    expect(s.scheduledMeeting).not.toBeNull();
    for (const id of ids(3)) {
      const types = choicesFor(s, id).map((c) => c.type);
      expect(types).not.toContain("proposeMeeting");
      expect(types).not.toContain("acceptMeeting");
    }
  });

  it("listing is pure: it neither changes the state nor draws from its RNG, and lists the same twice", () => {
    const s = game("lookout", 12);
    const before = structuredClone(s);
    const first = choicesFor(s, "p0");
    expect(s).toEqual(before);
    expect(choicesFor(s, "p0")).toEqual(first);
  });

  it("at 12 players a seat's options don't move with other seats' secrets (design §18)", () => {
    const s = game("auditor", 12);
    const mine = choicesFor(s, "p0");
    // Others' stashes, roles and a locked-in move are hidden from p0.
    let other = withPlayer(withPlayer(s, "p5", { stash: 40 }), "p11", { role: "mole" });
    const r = handleCommand(other, { type: "submitMove", player: "p3", move: fullGrab("vault", 2) });
    if (!r.ok) throw new Error(r.reason);
    other = r.state;
    expect(choicesFor(other, "p0")).toEqual(mine);
    // Its own stash does change them (a perk becomes affordable).
    expect(choicesFor(withPlayer(s, "p0", { stash: 40 }), "p0")).not.toEqual(mine);
  });

  it("a seat that isn't in the game has no options", () => {
    expect(choicesFor(game(), "ghost")).toEqual([]);
  });
});
