// Commands in, events out. design §17.2
//
// Player commands are what a client (human or bot) sends. System commands are
// sent by the server scheduler or the simulator: the engine has no clock, so it
// never decides by itself that time is up. A step ends by itself, inside the
// command that completes it, once every player has acted (core §3).
import type { RoomId } from "@skimjob/content";
import type { PlayerId } from "./config";

/**
 * One player's secret move for a round. The room decides how many coins they
 * take; the player only decides how many of them go to the pocket, and the rest
 * go to the duffel. core §3.1
 */
export interface Move {
  readonly room: RoomId;
  /** Coins for your own pocket: 0 up to the room's coins. */
  readonly pocket: number;
  /** Security only, and required there: the coin room to watch. */
  readonly watch?: RoomId;
  /** One open room for each hired hand you can place this round (`me.hands` in the view); `[]` when you have none. core §8 */
  readonly hands: readonly RoomId[];
}

export type PlayerCommand =
  /** Lock in this round's move; final. `hands` may be left out when you have none to place. core §3.1 */
  | { readonly type: "submitMove"; readonly player: PlayerId; readonly move: Omit<Move, "hands"> & Partial<Pick<Move, "hands">> }
  /** Say (truthfully or not) you were in `room` in `round`; final, and secret until the reveal. core §3.2 */
  | { readonly type: "postAlibi"; readonly player: PlayerId; readonly round: number; readonly room: RoomId }
  /** Name one other player who was not raided, or `null` to skip; final, and secret until the step ends. core §3.4 */
  | { readonly type: "castVote"; readonly player: PlayerId; readonly round: number; readonly target: PlayerId | null };

/** The steps of a round that wait for players. core §3 */
export type Step = "move" | "alibi" | "vote";

/**
 * Which step's timer has run out. The engine has no clock, so the scheduler
 * must say which one it means; one that isn't pending is refused, so a retried
 * or late deadline can't end a later step early. Whoever has not acted gets the
 * default: the Rooftop, their real room, or a skip. core §3
 */
export interface Deadline {
  readonly kind: Step;
  readonly round: number;
}

export type SystemCommand = { readonly type: "abortGame" } | { readonly type: "advance"; readonly deadline: Deadline };

export type Command = PlayerCommand | SystemCommand;
export type CommandType = Command["type"];
