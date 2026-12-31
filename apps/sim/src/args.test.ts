// Simulator options.
import { describe, expect, it } from "vitest";
import { DEFAULT_MIX, parseMix, parsePlayerCounts, parseSimArgs, type SimOptions } from "./args";

const run = (argv: string[], readFile?: (p: string) => string): SimOptions => {
  const r = parseSimArgs(argv, readFile);
  if (r.kind !== "run") throw new Error(`expected options, got ${JSON.stringify(r)}`);
  return r.options;
};
const error = (argv: string[]): string => {
  const r = parseSimArgs(argv);
  if (r.kind !== "error") throw new Error(`expected an error, got ${r.kind}`);
  return r.message;
};

describe("player counts — core §2 (3–14)", () => {
  it("takes one count, a range or a list, sorted and deduplicated", () => {
    expect(parsePlayerCounts("6")).toEqual([6]);
    expect(parsePlayerCounts("3-14")).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
    expect(parsePlayerCounts("8,4,6,4")).toEqual([4, 6, 8]);
    expect(parsePlayerCounts("3-5,10")).toEqual([3, 4, 5, 10]);
  });
  it("refuses counts outside 3–14 and junk", () => {
    expect(parsePlayerCounts("2")).toMatch(/3–14/);
    expect(parsePlayerCounts("3-15")).toMatch(/3–14/);
    expect(parsePlayerCounts("6-4")).toMatch(/range/);
    expect(parsePlayerCounts("six")).toMatch(/bad player count/);
    expect(parsePlayerCounts("")).toMatch(/bad player count/);
  });
});

describe("bot mix", () => {
  it("takes names with optional weights, case-insensitive", () => {
    expect(parseMix("careful:2,Greedy")).toEqual([
      { personality: "careful", weight: 2 },
      { personality: "greedy", weight: 1 },
    ]);
  });
  it("refuses unknown bots, bad weights and repeats", () => {
    expect(parseMix("mole")).toMatch(/unknown bot/);
    expect(parseMix("toString")).toMatch(/unknown bot/);
    expect(parseMix("careful:0")).toMatch(/bad weight/);
    expect(parseMix("careful:x")).toMatch(/bad weight/);
    expect(parseMix("careful:1:2")).toMatch(/unknown bot/);
    expect(parseMix("careful,careful")).toMatch(/twice/);
  });
});

describe("parseSimArgs", () => {
  it("has sensible defaults", () => {
    expect(run([])).toEqual({
      games: 100,
      playerCounts: [6],
      mix: DEFAULT_MIX,
      seed: "sim",
      job: "bank",
      contentOverrides: null,
      outDir: "sim-output",
      json: false,
    });
  });

  it("ignores the leading -- that `pnpm sim -- …` passes through", () => {
    expect(parseSimArgs(["--", "--help"])).toEqual({ kind: "help" });
    expect(run(["--", "-n", "5"]).games).toBe(5);
  });

  it("reads every option", () => {
    const o = run([
      "-n", "7", "-p", "3-4", "-b", "light", "-s", "x", "--job", "bank",
      "--out", "here", "--json",
    ]);
    expect(o).toMatchObject({
      games: 7, playerCounts: [3, 4], mix: [{ personality: "light", weight: 1 }], seed: "x",
      outDir: "here", json: true,
    });
    expect(run(["--no-files"]).outDir).toBeNull();
  });

  it("reads overrides inline or from a file, and reports bad JSON", () => {
    expect(run(["--overrides", '{"alarm":{"bulbs":5}}']).contentOverrides).toEqual({ alarm: { bulbs: 5 } });
    expect(run(["--overrides", "o.json"], (p) => (p === "o.json" ? '{"alarm":{}}' : "")).contentOverrides).toEqual({ alarm: {} });
    expect(error(["--overrides", "{nope"])).toMatch(/--overrides/);
  });

  it("refuses bad values and unknown options", () => {
    expect(error(["-n", "0"])).toMatch(/--games/);
    expect(error(["-n", "2.5"])).toMatch(/--games/);
    expect(error(["--frob"])).toMatch(/frob/);
    expect(error(["stray"])).toMatch(/stray|positional/i);
    // An empty --out would resolve to the directory pnpm was run from (PR #10 QA).
    expect(error(["--out", ""])).toMatch(/--out/);
    expect(error(["--out", "  "])).toMatch(/--out/);
  });
});
