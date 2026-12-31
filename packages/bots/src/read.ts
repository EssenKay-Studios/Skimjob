// Small readers over a PlayerView: everything a bot knows comes from here.
// Bots never see the game state, only viewFor() output. core §4
import type { JobDef, RoomId } from "@skimjob/content";
import { jobFor, roomDef, type EventOfType, type GameEventType, type LoggedEvent, type Move, type PlayerView } from "@skimjob/engine";

/** The events of one type in a ledger or case file, oldest first. */
export function ofType<T extends GameEventType>(list: readonly LoggedEvent[], type: T): EventOfType<T>[] {
  const out: EventOfType<T>[] = [];
  for (const { event } of list) if (event.type === type) out.push(event as EventOfType<T>);
  return out;
}

/** The job as this game plays it, content overrides included, from the public `gameCreated`. */
export function jobOf(view: PlayerView): JobDef {
  const created = ofType(view.ledger, "gameCreated")[0];
  if (!created) throw new Error("view has no gameCreated");
  return jobFor(created);
}

/** Coins a visitor takes in each room. core §2 */
export function coinsOf(view: PlayerView): (room: RoomId) => number {
  const job = jobOf(view);
  return (room) => roomDef(job, room).coins;
}

/** The latest round's reveal, or undefined before the first. core §3.3 */
export const lastReveal = (view: PlayerView): EventOfType<"roundRevealed"> | undefined => ofType(view.ledger, "roundRevealed").at(-1);

/** The bot's own real move in `round`: the one it sent, or the default it was given. */
export const ownMove = (view: PlayerView, round: number): Move | undefined =>
  [...ofType(view.caseFile, "moveSubmitted"), ...ofType(view.caseFile, "defaultMoveAssigned")].find((e) => e.round === round)?.move;

/** Coins the whole crew pocketed in settled `round`: the honesty meter's move. core §6.2 */
export function missingIn(view: PlayerView, round: number): number {
  const gapAfter = (r: number) => {
    const honesty = ofType(view.ledger, "roundSettled").find((e) => e.round === r)?.honesty;
    return honesty ? honesty.taken - honesty.handedIn : 0;
  };
  return gapAfter(round) - gapAfter(round - 1);
}
