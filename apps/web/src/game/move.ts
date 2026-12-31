// Pure helpers behind the move panel: the two bags, what a grab would do (bell
// bulbs, share) and whether the bank may run short. All read from the player's
// own view. core §3.1; design §5.2
import { ringsOf, type PlayerView, type RoomId } from "@skimjob/engine";
import { crewSize, jobOf, type RoomOption } from "./hud";

/** The room's coins split into the move's two bags. core §3.1 */
export interface Bags {
  readonly duffel: number;
  readonly pocket: number;
}

/** The room's `coins`, `pocket` of them in your pocket and the rest in the duffel (a fresh move: all of them). core §3.1 */
export const bagsOf = (coins: number, pocket: number): Bags => {
  const p = Math.max(0, Math.min(coins, pocket));
  return { duffel: coins - p, pocket: p };
};

/** One coin moves out of `from` into the other bag; nothing moves when `from` is empty. core §3.1 */
export function moveCoin(bags: Bags, from: keyof Bags): Bags {
  if (bags[from] === 0) return bags;
  return from === "duffel" ? { duffel: bags.duffel - 1, pocket: bags.pocket + 1 } : { duffel: bags.duffel + 1, pocket: bags.pocket - 1 };
}

/** What the grab does to the room's bell, before you lock in. design §5.2, §5.3 */
export interface BellPreview {
  readonly bulbs: number;
  /** Bulbs lit now; null while the bell is off (taped off). */
  readonly lit: number | null;
  /** Bulbs your grab lights, capped at the bell's last bulb. */
  readonly adds: number;
  /** Your grab, with the bulbs already lit, would ring past the last bulb: a raid (the others' rings are unknown). */
  readonly raid: boolean;
}

/** The rings `coins` coins in `room` make: the room's noise. design §5.2 */
export function ownRings(view: PlayerView, room: RoomId, coins: number): number {
  const def = jobOf(view).rooms[room];
  return def ? ringsOf(def, coins) : 0;
}

export function bellPreview(view: PlayerView, room: RoomOption, grab: number): BellPreview {
  const rings = ownRings(view, room.id, grab);
  const { bulbs } = jobOf(view).alarm;
  const lit = Object.hasOwn(view.bells, room.id) ? (view.bells[room.id] as number) : null;
  // The engine raids at lit + rings > bulbs (bells.ts; owner, 19 Nov). design §5.3
  return { bulbs, lit, adds: Math.min(rings, bulbs - (lit ?? 0)), raid: (lit ?? 0) + rings > bulbs };
}

/** Your duffel coins' worth to each player's share, if nobody else hands in anything (public: the crew size). design §7.1 */
export const shareEach = (view: PlayerView, duffel: number): number => duffel / crewSize(view);

/**
 * "The bank may run short this round": the biggest possible grabs (every player
 * takes the highest limit of an open room) add up to more than the bank holds.
 * Public information only. design §3.2 (a short bank)
 */
export function mayRunShort(view: PlayerView, options: readonly RoomOption[]): boolean {
  const most = Math.max(0, ...options.filter((o) => o.closed === null).map((o) => o.coins));
  return most * crewSize(view) > view.bank;
}
