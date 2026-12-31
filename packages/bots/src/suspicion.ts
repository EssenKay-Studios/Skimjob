// What a bot can work out from a round's reveal: how likely each other player
// is to have pocketed coins that round. core §3.3, §4
//
// Worked out from the view each time, so a bot keeps no hidden memory of its
// own: same view, same scores.
import type { RoomId } from "@skimjob/content";
import type { PlayerId, PlayerView } from "@skimjob/engine";
import { coinsOf, lastReveal, ofType, ownMove } from "./read";

/**
 * The chance (0 to 1) that each other player who was not raided pocketed coins
 * in the latest revealed round; 1 is a certainty. Empty before the first reveal.
 *
 * - Security names who was in the watched room, so their pocket is exact, and
 *   whoever claims that room unseen lied.
 * - A claim that does not fit the hand-in, or names a raided room, is a lie.
 * - A room with fewer bodies than claims holds at least that many liars, spread
 *   evenly over its claimants. The bot takes its own body and hired hands out
 *   of the count first, since it knows where they stood.
 * - With no hired hands in play, head-counts give the coins taken exactly: if
 *   none are missing beyond the bot's own pocket, nobody else skimmed; if some
 *   are and no claim looks false, two liars covered for each other, and it
 *   could be anyone who could have pocketed.
 */
export function suspicion(view: PlayerView): Map<PlayerId, number> {
  const scores = new Map<PlayerId, number>();
  const reveal = lastReveal(view);
  if (!reveal) return scores;
  const { round, handIns, headCounts, alibis } = reveal;
  const coins = coinsOf(view);
  const raids = ofType(view.ledger, "roomRaided").filter((e) => e.round === round);
  const raidedRooms = new Set(raids.map((e) => e.room));
  const raided = new Set(raids.flatMap((e) => e.players));
  const others = view.players.map((o) => o.id).filter((id) => !raided.has(id));
  const handIn = (id: PlayerId) => handIns[id] ?? 0;
  const mine = ownMove(view, round);
  const watch = ofType(view.caseFile, "roomWatched").find((e) => e.round === round);

  /** Bodies in `room` that could be other players who were not raided. */
  const bodies = (room: RoomId) =>
    raidedRooms.has(room) ? 0 : (headCounts[room] ?? 0) - (mine?.room === room ? 1 : 0) - (mine?.hands.filter((r) => r === room).length ?? 0);
  const couldPocket = (id: PlayerId) => view.rooms.some((r) => r !== watch?.room && bodies(r) > 0 && coins(r) > handIn(id));

  const exact = view.handsPerPlayer === 0;
  const ownPocket = mine?.pocket ?? 0;
  const taken = view.rooms.reduce((sum, r) => sum + (headCounts[r] ?? 0) * coins(r), 0);
  const missing = taken - Object.values(handIns).reduce((sum, n) => sum + n, 0) - ownPocket;
  if (exact && missing === 0) return new Map(others.map((id) => [id, 0]));

  const claims = new Map<RoomId, PlayerId[]>();
  for (const id of others) {
    const room = alibis[id] as RoomId;
    if (watch?.seen.includes(id)) scores.set(id, coins(watch.room) > handIn(id) ? 1 : 0);
    else if (!couldPocket(id)) scores.set(id, 0);
    else if (room === watch?.room || raidedRooms.has(room) || coins(room) !== handIn(id)) scores.set(id, 1);
    else claims.set(room, [...(claims.get(room) ?? []), id]);
  }
  for (const [room, ids] of claims) {
    const liars = Math.max(0, ids.length - bodies(room));
    for (const id of ids) scores.set(id, liars / ids.length);
  }

  // A raided player's pocket is in the missing coins too, so this needs a round with nobody raided.
  if (exact && raided.size === 0 && [...scores.values()].every((s) => s === 0)) {
    const suspects = [...claims.values()].flat();
    for (const id of suspects) scores.set(id, 1 / suspects.length);
  }
  return scores;
}

/** The most suspicious players (all of them on a tie) and their score; nobody when no score is above 0. */
export function topSuspects(scores: ReadonlyMap<PlayerId, number>): { readonly players: readonly PlayerId[]; readonly score: number } {
  const score = Math.max(0, ...scores.values());
  return { players: score === 0 ? [] : [...scores].filter(([, s]) => s === score).map(([id]) => id), score };
}
