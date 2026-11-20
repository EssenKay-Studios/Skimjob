// Live game channel: one WebSocket per open game screen, plus the server's bot
// seats. design §17.2, §17.3; docs/m2-plan.md M2-3
//
// - `GET /games/:id/ws`, signed in by the session cookie. The session decides
//   the seat: any `player` a client puts in a command is overwritten.
// - Client → `{ cmd, id? }`. The reply, `{ ok: true }` or `{ rejected: true,
//   reason }` (with the same `id`), goes to that socket only: rejection reasons
//   can be role-specific.
// - After each change every connected seat gets `{ view }`, its fresh
//   `viewFor()` and the game's deadlines (`timers`, for the countdown; all
//   from public state), but only if those changed; `now` (the server's clock,
//   so a client can correct its own) rides along and never counts as a change.
//   A hidden action (a change to a move already locked in, a sealed vote)
//   therefore sends nothing to anyone else, not even a ping; a round's first
//   move is public (`moveLocked`, owner decision 2 Nov).
// - Bot seats act through the same command path, but only when their own
//   view changed (like the pushes), so another player's hidden action never
//   makes a bot roll its dice, and so never shows up as a public bot act.
//   Lock-in marks don't count as a change (`botTrigger`).
// - Bots plan rooms together while planning (design §17.3, §19.3, `planBots`):
//   in the round's plan order (from the hidden crew seed), one turn after
//   another (the scheduler's `botPlan` rows, 1–4 s apart), each bot plans
//   knowing the plans told before it, whispers its plan to every other bot
//   and says it in crew chat (not in Learn the game). Its told plan is kept
//   on its seat (`seats.bot_plan`, server-only). Bots lock in only once every
//   human seat (neither a bot nor a stand-in) has locked in, right after the
//   plan step when there is none, and at the latest at the hard stop before
//   the round's deadline (`botsLockIn`); each recomputes its plan first and
//   tells it again if it changed. Stand-ins don't whisper or tell: they plan
//   with what is told to them and lock in with the bots.
// - Commands for a game run one at a time (store.withGameLock), in arrival order.
// - Bots talk in crew chat from the phrase catalog (design §15.2): the bots
//   package picks what a bot says from its own view, at a new round's planning
//   and a meeting opening (in the game lock, once the bots have acted) and in
//   answer to people. No model writes a line, and a bot's line never makes
//   another bot talk. Each bot posts at most `BOT_LINES_PER_WINDOW` lines per
//   phase (whispers aside) and never one of its last `BOT_REPEAT_LINES` again (§16).
// - The LLM layer, when it is set up, only reads what a person types in crew
//   chat (`llm/read.ts`, design §19.3): one call per message, outside the lock,
//   gives a note or nothing. A sighting or a warning is kept on the message for
//   every bot to weigh, like a whisper; a question is answered from the catalog.
// - Chat (M2-8a, chat.ts): client `{ chat: { to?, text | evidence }, id? }`,
//   replied to like a command; the message goes out as `{ chat }` (a DM only to
//   its two players, others get `{ dmNotice }` if the host left notices on).
//   On connect, after the first view: `{ chatHistory }`. Bots whisper to each
//   other once a round while planning: a DM like any other.
// - Per socket the order is always: first view, `{ chatHistory }`,
//   `{ presence }`. Chat, DM notices and presence updates wait until a socket
//   has had all three (`Conn.ready`); nothing is lost, as chat messages are
//   made under the game lock the first view is sent under, and presence is sent whole.
// - Presence (owner decision, 2 Nov): `{ presence }`, each human seat's
//   `online` (a socket open now) and `lastSeen` (epoch ms, kept in
//   `seats.last_seen_at`), sent on connect and to everyone when a seat comes
//   online or goes offline. Server-only: never in the engine log. Bot seats
//   aren't listed (clients show them as bots).
// - Host controls (M2-13, host.ts): each view message carries `control`, the
//   same for every seat and all from public or server-only data: whether the
//   host has paused the game, which human seats a bot is playing for now, and
//   which seats missed `REPLACE_AFTER_MISSED_ROUNDS` rounds in a row (public:
//   those rounds had no lock-in mark). A seat a bot is playing for can chat
//   but not send commands.
// - Skip (design §17.3): client `{ skip: { window, tap }, id? }` taps (or, with
//   `tap` false, takes back a tap on) the Skip of `window`, replied to like a
//   command; a window other than the current one is refused, so a late tap can't
//   count in the next window. `control.skip` names the window (`window`, sent
//   back as is), who has tapped (public, like lock-in marks) and
//   how many people must: every human seat that isn't a stand-in. It is null
//   while there is nothing to skip (`skipCommand`: someone still owes an act,
//   no countdown, the Bail choice, game over). Once every one of them has tapped
//   and the host hasn't paused, the window closes now with the command its
//   deadline would send. Taps count for one window (the phase) only and live in
//   memory: a restart loses them, so it can only ever cost a tap, never add one.
// - A socket is closed (4401) once its session expires, at the latest on its
//   next message (M2-13: it used to outlive the session).
import { createHash } from "node:crypto";
import websocket from "@fastify/websocket";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { WebSocket } from "ws";
import {
  botRandom,
  createBot,
  drawBotIdentity,
  lineFor,
  lineText,
  offerAnswer,
  PERSONALITIES,
  planFor,
  planLine,
  planOrder,
  planRandom,
  settlePlans,
  suspicion,
  toldHeard,
  whisperFor,
  whisperText,
  type Heard,
  type Line,
  type PersonalityId,
  type Plan,
  type Random,
  type Rejection,
  type Whisper,
} from "@skimjob/bots";
import { BOT_ANSWERS_TO_ALL, BOT_LINES_PER_WINDOW, BOT_REPEAT_LINES, EVENTS, REPLACE_AFTER_MISSED_ROUNDS, type VoiceId } from "@skimjob/content";
import {
  isOver,
  handleCommand,
  jobFor,
  lockedIn,
  viewFor,
  type Command,
  type GameState,
  type PlayerCommand,
  type PlayerId,
  type PlayerView,
  type SystemCommand,
} from "@skimjob/engine";
import { SESSION_COOKIE, type Sessions } from "./auth";
import { createChat, parseChatRequest, type ChatHistory, type ChatMessage, type DmNotice } from "./chat";
import type { Clock } from "./clock";
import type { Db } from "./db";
import { HttpError, playerIdOf } from "./lobby";
import { readChat } from "./llm/read";
import type { LlmProvider } from "./llm/types";
import { DEADLINE_SKIPPED, skipCommand, type BotsWake, type BotWaits, type ScheduledCommand, type Timer } from "./scheduler";
import type { GameStore } from "./store";

/** Biggest client message accepted (a command is well under 1 KiB). */
export const MAX_MESSAGE_BYTES = 16 * 1024;
/** Bot rounds per change before giving up (each round, every bot sees a fresh view). A settled game needs 2–3. */
const MAX_BOT_PASSES = 20;
/** Bot refusals kept for inspection (tests, logs). */
const MAX_REFUSALS_KEPT = 100;
/**
 * Messages a socket may have waiting for the game's lock. A client that waits
 * for its replies has one or two; a socket that floods past this is closed
 * (1008), so one client can't queue unbounded work on a game.
 */
export const MAX_QUEUED_MESSAGES = 64;
/** Close codes: the session was signed out; the socket sent too much. */
export const CLOSE_SIGNED_OUT = 4401;
export const CLOSE_TOO_MANY = 1008;
/** The longest wait a Node timer holds (about 24.8 days). */
const MAX_TIMER_MS = 2 ** 31 - 1;

/** Commands a client may send. Typed so a new player command fails typecheck until listed. */
const PLAYER_COMMANDS: { readonly [T in PlayerCommand["type"]]: true } = {
  submitMove: true,
  postAlibi: true,
  markAlibi: true,
  claimRole: true,
  proposeMeeting: true,
  acceptMeeting: true,
  callEmergency: true,
  castVote: true,
  sealVote: true,
  useAbility: true,
  buyPerk: true,
  chooseBail: true,
};

/** One human seat's presence. `lastSeen`: when it last had the game open (null: never). */
export interface SeatPresence {
  readonly online: boolean;
  readonly lastSeen: number | null;
}
export type Presence = Readonly<Record<PlayerId, SeatPresence>>;

/**
 * The host controls' public state (M2-13), sent with every view: the same for
 * every seat. design §15
 */
export interface Control {
  /** When the host paused the game (epoch ms); null while it runs. */
  readonly pausedAt: number | null;
  /** Human seats a bot is playing for now (replace with a bot), in seat order. */
  readonly standIns: readonly PlayerId[];
  /** Seats that missed `REPLACE_AFTER_MISSED_ROUNDS` rounds in a row: the host is offered a bot for them. */
  readonly idle: readonly PlayerId[];
  /** The Skip: who has tapped it in this window and how many must (every human seat but stand-ins); null: nothing to skip now. design §17.3 */
  readonly skip: { readonly window: string; readonly tapped: readonly PlayerId[]; readonly of: number } | null;
}

export type ServerMessage =
  | { readonly presence: Presence }
  | { readonly view: ReturnType<typeof viewFor>; readonly timers: readonly Timer[]; readonly control: Control; readonly now: number }
  | { readonly chat: ChatMessage }
  | { readonly dmNotice: DmNotice }
  | { readonly chatHistory: ChatHistory }
  | { readonly ok: true; readonly id?: string | number }
  | { readonly rejected: true; readonly reason: string; readonly id?: string | number };

export interface Live {
  /**
   * Runs a system command (the scheduler's deadlines, M2-4), then the bots,
   * then pushes views. Throws `SystemRefused` if the engine refuses it
   * (any other error is a server failure: worth a retry).
   */
  system(gameId: string, command: SystemCommand): Promise<GameState>;
  /**
   * The scheduler's `system`: deadline `key`'s command, but first checks under the
   * game's lock that the row is still there, due and unpaused, and the host hasn't
   * paused the game; if not, applies nothing and answers `DEADLINE_SKIPPED` (a pause
   * acknowledged to the host is never followed by a deadline firing, M2-13).
   */
  deadline(gameId: string, key: string, command: ScheduledCommand): Promise<GameState | typeof DEADLINE_SKIPPED>;
  /** Lets the bots act and pushes views (after the game starts, or a restart). */
  settle(gameId: string): Promise<void>;
  /** Lets the bots of every running game act (on boot: a crash may have cut a settle short). */
  settleRunning(): Promise<void>;
  /** Closes every socket opened with this session token (sign-out). */
  closeSession(token: string): void;
  /**
   * A host control (M2-13): runs `fn` in the game's lock on its current state
   * (it changes server-only rows: `games.paused_at`, `seats.stand_in`,
   * deadlines), then re-reads the bot seats and control, lets the bots act and
   * re-plans and pushes, as after any change. Throws HttpError 404 if the game hasn't started.
   */
  hostAction<T>(gameId: string, fn: (state: GameState) => Promise<T>): Promise<T>;
  /**
   * The host ended the game early (design §16): in the game's lock, the engine's
   * `abortGame`, then bots dropped and views pushed as after any change. A game
   * that is already over is left as it is.
   */
  abort(gameId: string): Promise<void>;
  /** Resolves once no crew message is still being read for the bots (tests). */
  botsIdle(): Promise<void>;
  /** The latest bot commands the engine refused. A correct bot makes none. */
  readonly botRefusals: readonly (Rejection & { readonly gameId: string })[];
}

export interface LiveOptions {
  /** Chat timestamps and rate limits. */
  readonly clock: Clock;
  /**
   * Browser origins allowed to open a socket besides the server's own host
   * (e.g. the Vite dev server, whose proxy keeps the browser's Origin).
   * Requests without an Origin (not a browser) are allowed: the cookie is the check.
   */
  readonly allowedOrigins?: readonly string[];
  /**
   * Runs inside the game's lock after every change once the bots have settled
   * (also on `settle`), with what the bots still need this planning: the
   * scheduler's `reconcile` (M2-4). Errors are logged.
   */
  readonly onChange?: (gameId: string, state: GameState, bots: BotWaits) => Promise<void>;
  /** The game's deadlines, sent with each view (the scheduler's `timers`). None if unset. */
  readonly timers?: (gameId: string) => Promise<readonly Timer[]>;
  /** The LLM layer's provider for a game: it reads what people type in crew chat (design §19.3). Unset: bots don't read chat. */
  readonly read?: ((gameId: string) => LlmProvider) | undefined;
}

/** A bot seat, or a human seat a bot stands in for; its voice is drawn from the seed, the seat and the round it took over. */
interface BotSeat {
  readonly player: PlayerId;
  readonly personality: PersonalityId;
  readonly seatNo: number;
  /** The round a stand-in took over (null: a bot from the start, or a stand-in from before migration 019). */
  readonly standInRound: number | null;
}

interface Conn {
  readonly player: PlayerId;
  readonly socket: WebSocket;
  /** The session token it was opened with (closed on sign-out). Memory only. */
  readonly token: string;
  /** The last view text sent, so an unchanged view isn't sent again. */
  last: string | null;
  /** Messages waiting for the game's lock. */
  queued: number;
  /** It has had its first view, chat history and presence; only then does it get chat and presence updates. */
  ready: boolean;
  /** When its session expires (epoch ms, on the server's clock); the socket is closed then. */
  readonly expiresAt: number;
  /** The presence text last sent, so an unchanged one isn't sent again. */
  presence: string | null;
}

/**
 * The client's `{ cmd, id? }` as an engine command for `player`, or why not.
 * Only player commands, never system ones (`advance`, `scheduleMeeting`);
 * the rest of the command is the engine's to check.
 */
export function parseClientMessage(
  text: string,
  player: PlayerId,
): { ok: true; command: PlayerCommand; id?: string | number } | { ok: false; reason: string; id?: string | number } {
  let msg: unknown;
  try {
    msg = JSON.parse(text);
  } catch {
    return { ok: false, reason: "messages must be JSON" };
  }
  if (typeof msg !== "object" || msg === null || Array.isArray(msg)) return { ok: false, reason: "expected { cmd }" };
  const { cmd, id: rawId } = msg as { cmd?: unknown; id?: unknown };
  const id = messageId(rawId);
  const withId = <T extends object>(r: T) => (id === undefined ? r : { ...r, id });
  if (typeof cmd !== "object" || cmd === null || Array.isArray(cmd)) return withId({ ok: false as const, reason: "expected { cmd }" });
  const type = (cmd as { type?: unknown }).type;
  if (typeof type !== "string" || !Object.hasOwn(PLAYER_COMMANDS, type)) {
    return withId({ ok: false as const, reason: "unknown command" });
  }
  // design §17.2 / STATUS "M2 (server)": the seat comes from the session, never the client.
  return withId({ ok: true as const, command: { ...cmd, player } as PlayerCommand });
}

/** The client's `id`, echoed in the reply: a string up to 64 characters or a finite number. */
const messageId = (raw: unknown): string | number | undefined =>
  (typeof raw === "string" && raw.length <= 64) || (typeof raw === "number" && Number.isFinite(raw)) ? raw : undefined;

/** A `{ <field>, id? }` message's parts (`chat`, `skip`), or null if the text isn't one (then it's a command). */
function messagePart(text: string, field: "chat" | "skip"): { body: unknown; id?: string | number } | null {
  let msg: unknown;
  try {
    msg = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof msg !== "object" || msg === null || Array.isArray(msg) || !Object.hasOwn(msg, field)) return null;
  const id = messageId((msg as { id?: unknown }).id);
  const body = (msg as Record<string, unknown>)[field];
  return id === undefined ? { body } : { body, id };
}

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
/**
 * A bot decision's seed: from the hidden game seed (so it can't be guessed),
 * the seat and the view it acts on, so the same view always gets the same
 * decision, with or without a restart in between (no long-lived RNG stream).
 */
const botSeed = (gameSeed: string, player: PlayerId, viewHash: string) => sha256(`bot\0${gameSeed}\0${player}\0${viewHash}`);
/** The bots' shared hunch seed (BotOptions.crewSeed): one per game, from the secret game seed, so it can't be worked out from public data. */
const crewSeed = (gameSeed: string) => sha256(`crew\0${gameSeed}`);

/**
 * The part of a bot's view whose change makes it act: all of it but the
 * lock-in, alibi and vote marks (`moveLocked`, `lockedIn`, `alibisIn`, `voted`; owner 2 and 18 Nov). Bots don't
 * use them, so another player locking in never gives every bot a fresh roll of
 * the dice (a random emergency, say) that it didn't get before lock-ins were public.
 * The alibi and vote marks are left out, not emptied, so a bot's seeded rolls stay what they were.
 */
export const botTrigger = ({ alibisIn: _alibis, voted: _voted, ...view }: PlayerView): unknown => ({
  ...view,
  lockedIn: [],
  ledger: view.ledger.filter((e) => e.event.type !== "moveLocked"),
});

/** The engine refused a system command (a stale or duplicate deadline), as opposed to a server failure. */
export class SystemRefused extends Error {}

/** Same host as the request, or listed. No Origin header: not a browser, allowed. */
export function originAllowed(origin: string | undefined, host: string | undefined, allowed: readonly string[]): boolean {
  if (origin === undefined) return true;
  if (allowed.includes(origin)) return true;
  try {
    return host !== undefined && new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function liveRoutes(app: FastifyInstance, db: Db, store: GameStore, s: Sessions, options: LiveOptions): Live {
  const allowedOrigins = options.allowedOrigins ?? [];
  const chat = createChat(db, options.clock);
  const conns = new Map<string, Set<Conn>>();
  const bots = new Map<string, readonly BotSeat[]>();
  /** Per game, the view text each bot last acted on. */
  const botSeen = new Map<string, Map<PlayerId, string>>();
  /** Per game, the plan each bot seat last told (stored in `seats.bot_plan`). */
  const botTold = new Map<string, Map<PlayerId, Plan & { readonly round: number; readonly said: boolean }>>();
  const botRefusals: (Rejection & { gameId: string })[] = [];
  const seatOf = new WeakMap<FastifyRequest, { player: PlayerId; expiresAt: number }>();
  /** Per game, the host's pause and the seats bots are standing in for (server-only rows), read once. */
  const controls = new Map<string, { pausedAt: number | null; standIns: readonly PlayerId[] }>();
  /** Per game, each human seat's last-seen time (epoch ms or null), read from `seats` once. */
  const lastSeen = new Map<string, Map<PlayerId, number | null>>();
  /** Per game, the Skip taps and the window (phase) they count for. Memory only: a restart loses them. design §17.3 */
  const skipTaps = new Map<string, { window: string; players: Set<PlayerId> }>();

  /** The engine never throws for bad input; if it ever does, that's a refusal (and a bug to log). */
  const run = (state: GameState, command: Command) => {
    try {
      return handleCommand(state, command);
    } catch (err) {
      app.log.error({ err, type: command.type }, "engine threw on a command");
      return { ok: false as const, reason: "command could not be handled" };
    }
  };

  /** Runs `command` and stores its events. */
  const apply = async (gameId: string, state: GameState, command: Command) => {
    const r = run(state, command);
    if (!r.ok) return { ok: false as const, reason: r.reason, state };
    return { ok: true as const, state: r.events.length > 0 ? await store.append(gameId, r.events) : state, changed: r.events.length > 0 };
  };

  /** The game's bot seats; their last-acted view hashes (stored in `seats.bot_seen`) go into `botSeen`. */
  const botsFor = async (gameId: string): Promise<readonly BotSeat[]> => {
    const known = bots.get(gameId);
    if (known) return known;
    // A bot seat, or a human seat a bot is standing in for (M2-13).
    const rows = await db.query<{ player_id: string; seat_no: number; bot_personality: PersonalityId; stand_in_round: number | null; bot_seen: string | null; bot_plan: (Plan & { round: number; said: boolean }) | string | null }>(
      `select player_id, seat_no, coalesce(bot_personality, stand_in) as bot_personality, stand_in_round, bot_seen, bot_plan from seats
       where game_id = $1 and (bot_personality is not null or stand_in is not null) and player_id is not null order by seat_no`,
      [gameId],
    );
    const seen = new Map<PlayerId, string>();
    for (const r of rows) if (r.bot_seen) seen.set(r.player_id, r.bot_seen);
    botSeen.set(gameId, seen);
    botTold.set(gameId, new Map(rows.flatMap((r) => (r.bot_plan === null ? [] : [[r.player_id, typeof r.bot_plan === "string" ? JSON.parse(r.bot_plan) : r.bot_plan] as const]))));
    const seats = rows.map((r) => ({ player: r.player_id, personality: r.bot_personality, seatNo: r.seat_no, standInRound: r.stand_in_round }));
    bots.set(gameId, seats);
    return seats;
  };

  const saveSeen = (gameId: string, player: PlayerId, hash: string) =>
    db.query("update seats set bot_seen = $3 where game_id = $1 and player_id = $2", [gameId, player, hash]);

  /** Everything told to `seat` (chat.heard: whispers to it, people's notes), and the plan it told itself, for its story (design §19.3). */
  const heardBy = async (gameId: string, seat: BotSeat): Promise<Heard[]> => {
    const own = botTold.get(gameId)?.get(seat.player);
    const heard = await chat.heard(gameId, seat.player);
    return own ? [...heard, { from: seat.player, whisper: { kind: "plan", round: own.round, room: own.room, coins: own.coins } }] : heard;
  };

  /** The mechanical bot's commands for `view` (design §17.3), applied in order. */
  const recordRefusal = (gameId: string, player: PlayerId, command: PlayerCommand, reason: string) => {
    app.log.warn({ gameId, player, type: command.type, reason }, "bot command refused");
    botRefusals.push({ gameId, player, command, reason });
    if (botRefusals.length > MAX_REFUSALS_KEPT) botRefusals.shift();
  };
  const mechanical = async (gameId: string, start: GameState, seat: BotSeat, view: PlayerView, hash: string) => {
    let state = start;
    let changed = false;
    const heard = await heardBy(gameId, seat);
    const agent = createBot({ player: seat.player, personality: PERSONALITIES[seat.personality], seed: botSeed(state.config.seed, seat.player, hash), crewSeed: crewSeed(state.config.seed) });
    // design §17.3: it locks in only when `planBots` says so.
    for (const command of agent.act(view, heard, false)) {
      if (isOver(state.phase)) break;
      const r = await apply(gameId, state, { ...command, player: agent.player });
      if (!r.ok) {
        recordRefusal(gameId, agent.player, command, r.reason);
        continue;
      }
      state = r.state;
      changed ||= r.changed;
    }
    return { state, changed };
  };

  /**
   * Bot-to-bot DMs (design §15.2, §19.3): while planning, each bot seat
   * whispers once a round to the other bot it trusts most (the board's lowest
   * liar score). Humans get only the DM notice. Stand-ins don't whisper: their
   * seat is a person's.
   */
  const whisperAll = async (gameId: string, state: GameState, seats: readonly BotSeat[]) => {
    if (state.phase.kind !== "planning") return;
    const round = state.phase.round;
    const isBot = new Set(state.config.players.filter((p) => p.isBot).map((p) => p.id));
    const crew = seats.filter((s) => isBot.has(s.player));
    if (crew.length < 2) return;
    const sent = await db.query<{ from_player: string }>(
      "select distinct from_player from chat_messages where game_id = $1 and to_player is not null and (whisper->>'round')::int = $2 and whisper->>'kind' <> 'plan'",
      [gameId, round],
    );
    const done = new Set(sent.map((r) => r.from_player));
    for (const seat of crew) {
      if (done.has(seat.player)) continue;
      const view = viewFor(state, seat.player);
      const random = botRandom(botSeed(state.config.seed, seat.player, `whisper\0${round}`));
      const others = crew.filter((s) => s.player !== seat.player).map((s) => s.player);
      // Owner ruling (#378): the bot its case board scores lowest.
      const scores = suspicion(view);
      const least = Math.min(...others.map((p) => scores.get(p) ?? 0));
      const trusted = others.filter((p) => (scores.get(p) ?? 0) === least);
      const to = trusted[Math.floor(random() * trusted.length)]!;
      const whisper = whisperFor(view, PERSONALITIES[seat.personality], random, to);
      if (!whisper) continue;
      const r = await chat.whisper(gameId, seat.player, to, whisper, whisperText(view, whisper));
      deliver(gameId, r.message, r.notice);
    }
  };
  /**
   * A bot tells its plan (design §15.2, §19.3): kept on its seat (with whether its plan line is out) and,
   * when new or changed, whispered to every other bot (people get the DM notice).
   */
  const tell = async (gameId: string, state: GameState, seat: BotSeat, plan: Plan, said: boolean) => {
    const round = state.round;
    const was = botTold.get(gameId)!.get(seat.player);
    const changed = was?.round !== round || was.room !== plan.room || was.coins !== plan.coins;
    if (!changed && was.said === said) return;
    const entry = { round, room: plan.room, coins: plan.coins, said };
    botTold.get(gameId)!.set(seat.player, entry);
    await db.query("update seats set bot_plan = $3 where game_id = $1 and player_id = $2", [gameId, seat.player, JSON.stringify(entry)]);
    if (!changed) return;
    const view = viewFor(state, seat.player);
    const whisper: Whisper = { kind: "plan", round, ...plan };
    for (const to of state.config.players.filter((p) => p.isBot && p.id !== seat.player)) {
      const r = await chat.whisper(gameId, seat.player, to.id, whisper, whisperText(view, whisper));
      deliver(gameId, r.message, r.notice);
    }
  };
  /** A bot says its told plan in crew chat, once (none in Learn the game: `say` refuses there). design §15.2 */
  const sayPlan = async (gameId: string, state: GameState, seat: BotSeat) => {
    const plan = botTold.get(gameId)!.get(seat.player)!;
    await say(gameId, state, seat, () => planLine(plan), `plan\0${plan.round}\0${plan.room}\0${plan.coins}`);
    await tell(gameId, state, seat, plan, true);
  };

  /**
   * The bots' planning (design §17.3, §19.3).
   * - The plan round, as planning starts: the bot seats (stand-ins aside) settle their rooms and even
   *   shares among themselves (`settlePlans`, in the round's order) and whisper them; then they say them
   *   in crew chat one by one, a turn each (`wake`: the scheduler's `botPlan` rows).
   * - The lock-in: once every human seat has locked in (with none, once every bot has said its plan),
   *   or at the hard stop (`wake.turn` null), the bots settle again with all that people said by then,
   *   tell (and say) what changed, say what they haven't, and lock in; then the stand-ins, with what is
   *   told to them and the bots' plans (said in crew chat). Never waits on another bot. Idempotent, so a
   *   restart carries on from what is stored.
   */
  const planBots = async (gameId: string, start: GameState, seats: readonly BotSeat[], wake?: BotsWake): Promise<GameState> => {
    let state = start;
    if (state.phase.kind !== "planning") return state;
    const round = state.phase.round;
    const seed = crewSeed(state.config.seed);
    const isBot = new Set(state.config.players.filter((p) => p.isBot).map((p) => p.id));
    const order = planOrder(seed, round, seats.filter((s) => isBot.has(s.player)).map((s) => s.player));
    const seatOf = (player: PlayerId) => seats.find((s) => s.player === player)!;
    const told = botTold.get(gameId)!;
    const now = (player: PlayerId) => (told.get(player)?.round === round ? told.get(player) : undefined);
    const standIns = (await controlRows(gameId)).standIns;
    const humans = state.config.players.filter((p) => !p.isBot && !standIns.includes(p.id)).map((p) => p.id);
    const lockNow = () => wake?.turn === null || (humans.every((h) => lockedIn(state).includes(h)) && (humans.length > 0 || order.every((p) => now(p)?.said)));
    /** What each bot hears besides the other bots' plans this round, which the plan round passes itself. */
    const base = new Map<PlayerId, Heard[]>();
    for (const p of order) base.set(p, (await heardBy(gameId, seatOf(p))).filter((h) => !(h.whisper.kind === "plan" && h.whisper.round === round && h.from !== p && isBot.has(h.from))));
    // Its own plan from the plan round too (the last one wins), so a lie it dropped stays dropped.
    const heardOf = (p: PlayerId, so: ReadonlyMap<PlayerId, Plan>) => [...base.get(p)!, ...toldHeard(round, so)];
    const settle = () =>
      settlePlans(order, (p, so) => planFor(viewFor(state, p), PERSONALITIES[seatOf(p).personality], planRandom(seed, p, round), heardOf(p, so), order)?.told ?? null);
    // The plan round, once (again if a restart cut it short).
    if (order.some((p) => !now(p) && !lockedIn(state).includes(p))) {
      const settled = settle();
      for (const p of order) if (settled.has(p)) await tell(gameId, state, seatOf(p), settled.get(p)!, now(p)?.said ?? false);
    }
    // design §15.2: the plan lines, one turn each.
    if (wake?.turn != null) for (const p of order.slice(0, wake.turn + 1)) if (now(p) && !now(p)!.said) await sayPlan(gameId, state, seatOf(p));
    if (!lockNow()) return state;
    const settled = settle();
    for (const p of order) {
      if (lockedIn(state).includes(p) || !settled.has(p)) continue;
      const was = now(p);
      const changed = !was || was.room !== settled.get(p)!.room || was.coins !== settled.get(p)!.coins;
      await tell(gameId, state, seatOf(p), settled.get(p)!, (was?.said ?? false) && !changed);
      if (!now(p)!.said) await sayPlan(gameId, state, seatOf(p));
    }
    const plans = new Map(order.flatMap((p) => (now(p) ? [[p, { room: now(p)!.room, coins: now(p)!.coins }] as const] : [])));
    for (const seat of [...order.map(seatOf), ...seats.filter((s) => !isBot.has(s.player))]) {
      if (isOver(state.phase) || state.phase.kind !== "planning" || lockedIn(state).includes(seat.player)) continue;
      // A bot hears the settled plans; a stand-in the bots' plans as they said them in crew chat.
      const heard = isBot.has(seat.player) ? heardOf(seat.player, plans) : [...(await heardBy(gameId, seat)), ...toldHeard(round, plans)];
      const agent = createBot({ player: seat.player, personality: PERSONALITIES[seat.personality], seed: botSeed(state.config.seed, seat.player, `lock\0${round}`), crewSeed: seed, standIn: !isBot.has(seat.player) });
      // Its move and the perk bought with it (design §12); everything else it does when its view changes.
      for (const command of agent.act(viewFor(state, seat.player), heard, true).filter((c) => c.type === "submitMove" || c.type === "buyPerk")) {
        const r = await apply(gameId, state, command);
        if (r.ok) state = r.state;
        else recordRefusal(gameId, seat.player, command, r.reason);
      }
    }
    return state;
  };

  /** What the bots still need this planning, for the scheduler's rows (`BotWaits`): the next turn to plan, its gap, and whether a bot seat is still to lock in. */
  const botWaits = async (gameId: string, state: GameState): Promise<BotWaits> => {
    if (state.phase.kind !== "planning" || isOver(state.phase)) return { turn: null, gap: 0, unlocked: false };
    const round = state.phase.round;
    const seats = await botsFor(gameId);
    const isBot = new Set(state.config.players.filter((p) => p.isBot).map((p) => p.id));
    const order = planOrder(crewSeed(state.config.seed), round, seats.filter((s) => isBot.has(s.player)).map((s) => s.player));
    const locked = lockedIn(state);
    // The next plan line to say (design §15.2).
    const next = order.findIndex((p) => botTold.get(gameId)?.get(p)?.round === round && !botTold.get(gameId)!.get(p)!.said);
    const turn = next < 0 ? null : next;
    return { turn, gap: botRandom(botSeed(state.config.seed, "plan-gap", `${round}\0${turn}`))(), unlocked: seats.some((s) => !locked.includes(s.player)) };
  };

  /** Every crew message still being read for the bots, for `botsIdle`. */
  const inFlight = new Set<Promise<void>>();

  /**
   * Every bot whose view changed since it last acted, in seat order, acts on
   * it; again while anything changed. A bot never acts on an unchanged view,
   * so what others do out of its sight can't trigger it. design §17.3
   */
  const runBots = async (gameId: string, start: GameState, wake?: BotsWake): Promise<GameState> => {
    let state = start;
    if (isOver(state.phase)) return state;
    const seats = await botsFor(gameId);
    const seen = botSeen.get(gameId)!;
    for (let pass = 0; pass < MAX_BOT_PASSES; pass++) {
      await whisperAll(gameId, state, seats);
      const planned = await planBots(gameId, state, seats, wake);
      let changed = planned !== state;
      state = planned;
      for (const seat of seats) {
        if (isOver(state.phase)) break;
        const view = viewFor(state, seat.player);
        const hash = sha256(JSON.stringify(botTrigger(view)));
        if (seen.get(seat.player) === hash) continue;
        seen.set(seat.player, hash);
        const r = await mechanical(gameId, state, seat, view, hash);
        state = r.state;
        changed ||= r.changed;
        // Kept across restarts (after its commands), so a rebuilt server doesn't act again on a view this bot already acted on.
        await saveSeen(gameId, seat.player, hash);
      }
      if (!changed) return state;
    }
    app.log.warn({ gameId }, "bots still acting after the pass limit");
    return state;
  };

  const send = (conn: Conn, msg: ServerMessage) => {
    if (conn.socket.readyState === conn.socket.OPEN) conn.socket.send(JSON.stringify(msg));
  };
  /** The game's deadlines; a failed read only costs the countdown. */
  const timersOf = async (gameId: string): Promise<readonly Timer[]> =>
    options.timers ? options.timers(gameId).catch((err: unknown) => (app.log.error({ err, gameId }, "reading timers failed"), [])) : [];
  const controlRows = async (gameId: string) => {
    const known = controls.get(gameId);
    if (known) return known;
    const [game] = await db.query<{ paused: number | null }>("select (extract(epoch from paused_at) * 1000)::float8 as paused from games where id = $1", [gameId]);
    const seats = await db.query<{ player_id: string }>(
      "select player_id from seats where game_id = $1 and stand_in is not null and player_id is not null order by seat_no",
      [gameId],
    );
    const out = { pausedAt: game?.paused == null ? null : Math.round(Number(game.paused)), standIns: seats.map((r) => r.player_id) };
    controls.set(gameId, out);
    return out;
  };
  /** The window a tap is for: the phase and its round or meeting ("result:3", "meeting:meeting-2"). design §17.3 */
  const windowOf = ({ phase: p }: GameState): string => `${p.kind}:${"round" in p ? p.round : "meetingId" in p ? p.meetingId : ""}`;
  /** The Skip's taps in the current window: only these count (a new window starts with none). */
  const tapsOf = (gameId: string, state: GameState): Set<PlayerId> => {
    const window = windowOf(state);
    const known = skipTaps.get(gameId);
    if (known?.window === window) return known.players;
    const fresh = { window, players: new Set<PlayerId>() };
    skipTaps.set(gameId, fresh);
    return fresh.players;
  };
  /** The Skip for the views (design §17.3): every human seat but stand-ins must tap; null when nothing can be skipped. */
  const skipOf = (gameId: string, state: GameState, standIns: readonly PlayerId[]): Control["skip"] => {
    const need = state.config.players.filter((p) => !p.isBot && !standIns.includes(p.id)).map((p) => p.id);
    if (need.length === 0 || !skipCommand(state)) return null;
    const taps = tapsOf(gameId, state);
    return { window: windowOf(state), tapped: need.filter((p) => taps.has(p)), of: need.length };
  };
  /** The game's `control` for the views (M2-13). Idle seats come from public lock-in marks; an ended game has none. */
  const controlOf = async (gameId: string, state: GameState): Promise<Control> => {
    const rows = await controlRows(gameId);
    const idle = isOver(state.phase) ? [] : state.playerOrder.filter((p) => (state.players[p]?.consecutiveMissedMoves ?? 0) >= REPLACE_AFTER_MISSED_ROUNDS);
    return { ...rows, idle, skip: skipOf(gameId, state, rows.standIns) };
  };
  /** Sends `conn` its view if it (or a timer, or the control) changed since the last one sent. */
  const sendView = (conn: Conn, state: GameState, timers: readonly Timer[], control: Control) => {
    const view = viewFor(state, conn.player);
    const text = JSON.stringify({ view, timers, control });
    if (text === conn.last || conn.socket.readyState !== conn.socket.OPEN) return;
    conn.last = text;
    conn.socket.send(JSON.stringify({ view, timers, control, now: options.clock.now() }));
  };
  const push = async (gameId: string, state: GameState) => {
    const set = conns.get(gameId);
    if (!set || set.size === 0) return;
    const timers = await timersOf(gameId);
    const control = await controlOf(gameId, state);
    for (const conn of set) sendView(conn, state, timers, control);
  };
  /** A crew message to everyone; a DM to its two players only, and its notice (if any) to the rest. design §12.1 */
  const deliver = (gameId: string, message: ChatMessage, notice: DmNotice | null) => {
    for (const conn of conns.get(gameId) ?? []) {
      if (!conn.ready) continue; // its chat history (read later, under the same lock) has it
      if (message.to === null || conn.player === message.from || conn.player === message.to) send(conn, { chat: message });
      else if (notice) send(conn, { dmNotice: notice });
    }
  };

  /** Keeps a reading job in `inFlight` (for `botsIdle`) until it settles. */
  const track = (job: Promise<unknown>) => {
    const done = job.then(() => undefined);
    inFlight.add(done);
    void done.finally(() => inFlight.delete(done));
  };
  /** Per game and bot, the planning round or meeting it last had its say at. Memory only. */
  const lastMoment = new Map<string, string>();
  /** Per game and bot, the phase (window) it last posted in and its lines there. Memory only. design §16 */
  const linesIn = new Map<string, { window: string; lines: number }>();
  /**
   * A bot's say, from the phrase catalog (design §15.2): the bots package picks the line (`pick`,
   * from the seat's own view, its dice and what it has heard) and its words in the seat's voice, never
   * one of its last `BOT_REPEAT_LINES` crew lines; at most `BOT_LINES_PER_WINDOW` lines per phase
   * (§16). Posted like anyone's message. Learn the game's bots say only their scripted lines (§14).
   * The caller holds the lock; `salt` keeps the dice apart per moment or question. True if it posted.
   */
  const say = async (gameId: string, state: GameState, seat: BotSeat, pick: (view: PlayerView, random: Random, heard: readonly Heard[]) => Line | null, salt: string): Promise<boolean> => {
    if (isOver(state.phase) || state.config.ruleset === "learn") return false;
    const key = `${gameId}\0${seat.player}`;
    const window = JSON.stringify(state.phase);
    const posted = linesIn.get(key)?.window === window ? linesIn.get(key)!.lines : 0;
    if (posted >= BOT_LINES_PER_WINDOW) return false;
    const view = viewFor(state, seat.player);
    const random = botRandom(botSeed(state.config.seed, seat.player, `talk\0${salt}`));
    const line = pick(view, random, await heardBy(gameId, seat));
    if (!line) return false;
    const recent = await db.query<{ text: string }>(
      "select text from chat_messages where game_id = $1 and from_player = $2 and to_player is null and text is not null order by n desc limit $3",
      [gameId, seat.player, BOT_REPEAT_LINES],
    );
    const voice = drawBotIdentity(state.config.seed, seat.seatNo, seat.standInRound ?? undefined).voice as VoiceId;
    const text = lineText(view, line, voice, random, recent.map((r) => r.text));
    if (text === null) return false;
    const r = await chat.post(gameId, state, seat.player, { to: null, text });
    if (!r.ok) return app.log.warn({ gameId, player: seat.player, reason: r.reason }, "bot chat refused"), false;
    linesIn.set(key, { window, lines: posted + 1 });
    deliver(gameId, r.value.message, r.value.notice);
    return true;
  };
  /** A new round's planning or an opened meeting: every bot may say something, once (design §15.2). In the lock, after the bots have acted. */
  const sayAtMoment = async (gameId: string, state: GameState) => {
    const { phase } = state;
    const moment = phase.kind === "planning" ? `round ${phase.round}` : phase.kind === "meeting" ? `meeting ${phase.meetingId}` : null;
    if (!moment) return;
    for (const seat of await botsFor(gameId)) {
      const key = `${gameId}\0${seat.player}`;
      if (lastMoment.get(key) === moment) continue;
      lastMoment.set(key, moment);
      await say(gameId, state, seat, (v, r, h) => lineFor(v, PERSONALITIES[seat.personality], r, { kind: "moment" }, h), moment);
    }
  };
  /**
   * A person's crew message, read for the bots (design §19.3) against `read`, the state it was posted in: one LLM call outside the lock gives a
   * note or nothing (no layer, the kill switch, a failed or late call: the message just isn't read).
   * A sighting (about the last resolved round) or a warning is kept on the message, for every bot to
   * weigh like a whisper; a bot a warning names may stand by its alibi; a question is answered from
   * the catalog by the bot it names, or by up to `BOT_ANSWERS_TO_ALL` bots when it is for everyone.
   * Nothing typed reaches a bot any other way. Not in Learn the game (§14).
   */
  const hearChat = async (gameId: string, message: ChatMessage, read: GameState): Promise<void> => {
    if (!options.read || message.to !== null || !("text" in message)) return;
    if (isOver(read.phase) || read.config.ruleset === "learn") return;
    // What the message is about is fixed when it was posted: a round that resolves while the call is out changes nothing.
    // A whisper sent while planning round N is about round N − 1 (bots' `Whisper`): the last resolved round then.
    const round = viewFor(read, message.from).ledger.reduce((r, { event: e }) => (e.type === "roundResolved" ? Math.max(r, e.round) : r), 0) + 1;
    const rooms = viewFor(read, message.from).rooms.map((id) => ({ id, name: jobFor(read.config).rooms[id]?.name ?? id }));
    // design §3.1, §13: the most coins a visitor can grab, a room's limit with an event's surge.
    const surge = Math.max(0, ...Object.values(EVENTS).map((e) => (e.effect.kind === "roomSurge" ? e.effect.extraCoins : 0)));
    const maxCoins = Math.max(...Object.values(jobFor(read.config).rooms).map((r) => r.coins)) + surge;
    const note = await readChat(options.read(gameId), message.text, { from: message.from, players: read.config.players.map((p) => ({ id: p.id, name: p.name })), rooms, maxCoins });
    if (!note) return;
    await store.withGameLock(gameId, async () => {
      const state = await store.load(gameId);
      if (!state || isOver(state.phase)) return;
      const seats = (await botsFor(gameId)).filter((b) => b.player !== message.from);
      if (note.kind === "question") {
        // For everyone: the bots in an order drawn from the secret seed and the message, so no seat always answers first.
        const order = note.to === null ? [...seats].sort((a, b) => botSeed(state.config.seed, a.player, message.id).localeCompare(botSeed(state.config.seed, b.player, message.id))) : seats.filter((b) => b.player === note.to);
        let answers = 0;
        for (const seat of order) {
          if (note.to === null && answers >= BOT_ANSWERS_TO_ALL) break;
          if (await say(gameId, state, seat, (v, r, h) => lineFor(v, PERSONALITIES[seat.personality], r, { kind: "asked", ask: note.ask }, h), message.id)) answers++;
        }
        return;
      }
      // A plan or an offer is for round N, the round being planned when it was posted.
      const whisper: Whisper | null =
        note.kind === "warning"
          ? { kind: "distrust", round, player: note.player }
          : note.kind === "plan"
            ? { kind: "plan", round, room: note.room, coins: note.coins }
            : note.kind === "split"
              ? { kind: "split", round, room: note.room, coins: note.coins }
              : round > 1
                ? { kind: "seen", round, player: note.player, room: note.room }
                : null;
      if (!whisper) return;
      await chat.note(message.id, whisper);
      const named = note.kind === "warning" ? seats.find((b) => b.player === note.player) : undefined;
      if (named) await say(gameId, state, named, (v, r, h) => lineFor(v, PERSONALITIES[named.personality], r, { kind: "named" }, h), message.id);
      // design §19.3: a bot planning the offer's room takes it if it fits (and tells the bots), or says what fits.
      if (note.kind === "split" && state.phase.kind === "planning" && state.phase.round === round) {
        const offer = { from: message.from, room: note.room, coins: note.coins };
        const isBot = new Set(state.config.players.filter((p) => p.isBot).map((p) => p.id));
        for (const seat of seats.filter((b) => isBot.has(b.player) && !lockedIn(state).includes(b.player))) {
          const answer = offerAnswer(viewFor(state, seat.player), offer, await heardBy(gameId, seat));
          if (!answer) continue;
          await say(gameId, state, seat, () => answer, message.id);
          if (answer.kind === "deal") await tell(gameId, state, seat, { room: offer.room, coins: offer.coins }, true);
        }
      }
    });
  };

  const humanSeats = async (gameId: string): Promise<Map<PlayerId, number | null>> => {
    const known = lastSeen.get(gameId);
    if (known) return known;
    const rows = await db.query<{ player_id: string; seen: number | null }>(
      `select player_id, (extract(epoch from last_seen_at) * 1000)::float8 as seen
       from seats where game_id = $1 and user_id is not null and player_id is not null order by seat_no`,
      [gameId],
    );
    const seats = new Map(rows.map((r) => [r.player_id, r.seen === null ? null : Math.round(Number(r.seen))] as const));
    lastSeen.set(gameId, seats);
    return seats;
  };
  /** Every human seat's presence: online while any of its sockets is open. */
  const presenceOf = async (gameId: string): Promise<Presence> => {
    const seats = await humanSeats(gameId);
    const online = new Set([...(conns.get(gameId) ?? [])].filter((c) => c.socket.readyState === c.socket.OPEN).map((c) => c.player));
    const out: Record<PlayerId, SeatPresence> = {};
    for (const [player, seen] of seats) out[player] = { online: online.has(player), lastSeen: seen };
    return out;
  };
  /** The seat was seen now (a socket opened, or its last one closed): stored for restarts. */
  const seen = async (gameId: string, player: PlayerId) => {
    const now = options.clock.now();
    const seats = await humanSeats(gameId);
    if (!seats.has(player)) return;
    seats.set(player, now);
    await db.query("update seats set last_seen_at = to_timestamp($3::float8 / 1000) where game_id = $1 and player_id = $2", [gameId, player, now]);
  };
  /** Sends `conn` the presence, if it differs from the one it last got. */
  const sendPresence = (conn: Conn, presence: Presence) => {
    const text = JSON.stringify(presence);
    if (text === conn.presence || conn.socket.readyState !== conn.socket.OPEN) return;
    conn.presence = text;
    conn.socket.send(JSON.stringify({ presence }));
  };
  /** Sends every ready socket in the game the presence, if it changed for it. */
  const pushPresence = async (gameId: string) => {
    const presence = await presenceOf(gameId);
    for (const conn of conns.get(gameId) ?? []) if (conn.ready) sendPresence(conn, presence);
  };
  const presenceFailed = (gameId: string) => (err: unknown) => app.log.error({ err, gameId }, "presence update failed");

  /** After a change (or the bots' wake-up): bots, then every seat's fresh view. An ended game's bots are dropped. */
  const afterChange = async (gameId: string, state: GameState, wake?: BotsWake): Promise<GameState> => {
    const settled = await runBots(gameId, state, wake);
    // design §17.3: every person has tapped Skip (a tap, or a stand-in leaving the rest all tapped) and the game runs: close the window now.
    const rows = await controlRows(gameId);
    const skip = skipOf(gameId, settled, rows.standIns);
    if (skip && skip.tapped.length === skip.of && rows.pausedAt === null) return runSystem(gameId, skipCommand(settled)!);
    const waits = await botWaits(gameId, settled);
    if (isOver(settled.phase)) {
      bots.delete(gameId);
      botSeen.delete(gameId);
      botTold.delete(gameId);
      for (const m of [lastMoment, linesIn]) for (const k of m.keys()) if (k.startsWith(`${gameId}\0`)) m.delete(k);
    } else await sayAtMoment(gameId, settled);
    await options.onChange?.(gameId, settled, waits).catch((err: unknown) => app.log.error({ err, gameId }, "after-change hook failed"));
    await push(gameId, settled);
    if (isOver(settled.phase)) {
      controls.delete(gameId);
      skipTaps.delete(gameId);
    }
    return settled;
  };

  /** Applies a system command; the caller holds the game's lock. */
  const runSystem = async (gameId: string, command: SystemCommand): Promise<GameState> => {
    const state = await store.load(gameId);
    if (!state) throw new Error(`game ${gameId} has not started`);
    const r = await apply(gameId, state, command);
    if (!r.ok) throw new SystemRefused(`system command refused: ${JSON.stringify(command)}: ${r.reason}`);
    return afterChange(gameId, r.state);
  };

  const live: Live = {
    botRefusals,
    async botsIdle() {
      while (inFlight.size > 0) await Promise.all(inFlight);
    },
    system: (gameId, command) => store.withGameLock(gameId, () => runSystem(gameId, command)),
    deadline: (gameId, key, command) =>
      store.withGameLock(gameId, async () => {
        const due = await db.query(
          `select 1 from deadlines d join games g on g.id = d.game_id
           where d.game_id = $1 and d.key = $2 and d.paused_at is null and g.paused_at is null
             and d.due_at <= to_timestamp($3::float8 / 1000)`,
          [gameId, key, options.clock.now()],
        );
        if (due.length === 0) return DEADLINE_SKIPPED;
        if (command.type !== "wakeBots") return runSystem(gameId, command);
        // The bots' rows change no engine state: a stale one (its round is over) just re-plans.
        const state = await store.load(gameId);
        if (!state) throw new Error(`game ${gameId} has not started`);
        return afterChange(gameId, state, state.phase.kind === "planning" && state.phase.round === command.round ? command : undefined);
      }),
    hostAction: (gameId, fn) =>
      store.withGameLock(gameId, async () => {
        const state = await store.load(gameId);
        if (!state) throw new HttpError(404, "game not found or not started");
        const out = await fn(state);
        controls.delete(gameId);
        bots.delete(gameId);
        botSeen.delete(gameId);
        botTold.delete(gameId);
        await afterChange(gameId, state);
        return out;
      }),
    abort: (gameId) =>
      store.withGameLock(gameId, async () => {
        const state = await store.load(gameId);
        if (!state) throw new HttpError(404, "game not found or not started");
        if (!isOver(state.phase)) await runSystem(gameId, { type: "abortGame" });
      }),
    settle: (gameId) =>
      store.withGameLock(gameId, async () => {
        const state = await store.load(gameId);
        if (state) await afterChange(gameId, state);
      }),
    async settleRunning() {
      // Never stops the server from starting: the bots also act at the next change.
      const rows = await db.query<{ id: string }>("select id from games where status = 'running'").catch((err: unknown) => {
        app.log.error({ err }, "listing running games on boot failed");
        return [];
      });
      for (const { id } of rows) {
        await live.settle(id).catch((err: unknown) => app.log.error({ err, gameId: id }, "settling bots on boot failed"));
      }
    },
    closeSession(token) {
      for (const set of conns.values()) {
        for (const conn of set) if (conn.token === token) conn.socket.close(CLOSE_SIGNED_OUT, "signed out");
      }
    },
  };
  app.addHook("onReady", () => live.settleRunning());

  void app.register(websocket, { options: { maxPayload: MAX_MESSAGE_BYTES } });
  void app.register(async (scope) => {
    scope.get<{ Params: { id: string } }>(
      "/games/:id/ws",
      {
        websocket: true,
        // Refused before the upgrade, as plain HTTP: 401 signed out, 404 not seated in a started game.
        preValidation: async (req) => {
          if (!originAllowed(req.headers.origin, req.headers.host, allowedOrigins)) throw new HttpError(403, "origin not allowed");
          const session = await s.session(req);
          if (!session) throw new HttpError(401, "not signed in");
          const player = await playerIdOf(db, req.params.id, session.user.id);
          if (!player || !(await store.load(req.params.id))) throw new HttpError(404, "game not found or not started");
          seatOf.set(req, { player, expiresAt: session.expiresAt });
        },
      },
      (socket, req) => {
        const gameId = req.params.id;
        const seat = seatOf.get(req)!;
        const conn: Conn = { player: seat.player, socket, token: req.cookies[SESSION_COOKIE] ?? "", last: null, queued: 0, ready: false, presence: null, expiresAt: seat.expiresAt };
        /** Closes the socket if its session has expired; true if it did. */
        const expired = () => {
          if (options.clock.now() < conn.expiresAt) return false;
          socket.close(CLOSE_SIGNED_OUT, "session expired");
          return true;
        };
        // Also on its own when the session runs out (re-armed if the wait was longer than a timer can hold).
        let expiry: ReturnType<typeof setTimeout> | null = null;
        const arm = () => {
          expiry = setTimeout(() => expired() || arm(), Math.min(MAX_TIMER_MS, Math.max(1000, conn.expiresAt - options.clock.now())));
          expiry.unref?.();
        };
        arm();
        const set = conns.get(gameId) ?? new Set<Conn>();
        conns.set(gameId, set.add(conn));
        socket.on("close", () => {
          if (expiry) clearTimeout(expiry);
          set.delete(conn);
          if (set.size === 0 && conns.get(gameId) === set) conns.delete(gameId);
          // Last seen as its last socket closes; the others hear it went offline.
          const still = [...set].some((c) => c.player === conn.player);
          if (!still) {
            void seen(gameId, conn.player)
              .then(() => (conns.has(gameId) ? pushPresence(gameId) : undefined))
              .catch(presenceFailed(gameId))
              // No socket left: drop the cache (after `seen`, which would otherwise fill it again).
              .finally(() => conns.has(gameId) || lastSeen.delete(gameId));
          }
        });
        // The first view, in line with any change being made right now.
        void store.withGameLock(gameId, async () => {
          const state = await store.load(gameId);
          if (!state) return;
          sendView(conn, state, await timersOf(gameId), await controlOf(gameId, state));
          send(conn, { chatHistory: await chat.history(gameId, conn.player) });
          // Presence: this socket gets it now (always, even if a broadcast raced it); everyone else if it changed (the seat came online).
          await seen(gameId, conn.player).catch(presenceFailed(gameId));
          const presence = await presenceOf(gameId).catch((err: unknown) => (presenceFailed(gameId)(err), {}));
          conn.presence = JSON.stringify(presence);
          send(conn, { presence });
          conn.ready = true;
          await pushPresence(gameId).catch(presenceFailed(gameId));
        });
        socket.on("message", (data, isBinary) => {
          if (expired()) return;
          if (conn.queued >= MAX_QUEUED_MESSAGES) {
            socket.close(CLOSE_TOO_MANY, "too many messages; wait for replies");
            return;
          }
          conn.queued++;
          const chatMsg = isBinary ? null : messagePart(String(data), "chat");
          const skipMsg = isBinary || chatMsg ? null : messagePart(String(data), "skip");
          const parsed = isBinary ? { ok: false as const, reason: "messages must be text" } : parseClientMessage(String(data), conn.player);
          const msgId = chatMsg ? chatMsg.id : skipMsg ? skipMsg.id : parsed.id;
          const id = msgId === undefined ? {} : { id: msgId };
          let replied = false;
          const reply = (msg: ServerMessage) => {
            replied = true;
            send(conn, msg);
          };
          void store
            .withGameLock(gameId, async () => {
              if (chatMsg) {
                const req = parseChatRequest(chatMsg.body);
                if (!req.ok) return reply({ rejected: true, reason: req.reason, ...id });
                const state = await store.load(gameId);
                if (!state) return reply({ rejected: true, reason: "game not found", ...id });
                // The sender is the socket's seat, never the client's say. design §17.2
                const r = await chat.post(gameId, state, conn.player, req.value);
                if (!r.ok) return reply({ rejected: true, reason: r.reason, ...id });
                reply({ ok: true, ...id });
                deliver(gameId, r.value.message, r.value.notice);
                // After the lock: it is read for the bots, which may answer (never awaited here: the answer is posted in the lock).
                return track(hearChat(gameId, r.value.message, state).catch((err: unknown) => app.log.error({ err, gameId }, "bots hearing chat failed")));
              }
              if (!skipMsg && !parsed.ok) return reply({ rejected: true, reason: parsed.reason, ...id });
              const state = await store.load(gameId);
              if (!state) return reply({ rejected: true, reason: "game not found", ...id });
              const rows = await controlRows(gameId);
              if (rows.standIns.includes(conn.player)) {
                return reply({ rejected: true, reason: "a bot is playing your seat; take it back first", ...id });
              }
              if (skipMsg) {
                // design §17.3: the seat is the socket's; a tap counts for the window it names only, and only while that window is open.
                const { window, tap } = (typeof skipMsg.body === "object" && skipMsg.body !== null ? skipMsg.body : {}) as { window?: unknown; tap?: unknown };
                if (typeof window !== "string" || typeof tap !== "boolean") return reply({ rejected: true, reason: "expected { skip: { window, tap } }", ...id });
                if (rows.pausedAt !== null) return reply({ rejected: true, reason: "the game is paused", ...id });
                const skip = skipOf(gameId, state, rows.standIns);
                if (!skip) return reply({ rejected: true, reason: "nothing to skip now", ...id });
                if (window !== skip.window) return reply({ rejected: true, reason: "that window has closed", ...id });
                const taps = tapsOf(gameId, state);
                if (tap) taps.add(conn.player);
                else taps.delete(conn.player);
                reply({ ok: true, ...id });
                return afterChange(gameId, state);
              }
              if (!parsed.ok) return;
              const r = await apply(gameId, state, parsed.command);
              if (!r.ok) return reply({ rejected: true, reason: r.reason, ...id });
              reply({ ok: true, ...id });
              if (r.changed) await afterChange(gameId, r.state);
            })
            .catch((err: unknown) => {
              app.log.error({ err, gameId }, "live command failed");
              if (!replied) reply({ rejected: true, reason: "server error; try again", ...id });
            })
            .finally(() => conn.queued--);
        });
      },
    );
  });
  return live;
}
