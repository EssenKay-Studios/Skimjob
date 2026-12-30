// Commands in, events out. design §17.2
//
// Player commands are what a client (human or bot) sends. System commands are
// sent by the server scheduler or the simulator: the engine has no clock, so it
// never decides by itself that time is up.
import type { RoomId } from "@skimjob/content";
import type { PlayerId } from "./config";

/**
 * One player's secret move for a round: a room, and the coins grabbed there
 * split into two bags. design §3.2
 *
 * The grab is `duffel + pocket`: 1 up to the room's limit in a coin room, 0 in
 * Security and on the Rooftop. A short bank can cut the grab at resolution
 * (pocket-bound coins first, design §3.2), so the coins a player really got
 * are in their `coinsGrabbed` event.
 */
export interface Move {
  readonly room: RoomId;
  /** Coins handed in to the crew duffel. */
  readonly duffel: number;
  /** Coins kept in your own pocket. */
  readonly pocket: number;
  /** Required when `room` is a watcher room (Security): which room to watch. design §3.1 */
  readonly watch?: RoomId;
}

export type PlayerCommand =
  | { readonly type: "submitMove"; readonly player: PlayerId; readonly move: Move }
  /** Say (truthfully or not) you were in `room` in `round`, only in that round's alibi window; once, never changed. design §10 */
  | { readonly type: "postAlibi"; readonly player: PlayerId; readonly round: number; readonly room: RoomId };

/**
 * Which deadline has passed. The engine has no clock, so the scheduler must say
 * which one it means; the engine rejects a deadline that isn't pending. design §4.1
 */
export type Deadline =
  /**
   * The planning deadline for `round`: resolve it (default moves for anyone
   * missing). Rejected unless `round` is the one being planned, so a retried
   * or late deadline can't resolve the next round early. design §4.2
   */
  | { readonly kind: "round"; readonly round: number }
  /** `round`'s alibi window has ended: the no-alibi facts, then the next round. design §4.1, §10 */
  | { readonly kind: "alibi"; readonly round: number };

export type SystemCommand = { readonly type: "abortGame" } | { readonly type: "advance"; readonly deadline: Deadline };

export type Command = PlayerCommand | SystemCommand;
export type CommandType = Command["type"];
