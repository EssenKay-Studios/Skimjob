// A bot's move and its alibi, from the public numbers in its view: the bank's
// rooms, the bells, the closed rooms and Wanted. core §3.1, §3.2, §8
import type { RoomId } from "@skimjob/content";
import { roomDef, type Move, type PlayerView } from "@skimjob/engine";
import { weighted, type Random } from "./random";
import type { Personality } from "./personalities";
import { coinsOf, jobOf } from "./read";

/** Chance of a round on the Rooftop: always, more as the fullest bell fills, and more again one raid from a bust (bot settings). core §5.3, §5.4 */
const ROOFTOP = { base: 0.03, fullBell: 0.05, escape: 0.15 } as const;
/** Chance of a round in Security (bot setting). core §4 */
const SECURITY = 0.12;
/** Chance of keeping out of a room it expects to be raided (bot setting). core §5.2 */
const AVOID_RAID = 0.9;
/** Chance that a hired hand with nothing to cover goes to the Rooftop, to cool the bells (bot setting). core §8 */
const HAND_COOLS = 0.7;
/** The share of the crew a bot expects in the coin rooms, and in each of Security and the Rooftop (bot settings). */
const EXPECTED = { coinRooms: 0.8, elsewhere: 0.1 } as const;
/** How much a skim of 2 or more coins weighs against a skim of 1, and what any cover weighs however empty (bot settings). */
const BIG_SKIM = 0.6;
const ANY_COVER = 0.05;

/** Closed rooms stay closed through the round in `view.closed`. core §5.2 */
const openRooms = (view: PlayerView): RoomId[] => view.rooms.filter((r) => (view.closed[r] ?? 0) < view.round);

/** The bodies besides its own that the bot expects in each open room: richer rooms draw more players, and hired hands mostly cool. */
function expectedCrowd(view: PlayerView, open: readonly RoomId[]): (room: RoomId) => number {
  const coins = coinsOf(view);
  const coinRooms = open.filter((r) => coins(r) > 0);
  const total = coinRooms.reduce((sum, r) => sum + coins(r), 0);
  const others = view.players.length;
  const hands = others * view.handsPerPlayer;
  const rooftop = roomWith(view, "rooftop");
  return (room) => {
    if (coins(room) > 0) return (others * EXPECTED.coinRooms * coins(room)) / total + (hands * (1 - HAND_COOLS)) / coinRooms.length;
    return others * EXPECTED.elsewhere + (room === rooftop ? hands * HAND_COOLS : 0);
  };
}

function roomWith(view: PlayerView, kind: "rooftop" | "security"): RoomId {
  const job = jobOf(view);
  const room = view.rooms.find((r) => (kind === "rooftop" ? roomDef(job, r).lieLow : roomDef(job, r).info === "watchRoom"));
  if (room === undefined) throw new Error(`no ${kind} in play`);
  return room;
}

/** Whether `extra` more bodies would raid `room`: its bell holds `view.bulbs`, and the Rooftop has none. core §5.1, §5.2 */
const wouldRaid = (view: PlayerView, room: RoomId, extra: number): boolean => Object.hasOwn(view.bells, room) && (view.bells[room] as number) + extra > view.bulbs;

/** A room to claim with a hand-in, and how good a cover it is. */
type Cover = readonly [room: RoomId, weight: number];

/**
 * The rooms whose coins equal `handIn` (0: a room with no coins), likelier the busier the bot expects
 * them to be: a lie hides in a crowd. Never one it expects to be raided, where only the players named
 * in the raid could have been. core §3.2, §3.3
 */
function covers(view: PlayerView, handIn: number): Cover[] {
  const open = openRooms(view);
  const coins = coinsOf(view);
  const crowd = expectedCrowd(view, open);
  return open.filter((r) => coins(r) === handIn && !wouldRaid(view, r, crowd(r))).map((r) => [r, crowd(r) + ANY_COVER]);
}

/** The bot's move this round. core §3.1 */
export function chooseMove(view: PlayerView, p: Personality, random: Random): Move {
  const coins = coinsOf(view);
  const open = openRooms(view);
  const coinRooms = open.filter((r) => coins(r) > 0);
  const byCoins = (rooms: readonly RoomId[]) => rooms.map((r) => [r, coins(r)] as const);
  const rooftop = roomWith(view, "rooftop");
  const security = roomWith(view, "security");
  const crowd = expectedCrowd(view, open);

  /** The hired hands: the first covers a lie, if there is one; the rest cool the bells or stand in a room. core §8 */
  const withHands = (move: Omit<Move, "hands">, cover?: RoomId): Move => {
    const quiet = coinRooms.filter((r) => !wouldRaid(view, r, 1 + crowd(r)));
    const hands = Array.from({ length: view.me.hands }, (_, i) => {
      if (i === 0 && cover !== undefined) return cover;
      if (quiet.length === 0 || random() < HAND_COOLS) return rooftop;
      return quiet[Math.floor(random() * quiet.length)] as RoomId;
    });
    return { ...move, hands };
  };

  const fullest = Math.max(...Object.values(view.bells)) / view.bulbs;
  const oneRaidLeft = view.wanted >= jobOf(view).alarm.bustStars - 1;
  if (random() < ROOFTOP.base + ROOFTOP.fullBell * fullest + (oneRaidLeft ? ROOFTOP.escape : 0)) return withHands({ room: rooftop, pocket: 0 });
  if (open.includes(security) && !wouldRaid(view, security, 1) && random() < SECURITY) {
    const watch = weighted(byCoins(coinRooms), random);
    if (watch !== undefined) return withHands({ room: security, pocket: 0, watch });
  }
  const safe = coinRooms.filter((r) => !wouldRaid(view, r, 1) && !(wouldRaid(view, r, 1 + crowd(r)) && random() < AVOID_RAID));
  const room = weighted(byCoins(safe), random);
  if (room === undefined) return withHands({ room: rooftop, pocket: 0 });
  if (random() >= p.skim) return withHands({ room, pocket: 0 });
  const skims = Array.from({ length: coins(room) }, (_, i) => i + 1).flatMap((pocket) =>
    covers(view, coins(room) - pocket).map(([cover, weight]) => [{ pocket, cover }, pocket === 1 ? weight : weight * BIG_SKIM] as const),
  );
  const skim = weighted(skims, random);
  return skim === undefined ? withHands({ room, pocket: 0 }) : withHands({ room, pocket: skim.pocket }, skim.cover);
}

/**
 * The room the bot says it was in: the truth, unless it pocketed coins. Then a room its hand-in fits: the
 * one its hired hand covers if there is one, else a busy one. core §3.2
 */
export function chooseAlibi(view: PlayerView, move: Move, random: Random): RoomId {
  if (move.pocket === 0) return move.room;
  const coins = coinsOf(view);
  const handIn = coins(move.room) - move.pocket;
  return move.hands.find((r) => coins(r) === handIn) ?? weighted(covers(view, handIn), random) ?? move.room;
}
