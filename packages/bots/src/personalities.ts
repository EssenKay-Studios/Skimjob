// Bot personalities as plain parameter sets: one decision code path, tuned by
// numbers. design §19.3
//
// These are bot settings, not game rules, so they live with the bots rather
// than in @skimjob/content. The simulator can pass its own sets.

export interface Personality {
  readonly name: string;
  /** Chance, each round in a looting room, of pocketing anything at all. design §19.3 */
  readonly pocketChance: number;
  /** When pocketing, roughly this share of the room's loot (0–1). */
  readonly greed: number;
  /** Chance of a cover-up alibi (a cheaper room) after pocketing. design §19.3 */
  readonly lie: number;
  /** Only lie when nobody else was in the room ("when safe"). */
  readonly lieOnlyWhenAlone: boolean;
  /** Chance of keeping honesty above the line (pocketing less when it's close). design §7.5, §8.1 */
  readonly teamSpirit: number;
  /** Chance of spending a round in Security. design §19.3 */
  readonly watch: number;
  /**
   * How far it keeps clear of a raid and a bust (0–1): how much a bell close
   * to its last bulb puts it off a room, and its chance (× bust danger²) of
   * lying low on the Rooftop near the bust line. design §5.3, §5.5
   */
  readonly caution: number;
  /** Chance that any one decision is made uniformly at random instead. 1 = the Random bot. */
  readonly noise: number;
}

export type PersonalityId = "honest" | "opportunist" | "greedy" | "cautious" | "random";

/**
 * The design §19.3 bots. Placeholder numbers, to tune with the simulator.
 */
export const PERSONALITIES: Readonly<Record<PersonalityId, Personality>> = {
  // Hands in nearly everything, never lies.
  honest: {
    name: "Honest",
    pocketChance: 0.2,
    greed: 0.2,
    lie: 0,
    lieOnlyWhenAlone: true,
    teamSpirit: 1,
    watch: 0.15,
    caution: 0.6,
    noise: 0.02,
  },
  // Pockets a fair share, and covers it with a false alibi when nobody saw it.
  opportunist: {
    name: "Opportunist",
    pocketChance: 0.5,
    greed: 0.5,
    lie: 0.9,
    lieOnlyWhenAlone: true,
    teamSpirit: 0.7,
    watch: 0.1,
    caution: 0.5,
    noise: 0.02,
  },
  // Pockets often and big, lies often: stress-tests the bells and the honesty line.
  greedy: {
    name: "Greedy",
    pocketChance: 0.8,
    greed: 0.8,
    lie: 0.7,
    lieOnlyWhenAlone: false,
    teamSpirit: 0.2,
    watch: 0.05,
    caution: 0.2,
    noise: 0.02,
  },
  // Hands in nearly everything, lays low on the Rooftop and checks Security often; quick to suspect.
  cautious: {
    name: "Cautious",
    pocketChance: 0.1,
    greed: 0.2,
    lie: 0.2,
    lieOnlyWhenAlone: true,
    teamSpirit: 1,
    watch: 0.35,
    caution: 0.9,
    noise: 0.02,
  },
  // Every decision uniformly at random: the baseline for comparison.
  random: {
    name: "Random",
    pocketChance: 0.5,
    greed: 0.5,
    lie: 0.5,
    lieOnlyWhenAlone: false,
    teamSpirit: 0,
    watch: 0,
    caution: 0,
    noise: 1,
  },
};
