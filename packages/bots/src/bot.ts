// A bot player: the same Agent interface a human client would use. It gets its
// own viewFor() output and returns ordinary player commands. design §19.3
//
// Bots are deterministic: all their randomness comes from their own seeded RNG
// (the engine's sfc32), never Math.random, so same seed + same views = same
// commands. Their seed is their own, not the game's (which is secret).
import type { RoomId } from "@skimjob/content";
import { isOver, nextUint32, roomDef, seedRng, type Move, type PlayerCommand, type PlayerId, type PlayerView, type RngState } from "@skimjob/engine";
import type { Personality } from "./personalities";
import { jobOf, ofType, roomsWhere, saidOf } from "./read";
import { jobInRound, jobThisRound, openRooms } from "./alarm";
import { crewWinOn } from "./forecast";
import { botOrder, planFor, planRandom, type Plan } from "./plan";
import type { Heard } from "./whisper";

/**
 * Anything that plays a seat: a bot, or (later) a human client. It sees only
 * its own view and answers with the commands it wants to send now; it is
 * asked again whenever the view may have changed, and returns [] when it has
 * nothing to do. `heard`: the whispers and people's notes told to it (design
 * §19.3); `lockIn`: whether it may lock in its move now (§17.3: a bot waits
 * for the people). design §19.3
 */
export interface Agent {
  readonly player: PlayerId;
  act(view: PlayerView, heard?: readonly Heard[], lockIn?: boolean): PlayerCommand[];
  /** The plan it tells the other bots for the round being planned (design §19.3); null outside planning or once locked in. A person's client has none. */
  plan?(view: PlayerView, heard: readonly Heard[]): Plan | null;
}

/** A bot's random numbers in [0, 1). */
export type Random = () => number;

export interface BotOptions {
  readonly player: PlayerId;
  readonly personality: Personality;
  /** The bot's own seed. Never the game's seed: that is hidden from every player. */
  readonly seed: string;
  /**
   * The crew's shared hunch seed (`crewHunch`): the same for every bot in a
   * game, different between games, and hidden from the players (the harness
   * derives it from the game's secret seed), so nobody can work the hunch out
   * from public data (PR #37 review). Required: there is no public-data fallback.
   */
  readonly crewSeed: string;
  /** It plays an absent person's seat (design §16): the other bots count it as a person, so it plans as one. */
  readonly standIn?: boolean;
}

/** A bot's own random numbers: the engine's seeded sfc32, kept apart from the game's RNG. */
export function botRandom(seed: string): Random {
  let rng: RngState = seedRng(`bot:${seed}`);
  return () => {
    const next = nextUint32(rng);
    rng = next.rng;
    return next.value / 0x1_0000_0000;
  };
}

export function createBot({ player, personality, seed, crewSeed, standIn = false }: BotOptions): Agent & { readonly personality: Personality } {
  const random = botRandom(seed);
  const mine = (view: PlayerView) => {
    if (view.me.id !== player) throw new Error(`bot ${player} was given ${view.me.id}'s view`);
  };
  return {
    player,
    personality,
    act: (view, heard = [], lockIn = true) => (mine(view), decide(view, personality, random, crewSeed, heard, lockIn, standIn)),
    plan: (view, heard) => (mine(view), view.me.move === null ? (planFor(view, personality, planRandom(crewSeed, player, view.round), heard, botOrder(view, crewSeed, standIn))?.told ?? null) : null),
  };
}

const pick = <T>(items: readonly T[], random: Random): T => items[Math.floor(random() * items.length)] as T;

/** Team-minded bots keep honesty at least this many times the line (bot setting). design §7.5 */
const HONESTY_MARGIN = 1.1;

export function weighted<T>(items: readonly (readonly [T, number])[], random: Random): T | undefined {
  const total = items.reduce((sum, [, w]) => sum + w, 0);
  let roll = random() * total;
  for (const [item, w] of items) if ((roll -= w) < 0) return item;
  return items[items.length - 1]?.[0];
}

/**
 * Everything the bot wants to do given this view and what it heard (design §19.3). While planning
 * it locks in its plan only when `lockIn` (design §17.3: the server holds it until the people have).
 */
export function decide(view: PlayerView, p: Personality, random: Random, crewSeed: string, heard: readonly Heard[] = [], lockIn = true, standIn = false): PlayerCommand[] {
  const phase = view.phase;
  if (isOver(phase) || phase.kind === "setup") return [];
  const player = view.me.id;
  // design §10, §19.3: an alibi in the round's alibi window, from the bot's own view.
  const room = chooseAlibi(view, p, random, heard);
  if (room !== null && phase.kind === "alibi") return [{ type: "postAlibi", player, round: phase.round, room }];
  if (phase.kind === "planning" && view.me.move === null && lockIn) {
    const move = chooseMove(view, p, random, planFor(view, p, planRandom(crewSeed, player, phase.round), heard, botOrder(view, crewSeed, standIn))!.move);
    return [{ type: "submitMove", player, move }];
  }
  return [];
}

// ---------------------------------------------------------------- moves (§3.2)

/** Room, grab and split for this round: the room and grab are its plan (design §19.3; alone when it heard none). design §3.2 */
export function chooseMove(view: PlayerView, p: Personality, random: Random, plan: Plan = planFor(view, p, random, [], [])!.move): Move {
  const job = jobThisRound(view);
  const coinRooms = roomsWhere(view, job, (d) => d.coins > 0);
  const byCoins = (rooms: readonly RoomId[]) => rooms.map((r) => [r, roomDef(job, r).coins] as const);
  const { room, coins } = plan;
  const pocket = choosePocket(view, p, random, coins);
  const move: Move = { room, duffel: coins - pocket, pocket };
  // design §3.1, §3.4: Security watches one room; an open coin room, more often the richer ones.
  if (roomDef(job, room).info === "watchRoom") return { ...move, watch: weighted(byCoins(openRooms(view).filter((r) => coinRooms.includes(r))), random) ?? room };
  return move;
}

/**
 * How many of the grabbed `coins` to pocket. design §3.2
 * The team-minded keep the crew's joint win while nothing is missing (§8.2), and honesty above the line (§7.5, §8.1):
 * a heist sunk by theft is won by nobody.
 */
function choosePocket(view: PlayerView, p: Personality, random: Random, coins: number): number {
  if (coins === 0) return 0;
  if (random() < p.noise) return Math.floor(random() * (coins + 1));
  const team = random() < p.teamSpirit;
  if (team && crewWinOn(view)) return 0;
  if (random() >= p.pocketChance) return 0;
  const pocket = Math.min(coins, Math.max(1, Math.round(coins * p.greed * (0.5 + random()))));
  if (!team) return pocket;
  // After this grab, honesty (coins that reached the duffel ÷ coins taken) stays a margin above the line.
  const keep = jobOf(view).honestyLine * HONESTY_MARGIN * (view.honesty.taken + coins);
  return Math.min(pocket, Math.max(0, Math.floor(view.honesty.reached + coins - keep)));
}

// ---------------------------------------------------------------- alibis (§10)

/**
 * The room to claim in the open alibi window (design §10), or null outside it or if already posted.
 * The room it told while planning, if it told one (design §19.3). Else the truth, unless the bot
 * pocketed and decides to cover it: then the richest room whose coins are no more than what it
 * really handed in (so the claim adds up), that was open that
 * round (§3.2) and whose bell backs the story: a room that rang, or one with no coins, which never rings (§5.1).
 * A coin room that stayed silent would show the lie to everyone (§10.2 "doesn't add up").
 */
export function chooseAlibi(view: PlayerView, p: Personality, random: Random, heard: readonly Heard[] = []): RoomId | null {
  if (view.phase.kind !== "alibi") return null;
  const round = view.phase.round;
  if (saidOf(view).some((a) => a.player === view.me.id && a.round === round)) return null;
  const split = ofType(view.caseFile, "coinsGrabbed").find((e) => e.round === round);
  if (!split) return null;
  // design §19.3: it keeps to the story it told while planning (a room lie included).
  const told = heard.filter((h) => h.from === view.me.id && h.whisper.kind === "plan" && h.whisper.round === round).at(-1)?.whisper;
  if (told?.kind === "plan") return told.room;
  // A bot that never lies (Honest) doesn't post a random alibi either.
  if (p.lie > 0 && random() < p.noise) return random() < 0.3 ? null : pick(view.rooms, random);
  if (split.pocket === 0 || p.lie === 0) return split.room;
  const alone = ofType(view.caseFile, "roomSighting").find((e) => e.round === round)?.others.length === 0;
  if ((p.lieOnlyWhenAlone && !alone) || random() >= p.lie) return split.room;
  const job = jobInRound(view, round);
  // The bells as the round's rings left them, against where the round before's cooling left them (0 for a reopened room).
  const rung = ofType(view.ledger, "bellsRung").find((e) => e.round === round)?.bells ?? {};
  const before = ofType(view.ledger, "bellsCooled").find((e) => e.round === round - 1)?.bells ?? {};
  const closed = ofType(view.ledger, "eventFlipped").find((e) => e.round === round)?.room;
  const backed = (r: RoomId) => (roomDef(job, r).coins === 0 ? r !== closed : (rung[r] ?? 0) > (before[r] ?? 0));
  const covers = view.rooms
    .filter((r) => r !== split.room && roomDef(job, r).coins <= split.duffel && backed(r))
    .sort((a, b) => roomDef(job, b).coins - roomDef(job, a).coins);
  return covers[0] ?? split.room;
}
