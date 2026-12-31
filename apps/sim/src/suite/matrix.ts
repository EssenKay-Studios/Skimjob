// The suite's cells, one per crew size, and the options every cell's games are
// built from. core §10
import type { MixEntry, SimOptions } from "../args";

/** What a whole suite run is: the same SuiteOptions give the same report, whatever the workers or shards. */
export interface SuiteOptions {
  readonly seed: string;
  readonly playerCounts: readonly number[];
  readonly mix: readonly MixEntry[];
  /** Untrusted JSON, checked by the engine's validateConfig (as in `pnpm sim`). */
  readonly contentOverrides: unknown;
  /** Adaptive sampling stops a cell once every checked share of games has a 95% half-width of at most this (0.02 = ±2 pp)… */
  readonly ciHalfWidth: number;
  /** …but never before `minGames`, and never past `maxGames`. */
  readonly minGames: number;
  readonly maxGames: number;
  /** Games are added in batches of this many; a cell's game count is a whole number of batches. */
  readonly batch: number;
}

export interface Cell {
  /** e.g. "6p": also part of each game's seed. */
  readonly key: string;
  readonly players: number;
}

/** Every cell, in report order. */
export const buildMatrix = (o: Pick<SuiteOptions, "playerCounts">): Cell[] => o.playerCounts.map((players) => ({ key: `${players}p`, players }));

/**
 * The plain simulator's options for one cell. The seed is the suite seed plus
 * the cell key; `gameSeed` adds the player count and game index, so every game
 * has its own seed from (suite seed, settings, index) and nothing else: not
 * the worker, the shard or the batch it ran in. Content overrides are left out
 * of the seed on purpose: a rule change replays the same deals and bot dice
 * (common random numbers), so `--compare` shows the change, not the noise.
 */
export function cellSimOptions(o: SuiteOptions, cell: Cell): SimOptions {
  return {
    games: o.batch,
    playerCounts: [cell.players],
    mix: o.mix,
    seed: `${o.seed}/${cell.key}`,
    job: "bank",
    contentOverrides: o.contentOverrides,
    outDir: null,
    json: false,
  };
}

/**
 * Splits cells over `count` shards, balancing estimated work (a game's cost
 * grows with the crew size): biggest cells first, each to the least-loaded
 * shard, ties to the lower shard. Depends only on the matrix, so every
 * machine agrees on the split. Returns the cells of shard `index` (1-based).
 */
export function shardCells(cells: readonly Cell[], index: number, count: number): Cell[] {
  const load = Array<number>(count).fill(0);
  const owner = new Map<string, number>();
  const order = cells.map((c, i) => ({ c, i })).sort((a, b) => b.c.players - a.c.players || a.i - b.i);
  for (const { c } of order) {
    let best = 0;
    for (let s = 1; s < count; s++) if ((load[s] as number) < (load[best] as number)) best = s;
    load[best] = (load[best] as number) + c.players;
    owner.set(c.key, best + 1);
  }
  return cells.filter((c) => owner.get(c.key) === index);
}
