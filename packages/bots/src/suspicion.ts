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
 * - The round's count tells everyone how many coins were pocketed. If none are
 *   missing beyond the bot's own pocket, nobody else skimmed.
 * - Security names who was in the watched room, so their pocket is exact, and
 *   whoever claims that room unseen lied.
 * - A claim that does not fit the hand-in, or names a raided room, is a lie.
 * - A room with fewer bodies than claims holds at least that many liars. The bot
 *   takes its own body and hired hands out of the count first, since it knows
 *   where they stood.
 * - Past that, each player is as suspect as their past rounds make them
 *   (`habits`), and the pockets must add up to the missing coins.
 */
export function suspicion(view: PlayerView): Map<PlayerId, number> {
  const reveal = lastReveal(view);
  if (!reveal) return new Map();
  const { others, pockets, groups } = readRound(view, reveal);
  const missing = missingElsewhere(view, reveal.round);
  if (missing === 0) return new Map(others.map((id) => [id, 0]));
  const habit = habits(view, reveal.round);
  const all = chance(groups, pockets, habit, missing);
  // Nothing adds up when somebody lied with an empty pocket: only the past is left to go by.
  const score = (id: PlayerId) => (all === 0 ? habit(id) : chance(groups, pockets, habit, missing, id) / all);
  return new Map(others.map((id) => [id, pockets.has(id) ? score(id) : 0]));
}

/** Coins the other players pocketed in `round`: the public count less the bot's own pocket. core §3.3 */
const missingElsewhere = (view: PlayerView, round: number): number =>
  missingIn(view, round) - (ofType(view.caseFile, "coinsTaken").find((e) => e.round === round)?.pocket ?? 0);

/** Players who claim the same room, or whose lie is plain, and the fewest of them who lied. */
interface Group {
  readonly ids: readonly PlayerId[];
  readonly liars: number;
}

/** What each player could have pocketed, in coins; a player who could not have is left out. */
type Pockets = ReadonlyMap<PlayerId, readonly number[]>;

/**
 * The chance that the pockets add up to `missing` with enough liars in every group, and with `thief` (if given)
 * among them, when each player pockets as often as their habit and any amount they could is as likely.
 */
function chance(groups: readonly Group[], pockets: Pockets, habit: (id: PlayerId) => number, missing: number, thief?: PlayerId): number {
  /** By coins pocketed so far. */
  let sums: number[] = Array.from({ length: missing + 1 }, (_, n) => (n === 0 ? 1 : 0));
  for (const { ids, liars } of groups) {
    /** The same, by how many of the group lied. */
    let byLiars = [sums];
    for (const id of ids) {
      const amounts = pockets.get(id) as readonly number[];
      const honest = id === thief ? 0 : 1 - habit(id);
      byLiars = [...byLiars, []].map((row, l) =>
        sums.map((_, n) => honest * (row[n] ?? 0) + amounts.reduce((sum, k) => sum + (habit(id) / amounts.length) * (byLiars[l - 1]?.[n - k] ?? 0), 0)),
      );
    }
    sums = sums.map((_, n) => byLiars.slice(liars).reduce((sum, row) => sum + (row[n] as number), 0));
  }
  return sums[missing] as number;
}

/** What a player with no past to go by is taken to be: 1 round in 3 with a skim (bot setting). */
const FIRST_GUESS = { skims: 1, rounds: 3 } as const;

/**
 * How often each player seems to have pocketed coins in the rounds before `round` when their hand-in left room for
 * it. The round's count shows how many coins were pocketed: those a vote did not find are spread over everyone who
 * could have them. core §3.3, §3.4
 */
function habits(view: PlayerView, round: number): (id: PlayerId) => number {
  const skims = new Map<PlayerId, number>();
  const rounds = new Map<PlayerId, number>();
  const add = (to: Map<PlayerId, number>, id: PlayerId, n: number) => to.set(id, (to.get(id) ?? 0) + n);
  for (const reveal of ofType(view.ledger, "roundRevealed").filter((e) => e.round < round)) {
    const voted = ofType(view.ledger, "votesRevealed").find((e) => e.round === reveal.round);
    const caught = voted?.caught.filter((c) => c.player !== view.me.id) ?? [];
    const cleared = new Set(voted?.votes.filter((v) => !v.right).map((v) => v.target));
    const suspects = [...readRound(view, reveal).pockets.keys()];
    const missing = missingElsewhere(view, reveal.round) - caught.reduce((sum, c) => sum + c.coins, 0);
    const open = suspects.filter((id) => !cleared.has(id) && !caught.some((c) => c.player === id));
    for (const id of suspects) add(rounds, id, 1);
    for (const c of caught) add(skims, c.player, 1);
    for (const id of open) add(skims, id, Math.min(1, missing / open.length));
  }
  return (id) => (FIRST_GUESS.skims + (skims.get(id) ?? 0)) / (FIRST_GUESS.rounds + (rounds.get(id) ?? 0));
}

/** One round's reveal on its own: the other players who were not raided, what each could have pocketed, and who must have lied. */
function readRound(view: PlayerView, reveal: EventOfType<"roundRevealed">): { readonly others: readonly PlayerId[]; readonly pockets: Pockets; readonly groups: readonly Group[] } {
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
  /** Every number of coins above 0 that `id` could have pocketed: in the room it was seen in, or else in any room with an unknown body. */
  const pocketsOf = (id: PlayerId): number[] => {
    const rooms = watch?.seen.includes(id) ? [watch.room] : view.rooms.filter((r) => r !== watch?.room && bodies(r) > 0);
    return [...new Set(rooms.map((r) => coins(r) - handIn(id)))].filter((k) => k > 0);
  };
  const pockets = new Map(others.map((id) => [id, pocketsOf(id)] as const).filter(([, ks]) => ks.length > 0));

  const exposed: PlayerId[] = [];
  const claims = new Map<RoomId, PlayerId[]>();
  for (const id of pockets.keys()) {
    const room = alibis[id] as RoomId;
    if (watch?.seen.includes(id) || room === watch?.room || raidedRooms.has(room) || coins(room) !== handIn(id)) exposed.push(id);
    else claims.set(room, [...(claims.get(room) ?? []), id]);
  }
  const claimed = [...claims].map(([room, ids]) => ({ ids, liars: Math.max(0, ids.length - bodies(room)) }));
  return { others, pockets, groups: [{ ids: exposed, liars: exposed.length }, ...claimed] };
}

/** Chances this close are a tie: they are sums taken in a different order for each player. */
const TIE = 1e-9;

/** The most suspicious players (all of them on a tie) and their score; nobody when no score is above 0. */
export function topSuspects(scores: ReadonlyMap<PlayerId, number>): { readonly players: readonly PlayerId[]; readonly score: number } {
  const score = Math.max(0, ...scores.values());
  return { players: score === 0 ? [] : [...scores].filter(([, s]) => score - s < TIE).map(([id]) => id), score };
}
