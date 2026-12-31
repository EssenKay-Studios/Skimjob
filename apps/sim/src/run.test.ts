// Running batches: determinism, settings checks, and content overrides reaching
// the engine and the bots.
import { describe, expect, it } from "vitest";
import { checkOptions, runBatch, runOne } from "./run";
import { parseSimArgs, type SimOptions } from "./args";
import { summarize } from "./report";

const options = (argv: string[]): SimOptions => {
  const r = parseSimArgs(argv);
  if (r.kind !== "run") throw new Error(`bad args ${JSON.stringify(r)}`);
  return r.options;
};

describe("runBatch", () => {
  it("runs N games at each player count, in order", () => {
    const seen: number[] = [];
    const records = runBatch(options(["-n", "3", "-p", "3,7"]), (n) => seen.push(n));
    expect(records.map((r) => r.players)).toEqual([3, 3, 3, 7, 7, 7]);
    expect(seen).toEqual([3, 7]);
    expect(records.every((r) => r.rejections === 0)).toBe(true);
  });

  it("same options and seed, same results; another seed, other games", () => {
    const o = options(["-n", "4", "-p", "5", "-s", "repeat"]);
    expect(runBatch(o)).toEqual(runBatch(o));
    expect(runBatch(options(["-n", "4", "-p", "5", "-s", "other"]))).not.toEqual(runBatch(o));
  });

  it("plays the smallest and biggest crews, and one play style alone", () => {
    for (const argv of [["-p", "3"], ["-p", "14"], ["-b", "greedy"]]) {
      const o = options(["-n", "2", ...argv]);
      expect(checkOptions(o)).toEqual([]);
      expect(runBatch(o).every((r) => r.rejections === 0)).toBe(true);
    }
  });
});

describe("checkOptions — the engine's validateConfig on the sim's settings", () => {
  it("passes the defaults", () => {
    expect(checkOptions(options([]))).toEqual([]);
  });
  it("reports bad jobs and overrides (untrusted JSON)", () => {
    expect(checkOptions(options(["--job", "casino"]))).toEqual(["unknown job casino"]);
    expect(checkOptions(options(["--overrides", '{"alarm":{"bulbs":"lots"}}']))).toEqual(["contentOverrides.alarm.bulbs must be a whole number, 1 or more"]);
  });
});

describe("content overrides change the games", () => {
  it("bots play the overridden numbers: with a bigger bank the games are longer, and none of their commands is refused", () => {
    const rounds = (argv: string[]) => {
      const records = runBatch(options(["-n", "6", "-p", "6", ...argv]));
      expect(records.every((r) => r.rejections === 0)).toBe(true);
      return records.reduce((sum, r) => sum + r.rounds, 0);
    };
    expect(rounds(["--overrides", '{"bank":{"coinsPerPlayer":30}}'])).toBeGreaterThan(rounds([]));
  });

  it("smaller bells mean more raids and busts — core §5", () => {
    const of = (argv: string[]) => summarize(runBatch(options(["-n", "20", "-p", "6", ...argv])))[6]!.measures;
    const base = of([]);
    const loud = of(["--overrides", '{"alarm":{"bulbs":2}}']);
    expect(loud.raids!.rate!).toBeGreaterThan(base.raids!.rate!);
    expect(loud.bust!.rate!).toBeGreaterThan(base.bust!.rate!);
  });

  it("a game's record names its seed", () => {
    expect(runOne(options([]), 4, 2).seed).toBe("sim/4p/2");
  });
});
