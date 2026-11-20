// How a bot reads the bells, the tape and Wanted: the public card, bells,
// taped-off rooms and stars in its view. design §5, §13
import { EVENTS, type JobDef, type RoomId } from "@skimjob/content";
import { overrideEvents, ringsOf, roomDef, roundJob, type EventTable, type PlayerView } from "@skimjob/engine";
import { createdOf, jobOf, myPower, ofType } from "./read";

/** The event cards with the game's public content overrides. design §13 */
const cardsOf = (view: PlayerView): EventTable => overrideEvents(EVENTS, createdOf(view).contentOverrides);

/** The job as it plays this round: Shift change surges its room (design §13). */
export function jobThisRound(view: PlayerView, job: JobDef = jobOf(view)): JobDef {
  return view.card && view.card.round === view.round ? roundJob(job, view.card, cardsOf(view)) : job;
}

/** The job as it played in resolved `round`: its card is on the ledger (design §13). */
export function jobInRound(view: PlayerView, round: number, job: JobDef = jobOf(view)): JobDef {
  const flip = ofType(view.ledger, "eventFlipped").find((e) => e.round === round);
  return flip ? roundJob(job, { round, id: flip.card, room: flip.room }, cardsOf(view)) : job;
}

/** The rooms open this round: in play, not taped off (design §5.3) and not closed by Lockdown (§13). */
export const openRooms = (view: PlayerView): RoomId[] => view.rooms.filter((r) => Object.hasOwn(view.bells, r) && view.card?.room !== r);

/** The open room with the most coins this round, if any has coins. design §3.1 */
export const richestOpen = (view: PlayerView, job: JobDef): RoomId | undefined =>
  openRooms(view)
    .filter((r) => roomDef(job, r).coins > 0)
    .sort((a, b) => roomDef(job, b).coins - roomDef(job, a).coins)[0];

/**
 * The room the bot itself darkened for this round, if any: its Blackout perk or its Electrician's cut
 * the round before, announced as this round started (design §11.1, §12). Nobody there is seen.
 */
export function myBlackout(view: PlayerView): RoomId | undefined {
  const last = view.round - 1;
  const perk = ofType(view.caseFile, "perkBought").flatMap((e) => (e.round === last && e.perk.kind === "blackout" ? [e.perk.room] : []));
  const power = ofType(view.caseFile, "abilityResolved").flatMap((e) => (e.round === last && e.ability.kind === "blackout" ? [e.ability.room] : []));
  return [...perk, ...power].find((r) => view.dark.includes(r));
}

/** Whether the bot wears Soft shoes this round: it bought them the round before. design §12 */
const softShoes = (view: PlayerView): boolean => ofType(view.caseFile, "perkBought").some((e) => e.round === view.round - 1 && e.perk.kind === "softShoes");

/**
 * How close a grab of `coins` in `room` brings its bell to a raid on its own:
 * the lit bulbs plus its rings, ÷ one more than the bell's size (1 or more: it
 * raids; every bulb lit is still safe). Its rings are the engine's `ringsOf`: one fewer
 * for the Locksmith (design §5.2), none in Soft shoes (§12).
 * Others' rings are unknown until the round resolves (design §5.2).
 */
export function raidRisk(view: PlayerView, job: JobDef, room: RoomId, coins: number): number {
  return ((view.bells[room] ?? 0) + myRings(view, job, room, coins)) / (job.alarm.bulbs + 1);
}

/** The rings of the bot's own grab of `coins` in `room`: the engine's `ringsOf`, one fewer for the Locksmith (design §5.2), none in Soft shoes (§12). */
export function myRings(view: PlayerView, job: JobDef, room: RoomId, coins: number): number {
  const power = myPower(view);
  return softShoes(view) ? 0 : ringsOf(roomDef(job, room), coins, power?.kind === "muffle" ? power.fewerRings : 0);
}

/** Whether the bot's own grab of `coins` rings `room` past its last bulb: a raid. design §5.3 */
export const raids = (view: PlayerView, job: JobDef, room: RoomId, coins: number): boolean => raidRisk(view, job, room, coins) >= 1;

/** The most coins (1 up to `coins`) whose rings keep `room`'s bell below a raid; `coins` if even 1 would raid. design §5.2, §5.3 */
export function quietGrab(view: PlayerView, job: JobDef, room: RoomId, coins: number): number {
  for (let n = coins; n >= 1; n--) if (raidRisk(view, job, room, n) < 1) return n;
  return coins;
}

/**
 * The rings `room`'s bell can still take this round before it raids, from everyone in it together
 * (the bulbs not yet lit: lighting the last one is still safe, owner 19 Nov). Every visitor's coins
 * ring the same bell, so people who share a room share this. design §5.2, §5.3
 */
export const ringsLeft = (view: PlayerView, job: JobDef, room: RoomId): number => Math.max(0, job.alarm.bulbs - (view.bells[room] ?? 0));

/** Wanted ÷ the stars short of a bust: 1 at one raid from a bust. design §5.4, §5.5 */
export const bustDanger = (view: PlayerView, job: JobDef = jobOf(view)): number => view.wanted / Math.max(1, job.alarm.bustStars - 1);
