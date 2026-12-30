// A cell's running counts: everything the suite's rates need, folded one game
// at a time, so a cell of thousands of games is a few numbers instead of its
// records. Plain JSON data: shard files carry tallies and `merge` adds them.
// design §17.4
import type { GameRecord } from "../record";
import { wholeCrewWin } from "../metrics";

export interface Tally {
  readonly games: number;
  readonly successes: number;
  readonly failures: number;
  /** Failed on a bust. design §5.5 */
  readonly busts: number;
  /** Sunk by theft: honesty below the line at the end. design §8.4 */
  readonly theftFailures: number;
  /** Successes the whole crew won, every stash equal. design §8.2 */
  readonly wholeCrewWins: number;
  /** Ended at the round cap with over a quarter of the bank left. design §21 G4 */
  readonly capStalls: number;
  /** Games nobody won (every failure), and games two or more shared. design §8.5 */
  readonly noWinner: number;
  readonly sharedWin: number;
  /** Refused bot commands (should be 0). */
  readonly rejections: number;
}

export const emptyTally = (): Tally => ({
  games: 0,
  successes: 0,
  failures: 0,
  busts: 0,
  theftFailures: 0,
  wholeCrewWins: 0,
  capStalls: 0,
  noWinner: 0,
  sharedWin: 0,
  rejections: 0,
});

/** Fold games, in order, into a tally. */
export function tallyGames(records: readonly GameRecord[], start: Tally = emptyTally()): Tally {
  const t = { ...start };
  for (const g of records) {
    t.games++;
    const success = g.result === "success";
    if (success) t.successes++;
    else t.failures++;
    if (!success && g.reason === "bust") t.busts++;
    if (!success && g.reason === "theft") t.theftFailures++;
    if (wholeCrewWin(g)) t.wholeCrewWins++;
    if (g.capWithBankLeft) t.capStalls++;
    if (g.winners.length === 0) t.noWinner++;
    if (g.winners.length > 1) t.sharedWin++;
    t.rejections += g.rejections;
  }
  return t;
}

/** a + b. */
export function addTallies(a: Tally, b: Tally): Tally {
  return {
    games: a.games + b.games,
    successes: a.successes + b.successes,
    failures: a.failures + b.failures,
    busts: a.busts + b.busts,
    theftFailures: a.theftFailures + b.theftFailures,
    wholeCrewWins: a.wholeCrewWins + b.wholeCrewWins,
    capStalls: a.capStalls + b.capStalls,
    noWinner: a.noWinner + b.noWinner,
    sharedWin: a.sharedWin + b.sharedWin,
    rejections: a.rejections + b.rejections,
  };
}
