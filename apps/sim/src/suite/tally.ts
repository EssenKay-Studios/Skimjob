// A cell's running sums: everything the measures need, folded one game at a
// time, so a cell of thousands of games is a few numbers instead of its
// records. Plain JSON data: shard files carry tallies.
import type { GameRecord } from "../record";
import { ratio, wilson, type Interval } from "../stats";
import { MEASURES, type Measure } from "./targets";

/** Sums over games of a measure's parts and their products (the products give the interval). */
export interface Sums {
  readonly y: number;
  readonly x: number;
  readonly yy: number;
  readonly xy: number;
  readonly xx: number;
}

export interface Tally {
  readonly games: number;
  /** Refused bot commands (should be 0). */
  readonly rejections: number;
  /** Keyed by measure id. */
  readonly sums: Readonly<Record<string, Sums>>;
}

const ZERO: Sums = { y: 0, x: 0, yy: 0, xy: 0, xx: 0 };
const add = (a: Sums, b: Sums): Sums => ({ y: a.y + b.y, x: a.x + b.x, yy: a.yy + b.yy, xy: a.xy + b.xy, xx: a.xx + b.xx });

export const emptyTally = (): Tally => ({ games: 0, rejections: 0, sums: Object.fromEntries(MEASURES.map((m) => [m.id, ZERO])) });

/** a + b. */
export const addTallies = (a: Tally, b: Tally): Tally => ({
  games: a.games + b.games,
  rejections: a.rejections + b.rejections,
  sums: Object.fromEntries(MEASURES.map((m) => [m.id, add(a.sums[m.id] as Sums, b.sums[m.id] as Sums)])),
});

const tallyGame = (g: GameRecord): Tally => ({
  games: 1,
  rejections: g.rejections,
  sums: Object.fromEntries(
    MEASURES.map((m) => {
      const { y, x } = m.of(g);
      return [m.id, { y, x, yy: y * y, xy: x * y, xx: x * x }];
    }),
  ),
});

/** Fold games, in order, into a tally. */
export const tallyGames = (records: readonly GameRecord[]): Tally => records.map(tallyGame).reduce(addTallies, emptyTally());

/** A measure's value over the tallied games, with its 95% interval. */
export function estimate(t: Tally, m: Measure): Interval {
  const s = t.sums[m.id] as Sums;
  return m.unit === "games" ? wilson(s.y, s.x) : ratio(s, t.games);
}
