// The bots' suspicion: the case board's liar score (design §15.4), from the
// seat's own view, plus what the bot learned itself that the board shows as
// plain facts with no ⚠: its Detective, Auditor, Priest and Security results,
// the Audit and Inside tip cards and shakedown results. design §19.3
//
// Rebuilt from the view each time it's needed, so a bot keeps no hidden memory
// of its own: same view, same scores.
import type { RoomId } from "@skimjob/content";
import { caseData, roomDef, type PlayerId, type PlayerView } from "@skimjob/engine";
import { jobInRound } from "./alarm";
import { claimsOf, ofType, placedRooms, saidRooms } from "./read";

/**
 * What the bot's own evidence adds to each other player's score, on the board's scale (design §15.4:
 * one ⚠ is 1 point; a doubt shared by several players is split between them):
 * - Detective (§11.1): a grab the room they said they were in can't give;
 * - Priest (§11.1): an absolve that found nothing clears them (what it found is already back);
 * - a shakedown (§9.6): dirty counts against them, clean for them;
 * - Inside tip (§13): a role claim that isn't the role it showed;
 * - coins that reached the duffel from a room (the Auditor's count, §11.1, or the Audit card's, §13): fewer than
 *   one each from the players placed there means some handed in nothing;
 * - Security's count of the coins taken in the watched room (§3.4): what went missing there (against the room's
 *   duffel count, or else the round's missing coins less all that was taken elsewhere, §7.4) is on the players seen.
 * Coins per room are not public and a grab can be 1 coin, so nothing assumes a full grab. A raided room's coins
 * were seized (§5.3), so it tells nothing.
 */
export function learned(view: PlayerView): Map<PlayerId, number> {
  const me = view.me.id;
  const out = new Map<PlayerId, number>();
  const add = (id: PlayerId, n: number) => id !== me && out.set(id, (out.get(id) ?? 0) + n);
  /** `coins` unaccounted for among `ids`: at most a point each. */
  const share = (ids: readonly PlayerId[], coins: number) => ids.forEach((id) => coins > 0 && add(id, Math.min(1, coins / ids.length)));
  const said = saidRooms(view);
  const placed = placedRooms(view);
  const raided = (round: number, room: RoomId) => ofType(view.ledger, "roomRaided").some((e) => e.round === round && e.room === room);
  const abilities = ofType(view.caseFile, "abilityResolved").map((e) => e.ability);

  for (const a of abilities) {
    if (a.kind === "absolve" && a.taken === 0) add(a.target, -1);
    if (a.kind !== "detect") continue;
    const room = said.get(a.round)?.get(a.target);
    if (room === undefined) continue;
    const limit = roomDef(jobInRound(view, a.round), room).coins;
    // A coin room asks for at least 1 coin (§3.2), so 0 grabbed there is as impossible as more than its limit.
    if (a.grabbed > limit || (a.grabbed === 0 && limit > 0)) add(a.target, 1);
  }
  for (const e of ofType(view.ledger, "shakedownResolved")) add(e.target, e.clean ? -1 : 1);
  for (const tip of ofType(view.caseFile, "insideTip")) {
    const claim = claimsOf(view).get(tip.subject)?.at(-1);
    if (claim !== undefined && claim !== tip.role) add(tip.subject, 1);
  }

  const audits = [
    ...abilities.flatMap((a) => (a.kind === "audit" ? [a] : [])),
    ...ofType(view.ledger, "auditReport").flatMap((e) => Object.entries(e.duffel).map(([room, duffel]) => ({ round: e.round, room, duffel }))),
  ].filter((a) => !raided(a.round, a.room));
  const duffelOf = (round: number, room: RoomId) => audits.find((a) => a.round === round && a.room === room)?.duffel;
  const watches = ofType(view.caseFile, "roomWatched").filter((w) => w.taken !== undefined && !raided(w.round, w.room));
  for (const w of watches) {
    const duffel = duffelOf(w.round, w.room);
    const result = ofType(view.ledger, "roundResolved").find((e) => e.round === w.round);
    const taken = w.taken as number;
    share(w.seen, duffel !== undefined ? taken - duffel : result ? result.missing - (result.taken - taken) : 0);
  }
  for (const { round, room, duffel } of audits) {
    if (watches.some((w) => w.round === round && w.room === room) || roomDef(jobInRound(view, round), room).coins === 0) continue;
    const there = [...(placed.get(round) ?? [])].filter(([id, at]) => at === room && id !== me).map(([id]) => id);
    const mine = ofType(view.caseFile, "coinsGrabbed").find((e) => e.round === round && e.room === room)?.duffel ?? 0;
    share(there, there.length - (duffel - mine));
  }
  return out;
}

/** Suspicion of every other player: the board's liar score plus the bot's own evidence (`learned`). Higher is more suspicious. */
export function suspicion(view: PlayerView): Map<PlayerId, number> {
  let scores = worked.get(view);
  if (!scores) {
    const own = learned(view);
    scores = new Map(caseData(view).scores.map((s) => [s.player, s.points + (own.get(s.player) ?? 0)]));
    worked.set(view, scores);
  }
  return new Map(scores);
}

/** Each view's scores, worked out once: a decision reads them in several places (its plan, its whispers, its vote). Views are never changed once made. */
const worked = new WeakMap<PlayerView, ReadonlyMap<PlayerId, number>>();

/** The most suspicious other player and their score (the first in map order on a tie: the board's own tie-break), or null with nobody else. */
export function mostSuspicious(scores: ReadonlyMap<PlayerId, number>): { readonly player: PlayerId; readonly score: number } | null {
  let best: { player: PlayerId; score: number } | null = null;
  for (const [player, score] of scores) if (!best || score > best.score) best = { player, score };
  return best;
}
