// The suite's rates and their targets. design §17.4 "Balance metrics and rough
// targets", §21 (the gates).
// Targets are report settings, not game rules, so they live here and not in
// packages/content.
import type { Band } from "../stats";
import type { Cell } from "./matrix";
import type { Tally } from "./tally";

export interface RateDef {
  readonly id: string;
  readonly label: string;
  readonly num: (t: Tally) => number;
  readonly den: (t: Tally) => number;
  /** The target, or null for a rate that is only reported. Checked rates also drive adaptive sampling. */
  readonly band: Band | null;
  /** Whether the band is checked in this cell; elsewhere the rate is only reported. */
  readonly checked: (cell: Cell) => boolean;
  /** Whether the rate means anything for this cell. */
  readonly applies: (cell: Cell) => boolean;
  readonly source: string;
}

const always = (): boolean => true;
/** 4–12 players. */
const gated = (c: Cell): boolean => c.gated;

export const RATES: readonly RateDef[] = [
  {
    id: "success",
    label: "success",
    num: (t) => t.successes,
    den: (t) => t.games,
    band: { lo: 0.55, hi: 0.7 },
    checked: gated,
    applies: always,
    source: "design §21 G1: success 55–70% (gate: 4–12 players; reported elsewhere)",
  },
  { id: "bust", label: "bust", num: (t) => t.busts, den: (t) => t.games, band: { lo: 0.08, hi: 0.2 }, checked: gated, applies: always, source: "design §21 G3: 8–20% of games end in a bust" },
  { id: "theft", label: "sunk by theft", num: (t) => t.theftFailures, den: (t) => t.games, band: null, checked: gated, applies: always, source: "design §21 G8: heists sunk by theft (reported only)" },
  { id: "wholeCrew", label: "whole-crew win", num: (t) => t.wholeCrewWins, den: (t) => t.successes, band: { lo: 0.05, hi: 0.2 }, checked: gated, applies: always, source: "design §21 G6: 5–20% of successful games are won by the whole crew, every stash equal (§8.2)" },
  { id: "capStall", label: "cap, ¼ bank left", num: (t) => t.capStalls, den: (t) => t.games, band: { lo: 0, hi: 0.1 }, checked: gated, applies: always, source: "design §21 G4: ≤ 10% of games end at the round cap with over a quarter of the bank left" },
  { id: "noWinner", label: "no winner", num: (t) => t.noWinner, den: (t) => t.games, band: null, checked: gated, applies: always, source: "games nobody won (reported only)" },
  { id: "sharedWin", label: "shared win", num: (t) => t.sharedWin, den: (t) => t.games, band: null, checked: gated, applies: always, source: "games two or more players won together (reported only)" },
];
