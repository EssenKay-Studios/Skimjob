// A bot player: the same Agent interface a human client would use. It gets its
// own viewFor() output and returns ordinary player commands. design §19.3
//
// Bots are deterministic: all their randomness comes from their own seeded RNG
// (the engine's sfc32), never Math.random, so same seed + same views = same
// commands. Their seed is their own, not the game's (which is secret).
import type { JobDef, RoomId } from "@skimjob/content";
import {
  isOver,
  nextUint32,
  ringsOf,
  roomDef,
  seedRng,
  type AbilityUse,
  type Move,
  type PlayerCommand,
  type PlayerId,
  type PlayerView,
  type RngState,
  type VoteChoice,
} from "@skimjob/engine";
import type { Personality } from "./personalities";
import { jobOf, lastResolvedRound, myPower, ofType, placedRooms, roomsWhere, saidOf, saidRooms } from "./read";
import { mostSuspicious, suspicion } from "./suspicion";
import { claimCommands, meetingTime } from "./claims";
import { bailChoice, buyPerk } from "./perks";
import { bustDanger, jobInRound, jobThisRound, myBlackout, openRooms, quietGrab, raidRisk, raids, richestOpen } from "./alarm";
import { crewWinOn, lastRound, leaning, ratesSelfTop } from "./forecast";
import { NO_OPINION, opinionOf, type Heard, type Opinion } from "./whisper";

/**
 * Anything that plays a seat: a bot, or (later) a human client. It sees only
 * its own view and answers with the commands it wants to send now; it is
 * asked again whenever the view may have changed, and returns [] when it has
 * nothing to do. design §19.3
 */
export interface Agent {
  readonly player: PlayerId;
  act(view: PlayerView): PlayerCommand[];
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
  /** Whispers other bots sent it this game (design §19.3); none in the simulator. */
  readonly heard?: readonly Heard[];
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

export function createBot({ player, personality, seed, crewSeed, heard = [] }: BotOptions): Agent & { readonly personality: Personality } {
  const random = botRandom(seed);
  return {
    player,
    personality,
    act: (view) => {
      if (view.me.id !== player) throw new Error(`bot ${player} was given ${view.me.id}'s view`);
      return decide(view, personality, random, crewSeed, opinionOf(view, personality, heard));
    },
  };
}

const pick = <T>(items: readonly T[], random: Random): T => items[Math.floor(random() * items.length)] as T;

/** Team-minded bots keep honesty at least this many times the line (bot setting). design §7.5 */
const HONESTY_MARGIN = 1.1;

/** One raid from a bust, a bot that rates itself ahead closes this much of the gap between its caution and always lying low (bot setting). design §5.5 */
const AHEAD_LIES_LOW = 0.25;

function weighted<T>(items: readonly (readonly [T, number])[], random: Random): T | undefined {
  const total = items.reduce((sum, [, w]) => sum + w, 0);
  let roll = random() * total;
  for (const [item, w] of items) if ((roll -= w) < 0) return item;
  return items[items.length - 1]?.[0];
}

/** Everything the bot wants to do given this view. */
export function decide(view: PlayerView, p: Personality, random: Random, crewSeed: string, opinion: Opinion = NO_OPINION): PlayerCommand[] {
  const phase = view.phase;
  if (isOver(phase) || phase.kind === "setup") return [];
  const player = view.me.id;
  const out: PlayerCommand[] = [];
  // design §10, §19.3: an alibi in the round's alibi window, from the bot's own view.
  const room = chooseAlibi(view, p, random);
  if (room !== null && phase.kind === "alibi") out.push({ type: "postAlibi", player, round: phase.round, room });
  if (phase.kind === "meeting") {
    // design §9.5, §11.3: vote, then maybe claim a role (the Priest only after its vote).
    const vote = view.me.vote === null ? chooseVote(view, p, random, crewSeed, opinion) : null;
    if (vote !== null) out.push({ type: "castVote", player, vote });
    out.push(...claimCommands(view, p, random, true));
    return out;
  }
  if (phase.kind === "shakedownPending") {
    // design §9.6: a target holding Bail chooses; §11.3: a target can still claim.
    out.push(...bailChoice(view, p, random), ...claimCommands(view, p, random, true));
    return out;
  }
  out.push(...scheduleMeeting(view));
  // design §11.3: claims are made around meetings (a meeting is due, or an emergency is called).
  if (meetingTime(view)) out.push(...claimCommands(view, p, random, false));
  out.push(...crewPowers(view));
  // design §9.3: an emergency only in the result window, while the crew's pool lasts.
  if (phase.kind === "result" && wantsEmergency(view, p, random, opinion)) out.push({ type: "callEmergency", player });
  if (phase.kind === "planning" && view.me.move === null) {
    // design §12: a perk, if any, is bought with the round's move. Safe only because the engine holds its notices until planning closes.
    const move = chooseMove(view, p, random, opinion);
    out.push({ type: "submitMove", player, move }, ...buyPerk(view, p, random, move));
  }
  return out;
}

// ---------------------------------------------------------------- powers used now (§11.1)

/**
 * The Auditor's and the Detective's powers, while planning. The Auditor (once between meetings) audits the room
 * its top suspect was placed in last round. The Detective (every round) is never idle: it looks into its top
 * suspect's grab last round, or with no suspect into whoever said the poorest room (the story a grab most
 * easily contradicts: any coin at all on the Rooftop).
 */
function crewPowers(view: PlayerView): PlayerCommand[] {
  const power = myPower(view);
  if (view.phase.kind !== "planning" || (power?.kind !== "audit" && power?.kind !== "detect")) return [];
  if (power.kind === "audit" && view.me.roleState.usedThisStretch >= power.perStretch) return [];
  const top = mostSuspicious(suspicion(view));
  if (top === null) return [];
  const player = view.me.id;
  const round = lastResolvedRound(view);
  // The engine allows one use per resolved round (a regular meeting can free the Auditor's again before a new round resolves).
  if (round === 0 || ofType(view.caseFile, "abilityResolved").some((e) => e.ability.kind === power.kind && "round" in e.ability && e.ability.round === round)) return [];
  if (power.kind === "detect") {
    const job = jobInRound(view, round);
    const poorest = [...(saidRooms(view).get(round) ?? [])].filter(([id]) => id !== player).sort((a, b) => roomDef(job, a[1]).coins - roomDef(job, b[1]).coins)[0];
    return [{ type: "useAbility", player, ability: { kind: "detect", target: top.score > 0 || !poorest ? top.player : poorest[0] } }];
  }
  const claim = placedRooms(view).get(round)?.get(top.player);
  return top.score > 0 && claim ? [{ type: "useAbility", player, ability: { kind: "audit", room: claim } }] : [];
}

// ---------------------------------------------------------------- moves (§3.2)

/** Room, grab, split and role power for this round. design §3.2, §11 */
export function chooseMove(view: PlayerView, p: Personality, random: Random, opinion: Opinion = NO_OPINION): Move {
  const job = jobThisRound(view);
  const coinRooms = roomsWhere(view, job, (d) => d.coins > 0);
  const byCoins = (rooms: readonly RoomId[]) => rooms.map((r) => [r, roomDef(job, r).coins] as const);
  // design §5.3, §13: a taped-off or locked-down room is refused, so the bot only picks open rooms.
  const room = random() < p.noise ? pick(openRooms(view), random) : chooseRoom(view, p, random, opinion);
  const def = roomDef(job, room);
  const coins = grabIn(view, job, room);
  const pocket = choosePocket(view, p, random, coins, room === myBlackout(view));
  let move: Move = { room, duffel: coins - pocket, pocket };
  // design §3.1, §3.4: Security watches one room; an open coin room with its cameras on, more often the richer ones.
  if (def.info === "watchRoom") move = { ...move, watch: weighted(byCoins(openRooms(view).filter((r) => coinRooms.includes(r) && !view.dark.includes(r))), random) ?? room };

  const power = myPower(view);
  const charged = power !== undefined && "perStretch" in power && view.me.roleState.usedThisStretch < power.perStretch;
  let ability: AbilityUse | null = null;
  if (power?.kind === "lookout") {
    // design §11.1: one extra room's visitors; a coin room other than mine.
    const target = weighted(byCoins(coinRooms.filter((r) => r !== room)), random);
    if (target !== undefined) ability = { kind: "lookout", rooms: [target] };
  } else if (power?.kind === "hide" && charged) {
    // design §11.1: the Hacker hides its own room's bell when it skims there and its coins ring.
    if (pocket > 0 && ringsOf(def, coins) > 0) ability = { kind: "hide", room };
  } else if (power?.kind === "blackout" && charged) {
    // design §11.1: the Electrician cuts the power in the richest open room next round, when it skims; then it goes there (`chooseRoom`).
    const richest = richestOpen(view, job);
    if (pocket > 0 && richest !== undefined) ability = { kind: "blackout", room: richest };
  } else if (power?.kind === "absolve" && charged) {
    // design §11.1: the Priest absolves its top suspect, never the same player twice in a row. With no suspect it
    // still absolves once coins have gone missing (§7.4): one of the least trusted, drawn with its own dice.
    const last = ofType(view.caseFile, "abilityResolved")
      .map((e) => e.ability)
      .filter((a) => a.kind === "absolve")
      .at(-1);
    const scores = [...suspicion(view)].filter(([id]) => last?.kind !== "absolve" || id !== last.target);
    const top = mostSuspicious(new Map(scores));
    if (top !== null && top.score > 0) ability = { kind: "absolve", target: top.player };
    else if (top !== null && view.honesty.reached < view.honesty.taken) ability = { kind: "absolve", target: pick(scores.filter(([, n]) => n === top.score), random)[0] };
  } else if (power?.kind === "ring" && charged && ringServesWin(view, job, room)) {
    // design §5.2, §11.1: the Mole tips the police off on the loudest open bell elsewhere, if any is lit.
    const loudest = openRooms(view)
      .filter((r) => r !== room && !roomDef(job, r).lieLow && (view.bells[r] ?? 0) > 0)
      .sort((a, b) => (view.bells[b] ?? 0) - (view.bells[a] ?? 0))[0];
    if (loudest !== undefined) ability = { kind: "ring", room: loudest };
  } else if (power?.kind === "reopen" && view.me.roleState.usedThisGame < power.perGame) {
    // design §5.3, §11.1: the Fixer reopens the richest taped-off room.
    const richest = Object.keys(view.taped).sort((a, b) => roomDef(job, b).coins - roomDef(job, a).coins)[0];
    if (richest !== undefined) ability = { kind: "reopen", room: richest };
  }
  return ability ? { ...move, ability } : move;
}

/**
 * Whether the Mole's ring serves its own win (design §8.4, §19.3): it wins a heist sunk by theft, so it
 * rings (a raid seizes the crew's coins) only while it leans toward theft. One raid from the
 * bust line, any ring could bust the crew, and off the Rooftop a bust loses (§5.5), so then it keeps quiet.
 */
function ringServesWin(view: PlayerView, job: JobDef, room: RoomId): boolean {
  if (view.wanted >= job.alarm.bustStars - 1 && !roomDef(job, room).lieLow) return false;
  return leaning(view) === "theft";
}

/**
 * The coins the bot grabs in `room`: its limit, less whatever its own rings would raid the room with
 * (design §5.2, §5.3; the limit if even one coin would), and never more than the bank holds (§3.2).
 */
const grabIn = (view: PlayerView, job: JobDef, room: RoomId): number => Math.min(quietGrab(view, job, room, roomDef(job, room).coins), view.bank);

function chooseRoom(view: PlayerView, p: Personality, random: Random, opinion: Opinion): RoomId {
  const base = jobOf(view);
  // design §13: this round's card can add coins to a room (Shift change).
  const job = jobThisRound(view, base);
  const open = openRooms(view);
  // design §5.3: never a room its own rings would raid even with one coin; a smaller grab covers the rest (`grabIn`).
  const coinRooms = open.filter((r) => roomDef(job, r).coins > 0 && !raids(view, job, r, 1));
  const fallback = open.includes(job.defaultRoom) ? job.defaultRoom : (open.find((r) => roomDef(job, r).lieLow) ?? (open[0] as RoomId));
  // design §11.1, §12: it darkened a room for this round to skim unseen, so as often as it skims it goes there.
  const dark = myBlackout(view);
  if (dark !== undefined && coinRooms.includes(dark) && random() < p.pocketChance) return dark;
  // design §19.3: the Mole or Fixer leaning toward theft skims where it can grab the most.
  if (leaning(view) === "theft") return [...coinRooms].sort((a, b) => grabIn(view, job, b) - grabIn(view, job, a))[0] ?? fallback;
  // design §5.5: near the bust line the Rooftop is the only way out, so the cautious go up and wait. One raid from
  // a bust, a bot that rates itself ahead goes up more readily: an escapee keeps its stash, and the biggest wins (§8.3).
  const roof = open.find((r) => roomDef(job, r).lieLow);
  const danger = bustDanger(view, base);
  const wary = danger >= 1 && ratesSelfTop(view) ? p.caution + (1 - p.caution) * AHEAD_LIES_LOW : p.caution;
  if (roof && random() < wary * danger ** 2) return roof;
  const watcher = open.find((r) => roomDef(job, r).info === "watchRoom");
  if (watcher && !view.dark.includes(watcher) && random() < p.watch) return watcher;
  // Richer rooms are likelier, more so for the greedy; a bell close to a raid (design §5.3) puts the cautious off;
  // a room another bot whispered to try is likelier by how far it believes them (design §19.3).
  const options = coinRooms.map((r) => {
    const coins = grabIn(view, job, r);
    const risk = Math.min(1, raidRisk(view, job, r, coins));
    const pull = opinion.room?.room === r ? opinion.room.pull : 1;
    return [r, pull * coins ** (0.5 + p.greed) * Math.max(0.05, 1 - p.caution * risk ** 2)] as const;
  });
  return weighted(options, random) ?? fallback;
}

/**
 * How many of the grabbed `coins` to pocket. design §3.2
 * - The team-minded keep the crew's joint win while nothing is missing (§8.2), and honesty above the line (§7.5, §8.1):
 *   a heist sunk by theft is won by nobody.
 * - In the last round no meeting follows (§6.2), so a skim risks no shakedown: the greedier the bot, the likelier it skims.
 * - `unseen`: it is in the room it darkened to skim in (§11.1, §12), so it does.
 */
function choosePocket(view: PlayerView, p: Personality, random: Random, coins: number, unseen: boolean): number {
  if (coins === 0) return 0;
  if (random() < p.noise) return Math.floor(random() * (coins + 1));
  // design §19.3: the Mole or Fixer leaning toward theft skims all it can.
  if (leaning(view) !== null) return coins;
  const team = random() < p.teamSpirit;
  if (team && crewWinOn(view)) return 0;
  if (!unseen && random() >= (lastRound(view) ? p.pocketChance + (1 - p.pocketChance) * p.greed : p.pocketChance)) return 0;
  const pocket = Math.min(coins, Math.max(1, Math.round(coins * p.greed * (0.5 + random()))));
  if (!team) return pocket;
  // After this grab, honesty (coins that reached the duffel ÷ coins taken) stays a margin above the line.
  const keep = jobOf(view).honestyLine * HONESTY_MARGIN * (view.honesty.taken + coins);
  return Math.min(pocket, Math.max(0, Math.floor(view.honesty.reached + coins - keep)));
}

// ---------------------------------------------------------------- alibis (§10)

/**
 * The room to claim in the open alibi window (design §10), or null outside it or if already posted.
 * The truth, unless the bot pocketed and decides to cover it: then the richest
 * room whose coins are no more than what it really handed in (so the claim adds up), that was open that
 * round (§3.2) and whose bell backs the story: a room that rang, or one with no coins, which never rings (§5.1).
 * A coin room that stayed silent would show the lie to everyone (§15.4 "Too quiet").
 */
export function chooseAlibi(view: PlayerView, p: Personality, random: Random): RoomId | null {
  if (view.phase.kind !== "alibi") return null;
  const round = view.phase.round;
  if (saidOf(view, "alibi").some((a) => a.player === view.me.id && a.round === round)) return null;
  const split = ofType(view.caseFile, "coinsGrabbed").find((e) => e.round === round);
  if (!split) return null;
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

// ---------------------------------------------------------------- meetings (§9)

/**
 * Let people pick the meeting time (design §9.4): back an open proposal, a
 * person's first (then the best backed), at once. Bots never propose a slot
 * (#35 review), and their backing doesn't count
 * toward the lock while the crew has people; if
 * nobody locks one, the server picks it.
 */
function scheduleMeeting(view: PlayerView): PlayerCommand[] {
  const player = view.me.id;
  if (view.scheduledMeeting) return [];
  const bots = new Set(view.players.filter((o) => o.isBot).map((o) => o.id));
  const open = view.proposals
    .filter((p) => !p.acceptedBy.includes(player))
    .sort((a, b) => Number(bots.has(a.by) || a.by === player) - Number(bots.has(b.by) || b.by === player) || b.acceptedBy.length - a.acceptedBy.length)[0];
  return open ? [{ type: "acceptMeeting", player, proposalId: open.id }] : [];
}

/** Suspicion with what it heard in whispers added. design §19.3 */
const opinionScores = (view: PlayerView, opinion: Opinion): Map<PlayerId, number> => {
  const scores = suspicion(view);
  for (const [id, n] of opinion.suspicion) if (scores.has(id)) scores.set(id, scores.get(id)! + n);
  return scores;
};

function wantsEmergency(view: PlayerView, p: Personality, random: Random, opinion: Opinion): boolean {
  if (view.emergencies === 0 || view.pendingEmergency) return false;
  if (random() < p.noise * 0.05) return true;
  if (p.emergencyAt === null) return false;
  const top = mostSuspicious(opinionScores(view, opinion));
  return top !== null && top.score >= p.emergencyAt;
}

/**
 * The crew's shared hunch about each player at a meeting, in [−1, 1]: the same
 * for every bot, so between near-equal suspects the crew turns on the same one,
 * as a crew talking itself into a theory does. Scaled by each bot's `hunch`
 * (personalities.ts), well below one case-board point: it breaks near-ties, the evidence decides.
 *
 * Seeded by the meeting, the player and the harness's hidden `crewSeed`
 * (BotOptions), so every bot in the crew shares it but it changes from game
 * to game: seat and meeting ids are the same in every game, and alone they
 * gave each seat a fixed bias (PR #37 review). Nothing in it comes from
 * public view data beyond the meeting id, so nobody can compute it.
 */
export function crewHunch(view: PlayerView, player: PlayerId, crewSeed: string): number {
  const meeting = view.phase.kind === "meeting" || view.phase.kind === "shakedownPending" ? view.phase.meetingId : `stretch-${view.stretch}`;
  return botRandom(`hunch/${meeting}/${player}/crew:${crewSeed}`)() * 2 - 1;
}

/** Suspicion as the bot reads it at a vote: the evidence, the crew's hunch (`hunch`), and its own misreading (`misread`). */
export function misjudged(view: PlayerView, scores: ReadonlyMap<PlayerId, number>, p: Personality, random: Random, crewSeed: string): Map<PlayerId, number> {
  const out = new Map<PlayerId, number>();
  for (const [id, score] of scores) out.set(id, score + p.hunch * crewHunch(view, id, crewSeed) + p.misread * (random() * 2 - 1));
  return out;
}

/**
 * Shake down the most suspicious player once they pass the bot's threshold; otherwise skip. Never a
 * protected player (design §9.7). Suspicion only, no ally logic. design §9.5, §19.3
 */
export function chooseVote(view: PlayerView, p: Personality, random: Random, crewSeed: string, opinion: Opinion = NO_OPINION): VoteChoice {
  if (random() < p.noise) {
    const target = pick([null, ...view.players.map((o) => o.id).filter((id) => !view.protected.includes(id))], random);
    return target === null ? { kind: "skip" } : { kind: "shakedown", target };
  }
  const scores = misjudged(view, opinionScores(view, opinion), p, random, crewSeed);
  for (const id of view.protected) scores.delete(id);
  const top = mostSuspicious(scores);
  return top !== null && top.score >= p.voteAt ? { kind: "shakedown", target: top.player } : { kind: "skip" };
}
