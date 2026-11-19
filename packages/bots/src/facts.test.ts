// The choices layer from the bots' side (design §19.3): today's mechanical
// bot only ever sends an option the engine lists, and the plain facts a
// brain reads come from the seat's own view alone.
import { describe, expect, it } from "vitest";
import { BANK_JOB } from "@skimjob/content";
import { caseData, caseText, choicesFor, createGame, handleCommand, isListed, isOver, ringsOf, viewFor, type GameConfig, type GameState, type PlayerCommand } from "@skimjob/engine";
import { PERSONALITIES, type Personality, type PersonalityId } from "./personalities";
import { createBots, deadlinesDue } from "./run";
import { factsFor } from "./facts";

const IDS = Object.keys(PERSONALITIES) as PersonalityId[];

function config(n: number, seed: string, extra: Partial<GameConfig> = {}): GameConfig {
  return {
    seed,
    players: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, isBot: true })),
    job: "bank",
    eventsEnabled: false,
    voteVisibility: "hiddenThenRevealed",
    ...extra,
  };
}

/**
 * runBotGame's loop, with each bot command checked against the engine's
 * options as it is sent, and `each` called on every state the bots see.
 */
function play(c: GameConfig, each: (state: GameState) => void = () => {}): { unlisted: PlayerCommand[]; sent: number } {
  const agents = createBots(c.players, (_seat, i): Personality => PERSONALITIES[IDS[i % IDS.length] as PersonalityId], `bots-${c.seed}`);
  let state = createGame(c);
  const unlisted: PlayerCommand[] = [];
  let sent = 0;
  for (let step = 0; !isOver(state.phase); step++) {
    if (step > 200) throw new Error("game not over");
    each(state);
    for (const agent of agents) {
      for (const command of agent.act(viewFor(state, agent.player))) {
        if (isOver(state.phase)) break;
        sent++;
        if (!isListed(choicesFor(state, agent.player), command)) unlisted.push(command);
        const r = handleCommand(state, command);
        if (r.ok) state = r.state;
      }
    }
    for (const command of deadlinesDue(state)) {
      const r = handleCommand(state, command);
      if (!r.ok) throw new Error(r.reason);
      state = r.state;
    }
  }
  return { unlisted, sent };
}

describe("the mechanical bot picks from the engine's options — design §19.3", () => {
  it("every command it sends is listed, at every crew size, in every vote mode, with events on and off", () => {
    let sent = 0;
    const modes = ["hiddenThenRevealed", "open", "secret"] as const;
    for (let n = 3; n <= 12; n++) {
      const c = config(n, `listed-${n}`, { voteVisibility: modes[n % 3] as GameConfig["voteVisibility"], eventsEnabled: n % 2 === 0 });
      const result = play(c);
      expect(result.unlisted, `${n} players`).toEqual([]);
      sent += result.sent;
    }
    expect(sent).toBeGreaterThan(500);
  }, 60_000);
});

describe("plain facts for a decision — design §19.3", () => {
  it("round 1: each open room's coins, raid risk and quiet grab; the bank, rounds left and the next third", () => {
    const state = createGame(config(4, "facts"));
    const view = viewFor(state, "p0");
    const facts = factsFor(view);
    const bulbs = BANK_JOB.alarm.bulbs;
    const vault = BANK_JOB.rooms.vault as NonNullable<(typeof BANK_JOB.rooms)["vault"]>;
    // design §5.2: no bulb lit yet, so the risk is the grab's own rings over one more than the bell's bulbs (owner, 19 Nov).
    expect(facts.rooms.vault).toEqual({ coins: vault.coins, raidRisk: ringsOf(vault, vault.coins) / (bulbs + 1), quietGrab: vault.coins, ringsLeft: bulbs });
    expect(Object.keys(facts.rooms)).toEqual(state.rooms);
    expect(facts.bustDanger).toBe(0);
    expect(Object.keys(facts.suspicion)).toEqual(["p1", "p2", "p3"]);
    // design §15.4, §19.3: the case board, as text, the same board the seat's person would see.
    expect(facts.board).toBe(caseText(caseData(view), view));
    expect(facts.board).toContain("Liar scores");
    expect(facts.stash).toBe(0);
    expect(facts.bank).toBe(state.bank);
    expect(facts.roundsLeft).toBe(BANK_JOB.roundCap - 1);
    // design §9.1: the first regular meeting once a third of the bank is gone.
    expect(facts.nextMeeting).toEqual({ due: null, slot: null, emergency: false, emergenciesLeft: state.emergencies, bankToRegular: state.bank - Math.floor((state.bankStart * 2) / 3) });
  });

  it("rounds left follow the game's own round cap (its overrides)", () => {
    const state = createGame(config(4, "facts-cap", { contentOverrides: { roundCap: 4 } }));
    expect(factsFor(viewFor(state, "p0")).roundsLeft).toBe(3);
  });

  it("come from the seat's own view only: what others hold, their roles and moves change nothing; its own stash does", () => {
    const seen: GameState[] = [];
    play(config(6, "facts-leak"), (s) => seen.push(s));
    const mid = seen[Math.floor(seen.length / 2)] as GameState;
    expect(mid.round).toBeGreaterThan(1);
    const others = Object.fromEntries(
      Object.entries(mid.players).map(([id, p]) => [id, id === "p0" ? p : { ...p, stash: p.stash + 7, role: p.role === "mole" ? "lookout" : "mole", sealedVote: { kind: "skip" as const } }]),
    );
    const hidden: GameState = { ...mid, players: others, moves: Object.hasOwn(mid.moves, "p0") ? { p0: mid.moves.p0 as NonNullable<GameState["moves"][string]> } : {} };
    expect(factsFor(viewFor(hidden, "p0"))).toEqual(factsFor(viewFor(mid, "p0")));
    const richer: GameState = { ...mid, players: { ...mid.players, p0: { ...(mid.players.p0 as GameState["players"][string]), stash: 99 } } };
    expect(factsFor(viewFor(richer, "p0")).stash).toBe(99);
  });
});
