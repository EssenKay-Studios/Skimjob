// What a bot can work out from a round's reveal: how likely each other player
// is to have pocketed coins that round. core §3.3, §4
//
// Worked out from the view each time, so a bot keeps no hidden memory of its
// own: same view, same scores.
import type { RoomId } from "@skimjob/content";
import type { EventOfType, PlayerId, PlayerView } from "@skimjob/engine";
import { coinsOf, lastReveal, missingIn, ofType, ownMove } from "./read";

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
 * - With hired hands in play a false claim can have a body to back it, so the
 *   count clears nobody: a player it does not expose is as suspect as their
 *   past rounds make them (`habits`).
 */
export function suspicion(view: PlayerView): Map<PlayerId, number> {
  const reveal = lastReveal(view);
  if (!reveal) return new Map();
  const { scores, suspects } = readRound(view, reveal);
  if (view.handsPerPlayer === 0) return scores;
  const habit = habits(view, reveal.round);
  return new Map([...scores].map(([id, score]) => [id, score === 0 && suspects.includes(id) ? habit(id) : score]));
}

/** What a player with no past to go by is taken to be: 1 round in 3 with a skim (bot setting). */
const FIRST_GUESS = { skims: 1, rounds: 3 } as const;

/**
 * How often each player seems to have pocketed coins in the rounds before `round` when their hand-in left room for
 * it. Once a round settles, the honesty meter shows how many coins were pocketed: those a vote did not find are
 * spread over everyone who could have them. core §3.4, §6.2
 */
function habits(view: PlayerView, round: number): (id: PlayerId) => number {
  const skims = new Map<PlayerId, number>();
  const rounds = new Map<PlayerId, number>();
  const add = (to: Map<PlayerId, number>, id: PlayerId, n: number) => to.set(id, (to.get(id) ?? 0) + n);
  for (const reveal of ofType(view.ledger, "roundRevealed").filter((e) => e.round < round)) {
    const voted = ofType(view.ledger, "votesRevealed").find((e) => e.round === reveal.round);
    const caught = voted?.caught.filter((c) => c.player !== view.me.id) ?? [];
    const cleared = new Set(voted?.votes.filter((v) => !v.right).map((v) => v.target));
    const { suspects } = readRound(view, reveal);
    const own = ofType(view.caseFile, "coinsTaken").find((e) => e.round === reveal.round)?.pocket ?? 0;
    const missing = missingIn(view, reveal.round) - own - caught.reduce((sum, c) => sum + c.coins, 0);
    const open = suspects.filter((id) => !cleared.has(id) && !caught.some((c) => c.player === id));
    for (const id of suspects) add(rounds, id, 1);
    for (const c of caught) add(skims, c.player, 1);
    for (const id of open) add(skims, id, Math.min(1, missing / open.length));
  }
  return (id) => (FIRST_GUESS.skims + (skims.get(id) ?? 0)) / (FIRST_GUESS.rounds + (rounds.get(id) ?? 0));
}

/** One round's reveal on its own: each player's score, and the players it leaves room to have pocketed. */
function readRound(view: PlayerView, reveal: EventOfType<"roundRevealed">): { readonly scores: Map<PlayerId, number>; readonly suspects: readonly PlayerId[] } {
  const scores = new Map<PlayerId, number>();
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
  if (exact && missing === 0) return { scores: new Map(others.map((id) => [id, 0])), suspects: [] };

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

  const suspects = others.filter((id) => (scores.get(id) as number) > 0 || [...claims.values()].flat().includes(id));
  // A raided player's pocket is in the missing coins too, so this needs a round with nobody raided.
  if (exact && raided.size === 0 && [...scores.values()].every((s) => s === 0)) for (const id of suspects) scores.set(id, 1 / suspects.length);
  return { scores, suspects };
}

/** The most suspicious players (all of them on a tie) and their score; nobody when no score is above 0. */
export function topSuspects(scores: ReadonlyMap<PlayerId, number>): { readonly players: readonly PlayerId[]; readonly score: number } {
  const score = Math.max(0, ...scores.values());
  return { players: score === 0 ? [] : [...scores].filter(([, s]) => s === score).map(([id]) => id), score };
}
