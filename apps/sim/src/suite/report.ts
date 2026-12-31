// The suite report: every cell's measures with their 95% intervals and
// PASS/FAIL against the targets, and the text and JSON forms of it. Pure: cell
// results in, report out, so a single run and merged shards give the same
// bytes. core §10
import { checkBand, type Band, type CheckResult, type Interval } from "../stats";
import type { SuiteOptions } from "./matrix";
import type { CellResult } from "./run";
import { MEASURES, type Measure } from "./targets";
import { estimate } from "./tally";

export const REPORT_KIND = "skimjob-sim-suite";
export const SHARD_KIND = "skimjob-sim-suite-shard";
export const REPORT_FORMAT = 3;

export interface Versions {
  readonly engine: string;
  readonly content: string;
}

export interface RateResult extends Interval {
  readonly band: Band | null;
  readonly check: CheckResult | null;
}

export interface CellReport {
  readonly key: string;
  readonly players: number;
  readonly games: number;
  readonly converged: boolean;
  readonly rejections: number;
  readonly rates: Readonly<Record<string, RateResult>>;
}

/**
 * Only interval-confirmed results count as PASS or FAIL: the whole 95%
 * interval inside the target (PASS) or outside it (FAIL). Anything else is
 * inconclusive, whatever side its point estimate is on.
 * `--strict` fails on `fail` only.
 */
export interface CheckCounts {
  /** Confirmed passes. */
  readonly pass: number;
  /** Confirmed failures, plus one if bots sent refused commands. */
  readonly fail: number;
  /** The interval crosses the target: more games needed to tell. */
  readonly inconclusive: number;
}

export interface SuiteReport {
  readonly kind: typeof REPORT_KIND;
  readonly format: typeof REPORT_FORMAT;
  readonly versions: Versions;
  readonly options: SuiteOptions;
  readonly games: number;
  readonly rejections: number;
  readonly checks: CheckCounts;
  readonly cells: readonly CellReport[];
}

export interface ShardFile {
  readonly kind: typeof SHARD_KIND;
  readonly format: typeof REPORT_FORMAT;
  readonly versions: Versions;
  readonly options: SuiteOptions;
  readonly shard: { readonly index: number; readonly count: number };
  readonly cells: readonly CellResult[];
}

/** Estimates rounded to 4 places in the report, so it reads (and diffs) cleanly. */
const r4 = (v: number | null): number | null => (v === null ? null : Math.round(v * 1e4) / 1e4);

function rateResult(iv: Interval, band: Band | null): RateResult {
  return { rate: r4(iv.rate), lo: r4(iv.lo), hi: r4(iv.hi), halfWidth: r4(iv.halfWidth), band, check: band === null ? null : checkBand(iv, band) };
}

function cellReport(c: CellResult): CellReport {
  const rates = Object.fromEntries(MEASURES.map((m) => [m.id, rateResult(estimate(c.tally, m), m.band)]));
  return { key: c.key, players: c.players, games: c.tally.games, converged: c.converged, rejections: c.tally.rejections, rates };
}

export function buildReport(options: SuiteOptions, versions: Versions, cells: readonly CellResult[]): SuiteReport {
  const cellReports = cells.map(cellReport);
  const all: CheckResult[] = cellReports.flatMap((c) => Object.values(c.rates).flatMap((r) => (r.check ? [r.check] : [])));
  const decided = all.filter((c) => c.verdict !== "n/a");
  const rejections = cells.reduce((s, c) => s + c.tally.rejections, 0);
  return {
    kind: REPORT_KIND,
    format: REPORT_FORMAT,
    versions,
    options,
    games: cells.reduce((s, c) => s + c.tally.games, 0),
    rejections,
    checks: {
      pass: decided.filter((c) => c.verdict === "pass" && c.sure).length,
      fail: decided.filter((c) => c.verdict === "fail" && c.sure).length + (rejections > 0 ? 1 : 0),
      inconclusive: decided.filter((c) => !c.sure).length,
    },
    cells: cellReports,
  };
}

/**
 * JSON with one line per cell, so a diff between two
 * reports shows which ones moved. Same data as JSON.stringify.
 */
export function stringifyJson(value: unknown, depth = 0, lineDepth = 2): string {
  if (depth >= lineDepth || typeof value !== "object" || value === null) return JSON.stringify(value);
  const pad = " ".repeat(depth + 1);
  const end = " ".repeat(depth);
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    return `[\n${value.map((v) => pad + stringifyJson(v, depth + 1, lineDepth)).join(",\n")}\n${end}]`;
  }
  const entries = Object.entries(value).filter(([, v]) => v !== undefined);
  if (entries.length === 0) return "{}";
  return `{\n${entries.map(([k, v]) => `${pad}${JSON.stringify(k)}: ${stringifyJson(v, depth + 1, lineDepth)}`).join(",\n")}\n${end}}`;
}

export const reportJson = (r: SuiteReport): string => stringifyJson(r) + "\n";
export const shardJson = (s: ShardFile): string => stringifyJson(s) + "\n";

// ---- text ----

/** min = max: a fixed number of games per cell (`-n`), not adaptive. */
const fixedGames = (o: SuiteOptions): boolean => o.minGames === o.maxGames;

/** A value in its measure's unit: percent to a tenth, plain numbers to a hundredth. */
export const show = (v: number | null, m: Measure): string => (v === null ? "—" : m.unit === "number" ? v.toFixed(2) : (v * 100).toFixed(1));

/** PASS / FAIL only when the interval confirms it; otherwise "inconcl.". */
export function verdictText(c: CheckResult | null): string {
  if (!c || c.verdict === "n/a") return "";
  return c.sure ? c.verdict.toUpperCase() : "inconcl.";
}

/** "66.1±1.9 PASS": the value and half-width in the measure's unit, and the check. */
function rateCell(r: RateResult | undefined, m: Measure): string {
  if (!r) return "";
  if (r.rate === null) return "—";
  return `${show(r.rate, m)}±${show(r.halfWidth, m)} ${verdictText(r.check)}`.trimEnd();
}

export function table(header: readonly string[], rows: readonly (readonly string[])[]): string {
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? "").length)));
  const line = (r: readonly string[]) => r.map((c, i) => (i === 0 ? c.padEnd(widths[i] ?? 0) : c.padStart(widths[i] ?? 0))).join("  ").trimEnd();
  return [line(header), ...rows.map(line)].join("\n");
}

export function bandText(m: Measure): string {
  if (m.band === null) return "";
  const { lo, hi } = m.band;
  if (m.unit === "number") return `${lo}–${hi}`;
  const pct = (v: number) => `${Math.round(v * 100)}`;
  return lo === 0 ? `≤${pct(hi)}%` : hi === 1 ? `≥${pct(lo)}%` : `${pct(lo)}–${pct(hi)}%`;
}

export function formatSuiteReport(r: SuiteReport): string {
  const o = r.options;
  const cells = table(
    ["measure", "target", ...r.cells.map((c) => c.key)],
    [
      ["games", "", ...r.cells.map((c) => `${c.games}${c.converged || fixedGames(o) ? "" : "+"}`)],
      ...MEASURES.map((m) => [`${m.label}${m.unit === "number" ? "" : " %"}`, bandText(m), ...r.cells.map((c) => rateCell(c.rates[m.id], m))]),
    ],
  );
  const mix = o.mix.map((m) => `${m.personality}:${m.weight}`).join(",");
  const lines = [
    `Skimjob sim suite (engine ${r.versions.engine}, content ${r.versions.content}): ${r.games} games, seed "${o.seed}", bots ${mix}`,
    (fixedGames(o)
      ? `Fixed: ${o.maxGames} games per cell${o.maxGames % o.batch === 0 ? "" : ` (rounded up to whole batches of ${o.batch})`}`
      : `Adaptive: ${o.minGames}–${o.maxGames} games per cell in batches of ${o.batch}, until every checked share of games has a 95% interval within ±${(o.ciHalfWidth * 100).toFixed(1)} pp`) +
      (o.contentOverrides ? `; overrides ${JSON.stringify(o.contentOverrides)}` : ""),
    "",
    "Values ± 95% half-width. Wins are against a fair share (1 = fair), over the games somebody won. PASS / FAIL only when the whole interval is inside / outside the target;",
    "inconcl. = the interval crosses it (more games needed). Intervals are nominal (not adjusted for adaptive stopping or for many checks).",
    ...(fixedGames(o) ? [] : ["games+ = stopped at the --max-games cap (rounded up to whole batches) before every interval was narrow enough."]),
    cells,
    "",
    `Checks: ${r.checks.pass} PASS, ${r.checks.fail} FAIL, ${r.checks.inconclusive} inconclusive (PASS/FAIL confirmed by the 95% interval; --strict fails on FAIL).`,
  ];
  if (r.rejections > 0) lines.push(`FAIL: bots sent ${r.rejections} refused commands (should be 0).`);
  return lines.join("\n") + "\n";
}

// ---- compare ----

/**
 * What moved between a baseline report and this one: each measure's change in
 * its own unit (percentage points for a %), with '*' where it is bigger than the two intervals
 * combined (√(hw₁² + hw₂²), conservative when both runs share seeds), checks
 * that flipped.
 */
export function compareReports(base: SuiteReport, cur: SuiteReport): string {
  const notes: string[] = [];
  if (base.versions.engine !== cur.versions.engine || base.versions.content !== cur.versions.content) {
    notes.push(`versions: engine ${base.versions.engine} → ${cur.versions.engine}, content ${base.versions.content} → ${cur.versions.content}`);
  }
  const sampling = (o: SuiteOptions) => ({ ciHalfWidth: o.ciHalfWidth, minGames: o.minGames, maxGames: o.maxGames, batch: o.batch });
  if (JSON.stringify(sampling(base.options)) !== JSON.stringify(sampling(cur.options))) {
    const show = (o: SuiteOptions) => `±${(o.ciHalfWidth * 100).toFixed(1)} pp, ${o.minGames}–${o.maxGames} games`;
    notes.push(`sampling differs (baseline ${show(base.options)}, now ${show(cur.options)}): the wider run's intervals decide what counts as a real move`);
  }
  if (base.options.seed !== cur.options.seed) notes.push(`seeds differ ("${base.options.seed}" vs "${cur.options.seed}"): games aren't paired, so small moves are noise`);
  const baseCells = new Map(base.cells.map((c) => [c.key, c]));
  const flips: string[] = [];
  const rows: string[][] = [];
  for (const c of cur.cells) {
    const b = baseCells.get(c.key);
    if (!b) {
      notes.push(`${c.key}: not in the baseline`);
      continue;
    }
    rows.push([
      c.key,
      ...MEASURES.map((d) => {
        const x = c.rates[d.id];
        const y = b.rates[d.id];
        if (!x || !y || x.rate === null || y.rate === null) return "";
        const delta = x.rate - y.rate;
        const noise = Math.hypot(x.halfWidth ?? 0, y.halfWidth ?? 0);
        const xv = verdictText(x.check);
        const yv = verdictText(y.check);
        if (xv !== yv) flips.push(`${c.key} ${d.label}: ${yv} → ${xv} (${show(y.rate, d)} → ${show(x.rate, d)})`);
        return `${delta >= 0 ? "+" : ""}${show(delta, d)}${Math.abs(delta) > noise ? "*" : " "}`;
      }),
    ]);
  }
  const onlyBase = [...baseCells.keys()].filter((k) => !cur.cells.some((c) => c.key === k));
  if (onlyBase.length > 0) notes.push(`${onlyBase.length} baseline cell${onlyBase.length > 1 ? "s" : ""} not in this run${onlyBase.length <= 5 ? ` (${onlyBase.join(", ")})` : ""}`);
  return [
    "Compared with the baseline: change (percentage points for a %); * = bigger than both intervals together.",
    ...notes.map((n) => `  note: ${n}`),
    table(["cell", ...MEASURES.map((d) => d.label)], rows),
    "",
    flips.length === 0 ? "No check changed verdict." : `Checks that changed verdict:\n${flips.map((f) => `  ${f}`).join("\n")}`,
  ].join("\n") + "\n";
}
