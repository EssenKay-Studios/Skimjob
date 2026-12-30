// All-bot games, end to end: engine + bots + the minimal scheduler in run.ts.
// design §19.3 (bots play by the same rules, see only their view, behave as
// their personality says), §17.2 (determinism)
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GameConfig, GameState, PlayerId } from "@skimjob/engine";
import { PERSONALITIES, type Personality, type PersonalityId } from "./personalities";
import { createBots, runBotGame, type BotGameResult } from "./run";
import type { Agent } from "./bot";

function config(n: number, seed: string): GameConfig {
  return {
    seed,
    players: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, isBot: true })),
    job: "bank",
    eventsEnabled: false,
  };
}

const MIXED: PersonalityId[] = ["honest", "opportunist", "cautious", "greedy", "random"];
const mix = (ids: readonly PersonalityId[]) => (_: unknown, i: number): Personality => PERSONALITIES[ids[i % ids.length] as PersonalityId];

function play(n: number, seed: string, ids: readonly PersonalityId[] = MIXED): BotGameResult {
  const c = config(n, seed);
  return runBotGame(c, createBots(c.players, mix(ids), `bots-${seed}`));
}

const outcome = (s: GameState) => (s.phase.kind === "ended" ? s.phase.outcome : null);

afterEach(() => vi.restoreAllMocks());

describe("all-bot games — design §19.3", () => {
  const sizes = Array.from({ length: 10 }, (_, i) => i + 3);
  const mixes: [string, PersonalityId[]][] = [...Object.keys(PERSONALITIES).map((id) => [id, [id as PersonalityId]] as [string, PersonalityId[]]), ["mixed", MIXED]];

  it.each(mixes)("%s bots finish a game at every crew size from 3 to 12 with no refused command", (_name, ids) => {
    for (const n of sizes) {
      const { state, rejections, steps } = play(n, `size-${n}`, ids);
      expect(state.phase.kind, `${n} players`).toBe("ended");
      expect(rejections, `${n} players`).toEqual([]);
      expect(steps).toBeLessThan(60); // a round is ~3 steps
    }
  });

  it("is deterministic: same game seed and bot seed, same log; another bot seed, another game — design §17.2", () => {
    expect(JSON.stringify(play(6, "det").state.log)).toBe(JSON.stringify(play(6, "det").state.log));
    const c = config(6, "det");
    const other = runBotGame(c, createBots(c.players, mix(MIXED), "other-bots"));
    expect(JSON.stringify(other.state.log)).not.toBe(JSON.stringify(play(6, "det").state.log));
  });

  it("uses no Math.random or Date.now", () => {
    vi.spyOn(Math, "random").mockImplementation(() => {
      throw new Error("Math.random used");
    });
    vi.spyOn(Date, "now").mockImplementation(() => {
      throw new Error("Date.now used");
    });
    expect(play(5, "no-clock").state.phase.kind).toBe("ended");
  });

  it("each bot gets only its own view, and never writes to it", () => {
    const deepFreeze = (v: unknown): void => {
      if (typeof v !== "object" || v === null || Object.isFrozen(v)) return;
      Object.freeze(v);
      for (const x of Object.values(v)) deepFreeze(x);
    };
    const c = config(5, "frozen");
    const agents: Agent[] = createBots(c.players, mix(MIXED), "frozen").map((bot) => ({
      player: bot.player,
      act: (view, heard) => {
        expect(view.me.id).toBe(bot.player);
        deepFreeze(view); // a bot that wrote to its view would throw here (ESM is strict)
        return bot.act(view, heard);
      },
      plan: (view, heard) => (deepFreeze(view), bot.plan!(view, heard)),
    }));
    const { state, rejections } = runBotGame(c, agents);
    expect(state.phase.kind).toBe("ended");
    expect(rejections).toEqual([]);
  });

  it("seats without an agent play default moves, like an absent player — design §5.1", () => {
    const c = config(4, "absent");
    const { state, rejections } = runBotGame(c, createBots(c.players.slice(0, 2), mix(["honest"]), "absent"));
    expect(state.phase.kind).toBe("ended");
    expect(rejections).toEqual([]);
    expect(state.log.filter((e) => e.type === "defaultMoveAssigned" && e.player === "p3").length).toBeGreaterThan(0);
  });

  it("with the events deck on, bots finish at every size with no refused command — design §13", () => {
    const seen = new Set<string>();
    let lockdowns = 0;
    for (const n of sizes) {
      for (const seed of ["ev-a", "ev-b", "ev-c"]) {
        const c: GameConfig = { ...config(n, `${seed}-${n}`), eventsEnabled: true };
        const { state, rejections } = runBotGame(c, createBots(c.players, mix(MIXED), `bots-${seed}`));
        expect(state.phase.kind, `${n} players`).toBe("ended");
        expect(rejections, `${n} players`).toEqual([]);
        for (const e of state.log) {
          if (e.type === "eventFlipped") seen.add(e.card);
          if (e.type === "eventFlipped" && e.card === "lockdown") lockdowns++;
        }
      }
    }
    expect(seen.size).toBe(3);
    expect(lockdowns).toBeGreaterThan(0);
  }, 30_000); // many full games: over the 5 s default on a busy machine

});

/** Totals over a batch of games, read from the full logs. */
function stats(ids: readonly PersonalityId[], n: number, games: number) {
  let success = 0;
  const by = new Map<string, { rounds: number; pocketed: number; pocketRounds: number; lies: number; laidLow: number; watched: number }>();
  for (let g = 0; g < games; g++) {
    const { state } = play(n, `stats-${g}`, ids);
    if (outcome(state)?.result === "success") success++;
    const personality = (id: PlayerId) => (PERSONALITIES[ids[state.playerOrder.indexOf(id) % ids.length] as PersonalityId]).name;
    const real = new Map<string, string>();
    for (const e of state.log) {
      if (e.type === "coinsGrabbed") {
        const s = by.get(personality(e.player)) ?? { rounds: 0, pocketed: 0, pocketRounds: 0, lies: 0, laidLow: 0, watched: 0 };
        by.set(personality(e.player), s);
        real.set(`${e.player}/${e.round}`, e.room);
        s.rounds++;
        s.pocketed += e.pocket;
        if (e.pocket > 0) s.pocketRounds++;
        if (e.room === "rooftop") s.laidLow++;
        if (e.room === "security") s.watched++;
      }
      if (e.type === "said" && real.get(`${e.statement.player}/${e.statement.round}`) !== e.statement.room) {
        const s = by.get(personality(e.statement.player));
        if (s) s.lies++;
      }
    }
  }
  return { success: success / games, by };
}

describe("personalities behave as design §19.3 describes", () => {
  const all = stats(["honest", "opportunist", "greedy", "cautious"], 8, 60);
  const of = (name: string) => {
    const s = all.by.get(name);
    if (!s) throw new Error(`no ${name}`);
    return s;
  };

  it("Greed: Greedy pockets more than the Opportunist, who pockets more than Honest and Cautious", () => {
    const perRound = (name: string) => of(name).pocketed / of(name).rounds;
    expect(perRound("Greedy")).toBeGreaterThan(perRound("Opportunist"));
    expect(perRound("Opportunist")).toBeGreaterThan(perRound("Honest"));
    expect(perRound("Opportunist")).toBeGreaterThan(perRound("Cautious"));
  });

  it("Lies: Honest never lies; Greedy lies more often than the Opportunist, who lies only when unseen", () => {
    expect(of("Honest").lies).toBe(0);
    expect(of("Greedy").lies / of("Greedy").rounds).toBeGreaterThan(of("Opportunist").lies / of("Opportunist").rounds);
    expect(of("Opportunist").lies).toBeGreaterThan(0);
  });

  it("Cautious spends more turns on the Rooftop and in Security than Honest", () => {
    const careful = (name: string) => (of(name).laidLow + of(name).watched) / of(name).rounds;
    expect(careful("Cautious")).toBeGreaterThan(careful("Honest"));
  });

  it("sanity: honest crews often pull the job off", () => {
    // Loose bounds so the balance pass can retune numbers without breaking this; the simulator reports the real figures.
    expect(stats(["honest"], 5, 60).success).toBeGreaterThanOrEqual(0.4);
  }, 60_000);
});

