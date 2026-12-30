// Game content as data: rooms, jobs, events, scaling numbers.
// See docs/design.md §6–§10.
export const CONTENT_VERSION = "0.30.0";

// Content identifiers. Plain strings so new rooms/jobs are pure data;
// their definitions are in rooms.ts and jobs.ts.

/** A room in a job, e.g. "vault", "office", "lobby", "security", "rooftop". design §6 */
export type RoomId = string;

/** A job (location), e.g. "bank". design §9 */
export type JobId = string;

export * from "./rooms";
export * from "./jobs";
export * from "./setup";
export * from "./events";
export * from "./text";
export * from "./facts";
export * from "./rulesets";
export * from "./voices";
export * from "./phrases";
