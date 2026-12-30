// Pure helpers behind the move panel: what a grab would do (bell bulbs, share),
// whether the bank may run short, and the two bags. All read from the player's
// own view. design §3.2, §5.2
import { ringsOf, type PlayerView, type RoomId } from "@skimjob/engine";
import { crewSize, jobOf, type RoomOption } from "./hud";

/** The coins grabbed: the player's choice, from none (a fresh move) up to the room's limit; 0 where there are none. The least that locks in is 1. design §3.2 */
export const grabOf = (coins: number, wanted: number): number => Math.min(coins, Math.max(0, wanted));

/** The grab split into its two bags. design §3.2 step 3 */
export interface Bags {
  readonly duffel: number;
  readonly pocket: number;
}

export const bagsOf = (grab: number, pocket: number): Bags => {
  const p = Math.max(0, Math.min(grab, pocket));
  return { duffel: grab - p, pocket: p };
};

/** Where a coin can sit on the move panel: still in the room (not grabbed), or in one of the two bags. */
export type Pile = "room" | keyof Bags;

/**
 * One coin moves from `from` to `to`: out of the room into a bag (the grab goes up, never past
 * `limit`), between the bags, or back into the room (the grab goes down).
 * Nothing moves when `from` has no coin to give. design §3.2 steps 2-3
 */
export function moveCoin(bags: Bags, from: Pile, to: Pile, limit: number): Bags {
  const grab = bags.duffel + bags.pocket;
  const has = from === "room" ? grab < limit : bags[from] > 0;
  if (from === to || !has) return bags;
  const take = from === "room" ? bags : { ...bags, [from]: bags[from] - 1 };
  return to === "room" ? take : { ...take, [to]: take[to] + 1 };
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
