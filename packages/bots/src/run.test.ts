// All-bot games, end to end: engine + bots + the minimal scheduler in run.ts. core §3, §6
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Agent } from "./bot";
import { PERSONALITIES, type PersonalityId } from "./personalities";
import { createBots, runBotGame } from "./run";
import { config } from "./testkit";

const STYLES = Object.keys(PERSONALITIES) as PersonalityId[];
const crew = (n: number, seed: string, styles: readonly PersonalityId[] = STYLES) => {
  const c = config(n, seed);
  return { config: c, bots: createBots(c.players, (_, i) => PERSONALITIES[styles[i % styles.length]!], `bots-${seed}`) };
};
const play = (n: number, seed: string, styles?: readonly PersonalityId[]) => {
  const { config: c, bots } = crew(n, seed, styles);
  return runBotGame(c, bots);
};

afterEach(() => vi.restoreAllMocks());

describe("all-bot games", () => {
  const mixes: [string, readonly PersonalityId[]][] = [...STYLES.map((id): [string, readonly PersonalityId[]] => [id, [id]]), ["mixed", STYLES]];
  it.each(mixes)("%s bots finish a game at every crew size from 3 to 14 with no refused command", (_name, styles) => {
    for (let n = 3; n <= 14; n++) {
      const { state, rejections } = play(n, `size-${n}`, styles);
      expect(state.phase.kind, `${n} players`).toBe("ended");
      expect(rejections, `${n} players`).toEqual([]);
    }
  }, 30_000);

  it("is deterministic: same game seed and bot seed, same log; another bot seed, another game", () => {
    const log = JSON.stringify(play(6, "det").state.log);
    expect(JSON.stringify(play(6, "det").state.log)).toBe(log);
    const c = config(6, "det");
    expect(JSON.stringify(runBotGame(c, createBots(c.players, () => PERSONALITIES.greedy, "other")).state.log)).not.toBe(log);
  });

  it("uses no Math.random or Date.now", () => {
    for (const [o, f] of [[Math, "random"], [Date, "now"]] as const) vi.spyOn(o as Math, f as "random").mockImplementation(() => { throw new Error(`${f} used`); });
    expect(play(5, "no-clock").state.phase.kind).toBe("ended");
  });

  it("each bot gets only its own view, and never writes to it", () => {
    const deepFreeze = (v: unknown): void => {
      if (typeof v !== "object" || v === null || Object.isFrozen(v)) return;
      Object.freeze(v);
      for (const x of Object.values(v)) deepFreeze(x);
    };
    const { config: c, bots } = crew(5, "frozen");
    const agents = bots.map((bot): Agent => ({
      player: bot.player,
      act: (view) => {
        expect(view.me.id).toBe(bot.player);
        deepFreeze(view); // a bot that wrote to its view would throw here (ESM is strict)
        return bot.act(view);
      },
    }));
    expect(runBotGame(c, agents).rejections).toEqual([]);
  });

  it("a seat without an agent sits on the Rooftop when its timer runs out — core §3.1", () => {
    const { config: c, bots } = crew(4, "absent");
    const { state, rejections } = runBotGame(c, bots.slice(0, 3));
    expect(state.phase.kind).toBe("ended");
    expect(rejections).toEqual([]);
    expect(state.log.some((e) => e.type === "defaultMoveAssigned" && e.player === "dee" && e.move.room === "rooftop")).toBe(true);
  });
});
