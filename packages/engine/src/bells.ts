// Bells, raids and cooling: the pure steps the round loop (round.ts) runs. core §5
//
// `bells` holds every room in play that has a bell, in `rooms` order; a closed
// room keeps its bell at 0. Every room but the Rooftop has one.
import { FACTS, type FactId, type RoomId } from "@skimjob/content";
import type { GameState, PublicVisibility } from "./types";
import { PUBLIC } from "./types";

type Bells = Readonly<Record<RoomId, number>>;

/** The one helper every public fact is emitted through: its visibility comes from content, for every fact the event carries. design §19 seam 1 */
export const factVisibility = (...facts: readonly FactId[]): PublicVisibility => {
  for (const fact of facts) if (FACTS[fact] !== "public") throw new Error(`fact ${fact} has no visibility`);
  return PUBLIC;
};

/** Whether `room` is closed this round after a raid. core §5.2 */
export const isClosed = (state: Pick<GameState, "closed">, room: RoomId): boolean => Object.hasOwn(state.closed, room);

/** Each body lights one bulb of its room's bell, up to all of them. core §5.1 */
export const ringBells = (bells: Bells, headCounts: Bells, bulbs: number): Record<RoomId, number> =>
  Object.fromEntries(Object.entries(bells).map(([room, lit]) => [room, Math.min(bulbs, lit + (headCounts[room] ?? 0))]));

/** The rooms whose bodies would light a bulb past the last one. core §5.2 */
export const raidedRooms = (bells: Bells, headCounts: Bells, bulbs: number): RoomId[] =>
  Object.keys(bells).filter((room) => (bells[room] as number) + (headCounts[room] ?? 0) > bulbs);

/** Every bell loses `by` bulbs, never below 0. core §5.4 */
export const coolBells = (bells: Bells, by: number): Record<RoomId, number> =>
  Object.fromEntries(Object.entries(bells).map(([room, lit]) => [room, Math.max(0, lit - by)]));
