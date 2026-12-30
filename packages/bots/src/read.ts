// Small readers over a PlayerView: everything a bot knows comes from here.
// Bots never see the game state, only viewFor() output. design §19.3
import type { JobDef, RoomDef, RoomId } from "@skimjob/content";
import { jobFor, roomDef, type GameEvent, type LoggedEvent, type PlayerId, type PlayerView, type Statement } from "@skimjob/engine";

type EventOf<T extends GameEvent["type"]> = Extract<GameEvent, { type: T }>;

/** The events of one type in a ledger or case file, oldest first. */
export function ofType<T extends GameEvent["type"]>(list: readonly LoggedEvent[], type: T): EventOf<T>[] {
  const out: EventOf<T>[] = [];
  for (const { event } of list) if (event.type === type) out.push(event as EventOf<T>);
  return out;
}

export function createdOf(view: PlayerView): EventOf<"gameCreated"> {
  const created = view.ledger[0]?.event;
  if (created?.type === "gameCreated") return created;
  const found = ofType(view.ledger, "gameCreated")[0];
  if (!found) throw new Error("view has no gameCreated");
  return found;
}

/** The job as this game plays it, from the public `gameCreated` at the top of the ledger: its ruleset's bank and round cap, then the content overrides. design §19.2 seam 3 */
export const jobOf = (view: PlayerView): JobDef => jobFor(createdOf(view));

/** The latest round whose summary is on the ledger; 0 before any. */
export function lastResolvedRound(view: PlayerView): number {
  return ofType(view.ledger, "roundResolved").reduce((r, e) => Math.max(r, e.round), 0);
}

export const roomsWhere = (view: PlayerView, job: JobDef, test: (def: RoomDef) => boolean): RoomId[] =>
  view.rooms.filter((r) => test(roomDef(job, r)));

// ---------------------------------------------------------------- what players said (design §10; §19.2 seam 5)

/** The alibis said on the ledger, oldest first. */
export function saidOf(view: PlayerView): Statement[] {
  return ofType(view.ledger, "said").map((e) => e.statement);
}

/** Where each player said they were, per round: their alibi (design §10). */
export function saidRooms(view: PlayerView): Map<number, Map<PlayerId, RoomId>> {
  const out = new Map<number, Map<PlayerId, RoomId>>();
  const set = (round: number, player: PlayerId, room: RoomId) => {
    if (!out.has(round)) out.set(round, new Map());
    out.get(round)?.set(player, room);
  };
  for (const a of saidOf(view)) set(a.round, a.player, a.room);
  return out;
}

/**
 * Where each player is publicly placed, per round: their alibi, or with none the room the window's
 * close showed them in, a fact (design §10.1).
 */
export function placedRooms(view: PlayerView): Map<number, Map<PlayerId, RoomId>> {
  const out = saidRooms(view);
  for (const e of ofType(view.ledger, "alibiWindowClosed")) {
    if (!out.has(e.round)) out.set(e.round, new Map());
    for (const { player, room } of e.noAlibi) out.get(e.round)?.set(player, room);
  }
  return out;
}


