// The simulation suite: intervals, the cells, tallies, adaptive stopping,
// merge and compare. core §10
import { describe, expect, it } from "vitest";
import { checkBand, ratio, wilson } from "../stats";
import { gameRec, seat } from "../testkit";
import { gameSeed } from "../crew";
import { checkOptions } from "../run";
import { parseSuiteArgs } from "./args";
import { buildMatrix, cellSimOptions, shardCells, type SuiteOptions } from "./matrix";
import { mergeShards } from "./merge";
import { buildReport, compareReports, formatSuiteReport, REPORT_FORMAT, SHARD_KIND, stringifyJson, verdictText } from "./report";
import { checkReport } from "./validate";
import { cellStatus, type CellResult } from "./run";
import { addTallies, emptyTally, estimate, tallyGames, type Tally } from "./tally";
import { MEASURES } from "./targets";

const opts = (over: Partial<SuiteOptions> = {}): SuiteOptions => {
  const r = parseSuiteArgs([]);
  if (r.kind !== "run") throw new Error("defaults should parse");
  return { ...r.options, ...over };
};
const versions = { engine: "e", content: "c" };

describe("Wilson 95% intervals", () => {
  it("matches the textbook values", () => {
    const iv = wilson(50, 100);
    expect(iv.rate).toBe(0.5);
    expect(iv.lo).toBeCloseTo(0.4038, 4);
    expect(iv.hi).toBeCloseTo(0.5962, 4);
    const zero = wilson(0, 10);
    expect(zero.lo).toBe(0);
    expect(zero.hi).toBeCloseTo(0.2775, 4);
    expect(wilson(3, 0)).toMatchObject({ rate: null, halfWidth: null });
  });

  it("a ratio's interval comes from how its games differ", () => {
    // A mean of 1, 2, 3: ± 1.96 · 1/√3. Games all alike leave no doubt; one game says nothing about its spread.
    const mean = ratio({ y: 6, x: 3, yy: 14, xy: 6, xx: 3 }, 3);
    expect(mean.rate).toBe(2);
    expect(mean.halfWidth).toBeCloseTo(1.96 / Math.sqrt(3), 3);
    expect(ratio({ y: 6, x: 12, yy: 12, xy: 24, xx: 48 }, 3)).toEqual({ rate: 0.5, lo: 0.5, hi: 0.5, halfWidth: 0 });
    expect(ratio({ y: 2, x: 1, yy: 4, xy: 2, xx: 1 }, 1)).toMatchObject({ rate: 2, halfWidth: null });
    expect(ratio({ y: 0, x: 0, yy: 0, xy: 0, xx: 0 }, 5).rate).toBeNull();
  });

  it("narrows with more games: ±2 pp at 50% needs about 2,400 games", () => {
    expect(wilson(1200, 2400).halfWidth as number).toBeLessThanOrEqual(0.02);
    expect(wilson(1000, 2000).halfWidth as number).toBeGreaterThan(0.02);
  });

  it("PASS/FAIL on the estimate, sure only when the interval agrees", () => {
    const band = { lo: 0.55, hi: 0.7 };
    expect(checkBand(wilson(620, 1000), band)).toEqual({ verdict: "pass", sure: true });
    expect(checkBand(wilson(56, 100), band)).toEqual({ verdict: "pass", sure: false });
    expect(checkBand(wilson(400, 1000), band)).toEqual({ verdict: "fail", sure: true });
    expect(checkBand(wilson(53, 100), band)).toEqual({ verdict: "fail", sure: false });
    expect(checkBand(wilson(0, 0), band)).toEqual({ verdict: "n/a", sure: false });
  });
});

describe("the cells — core §10 (3 to 14 players)", () => {
  it("one per crew size, each a valid game", () => {
    const cells = buildMatrix(opts());
    expect(cells.map((c) => c.key)).toEqual(["3p", "4p", "5p", "6p", "7p", "8p", "9p", "10p", "11p", "12p", "13p", "14p"]);
    for (const c of cells) expect(checkOptions(cellSimOptions(opts(), c))).toEqual([]);
  });

  it("a game's seed comes from the suite seed, the cell and the game index only", () => {
    const o = opts({ seed: "S", batch: 7 });
    const cell = buildMatrix(o).find((c) => c.key === "6p");
    if (!cell) throw new Error("cell missing");
    const so = cellSimOptions(o, cell);
    expect(gameSeed(so.seed, cell.players, 12)).toBe("S/6p/6p/12");
    // Batch size, sampling targets and overrides don't change the seeds (overrides: paired games for --compare).
    expect(cellSimOptions({ ...o, batch: 50, ciHalfWidth: 0.05, contentOverrides: { alarm: { bulbs: 1 } } }, cell).seed).toBe(so.seed);
  });

  it("shards split the cells: each cell in exactly one shard, the same split every time", () => {
    const cells = buildMatrix(opts());
    for (const n of [1, 2, 3, 7, 50]) {
      const shards = Array.from({ length: n }, (_, i) => shardCells(cells, i + 1, n));
      const keys = shards.flat().map((c) => c.key);
      expect(keys.sort()).toEqual(cells.map((c) => c.key).sort());
      expect(shardCells(cells, 1, n)).toEqual(shards[0]);
    }
    // Balanced by crew size: with 4 shards the loads are within one 14p cell of each other.
    const loads = [1, 2, 3, 4].map((i) => shardCells(cells, i, 4).reduce((s, c) => s + c.players, 0));
    expect(Math.max(...loads) - Math.min(...loads)).toBeLessThanOrEqual(14);
  });
});

describe("the measures — core §10", () => {
  const crew = [seat({ id: "a", style: "greedy", pocketed: 6, kept: 2 }), seat({ id: "b", style: "light", pocketed: 2, kept: 2 }), seat({ id: "c" }), seat({ id: "d" })];
  const games = [
    gameRec({ playerRecords: crew, winners: ["a"], rounds: 6, votes: 3, honesty: 0.75 }),
    gameRec({ playerRecords: crew, winners: ["b", "c"], rounds: 10, votes: 13, honesty: 0.875, wrongVotes: 4 }),
    gameRec({ playerRecords: crew, endedBy: "bust", rounds: 8, votes: 8, honesty: 0.25, belowLine: true, wrongVotes: 0, raids: 3 }),
  ];
  const t = tallyGames(games);
  const value = (id: string) => estimate(t, MEASURES.find((m) => m.id === id)!).rate;

  it("rounds, endings, raids, honesty and votes", () => {
    expect(value("rounds")).toBe(8);
    expect([value("bust"), value("bust-aim"), value("bank"), value("nobody-wins"), value("below-line")]).toEqual([1 / 3, 1 / 3, 2 / 3, 1 / 3, 1 / 3]);
    expect(value("raids")).toBeCloseTo(5 / 3);
    expect(value("honesty")).toBe(0.625);
    expect(value("votes")).toBe(1); // 24 votes in 24 rounds
    expect(value("wrong-votes")).toBe(2);
  });

  it("the thief's share is of all coins pocketed", () => {
    expect(value("pocketed")).toBe(8);
    expect(value("kept")).toBe(0.5);
  });

  it("wins are against a fair share, over the games somebody won; joint winners split the win", () => {
    // Two games won; each seat's fair share is a quarter of each: greedy 1 win of 0.5 due, light 0.5 of 0.5, careful (2 seats) 0.5 of 1.
    expect([value("win-greedy"), value("win-light"), value("win-careful")]).toEqual([2, 1, 0.5]);
  });

  it("adding tallies is folding the games together", () => {
    expect(addTallies(tallyGames(games.slice(0, 1)), tallyGames(games.slice(1)))).toEqual(t);
    expect(addTallies(emptyTally(), t)).toEqual(t);
  });
});

/** A tally of `games` games, `busts` of them busts and the rest alike. */
const bustTally = (games: number, busts: number): Tally => {
  const once = (endedBy: "bust" | "bankLow") => tallyGames([gameRec({ endedBy, playerRecords: [seat()], winners: ["p1"] })]);
  const times = (t: Tally, n: number): Tally => ({
    games: n,
    rejections: 0,
    sums: Object.fromEntries(Object.entries(t.sums).map(([id, s]) => [id, { y: s.y * n, x: s.x * n, yy: s.yy * n, xy: s.xy * n, xx: s.xx * n }])),
  });
  return addTallies(times(once("bust"), busts), times(once("bankLow"), games - busts));
};

describe("adaptive stopping", () => {
  it("never stops before minGames; stops at maxGames even if not narrow enough", () => {
    const o = opts({ minGames: 400, maxGames: 1000, ciHalfWidth: 0.02 });
    expect(cellStatus(o, bustTally(200, 0))).toEqual({ done: false, converged: false });
    expect(cellStatus(o, bustTally(1000, 500))).toEqual({ done: true, converged: false });
  });

  it("stops once every checked share of games is within the target half-width", () => {
    const o = opts({ minGames: 400, maxGames: 100000, ciHalfWidth: 0.02 });
    expect(cellStatus(o, bustTally(10000, 1000))).toEqual({ done: true, converged: true });
    // The bust rate over only 400 games is ±3 pp: keep going.
    expect(cellStatus(o, bustTally(400, 40)).done).toBe(false);
  });
});

/** A finished cell with a made-up number of busts, for report/merge tests. */
function fakeCell(o: SuiteOptions, key: string, busts: number, games = 1000): CellResult {
  const cell = buildMatrix(o).find((c) => c.key === key);
  if (!cell) throw new Error(`no cell ${key}`);
  return { ...cell, batches: 5, converged: true, tally: bustTally(games, busts) };
}

describe("report, merge and compare", () => {
  const o = opts({ playerCounts: [4, 6] });
  const keys = buildMatrix(o).map((c) => c.key);
  const cells = [fakeCell(o, keys[0] as string, 140), fakeCell(o, keys[1] as string, 400)];

  it("checks each measure against its target", () => {
    const r = buildReport(o, versions, cells);
    expect(r.cells[0]?.rates["bust-aim"]?.check).toEqual({ verdict: "pass", sure: true });
    expect(r.cells[1]?.rates["bust-aim"]?.check).toEqual({ verdict: "fail", sure: true });
    expect(formatSuiteReport(r)).toMatch(/bust \(aim\) %\s+8–20%\s+14\.0±2\.1 PASS\s+40\.0±3\.0 FAIL/);
    // Refused bot commands are a failure of their own.
    const bad = buildReport(o, versions, [cells[0] as CellResult, { ...(cells[1] as CellResult), tally: { ...(cells[1] as CellResult).tally, rejections: 2 } }]);
    expect(bad.checks.fail).toBe(r.checks.fail + 1);
  });

  it("counts only interval-confirmed PASS/FAIL; a FAIL within noise of the bound is inconclusive (PR #34 review)", () => {
    // 190/1000 is inside 8–20% but its interval crosses 20%; 210/1000 is outside but also crosses it.
    const r = buildReport(o, versions, [fakeCell(o, keys[0] as string, 190), fakeCell(o, keys[1] as string, 210)]);
    expect(r.cells.map((c) => verdictText(c.rates["bust-aim"]?.check ?? null))).toEqual(["inconcl.", "inconcl."]);
    const sure = buildReport(o, versions, cells);
    expect(sure.checks.fail).toBeGreaterThan(0);
    // In "sure", 6p fails both bust targets; here the aim is within noise for both cells, and the limit passes.
    expect(r.checks.fail).toBe(sure.checks.fail - 2);
    expect(r.checks.inconclusive).toBe(sure.checks.inconclusive + 2);
  });

  it("labels a fixed -n run as fixed, without cap marks (PR #34 QA)", () => {
    const fixed = { ...o, minGames: 1000, maxGames: 1000, batch: 200 };
    const text = formatSuiteReport(buildReport(fixed, versions, cells.map((c) => ({ ...c, converged: false }))));
    expect(text).toContain("Fixed: 1000 games per cell");
    expect(text).not.toMatch(/1000\+/);
    expect(formatSuiteReport(buildReport(o, versions, cells.map((c) => ({ ...c, converged: false }))))).toMatch(/1000\+/);
  });

  it("checks a baseline's shape before use (PR #34 QA)", () => {
    const good = JSON.parse(stringifyJson(buildReport(o, versions, cells)));
    expect(typeof checkReport(good)).toBe("object");
    expect(checkReport({ kind: "skimjob-sim-suite", format: REPORT_FORMAT })).toMatch(/versions/);
    expect(checkReport({ ...good, cells: null })).toBe("cells isn't a list");
    expect(checkReport({ ...good, cells: [{ key: "x", rates: { bust: { rate: "high" } } }] })).toMatch(/rate bust/);
    expect(checkReport("nope")).toMatch(/isn't a suite report/);
  });

  it("merge puts shards back together exactly, and refuses a bad set", () => {
    const matrix = buildMatrix(o);
    const shard = (index: number, count: number) => ({
      kind: SHARD_KIND,
      format: REPORT_FORMAT,
      versions,
      options: o,
      shard: { index, count },
      cells: shardCells(matrix, index, count).map((c) => cells[matrix.indexOf(c)] as CellResult),
    });
    const merged = mergeShards([JSON.parse(stringifyJson(shard(2, 2))), JSON.parse(stringifyJson(shard(1, 2)))]);
    if (typeof merged === "string") throw new Error(merged);
    expect(stringifyJson(buildReport(merged.options, merged.versions, merged.cells))).toBe(stringifyJson(buildReport(o, versions, cells)));
    expect(mergeShards([shard(1, 2)])).toBe("missing shard 2/2");
    expect(mergeShards([shard(1, 2), shard(1, 2)])).toBe("shard 1/2 given twice");
    expect(mergeShards([shard(1, 2), { ...shard(2, 2), options: { ...o, seed: "other" } }])).toBe("shards come from runs with different settings");
    expect(mergeShards([{ kind: "nope" }])).toMatch(/isn't a suite shard/);
    // Malformed files with the right kind and format (PR #34 QA): a message, never a crash.
    const { shard: _drop, ...noShard } = shard(1, 2);
    expect(mergeShards([noShard, shard(2, 2)])).toMatch(/^file 1 shard isn't/);
    expect(mergeShards([{ ...shard(1, 2), cells: null }, shard(2, 2)])).toBe("file 1 cells isn't a list");
    expect(mergeShards([{ ...shard(1, 2), options: { seed: 1 } }, shard(2, 2)])).toMatch(/^file 1 options.seed/);
    const badTally = shard(1, 2);
    expect(mergeShards([{ ...badTally, cells: badTally.cells.map((c) => ({ ...c, tally: { games: -1 } })) }, shard(2, 2)])).toMatch(/tally.games isn't a count/);
  });

  it("compare notes different sampling settings (PR #34 review)", () => {
    const base = buildReport({ ...o, ciHalfWidth: 0.05, maxGames: 400 }, versions, cells);
    expect(compareReports(base, buildReport(o, versions, cells))).toMatch(/sampling differs/);
    expect(compareReports(base, base)).not.toMatch(/sampling differs/);
  });

  it("compare shows what moved, marks real moves and flipped checks", () => {
    const base = buildReport(o, versions, cells);
    const cur = buildReport(o, versions, [fakeCell(o, keys[0] as string, 260), cells[1] as CellResult]);
    const text = compareReports(base, cur);
    expect(text).toContain("+12.0*");
    expect(text).toContain("4p bust (aim): PASS → FAIL");
    expect(compareReports(base, base)).toContain("No check changed verdict.");
  });
});

describe("suite arguments", () => {
  it("defaults: every crew size, ±2 pp, 400–6000 games in batches of 200", () => {
    const r = parseSuiteArgs([]);
    if (r.kind !== "run") throw new Error("should parse");
    expect(r.options).toMatchObject({ seed: "suite", ciHalfWidth: 0.02, minGames: 400, maxGames: 6000, batch: 200 });
    expect(r.options.playerCounts).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
    expect(r.settings).toMatchObject({ shard: null, out: "sim-output/suite.json", strict: false });
  });

  it("-n fixes the games per cell; shards, merge and bad values", () => {
    const r = parseSuiteArgs(["--", "-n", "30", "--shard", "2/3"]);
    if (r.kind !== "run") throw new Error("should parse");
    expect(r.options).toMatchObject({ minGames: 30, maxGames: 30, batch: 30 });
    expect(r.settings).toMatchObject({ shard: { index: 2, count: 3 }, out: "sim-output/suite-shard-2-of-3.json" });
    expect(parseSuiteArgs(["merge", "a.json", "b.json", "--strict"])).toMatchObject({ kind: "merge", files: ["a.json", "b.json"], settings: { strict: true } });
    for (const bad of [["--shard", "3/2"], ["--shard", "1/2", "--strict"], ["--ci", "0"], ["-n", "5", "--max-games", "9"], ["--min-games", "500", "--max-games", "100"], ["merge"], ["merge", "a", "-p", "4"], ["-w", "0"], ["-n", "3", "--batch", "5"], ["--min-games", "100", "--batch", "200"]]) {
      expect(parseSuiteArgs(bad).kind, bad.join(" ")).toBe("error");
    }
  });
});
