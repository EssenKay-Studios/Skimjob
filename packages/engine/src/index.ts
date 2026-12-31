// Skimjob rules engine — pure, deterministic, event-sourced.
// See docs/core-loop.md and CLAUDE.md "Engine rules".
export { CONTENT_VERSION } from "@skimjob/content";
export type { RoomId } from "@skimjob/content";
export * from "./types";
export * from "./rng";
export * from "./reduce";
export * from "./setup";
export * from "./job";
export * from "./overrides";
export * from "./end";
export { honesty } from "./shares";
export * from "./handle";
export * from "./view";
export * from "./reveal";
export * from "./describe";
export const ENGINE_VERSION = "0.1.0";
