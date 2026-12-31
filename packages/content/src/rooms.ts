// Room definitions: how many coins each room gives and what it does. Data
// only; the engine applies it. core §2, §4, §5
import type { RoomId } from "./index";

/** What a room tells its visitors. core §4 */
export type RoomInfo =
  | "none"
  /** Security: watch one coin room and learn which players were in it this round. */
  | "watchRoom";

export interface RoomDef {
  readonly id: RoomId;
  readonly name: string;
  /** The coins every visitor takes; visitors don't share them. 0 for Security and the Rooftop [tunable]. core §2 */
  readonly coins: number;
  /** The Rooftop: it has no bell, each body on it cools every bell (core §5.4), and it is the only way out of a bust (core §5.3). */
  readonly lieLow: boolean;
  readonly info: RoomInfo;
}
