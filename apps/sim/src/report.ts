// The summary printed after a batch: every measure with its target, one column
// per crew size. core §10
import type { GameRecord } from "./record";
import type { Interval } from "./stats";
import { bandText, show, table } from "./suite/report";
import { estimate, tallyGames } from "./suite/tally";
import { MEASURES } from "./suite/targets";

export interface CrewSummary {
  readonly games: number;
  /** Refused bot commands (should be 0). */
  readonly rejections: number;
  /** Keyed by measure id. */
  readonly measures: Readonly<Record<string, Interval>>;
}

/** Keyed by crew size. */
export type Summary = Readonly<Record<number, CrewSummary>>;

export function summarize(records: readonly GameRecord[]): Summary {
  const sizes = [...new Set(records.map((g) => g.players))].sort((a, b) => a - b);
  return Object.fromEntries(
    sizes.map((n) => {
      const { games, rejections, sums } = tallyGames(records.filter((g) => g.players === n));
      return [n, { games, rejections, measures: Object.fromEntries(MEASURES.map((m) => [m.id, estimate({ games, rejections, sums }, m)])) }];
    }),
  );
}

export function formatReport(summary: Summary, title: string): string {
  const crews = Object.entries(summary);
  const main = table(
    ["measure", "target", ...crews.map(([n]) => `${n}p`)],
    [
      ["games", "", ...crews.map(([, c]) => String(c.games))],
      ...MEASURES.map((m) => [`${m.label}${m.unit === "number" ? "" : " %"}`, bandText(m), ...crews.map(([, c]) => show((c.measures[m.id] as Interval).rate, m))]),
    ],
  );
  const rejections = crews.reduce((sum, [, c]) => sum + c.rejections, 0);
  return `${title}\n\n${main}\n${rejections > 0 ? `\nWARNING: bots sent ${rejections} refused commands (should be 0).\n` : ""}`;
}
