// Planning together (design §15.2, §19.3): every round the bots settle their
// rooms one after another, in an order drawn from the crew's hidden seed, each
// picking its room knowing the rooms told before it, then split each room's
// budget evenly among the bots there, and fit around what people say they
// will do. Every visitor's rings count against a room's bell: it takes
// `ringsLeft` more before a raid, from everyone there together (design §5.2, §5.3).
//
// A bot reads only its own view and what was told to it: other bots' plan
// whispers and people's plan notes (`Heard`). No LLM decides anything here.
import type { JobDef, RoomId } from "@skimjob/content";
import { ringsOf, roomDef, type PlayerId, type PlayerView } from "@skimjob/engine";
import { bustDanger, jobThisRound, myBlackout, myRings, openRooms, quietGrab, raidRisk, ringsLeft } from "./alarm";
import { botRandom, weighted, type Random } from "./bot";
import { leaning, ratesSelfTop } from "./forecast";
import type { Personality } from "./personalities";
import { jobOf, lastResolvedRound, ofType, placedRooms } from "./read";
import { suspicion } from "./suspicion";
import { lieChance, type Heard } from "./whisper";

/** A room and a grab: what a bot locks in, or what it tells the others. */
export interface Plan {
  readonly room: RoomId;
  readonly coins: number;
}

/** A person's split offer: `coins` each in `room` (design §19.3). */
export interface Offer {
  readonly from: PlayerId;
  readonly room: RoomId;
  readonly coins: number;
}

/** Someone the bot expects in a room this round: what they told (coins null: no number), or a guess from their past rounds. */
interface Visitor {
  readonly id: PlayerId;
  readonly room: RoomId;
  readonly coins: number | null;
  /** How far the bot goes by a person's word: its trust in them, or how sure the guess is. */
  readonly weight: number;
  /** They told it (a plan or an offer), rather than being guessed. */
  readonly told: boolean;
  /** A bot: it takes its even share, whatever number it told. */
  readonly bot: boolean;
}

/** One raid from a bust, a bot that rates itself ahead closes this much of the gap between its caution and always lying low (bot setting). design §5.5 */
const AHEAD_LIES_LOW = 0.1;
/** How sure a bot is that a silent person goes back to last round's room: after it went well there, and after it was raided (bot settings). design §19.3 */
const GUESS_STAYS = { well: 1, raided: 0.5 } as const;
/** When a bot lies in its plan, its chance of lying about its room rather than its coins, where nobody could witness it (bot setting). design §19.3 */
const ROOM_LIE = 0.06;

/**
 * The order the bots plan in this round (design §19.3): reshuffled every round from the crew's hidden
 * seed, which every bot shares and no player can compute, so no bot always goes last.
 */
export function planOrder(crewSeed: string, round: number, players: readonly PlayerId[]): PlayerId[] {
  const key = new Map(players.map((p) => [p, botRandom(`plan-order/${round}/${p}/crew:${crewSeed}`)()]));
  return [...players].sort((a, b) => key.get(a)! - key.get(b)!);
}

/**
 * The bots' plan round (design §19.3): each bot in `order` plans hearing the plans told so far (`planOf`
 * gets them), then all plan again with everyone's, until nobody's plan changes: its room comes from the
 * bots before it, its grab from the even split among every bot in its room. Every bot reads only its own
 * view and these plans, which it is told. Returns what each told.
 */
export function settlePlans(order: readonly PlayerId[], planOf: (player: PlayerId, told: ReadonlyMap<PlayerId, Plan>) => Plan | null): Map<PlayerId, Plan> {
  const told = new Map<PlayerId, Plan>();
  for (let pass = 0; pass <= order.length; pass++) {
    let changed = false;
    for (const player of order) {
      const plan = planOf(player, told);
      const was = told.get(player);
      if (!plan || (was?.room === plan.room && was.coins === plan.coins)) continue;
      told.set(player, plan);
      changed = true;
    }
    if (!changed) break;
  }
  return told;
}

/** The plans in `told`, as the whispers a bot heard for the round being planned. */
export const toldHeard = (round: number, told: ReadonlyMap<PlayerId, Plan>): Heard[] => [...told].map(([from, plan]) => ({ from, whisper: { kind: "plan", round, ...plan } }));

/** The round's plan order as a bot works it out from its view: every bot seat, itself included unless it stands in for a person (design §19.3). */
export const botOrder = (view: PlayerView, crewSeed: string, standIn = false): PlayerId[] =>
  planOrder(crewSeed, view.round, [...(standIn ? [] : [view.me.id]), ...view.players.filter((o) => o.isBot).map((o) => o.id)]);

/** The bot's own random numbers for planning `round`: the same at the plan step and at lock-in, so nothing new heard means the same plan. */
export const planRandom = (crewSeed: string, player: PlayerId, round: number): Random => botRandom(`plan/${round}/${player}/crew:${crewSeed}`);

/** The plan the bot told for the round being planned (its whisper, or its answer to a split offer), if any. */
export const toldPlan = (view: PlayerView, heard: readonly Heard[]): Plan | null => {
  const mine = heard.filter((h) => h.from === view.me.id && h.whisper.kind === "plan" && h.whisper.round === view.round).at(-1)?.whisper;
  return mine?.kind === "plan" ? { room: mine.room, coins: mine.coins ?? 0 } : null;
};

/** The latest split offer a person made for this round, if any. */
function offerOf(view: PlayerView, heard: readonly Heard[]): Offer | null {
  const h = heard.filter((x) => x.from !== view.me.id && x.whisper.kind === "split" && x.whisper.round === view.round).at(-1);
  return h?.whisper.kind === "split" ? { from: h.from, room: h.whisper.room, coins: h.whisper.coins } : null;
}

/**
 * Everyone else the bot expects somewhere this round (design §19.3): each one's latest told plan (a
 * bot's whisper, a person's plan or split offer; a person's weighed by its trust in them); and for a
 * person who has said nothing, a guess from where its own view last placed them: the same room again
 * after it went well, an even chance after it was raided.
 */
function visitors(view: PlayerView, heard: readonly Heard[]): Visitor[] {
  const me = view.me.id;
  const isBot = new Set(view.players.filter((o) => o.isBot).map((o) => o.id));
  const told = new Map<PlayerId, Visitor>();
  for (const { from, whisper: w } of heard) {
    if (from === me || w.round !== view.round || (w.kind !== "plan" && w.kind !== "split")) continue;
    const bot = isBot.has(from);
    told.set(from, { id: from, room: w.room, coins: w.coins, weight: bot ? 1 : 1 / (1 + Math.max(0, suspicion(view).get(from) ?? 0)), told: true, bot });
  }
  const last = lastResolvedRound(view);
  const mine = ofType(view.caseFile, "roomSighting").find((e) => e.round === last);
  const raided = new Set(ofType(view.ledger, "roomRaided").filter((e) => e.round === last).map((e) => e.room));
  const guesses: Visitor[] = [];
  const placed = placedRooms(view).get(last);
  for (const o of view.players) {
    if (o.id === me || o.isBot || told.has(o.id) || last === 0) continue;
    const room = mine?.others.includes(o.id) ? mine.room : placed?.get(o.id);
    if (room !== undefined) guesses.push({ id: o.id, room, coins: null, weight: raided.has(room) ? GUESS_STAYS.raided : GUESS_STAYS.well, told: false, bot: false });
  }
  return [...told.values(), ...guesses];
}

/**
 * The coins the bot grabs in `room`, with everyone there staying within its bell (design §19.3). The
 * split is the same from every bot's side, from what they all hold alike (the bell, the people's
 * stated plans, the bots' plans and the round's `order`): a person's stated number comes off as
 * stated; a person who named the room with no number counts as one more even share; the bots there
 * split the rest as evenly as it goes, any remainder to the bots earlier in the order, so the latest
 * get nothing when there isn't 1 each. A seat the bots don't count as a bot (a stand-in: not in
 * `order`) takes only what that leaves. `wary`, for its room choice alone: a person it distrusts is
 * taken to grab more (toward the room's limit), and the people it guesses there count too. It takes its
 * rings' worth up to its limit and the bank; its rings are the engine's (`myRings`: the Locksmith's
 * one fewer, none in Soft shoes), so such a bot grabs more for the same share. 0 if not even one coin fits.
 */
export function shareIn(view: PlayerView, job: JobDef, room: RoomId, others: readonly Visitor[], order: readonly PlayerId[], wary = false): number {
  const def = roomDef(job, room);
  if (def.coins === 0) return 0;
  const here = others.filter((v) => v.room === room && (wary || v.told));
  let rest = ringsLeft(view, job, room);
  for (const v of here) if (!v.bot && v.coins !== null) rest -= ringsOf(def, wary ? Math.ceil(v.coins + (1 - v.weight) * (def.coins - v.coins)) : v.coins);
  const people = here.filter((v) => !v.bot && v.coins === null).reduce((n, v) => n + (wary ? v.weight : 1), 0);
  const rank = (id: PlayerId) => (order.includes(id) ? order.indexOf(id) : order.length);
  const counted = order.includes(view.me.id);
  const bots = [...(counted ? [view.me.id] : []), ...here.filter((v) => v.bot).map((v) => v.id)].sort((a, b) => rank(a) - rank(b));
  const slots = bots.length + people;
  const forBots = slots === 0 ? 0 : Math.floor((Math.max(0, rest) * bots.length) / slots + 1e-9);
  const rings = counted
    ? Math.floor(forBots / bots.length) + (bots.indexOf(view.me.id) < forBots % bots.length ? 1 : 0)
    : Math.floor(Math.max(0, rest) - forBots - (slots === 0 ? 0 : (Math.max(0, rest) * people) / slots) + 1e-9);
  for (let c = Math.min(def.coins, view.bank); c >= 1; c--) if (myRings(view, job, room, c) <= rings) return c;
  return 0;
}

/**
 * Whether a split offer fits `room`'s bell (design §19.3): its sender, the bot and everyone else told
 * there each grab `coins` and ring no more than the bell takes. Also: the most each could grab.
 */
export function offerFits(view: PlayerView, offer: Offer, heard: readonly Heard[]): { fits: boolean; each: number } {
  const job = jobThisRound(view);
  const def = roomDef(job, offer.room);
  const ids = new Set([offer.from, view.me.id, ...visitors(view, heard).filter((v) => v.room === offer.room && v.told).map((v) => v.id)]);
  const left = ringsLeft(view, job, offer.room);
  let each = 0;
  for (let c = 1; c <= def.coins && ids.size * ringsOf(def, c) <= left; c++) each = c;
  return { fits: offer.coins <= each, each };
}

/** The bot's room this round: where its share is biggest is likeliest, as its room choice always weighed. design §5.3, §5.5, §11.1, §19.3 */
function chooseRoom(view: PlayerView, p: Personality, random: Random, share: (room: RoomId) => number): RoomId {
  const base = jobOf(view);
  // design §13: this round's card can add coins to a room (Shift change).
  const job = jobThisRound(view, base);
  const open = openRooms(view);
  // design §5.3, §19.3: never a room the others' told rings and its own would raid; another room or the Rooftop instead.
  const coinRooms = open.filter((r) => share(r) > 0);
  const roof = open.find((r) => roomDef(job, r).lieLow);
  const fallback = roof ?? (open[0] as RoomId);
  // design §11.1, §12: it darkened a room for this round to skim unseen, so as often as it skims it goes there.
  const dark = myBlackout(view);
  if (dark !== undefined && coinRooms.includes(dark) && random() < p.pocketChance) return dark;
  // design §19.3: the Mole or Fixer leaning toward theft skims where it can grab the most.
  if (leaning(view) === "theft") return [...coinRooms].sort((a, b) => share(b) - share(a))[0] ?? fallback;
  // design §5.5: near the bust line the Rooftop is the only way out, so the cautious go up and wait. One raid from
  // a bust, a bot that rates itself ahead goes up more readily: an escapee keeps its stash, and the biggest wins (§8.3).
  const danger = bustDanger(view, base);
  const wary = danger >= 1 && ratesSelfTop(view) ? p.caution + (1 - p.caution) * AHEAD_LIES_LOW : p.caution;
  if (roof && random() < wary * danger ** 2) return roof;
  const watcher = open.find((r) => roomDef(job, r).info === "watchRoom");
  if (watcher && !view.dark.includes(watcher) && random() < p.watch) return watcher;
  // A room with more spare budget is likelier, more so for the greedy; a bell close to a raid (design §5.3) puts the cautious off.
  const options = coinRooms.map((r) => {
    const coins = share(r);
    const risk = Math.min(1, raidRisk(view, job, r, coins));
    return [r, coins ** (0.5 + p.greed) * Math.max(0.05, 1 - p.caution * risk ** 2)] as const;
  });
  return weighted(options, random) ?? fallback;
}

/**
 * The bot's plan for the round being planned (design §19.3): `move` is what it will lock in, `told`
 * what it tells the others. It picks its room around the people and the bots before it in `order`, and
 * grabs its even share there with every bot told in the room (`shareIn`); with nothing left for it, it
 * goes elsewhere. It keeps to a split offer that fits its room (a deal it took keeps it there). Its
 * personality decides when it lies: about its coins (it names its true room but grabs more than it
 * says), and only rarely, when nobody else is heading to either room, about its room, claiming one with
 * no coins. An Honest bot always tells its move. Null outside planning.
 */
export function planFor(view: PlayerView, p: Personality, random: Random, heard: readonly Heard[], order: readonly PlayerId[]): { move: Plan; told: Plan } | null {
  if (view.phase.kind !== "planning") return null;
  const job = jobThisRound(view);
  const others = visitors(view, heard);
  const rank = (id: PlayerId) => (order.includes(id) ? order.indexOf(id) : order.length);
  const before = others.filter((v) => !v.bot || rank(v.id) < rank(view.me.id));
  const share = (r: RoomId) => shareIn(view, job, r, others, order);
  // design §3.2, §5.3: never more than the bank holds, and never a grab whose own rings raid the room when a smaller one doesn't.
  const alone = (r: RoomId) => Math.min(quietGrab(view, job, r, roomDef(job, r).coins), view.bank);
  const offer = offerOf(view, heard);
  // A deal it took (it told the offer's room and number) keeps its room; a random slip (`noise`) can pick any open room, and it still says where it went.
  const mine = toldPlan(view, heard);
  const kept = offer && mine?.room === offer.room && mine.coins === offer.coins ? offer.room : null;
  // Its rolls first, so what it hears from bots after it (which can change how many it needs for its room) never shifts them.
  const slip = random() < p.noise;
  const lies = random() < lieChance(p);
  const roomLie = random() < ROOM_LIE;
  const claimRoll = random();
  let room = slip ? openRooms(view)[Math.floor(random() * openRooms(view).length)]! : (kept ?? chooseRoom(view, p, random, (r) => shareIn(view, job, r, before, order, true)));
  // The latest bots in a room with not 1 each left go elsewhere (the Rooftop if nothing else fits); a slip just lies low.
  const roof = openRooms(view).find((r) => roomDef(job, r).lieLow);
  if (roomDef(job, room).coins > 0 && share(room) === 0) room = slip && roof ? roof : chooseRoom(view, p, random, (r) => (r === room ? 0 : share(r)));
  const max = roomDef(job, room).coins === 0 ? 0 : alone(room);
  let coins = roomDef(job, room).coins === 0 ? 0 : share(room) || max;
  if (offer && offer.room === room && offer.coins <= max && offerFits(view, offer, heard).fits) coins = offer.coins;
  const move = { room, coins };
  // Anyone heading anywhere could witness: every plan told to it (the bots' after it too) and the people it guesses.
  const seen = new Set(others.map((v) => v.room));
  if (coins === 0 || !lies || (p.lieOnlyWhenAlone && seen.has(room))) return { move, told: move };
  // design §19.3: a lie is about coins: it says its share and grabs more. Rarely, and only when nobody
  // else is heading to either room, it lies about its room instead, claiming one with no coins, whose
  // bell never rings, so its alibi there can't be caught too quiet (§15.4). Once a witness shows up it
  // tells the truth, and having told it, it doesn't start the lie again (so the plan round settles).
  const free = openRooms(view).filter((r) => roomDef(job, r).coins === 0 && !seen.has(r));
  const truthTold = mine !== null && mine.room === room;
  if (!seen.has(room) && free.length > 0 && roomLie && !truthTold) return { move, told: { room: free[Math.floor(claimRoll * free.length)]!, coins: 0 } };
  return { move: { room, coins: max }, told: move };
}
