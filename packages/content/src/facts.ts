// Which facts are public is content (design §19 seam 1): the engine emits each
// public fact through one helper that reads its visibility here. Every fact of
// the core is public.

/** A fact the engine emits through the fact helper. design §19 seam 1 */
export type FactId = "handIns" | "headCounts" | "bells" | "bank" | "duffel" | "honesty";

export type FactVisibility = "public";

/** core §4 */
export const FACTS: Readonly<Record<FactId, FactVisibility>> = { handIns: "public", headCounts: "public", bells: "public", bank: "public", duffel: "public", honesty: "public" };
