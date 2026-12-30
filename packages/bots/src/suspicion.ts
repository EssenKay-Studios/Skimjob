// The bots' suspicion, from the seat's own view: alibis against what it saw,
// and what its Security watches and the Audit card showed. design §19.3
//
// Rebuilt from the view each time it's needed, so a bot keeps no hidden memory
// of its own: same view, same scores.
import type { RoomId } from "@skimjob/content";
import { roomDef, type PlayerId, type PlayerView } from "@skimjob/engine";
import { jobInRound } from "./alarm";
import { ofType, placedRooms, saidRooms } from "./read";

/**
 * What the bot's own evidence adds to each other player's score (1 point a doubt; a doubt shared by
 * several players is split between them):
 * - an alibi against what it saw (§10): someone it saw in its own room, or on its cameras, who said another room;
 * - coins that reached the duffel from a room (the Audit card's count, §13): fewer than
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
  const placed = placedRooms(view);
  const said = saidRooms(view);
  const seen = [
    ...ofType(view.caseFile, "roomSighting").map((e) => ({ round: e.round, room: e.room, who: e.others })),
    ...ofType(view.caseFile, "roomWatched").map((e) => ({ round: e.round, room: e.room, who: e.seen })),
  ];
  for (const { round, room, who } of seen) for (const id of who) if ((said.get(round)?.get(id) ?? room) !== room) add(id, 1);
  const raided = (round: number, room: RoomId) => ofType(view.ledger, "roomRaided").some((e) => e.round === round && e.room === room);
  const audits = ofType(view.ledger, "auditReport")
    .flatMap((e) => Object.entries(e.duffel).map(([room, duffel]) => ({ round: e.round, room, duffel })))
    .filter((a) => !raided(a.round, a.room));
  const duffelOf = (round: number, room: RoomId) => audits.find((a) => a.round === round && a.room === room)?.duffel;
  const watches = ofType(view.caseFile, "roomWatched").filter((w) => !raided(w.round, w.room));
  for (const w of watches) {
    const duffel = duffelOf(w.round, w.room);
    const result = ofType(view.ledger, "roundResolved").find((e) => e.round === w.round);
    share(w.seen, duffel !== undefined ? w.taken - duffel : result ? result.missing - (result.taken - w.taken) : 0);
  }
  for (const { round, room, duffel } of audits) {
    if (watches.some((w) => w.round === round && w.room === room) || roomDef(jobInRound(view, round), room).coins === 0) continue;
    const there = [...(placed.get(round) ?? [])].filter(([id, at]) => at === room && id !== me).map(([id]) => id);
    const mine = ofType(view.caseFile, "coinsGrabbed").find((e) => e.round === round && e.room === room)?.duffel ?? 0;
    share(there, there.length - (duffel - mine));
  }
  return out;
}

/** Suspicion of every other player: the bot's own evidence (`learned`). Higher is more suspicious. */
export function suspicion(view: PlayerView): Map<PlayerId, number> {
  let scores = worked.get(view);
  if (!scores) {
    const own = learned(view);
    scores = new Map(view.players.map((o) => [o.id, own.get(o.id) ?? 0]));
    worked.set(view, scores);
  }
  return new Map(scores);
}

/** Each view's scores, worked out once: a decision reads them in several places (its plan, its whispers, its talk). Views are never changed once made. */
const worked = new WeakMap<PlayerView, ReadonlyMap<PlayerId, number>>();

/** The most suspicious other player and their score (the first in seat order on a tie), or null with nobody else. */
export function mostSuspicious(scores: ReadonlyMap<PlayerId, number>): { readonly player: PlayerId; readonly score: number } | null {
  let best: { player: PlayerId; score: number } | null = null;
  for (const [player, score] of scores) if (!best || score > best.score) best = { player, score };
  return best;
}
