// What the simulator measures and the targets it is held to. core §10
// Targets are report settings, not game rules, so they live here and not in
// packages/content.
import type { PersonalityId } from "@skimjob/bots";
import { BANK_JOB } from "@skimjob/content";
import type { GameRecord } from "../record";
import type { Band } from "../stats";

/** One game's part of a measure: the measure is the sum of `y` over the sum of `x`. */
export interface Part {
  readonly y: number;
  readonly x: number;
}

export interface Measure {
  readonly id: string;
  readonly label: string;
  /**
   * - games: the share of games something happened in (y is 0 or 1, x is 1), shown in %;
   * - percent: any other ratio shown in %;
   * - number: a plain number.
   */
  readonly unit: "games" | "percent" | "number";
  readonly of: (g: GameRecord) => Part;
  /** The target, or null for a measure that is only reported. */
  readonly band: Band | null;
}

const share = (id: string, label: string, test: (g: GameRecord) => boolean, band: Band | null = null): Measure => ({
  id, label, unit: "games", of: (g) => ({ y: test(g) ? 1 : 0, x: 1 }), band,
});
const perGame = (id: string, label: string, y: (g: GameRecord) => number, band: Band | null = null): Measure => ({
  id, label, unit: "number", of: (g) => ({ y: y(g), x: 1 }), band,
});
const seatSum = (g: GameRecord, coins: "pocketed" | "kept"): number => g.playerRecords.reduce((sum, p) => sum + p[coins], 0);

/** "Close to their fair share of wins" (core §10 gives no number): within a fifth of it. */
const FAIR: Band = { lo: 0.8, hi: 1.2 };

/**
 * A style's wins against its fair share: wins (joint winners split one) ÷ the wins its share of the
 * seats would bring. Over the games somebody won, so the styles average 1.
 */
const wins = (style: PersonalityId, label: string): Measure => ({
  id: `win-${style}`,
  label,
  unit: "number",
  of: (g) => {
    if (g.winners.length === 0) return { y: 0, x: 0 };
    const seats = g.playerRecords.filter((p) => p.style === style);
    return { y: seats.filter((p) => p.winner).length / g.winners.length, x: seats.length / g.players };
  },
  band: FAIR,
});

export const MEASURES: readonly Measure[] = [
  perGame("rounds", "rounds", (g) => g.rounds, { lo: 7, hi: 9 }),
  // One number, two targets: the limit, and the narrower aim.
  share("bust", "bust", (g) => g.endedBy === "bust", { lo: 0, hi: 0.25 }),
  share("bust-aim", "bust (aim)", (g) => g.endedBy === "bust", { lo: 0.08, hi: 0.2 }),
  share("bank", "bank ran low", (g) => g.endedBy === "bankLow"),
  share("nobody-wins", "nobody wins", (g) => g.winners.length === 0),
  perGame("raids", "raids/game", (g) => g.raids),
  // "Well above the line" (core §10 gives no number): at least 10 points above it.
  { id: "honesty", label: "honesty", unit: "percent", of: (g) => ({ y: g.honesty, x: 1 }), band: { lo: BANK_JOB.honestyLine + 0.1, hi: 1 } },
  share("below-line", "below the line", (g) => g.belowLine),
  perGame("pocketed", "pocketed/game", (g) => seatSum(g, "pocketed")),
  { id: "kept", label: "thief keeps", unit: "percent", of: (g) => ({ y: seatSum(g, "kept"), x: seatSum(g, "pocketed") }), band: null },
  wins("careful", "wins: careful"),
  wins("light", "wins: light"),
  wins("greedy", "wins: greedy"),
  { id: "votes", label: "votes/round", unit: "number", of: (g) => ({ y: g.votes, x: g.rounds }), band: null },
  perGame("wrong-votes", "wrong votes/game", (g) => g.wrongVotes),
];
