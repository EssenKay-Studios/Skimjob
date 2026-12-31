// "This round"'s recap (design §15.6): what one resolved round did, as very short lines, from the
// player's own view only (design §18). Public lines first (raids, Wanted, Rooftop cooling), the same
// for everyone and never naming who; then the "Only you" line from your own case file (your cameras).
// Room names come from the engine's text helpers.
import type { InfoRef, RecapTipId, RoomId } from "@skimjob/content";
import { roomName, the, type CaseFileEvent, type PlayerId, type PlayerView, type PublicEvent } from "@skimjob/engine";
import { jobOf, namesOf } from "./hud";

/** The little scene a line carries (art/RecapArt.tsx): a room's own interior. */
export type RecapArt = "raid" | "wanted" | "cool" | "camera" | "vote";

export interface RecapLine {
  /** Stable within the round (a React key). */
  readonly id: string;
  /** A few words. */
  readonly text: string;
  readonly art: RecapArt;
  /** The room the scene shows (raid, cool, camera). */
  readonly room?: RoomId;
  /** Before → after: Wanted's stars (art "wanted"), or a cooled bell's lit bulbs (art "cool"). */
  readonly from?: number;
  readonly to?: number;
  /** art "camera": the coins taken in the watched room. */
  readonly taken?: number;
  /** Players the line names: in the camera's frame, or the voter and their target (art "vote"; without `right`, players who skipped). */
  readonly players?: readonly PlayerId[];
  /** art "vote": whether it was right, and the coins that moved. core §3.4 */
  readonly right?: boolean;
  readonly coins?: number;
  /** Why it happened: the rule behind it, for the line's InfoTip (design §15.6 "Info on everything"). Never who. */
  readonly info: InfoRef;
  /** Private to you (the "Only you" band, your cameras); absent on a public line. */
  readonly only?: "cameras";
}

/** The one quiet line of a round with nothing to list. */
export const QUIET_ROUND = "A quiet round: nothing to report.";

/** The latest round resolved, or null before the first. */
export function recapRound(view: PlayerView): number | null {
  let round: number | null = null;
  for (const { event: e } of view.ledger) if (e.type === "roundResolved") round = e.round;
  return round;
}

const coins = (n: number) => `${n} ${n === 1 ? "coin" : "coins"}`;
const list = (xs: readonly string[]) => (xs.length === 0 ? "nobody" : xs.join(", "));
const times = (n: number) => (n === 1 ? "" : n === 2 ? " twice" : n === 3 ? " three times" : ` ${n} times`);

/** design §15.6: `round`'s recap lines for `view`'s seat; empty when nothing happened (show `QUIET_ROUND`). */
export function recapOf(view: PlayerView, round: number): RecapLine[] {
  const me = view.me.id;
  const name = namesOf(view);
  const pub = view.ledger.map((l) => l.event);
  const at = <T extends PublicEvent["type"]>(type: T) => pub.flatMap((e) => (e.type === type && "round" in e && e.round === round ? [e as Extract<PublicEvent, { type: T }>] : []));
  // Your own case file only (it never holds another player's private event; the filter keeps it so).
  const own = <T extends CaseFileEvent["type"]>(type: T) =>
    view.caseFile.flatMap(({ event: e }) => (e.type === type && "player" in e && e.player === me && "round" in e && e.round === round ? [e as Extract<CaseFileEvent, { type: T }>] : []));
  const out: RecapLine[] = [];
  const { alarm } = jobOf(view);
  const why = (id: RecapTipId): InfoRef => ({ kind: "recap", id, alarm });

  // design §5.3, §5.4: raids, then Wanted after them.
  const raids = at("roomRaided");
  for (const r of raids) out.push({ id: `raid.${r.room}`, art: "raid", room: r.room, info: why("raid"), text: `${roomName(r.room)} raided: ${coins(r.seized)} seized` });
  const [first, last] = [raids[0], raids.at(-1)];
  if (first && last) out.push({ id: "wanted", art: "wanted", info: why("wanted"), from: first.wanted - 1, to: last.wanted, text: `Wanted up to ${last.wanted}` });

  // design §5.6: every open bell drops 1 bulb (never below 0); a room that dropped further was cooled from the
  // Rooftop. Only rooms whose bell is public both times: a raided room (its bell is off) is left out, and
  // nothing is said when there was nothing to cool. No cooling after a bust (no bellsCooled).
  const rung = at("bellsRung")[0];
  const cooled = at("bellsCooled")[0];
  if (rung && cooled)
    for (const [room, after] of Object.entries(cooled.bells)) {
      const before = rung.bells[room];
      if (before === undefined) continue;
      const by = Math.max(0, before - 1) - after;
      if (by > 0) out.push({ id: `cool.${room}`, art: "cool", room, info: why("cool"), from: before, to: after, text: `Rooftop cooled ${the(room)}${times(by)}` });
    }

  // Only you. design §3.4: your cameras, who was there and the coins taken.
  for (const w of own("roomWatched"))
    out.push({ id: `watch.${w.room}`, art: "camera", room: w.room, only: "cameras", info: why("security"), players: w.seen, taken: w.taken, text: `Cameras: ${list(w.seen.map(name))} in ${the(w.room)}, ${w.taken} taken` });

  return out;
}
