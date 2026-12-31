// A bot's own random numbers: the engine's seeded sfc32, kept apart from the
// game's RNG, never Math.random.
import { nextUint32, seedRng, type RngState } from "@skimjob/engine";

/** Random numbers in [0, 1). */
export type Random = () => number;

export function botRandom(seed: string): Random {
  let rng: RngState = seedRng(`bot:${seed}`);
  return () => {
    const next = nextUint32(rng);
    rng = next.rng;
    return next.value / 0x1_0000_0000;
  };
}

/** One of `items`, by weight; undefined from an empty list. */
export function weighted<T>(items: readonly (readonly [T, number])[], random: Random): T | undefined {
  const total = items.reduce((sum, [, w]) => sum + w, 0);
  let roll = random() * total;
  for (const [item, w] of items) if ((roll -= w) < 0) return item;
  return items.at(-1)?.[0];
}
