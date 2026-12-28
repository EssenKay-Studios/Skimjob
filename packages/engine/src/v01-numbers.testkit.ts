// Test helper (not exported from the package): numbers that scripted rule tests
// pin through GameConfig.contentOverrides, so they test the rules, not the
// current balance. Tests that assert the shipped numbers read @skimjob/content.
import type { ContentOverrides } from "./types";

const R6_QUIET = { bulbs: 1000 } as const;
/** Bells too big to raid (design §5.3), for tests of other rules whose scripted grabs would ring a raid. */
export const NO_RAIDS: ContentOverrides = { alarm: R6_QUIET };