// The bots' play styles as plain parameter sets: one decision code path, tuned
// by numbers. core §10 (a player who skims often against one who rarely does)
//
// These are bot settings, not game rules, so they live with the bots rather
// than in @skimjob/content.

export interface Personality {
  readonly name: string;
  /** Chance of pocketing something each time it takes coins. */
  readonly skim: number;
}

export type PersonalityId = "careful" | "light" | "greedy";

export const PERSONALITIES: Readonly<Record<PersonalityId, Personality>> = {
  careful: { name: "Careful", skim: 0.1 },
  light: { name: "Light", skim: 0.3 },
  greedy: { name: "Greedy", skim: 0.6 },
};
