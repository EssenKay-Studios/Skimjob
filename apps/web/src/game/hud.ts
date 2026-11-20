// Pure helpers behind the game screen: what the HUD, seats, move panel and alibi
// pop-up show, read only from the player's own view (and the public timers).
// docs/m2-plan.md M2-6; design §5, §5.4, §6, §11.5, §13
import { MEETING_TITLE } from "@skimjob/engine";
import type { Control } from "./host";
import type { JobDef, RoomId, RulesetDef } from "@skimjob/content";
import {
  eventsFor,
  jobFor,
  rulesetOf,
  rolesFor,
  type GameCreated,
  type Outcome,
  type PlayerId,
  type PlayerView,
} from "@skimjob/engine";

/** A deadline as the live channel sends it (apps/server scheduler.ts `Timer`). */
export interface Timer {
  readonly key: string;
  /** Epoch ms on the server's clock. */
  readonly dueAt: number;
  /** The window's full length in ms: the countdown bar's 100%. */
  readonly lengthMs: number;
  /** Set while the host has paused the game. */
  readonly pausedAt: number | null;
}

/** The public setup event (first in every ledger). */
export const setupOf = (view: PlayerView): GameCreated | null => {
  for (const { event } of view.ledger) if (event.type === "gameCreated") return event;
  return null;
};

/** The game's ruleset: the content it plays (§19.2 seam 3). */
export const rulesetOfView = (view: PlayerView): RulesetDef => {
  const setup = setupOf(view);
  return rulesetOf(setup ? { ruleset: setup.ruleset } : {});
};

/** The job's numbers, with the game's ruleset and any content overrides it was set up with. design §17.4, §19.2 seam 3 */
export const jobOf = (view: PlayerView): JobDef => {
  const setup = setupOf(view);
  return jobFor({ job: setup?.job ?? "bank", contentOverrides: setup?.contentOverrides ?? null, ...(setup && { ruleset: setup.ruleset }) });
};

export const crewSize = (view: PlayerView) => view.players.length + 1;

/**
 * Your pocket in the top bar: the coins you skimmed and still hold, your stash above the share (owner, 19 Nov).
 * A perk comes out of the pocket first, then the share: below the share it is 0, never negative. design §7, §12
 */
export const pocketOf = (view: PlayerView): number => Math.max(0, view.me.stash - view.share);

/** Coins the bank started with: its pile per player times the crew. design §6.1 */
export const bankTotal = (view: PlayerView): number => jobOf(view).bank.coinsPerPlayer * crewSize(view);

/** A seat in the crew, in seat order (you included). */
export interface SeatInfo {
  readonly id: PlayerId;
  /** 0-based seat number: it fixes the crew colour and look for the whole game. */
  readonly seat: number;
  readonly name: string;
  readonly isBot: boolean;
  readonly you: boolean;
  /**
   * What they have done in the window now, for the crew card: locked in a move,
   * posted an alibi or voted; null if not yet (or nothing to do). Public for
   * everyone (owner, 2 Nov and 18 Nov); what they picked never is. design §5.1, §9.5, §10.1
   */
  readonly done: "locked in" | "alibi in" | "voted" | null;
}

/** A human seat's presence as the live channel sends it (apps/server live.ts `SeatPresence`). */
export interface SeatPresence {
  readonly online: boolean;
  /** Epoch ms on the server's clock; null: never had the game open. */
  readonly lastSeen: number | null;
}
export type Presence = Readonly<Record<PlayerId, SeatPresence>>;

/** What a seat's presence line says (owner decision, 2 Nov). Bots are bots, never "online". */
export interface PresenceInfo {
  readonly kind: "bot" | "online" | "seen" | "never" | "unknown";
  readonly text: string;
}

/** "just now", "5 min ago", "3 h ago", "2 days ago". */
export function agoText(ms: number): string {
  const min = Math.floor(Math.max(0, ms) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}

/** `seat`'s presence at server time `now`; `presence` null until the server has sent it. */
export function presenceInfo(seat: Pick<SeatInfo, "id" | "isBot" | "you">, presence: Presence | null, now: number): PresenceInfo {
  if (seat.isBot) return { kind: "bot", text: "bot" };
  if (seat.you) return { kind: "online", text: "online" };
  const p = presence && Object.hasOwn(presence, seat.id) ? presence[seat.id] : undefined;
  if (!p) return { kind: "unknown", text: "" };
  if (p.online) return { kind: "online", text: "online" };
  if (p.lastSeen === null) return { kind: "never", text: "not here yet" };
  return { kind: "seen", text: `seen ${agoText(now - p.lastSeen)}` };
}

/** The seat of an engine player id: `p1` is seat 0 (the server's playerIdFor). */
export const seatOf = (id: PlayerId): number => Number(id.slice(1)) - 1;

export function seatsOf(view: PlayerView): SeatInfo[] {
  const order = setupOf(view)?.players ?? [...view.players, { id: view.me.id, name: "You", isBot: false }];
  const marks = new Map<PlayerId, SeatInfo["done"]>([
    ...view.lockedIn.map((id) => [id, "locked in"] as const),
    ...view.alibisIn.map((id) => [id, "alibi in"] as const),
    ...view.voted.map((id) => [id, "voted"] as const),
  ]);
  return order.map((p) => ({
    id: p.id,
    seat: seatOf(p.id),
    name: p.name,
    isBot: p.isBot,
    you: p.id === view.me.id,
    done: marks.get(p.id) ?? null,
  }));
}

/** Display names by player id. */
export const namesOf = (view: PlayerView): ((p: PlayerId) => string) => {
  const map = new Map(seatsOf(view).map((s) => [s.id, s.name]));
  return (p) => map.get(p) ?? p;
};

export interface PhaseInfo {
  /** e.g. "Planning" (the HUD's kicker already says the round). */
  readonly title: string;
  /** The deadline the countdown shows, and what it means ("locks in"). */
  readonly timerKey: string | null;
  readonly timerLabel: string;
}

export function phaseInfo(view: PlayerView): PhaseInfo {
  const p = view.phase;
  switch (p.kind) {
    case "setup":
      return { title: "Setting up the job", timerKey: null, timerLabel: "" };
    case "planning":
      return { title: "Planning: pick a room", timerKey: `round:${p.round}`, timerLabel: "locks in" };
    case "awaitingMeeting":
      return {
        title: `${MEETING_TITLE[p.meeting]} next`,
        timerKey: view.scheduledMeeting ? `openMeeting:${view.scheduledMeeting.meetingId}` : null,
        timerLabel: "opens in",
      };
    case "alibi":
      // design §10: the alibi window after a round resolves.
      return { title: "Alibis", timerKey: `alibi:${p.round}`, timerLabel: "closes in" };
    case "result":
      // design §9.3: the result window, when an emergency can be called.
      return { title: `Round ${p.round} result`, timerKey: view.pendingEmergency ? null : `result:${p.round}`, timerLabel: "next round in" };
    case "meeting":
      return { title: "Crew meeting", timerKey: `closeMeeting:${p.meetingId}`, timerLabel: "votes close in" };
    case "shakedownPending":
      return { title: "Shakedown pending", timerKey: `resolveShakedown:${p.meetingId}`, timerLabel: "lands in" };
    case "aborted":
      return { title: "Game ended", timerKey: null, timerLabel: "" };
    case "ended":
      return { title: p.outcome.result === "success" ? "Job done" : "Busted", timerKey: null, timerLabel: "" };
    default: {
      const never: never = p;
      return never;
    }
  }
}

/**
 * The deadline `key` names. A round, alibi window or vote window (`round:<n>`,
 * `alibi:<n>`, `closeMeeting:<id>`) ends at the earlier of its own deadline and
 * its early end (`roundEarly:<n>` …), set once the whole crew has acted
 * (owner, 2 Nov and 18 Nov; design §17.3).
 */
export function timerFor(timers: readonly Timer[], key: string | null): Timer | null {
  if (!key) return null;
  const own = timers.find((t) => t.key === key) ?? null;
  const at = key.indexOf(":");
  const early = timers.find((t) => t.key === `${key.slice(0, at)}Early${key.slice(at)}`) ?? null;
  if (!own || !early) return own ?? early;
  return early.dueAt <= own.dueAt ? early : own;
}

/** Time left on `timer` at server time `now`; a paused timer keeps what it had when it stopped. */
export const remainingMs = (timer: Timer, now: number): number => Math.max(0, timer.dueAt - (timer.pausedAt ?? now));

/**
 * The countdown bar's fill: time left on the shown timer over that timer's own length (design §15.6).
 * An early end (everyone has acted) refills the bar and drains it over its 10 s (owner, 19 Nov).
 */
export function barShare(timers: readonly Timer[], key: string | null, now: number): number | null {
  const shown = timerFor(timers, key);
  if (!shown) return null;
  return Math.min(1, remainingMs(shown, now) / shown.lengthMs);
}

/** The Skip beside the countdown (design §17.3): what it says, or null when it isn't shown. */
export interface SkipInfo {
  /** The window a tap is for, sent back with it (the server refuses a tap for a window that has closed). */
  readonly window: string;
  /** "Skip 1/3", or "Undo skip 2/3" once you have tapped. */
  readonly label: string;
  /** Its accessible name: the label first, then what it does and the count. */
  readonly name: string;
  /** You have tapped (aria-pressed; it turns red). */
  readonly mine: boolean;
  /** The host has paused the game: shown, not tappable. */
  readonly disabled: boolean;
}

/**
 * The Skip for `me`: shown only once nobody owes an act in this window (the server's `control.skip`), never to
 * a seat a bot is standing in for (its taps don't count). design §17.3
 */
export function skipInfo(control: Control, me: PlayerId): SkipInfo | null {
  const skip = control.skip;
  if (!skip || control.standIns.includes(me)) return null;
  const mine = skip.tapped.includes(me);
  const count = `${skip.tapped.length}/${skip.of}`;
  const paused = control.pausedAt !== null;
  const label = mine ? `Undo skip ${count}` : `Skip ${count}`;
  const name = `${label}, skip the rest of the timer: ${skip.tapped.length} of ${skip.of} tapped${mine ? ", yours included" : ""}${paused ? ", paused" : ""}`;
  return { window: skip.window, label, name, mine, disabled: paused };
}

/** "0:42", "12:05", "4h 12m", "2d 3h". Rounded up, so it never shows 0:00 early. */
export function formatCountdown(ms: number): string {
  const s = Math.ceil(Math.max(0, ms) / 1000);
  if (s < 3600) return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  const m = Math.ceil(s / 60);
  if (m < 24 * 60) return `${Math.floor(m / 60)}h ${m % 60}m`;
  const h = Math.ceil(m / 60);
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

/** One room in the move panel: its coins this round and its bell. design §3.1, §5.1, §13 */
export interface RoomOption {
  readonly id: RoomId;
  readonly name: string;
  /** The most coins a visitor grabs here this round (Shift change included). design §3.1 */
  readonly coins: number;
  /** "Bell 2 of 4", or "Bell off" while taped off. design §5.1, §5.3 */
  readonly bell: string;
  /** Why nobody can pick it this round (Lockdown, or taped off after a raid), or null. design §5.3, §13 */
  readonly closed: string | null;
  /** Short notes: "+1 coin this round", "+2 coins this round", "watch one room". */
  readonly notes: readonly string[];
  /** Security: the move must name a room to watch. design §6.1 */
  readonly watcher: boolean;
}

export function roomOptions(view: PlayerView): RoomOption[] {
  const job = jobOf(view);
  const card = view.card && view.card.round === view.round ? view.card : null;
  const effect = card ? eventsFor({ contentOverrides: setupOf(view)?.contentOverrides ?? null })[card.id]?.effect : undefined; // with this game's overrides, design §17.4
  return view.rooms.map((id) => {
    const def = job.rooms[id];
    const notes: string[] = [];
    let coins = def?.coins ?? 0;
    if (effect?.kind === "roomSurge" && effect.room === id) {
      coins += effect.extraCoins;
      if (effect.extraCoins !== 0) notes.push(`+${effect.extraCoins} ${effect.extraCoins === 1 ? "coin" : "coins"} this round`);
    }
    if (def?.info === "watchRoom") notes.push("watch one room");
    const taped = Object.hasOwn(view.taped, id);
    const closed = taped ? `Taped off through round ${view.taped[id]}` : effect?.kind === "lockdown" && card?.room === id ? "Closed by Lockdown" : null;
    const bell = taped ? "Bell off" : `Bell ${view.bells[id] ?? 0} of ${job.alarm.bulbs}`;
    return { id, name: def?.name ?? id, coins, bell, closed, notes, watcher: def?.info === "watchRoom" };
  });
}

/** The room a missed deadline sends you to. design §5.1 */
export const defaultRoom = (view: PlayerView): RoomId => jobOf(view).defaultRoom;

/** The latest round that has resolved (0 before the first). */
const lastResolved = (view: PlayerView): number => (view.phase.kind === "planning" ? view.phase.round - 1 : view.phase.kind === "result" || view.phase.kind === "alibi" ? view.phase.round : view.round);

/** The latest round you missed, if it is the round that just resolved (shown on the move panel); room null when you sat it out. design §3.3 */
export function justMissed(view: PlayerView): { readonly round: number; readonly room: RoomId | null } | null {
  const latest = view.caseFile.filter((x) => x.event.type === "defaultMoveAssigned").at(-1)?.event;
  if (!latest || latest.type !== "defaultMoveAssigned") return null;
  return latest.round === lastResolved(view) ? { round: latest.round, room: latest.move?.room ?? null } : null;
}

/** The round whose alibi window is open while you have posted none for it, else null. design §10 */
export function alibiDue(view: PlayerView): number | null {
  const p = view.phase;
  if (p.kind !== "alibi") return null;
  const posted = view.ledger.some(({ event: e }) => e.type === "said" && e.statement.kind === "alibi" && e.statement.player === view.me.id && e.statement.round === p.round);
  return posted ? null : p.round;
}

/** The final outcome once the game has ended. design §3, §13 */
export const outcomeOf = (view: PlayerView): Outcome | null => (view.phase.kind === "ended" ? view.phase.outcome : (view.reveal?.outcome ?? null));
