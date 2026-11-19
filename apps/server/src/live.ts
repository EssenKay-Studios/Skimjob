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
// - Commands for a game run one at a time (store.withGameLock), in arrival order.
// - Bots talk in crew chat (#349, `llm/talk.ts`) when Talking bots is on: a
//   person's crew message that passes the on-topic gate wakes every bot, a
//   bot's crew line only the bots it names or all of them when it is for
//   everyone (#386), and so does a new round's planning or a meeting opening; each bot's own talk call
//   decides whether to post. Outside the game lock, one call per bot at a time.
//   Each bot posts at most `BOT_LINES_PER_WINDOW` lines (crew chat and DMs to
//   people together, whispers aside) per phase; at the cap it makes no talk
//   calls until the phase changes (#383, design §16).
// - Chat (M2-8a, chat.ts): client `{ chat: { to?, text | evidence }, id? }`,
//   replied to like a command; the message goes out as `{ chat }` (a DM only to
//   its two players, others get `{ dmNotice }` if the host left notices on).
//   On connect, after the first view: `{ chatHistory }`. Bots whisper to each
//   other once a round while planning (Talking bots 8/10, #352): a DM like any other.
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
// - A socket is closed (4401) once its session expires, at the latest on its
//   next message (M2-13: it used to outlive the session).
import { createHash } from "node:crypto";
import websocket from "@fastify/websocket";
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { WebSocket } from "ws";
import { botRandom, buyPerk, createBot, drawBotIdentity, PERSONALITIES, suspicion, whisperFor, whisperText, type PersonalityId, type Rejection } from "@skimjob/bots";
import { BANK_JOB, BOT_LINES_PER_WINDOW, BOT_REDECIDES_PER_WINDOW, REPLACE_AFTER_MISSED_ROUNDS, VOICES } from "@skimjob/content";
import {
  choicesFor,
  isListed,
  isOver,
  handleCommand,
  viewFor,
  type Choice,
  type Command,
  type GameState,
  type Move,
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
import { decide, type BotNotes } from "./llm/brain";
import { keepTalkLines, onTopic, talk, withLine } from "./llm/talk";
import type { LlmProvider } from "./llm/types";
import { DEADLINE_SKIPPED, type Timer } from "./scheduler";
import { storedSettings } from "./settings";
import type { GameStore } from "./store";

/** Biggest client message accepted (a command is well under 1 KiB). */
export const MAX_MESSAGE_BYTES = 16 * 1024;
/** Bot rounds per change before giving up (each round, every bot sees a fresh view). A settled game needs 2–3. */
const MAX_BOT_PASSES = 20;
/** The longest an LLM bot decision may take; it is cut shorter to land before the next deadline. */
const BRAIN_MS = 20_000;
/** Time kept between an LLM bot's cut-off and the deadline, for the lock and the fallback. */
const BRAIN_MARGIN_MS = 5_000;
/** Below this much time left, the mechanical bot acts at once. */
const BRAIN_MIN_MS = 2_000;
/** Option types a bot must answer: only a move, while planning and before its last call, may wait (#350). */
const MUST_ANSWER = new Set(["submitMove", "castVote", "chooseBail"]);
/** Owner ruling (18 Nov, #385; design §19.3): trust marks and perk buys are the mechanical bot's, never in an LLM prompt. */
const MECHANICAL_ONLY = new Set(["markAlibi", "buyPerk"]);
/** The options an LLM bot decides between. */
const llmChoices = (state: GameState, player: PlayerId) => choicesFor(state, player).filter((c) => !MECHANICAL_ONLY.has(c.type));
const words = (text: string) => ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
/** A count in a chat line, as a word of its own: a grab ("only 2 each", "take two"); a seat id like "p2" is not one. */
const COUNT = /(?:^|[^a-z0-9])(?:\d+|two|three|four|five|six|seven|eight|nine|ten)(?=$|[^a-z0-9])/i;
/**
 * Whether a chat line names a room, a count (owner, 19 Nov: "only 2 each" is a split to weigh), or the
 * bot by its name or seat (its player id): only such a line makes a holding bot decide again (#385).
 */
const namesRoomOrBot = (text: string, bot: { id: string; name: string }): boolean => {
  const said = words(text);
  return COUNT.test(text) || [...Object.values(BANK_JOB.rooms).map((r) => r.name), bot.name, bot.id].some((n) => said.includes(words(n)));
};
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
  deadline(gameId: string, key: string, command: SystemCommand): Promise<GameState | typeof DEADLINE_SKIPPED>;
  /** Lets the bots act and pushes views (after the game starts, or a restart). */
  settle(gameId: string): Promise<void>;
  /** Every bot holding off its move whose deadline is now within one decision gets its last call (each scheduler tick). */
  lastCalls(): Promise<void>;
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
  /** Resolves once no LLM bot decision is in flight (tests). */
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
   * (also on `settle`): the scheduler's `reconcile` (M2-4). Errors are logged.
   */
  readonly onChange?: (gameId: string, state: GameState) => Promise<void>;
  /** The game's deadlines, sent with each view (the scheduler's `timers`). None if unset. */
  readonly timers?: (gameId: string) => Promise<readonly Timer[]>;
  /**
   * The LLM layer's decision provider for a game (Talking bots, #348). Unset
   * when the layer is off or has no decision model: bots play as before.
   */
  readonly brain?: ((gameId: string) => LlmProvider) | undefined;
  /** The LLM layer's talk provider for a game (Talking bots, #349): bots chat with it. Unset: bots stay silent. */
  readonly talk?: ((gameId: string, byBot?: boolean) => LlmProvider) | undefined;
}

/** A bot seat, or a human seat a bot stands in for; its voice is drawn from the seed, the seat and the round it took over. */
interface BotSeat {
  readonly player: PlayerId;
  readonly personality: PersonalityId;
  readonly seatNo: number;
  /** The round a stand-in took over (null: a bot from the start, or a stand-in from before migration 019). */
  readonly standInRound: number | null;
  /** A bot seat, not a person's seat a bot is standing in for: only these DM people (7/10, #351). */
  readonly bot: boolean;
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

/** A `{ chat, id? }` message's parts, or null if the text isn't one (then it's a command). */
function chatPart(text: string): { body: unknown; id?: string | number } | null {
  let msg: unknown;
  try {
    msg = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof msg !== "object" || msg === null || Array.isArray(msg) || !Object.hasOwn(msg, "chat")) return null;
  const id = messageId((msg as { id?: unknown }).id);
  const body = (msg as Record<string, unknown>).chat;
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
  const botRefusals: (Rejection & { gameId: string })[] = [];
  const seatOf = new WeakMap<FastifyRequest, { player: PlayerId; expiresAt: number }>();
  /** Per game, the host's pause and the seats bots are standing in for (server-only rows), read once. */
  const controls = new Map<string, { pausedAt: number | null; standIns: readonly PlayerId[] }>();
  /** Per game, each human seat's last-seen time (epoch ms or null), read from `seats` once. */
  const lastSeen = new Map<string, Map<PlayerId, number | null>>();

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
    const rows = await db.query<{ player_id: string; seat_no: number; bot_personality: PersonalityId; stand_in_round: number | null; bot_seen: string | null; bot: boolean }>(
      `select player_id, seat_no, coalesce(bot_personality, stand_in) as bot_personality, stand_in_round, bot_seen, bot_personality is not null as bot from seats
       where game_id = $1 and (bot_personality is not null or stand_in is not null) and player_id is not null order by seat_no`,
      [gameId],
    );
    const seen = new Map<PlayerId, string>();
    for (const r of rows) if (r.bot_seen) seen.set(r.player_id, r.bot_seen);
    botSeen.set(gameId, seen);
    const seats = rows.map((r) => ({ player: r.player_id, personality: r.bot_personality, seatNo: r.seat_no, standInRound: r.stand_in_round, bot: r.bot }));
    bots.set(gameId, seats);
    return seats;
  };

  /** An LLM bot decision waiting to start: the seat, what it saw and its options. */
  type Thought = { readonly seat: BotSeat; readonly view: PlayerView; readonly choices: readonly Choice[]; readonly hash: string };
  const saveSeen = (gameId: string, player: PlayerId, hash: string) =>
    db.query("update seats set bot_seen = $3 where game_id = $1 and player_id = $2", [gameId, player, hash]);

  // Private: only this seat's row, never read into any view or lobby reply.
  const notesOf = async (gameId: string, player: PlayerId) =>
    (await db.query<{ bot_notes: BotNotes | null }>("select bot_notes from seats where game_id = $1 and player_id = $2", [gameId, player]))[0]?.bot_notes ?? null;
  const saveNotes = (gameId: string, player: PlayerId, notes: BotNotes) =>
    db.query("update seats set bot_notes = $3::jsonb where game_id = $1 and player_id = $2", [gameId, player, JSON.stringify(notes)]);

  /** The mechanical bot's commands for `view` (design §17.3), applied in order. */
  const recordRefusal = (gameId: string, player: PlayerId, command: PlayerCommand, reason: string) => {
    app.log.warn({ gameId, player, type: command.type, reason }, "bot command refused");
    botRefusals.push({ gameId, player, command, reason });
    if (botRefusals.length > MAX_REFUSALS_KEPT) botRefusals.shift();
  };
  const mechanical = async (gameId: string, start: GameState, seat: BotSeat, view: PlayerView, hash: string) => {
    let state = start;
    let changed = false;
    const heard = (await talkingOn(gameId)) ? await chat.heard(gameId, seat.player) : [];
    const agent = createBot({ player: seat.player, personality: PERSONALITIES[seat.personality], seed: botSeed(state.config.seed, seat.player, hash), crewSeed: crewSeed(state.config.seed), heard });
    for (const command of agent.act(view)) {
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

  /** The perk the mechanical bot would buy with `move` (design §12), for an LLM bot's move (#385). */
  const mechanicalPerk = async (gameId: string, start: GameState, seat: BotSeat, hash: string, move: Move) => {
    let state = start;
    for (const command of buyPerk(viewFor(state, seat.player), PERSONALITIES[seat.personality], botRandom(botSeed(state.config.seed, seat.player, `perk\0${hash}`)), move)) {
      const r = await apply(gameId, state, command);
      if (r.ok) state = r.state;
      else recordRefusal(gameId, seat.player, command, r.reason);
    }
    return state;
  };

  /** Per game, the host's Talking bots setting (#346). Read once. */
  const talking = new Map<string, boolean>();
  const talkingOn = async (gameId: string): Promise<boolean> => {
    const known = talking.get(gameId);
    if (known !== undefined) return known;
    const [row] = await db.query<{ settings: unknown }>("select settings from games where id = $1", [gameId]);
    const on = storedSettings(row?.settings).talkingBots;
    talking.set(gameId, on);
    return on;
  };
  /** Per game, the LLMs its bots decide (#348) and talk (#349) with: only with Talking bots on and the layer configured. Read once. */
  const brains = new Map<string, { decision: LlmProvider | null; talk: LlmProvider | null; botTalk: LlmProvider | null }>();
  const llmsFor = async (gameId: string) => {
    if (!options.brain && !options.talk) return { decision: null, talk: null, botTalk: null };
    const known = brains.get(gameId);
    if (known) return known;
    const on = await talkingOn(gameId);
    const out = { decision: on && options.brain ? options.brain(gameId) : null, talk: on && options.talk ? options.talk(gameId) : null, botTalk: on && options.talk ? options.talk(gameId, true) : null };
    brains.set(gameId, out);
    return out;
  };
  const brainFor = async (gameId: string) => (await llmsFor(gameId)).decision;
  /** Learn the game's bots say only their scripted lines (design §14): no talk calls there. */
  const talkFor = async (gameId: string, state: GameState, byBot = false) => {
    if (state.config.ruleset === "learn") return null;
    const llms = await llmsFor(gameId);
    return byBot ? llms.botTalk : llms.talk;
  };
  /** People may DM bots with Talking bots on while the game runs, except in Learn the game (7/10, #351; design §15.2). */
  const botsRead = async (gameId: string, state: GameState) => !isOver(state.phase) && state.config.ruleset !== "learn" && (await talkingOn(gameId));

  /**
   * Bot-to-bot DMs (Talking bots 8/10, #352; design §15.2, §19.3): while
   * planning, each bot seat whispers once a round to the other bot it trusts
   * most (its LLM notes' first trusted bot, else the board's lowest liar score), with no LLM call. Humans get only the DM notice. Stand-ins don't whisper:
   * their seat is a person's.
   */
  const whisperAll = async (gameId: string, state: GameState, seats: readonly BotSeat[]) => {
    if (state.phase.kind !== "planning" || !(await talkingOn(gameId))) return;
    const round = state.phase.round;
    const isBot = new Set(state.config.players.filter((p) => p.isBot).map((p) => p.id));
    const crew = seats.filter((s) => isBot.has(s.player));
    if (crew.length < 2) return;
    const sent = await db.query<{ from_player: string }>(
      "select distinct from_player from chat_messages where game_id = $1 and (whisper->>'round')::int = $2",
      [gameId, round],
    );
    const done = new Set(sent.map((r) => r.from_player));
    for (const seat of crew) {
      if (done.has(seat.player)) continue;
      const view = viewFor(state, seat.player);
      const random = botRandom(botSeed(state.config.seed, seat.player, `whisper\0${round}`));
      const others = crew.filter((s) => s.player !== seat.player).map((s) => s.player);
      // Owner ruling (#378): the bot its LLM notes trust most; without notes, the one its case board scores lowest.
      const noted = (await notesOf(gameId, seat.player))?.trusted?.find((p) => others.includes(p));
      const scores = suspicion(view);
      const least = Math.min(...others.map((p) => scores.get(p) ?? 0));
      const trusted = others.filter((p) => (scores.get(p) ?? 0) === least);
      const byBoard = trusted[Math.floor(random() * trusted.length)]!; // drawn either way, so the whisper's own dice don't move
      const to = noted ?? byBoard;
      const whisper = whisperFor(view, PERSONALITIES[seat.personality], random, to);
      if (!whisper) continue;
      const r = await chat.whisper(gameId, seat.player, to, whisper, whisperText(view, whisper));
      deliver(gameId, r.message, r.notice);
    }
  };
  /** The current LLM bot decision, by game and seat; a newer view supersedes it (its result is dropped). */
  const thinking = new Map<string, Promise<void>>();
  /** Aborts the provider call of each seat's current thought. */
  const thinkingStop = new Map<string, AbortController>();
  /**
   * Bots holding off locking in their move while the crew talks (`game\0player`).
   * Memory only: a hold never saves its view as seen, so after a restart the bot decides again.
   */
  const holding = new Set<string>();
  /** Per seat, what its last answered decision read (view, options, notes, chat): the same again makes no call (#385). Memory only. */
  const lastAsked = new Map<string, string>();
  /** Every decision still running, superseded ones too, for `botsIdle`. */
  const inFlight = new Set<Promise<void>>();
  /**
   * How long an LLM decision may take now: up to BRAIN_MS, landing
   * BRAIN_MARGIN_MS before the next running deadline. Read after `onChange`
   * (the scheduler's reconcile), so the deadlines are the new state's.
   */
  const brainBudget = async (gameId: string) => {
    const now = options.clock.now();
    const left = (await timersOf(gameId)).filter((t) => t.pausedAt === null && t.dueAt > now).map((t) => t.dueAt - now - BRAIN_MARGIN_MS);
    return Math.min(BRAIN_MS, ...left);
  };
  /** A pick from the model is only sent when it is one of the seat's options; a malformed one isn't. */
  const listed = (state: GameState, command: PlayerCommand) => {
    try {
      return isListed(llmChoices(state, command.player), command);
    } catch {
      return false;
    }
  };

  /**
   * An LLM bot decision, outside the game's lock (design §19.3, #348): the
   * model reads the seat's view, options, notes and the rule text; then, in
   * the lock, its pick goes through the engine like any command if it is
   * still one of the seat's options. A failure, a timeout, an unlisted pick
   * or a wait on a vote or Bail call is the mechanical bot's pick instead.
   * While planning, a wait on a move holds off locking in (#350): the bot
   * decides again on new crew chat and at its last call, when the time left
   * fits only one more decision; a wait then is the mechanical pick too.
   */
  const think = (gameId: string, llm: LlmProvider, { seat, view, choices, hash }: Thought, budget: number) => {
    const key = `${gameId}\0${seat.player}`;
    const lastCall = budget < BRAIN_MS;
    holding.delete(key);
    const stop = new AbortController();
    thinkingStop.set(key, stop);
    const job = (async () => {
      // Too close to a deadline for a model call: straight to the mechanical pick, in the lock.
      if (budget < BRAIN_MIN_MS) return null;
      const notes = await notesOf(gameId, seat.player);
      const heard = await chat.heard(gameId, seat.player);
      const { messages } = await chat.history(gameId, seat.player);
      // A stand-in's seat is a person's: their DMs aren't the bot's to read.
      const dms = seat.bot ? await chat.dms(gameId, seat.player) : [];
      const asked = sha256(JSON.stringify([botTrigger(view), choices, notes, heard, dms, messages]));
      // Nothing changed since its last decision: the same answer (a wait), with no call. The last call always asks.
      if (!lastCall && lastAsked.get(key) === asked) return { command: null, notes: null, read: "", asked };
      const out = await decide(llm, { view, choices, personality: PERSONALITIES[seat.personality], notes, heard, dms, chat: messages, lastCall }, budget, stop.signal);
      return out && { ...out, read: notes?.text ?? "", asked };
    })()
      .then((out) =>
        store.withGameLock(gameId, async () => {
        // Superseded by a thought on a newer view (a new window, say): its pick and notes are stale.
        if (thinking.get(key) !== job) return;
        let state = await store.load(gameId);
        if (!state || isOver(state.phase)) return;
        if (out) lastAsked.set(key, out.asked);
        if (out?.notes) {
          // Lines the bot's chat added while it thought are kept after its rewrite.
          await saveNotes(gameId, seat.player, keepTalkLines(out.notes, out.read, (await notesOf(gameId, seat.player))?.text ?? ""));
        }
        const command = out?.command ?? null;
        const r = command && listed(state, command) ? await apply(gameId, state, command) : null;
        if (r && !r.ok) recordRefusal(gameId, seat.player, command!, r.reason);
        const must = choicesFor(state, seat.player).filter((c) => MUST_ANSWER.has(c.type));
        const holds = !!out && !command && !lastCall && state.phase.kind === "planning" && must.length > 0 && must.every((c) => c.type === "submitMove");
        if (r?.ok) {
          state = r.state;
          // design §12: a perk, if any, is the mechanical bot's pick, bought with the LLM's move.
          if (command!.type === "submitMove") state = await mechanicalPerk(gameId, state, seat, hash, command!.move);
        } else if (holds) holding.add(key);
        else if (command || !out || must.length > 0) {
          app.log.warn({ gameId, player: seat.player, pick: command?.type ?? null, decided: out !== null, refused: r?.reason }, "LLM bot falls back to its mechanical pick");
          const now = viewFor(state, seat.player);
          state = (await mechanical(gameId, state, seat, now, sha256(JSON.stringify(botTrigger(now))))).state;
        }
        if (!holds) await saveSeen(gameId, seat.player, hash);
        await afterChange(gameId, state);
      }),
      )
      .catch((err: unknown) => {
        // Superseded (or already followed by a newer thought): nothing left to retry.
        if (thinking.get(key) !== job) return;
        // Unseen again, and a settle lets it act now rather than at the next change or deadline.
        botSeen.get(gameId)?.delete(seat.player);
        app.log.error({ err, gameId, player: seat.player }, "LLM bot decision failed");
        thinking.delete(key);
        return live.settle(gameId).catch((e: unknown) => app.log.error({ err: e, gameId }, "settle after a failed LLM decision failed"));
      })
      .finally(() => {
        // A later decision for this seat may already hold the key.
        if (thinking.get(key) === job) thinking.delete(key);
        if (thinkingStop.get(key) === stop) thinkingStop.delete(key);
        inFlight.delete(job);
      });
    thinking.set(key, job);
    inFlight.add(job);
  };

  /**
   * Every bot whose view changed since it last acted, in seat order, acts on
   * it; again while anything changed. A bot never acts on an unchanged view,
   * so what others do out of its sight can't trigger it. design §17.3
   * With an LLM brain, a bot with options is handed back in `thoughts` instead,
   * for `afterChange` to start once the new deadlines are set (`think`).
   */
  const runBots = async (gameId: string, start: GameState, thoughts: Thought[]): Promise<GameState> => {
    let state = start;
    if (isOver(state.phase)) return state;
    const seats = await botsFor(gameId);
    const seen = botSeen.get(gameId)!;
    const brain = await brainFor(gameId);
    for (let pass = 0; pass < MAX_BOT_PASSES; pass++) {
      let changed = false;
      await whisperAll(gameId, state, seats);
      for (const seat of seats) {
        if (isOver(state.phase)) break;
        const view = viewFor(state, seat.player);
        const hash = sha256(JSON.stringify(botTrigger(view)));
        if (seen.get(seat.player) === hash) continue;
        seen.set(seat.player, hash);
        // A thought still in flight was for an older view: drop it, so a new window's
        // shorter deadline gets a fresh decision with its own budget.
        // Its provider call stops too, whether or not the new view gets a thought of its own (design §19.4).
        thinking.delete(`${gameId}\0${seat.player}`);
        thinkingStop.get(`${gameId}\0${seat.player}`)?.abort();
        const choices = brain ? llmChoices(state, seat.player) : [];
        if (brain && choices.length > 0) {
          thoughts.push({ seat, view, choices, hash });
          continue;
        }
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
  /** The game's `control` for the views (M2-13). Idle seats come from public lock-in marks; an ended game has none. */
  const controlOf = async (gameId: string, state: GameState): Promise<Control> => {
    const rows = await controlRows(gameId);
    const idle = isOver(state.phase) ? [] : state.playerOrder.filter((p) => (state.players[p]?.consecutiveMissedMoves ?? 0) >= REPLACE_AFTER_MISSED_ROUNDS);
    return { ...rows, idle };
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

  /** Keeps a talk job in `inFlight` (for `botsIdle`) until it settles. */
  const track = (job: Promise<unknown>) => {
    const done = job.then(() => undefined);
    inFlight.add(done);
    void done.finally(() => inFlight.delete(done));
  };
  /** Per game and human sender, their off-topic crew messages in a row. Memory only. design §15.2 */
  const offTopicRun = new Map<string, number>();
  /** Per game and bot, the planning round or meeting it was last woken for. */
  const lastMoment = new Map<string, string>();
  /** Per game and bot, the phase (window) it last posted in and its lines there. Memory only. design §16 */
  const linesIn = new Map<string, { window: string; lines: number }>();
  /** Whether the bot has posted its `BOT_LINES_PER_WINDOW` lines in this phase. */
  const capped = (gameId: string, state: GameState, player: PlayerId) => {
    const seen = linesIn.get(`${gameId}\0${player}`);
    return !!seen && seen.window === JSON.stringify(state.phase) && seen.lines >= BOT_LINES_PER_WINDOW;
  };
  /** Per game and bot, its talk call in flight; `again` when something new came in meanwhile. */
  const talkJobs = new Map<string, { again: boolean; byBot: boolean }>();
  const voiceOf = (state: GameState, seat: BotSeat) => {
    const id = drawBotIdentity(state.config.seed, seat.seatNo, seat.standInRound ?? undefined).voice;
    return VOICES.find((v) => v.id === id)!;
  };
  /** Posts a bot's crew message or DM to a person (the rate limit and text rules apply as to anyone) and counts it, unless it is capped; the caller holds the lock. */
  const postAs = async (gameId: string, state: GameState, player: PlayerId, text: string, to: PlayerId | null) => {
    if (capped(gameId, state, player)) return null;
    const r = await chat.post(gameId, state, player, { to, text }, false);
    if (!r.ok) return app.log.warn({ gameId, player, reason: r.reason }, "bot chat refused"), null;
    const key = `${gameId}\0${player}`;
    const window = JSON.stringify(state.phase);
    const seen = linesIn.get(key);
    linesIn.set(key, { window, lines: seen?.window === window ? seen.lines + 1 : 1 });
    deliver(gameId, r.value.message, r.value.notice);
    return r.value.message;
  };
  /**
   * One talk call for a bot, outside the lock: it reads only its own view,
   * notes and the chat it can see, then (in the lock) adds a line to its notes
   * and posts what it chose to say, if anything: in the crew chat or a DM to a
   * person. `dm`: it answers that person's DM thread. design §15.2, §19.3
   */
  const speak = async (gameId: string, seat: BotSeat, dm: PlayerId | null, byBot: boolean) => {
    const state = await store.load(gameId);
    if (!state || isOver(state.phase) || capped(gameId, state, seat.player)) return;
    const llm = await talkFor(gameId, state, byBot);
    if (!llm) return;
    const personality = PERSONALITIES[seat.personality];
    const view = viewFor(state, seat.player);
    const mode = dm === null ? { dm, canDm: seat.bot } : { dm };
    const out = await talk(llm, { view, personality, voice: voiceOf(state, seat), notes: await notesOf(gameId, seat.player), chat: (await chat.history(gameId, seat.player)).messages, mode });
    if (!out) return;
    const posted = await store.withGameLock(gameId, async () => {
      const now = await store.load(gameId);
      if (!now || isOver(now.phase)) return null;
      await saveNotes(gameId, seat.player, withLine(await notesOf(gameId, seat.player), out.line, view, personality));
      return out.say ? postAs(gameId, now, seat.player, out.say, out.to) : null;
    });
    if (posted) await hearChat(gameId, posted, true, out.wakes);
  };
  /** Wakes a bot to talk (in the crew chat, or in `dm`'s thread): one call at a time per bot and thread; anything new meanwhile gets one more call after it. */
  const wake = (gameId: string, seat: BotSeat, dm: PlayerId | null = null, byBot = false) => {
    const key = `${gameId}\0${seat.player}\0${dm ?? ""}`;
    const busy = talkJobs.get(key);
    if (busy) {
      busy.again = true;
      busy.byBot = byBot; // ponytail: one call serves everything that came in meanwhile; it counts as bot-woken when the last wake was.
      return;
    }
    const entry = { again: true, byBot };
    talkJobs.set(key, entry);
    track(
      (async () => {
        while (entry.again) {
          entry.again = false;
          await speak(gameId, seat, dm, entry.byBot);
        }
      })()
        .catch((err: unknown) => app.log.error({ err, gameId, player: seat.player }, "bot talk failed"))
        .finally(() => talkJobs.delete(key)),
    );
  };
  /**
   * A message was posted: a person's crew message wakes every bot, a bot's wakes
 * only the bots it names or all of them when it is for everyone (`wakes`,
 * design §16); a person's DM
   * to a bot wakes that bot in its thread; other DMs wake nobody. Each bot
   * woken that is holding off its move decides again (#350). A human's
   * message that is off topic (design §15.2) instead gets one canned line in a
   * bot's voice (no LLM call) if it is the first in a row (in their DM, from
   * the bot they wrote to), the next ones silence until they talk about the
   * game again; the run counts crew messages and DMs together. Bots' own
   * messages skip the gate.
   */
  const hearChat = async (gameId: string, message: ChatMessage, byBot: boolean, wakes: "everyone" | readonly PlayerId[] = "everyone"): Promise<void> => {
    if (byBot && message.to !== null) return;
    const state = await store.load(gameId);
    if (!state || isOver(state.phase)) return;
    const llm = await talkFor(gameId, state);
    const seats = await botsFor(gameId);
    const others = message.to === null ? seats.filter((b) => b.player !== message.from && (!byBot || wakes === "everyone" || wakes.includes(b.player))) : seats.filter((b) => b.bot && b.player === message.to);
    // A holding bot decides again only on a line that names a room or itself, at most BOT_REDECIDES_PER_WINDOW times a window (#385, design §19.3).
    const heard = (player: PlayerId) => others.some((b) => b.player === player) && "text" in message && namesRoomOrBot(message.text, { id: player, name: state.config.players.find((p) => p.id === player)?.name ?? player }) && redecide(gameId, state, player);
    // No talk model (no gate either): bots holding off their move still read what was said.
    if (!llm) return decideAgain(gameId, heard);
    if (others.length === 0) return;
    const dm = message.to === null ? null : message.from;
    if (!byBot) {
      const key = `${gameId}\0${message.from}`;
      const names = state.config.players.flatMap((p) => [p.id, p.name]);
      if ("text" in message && !(await onTopic(llm, message.text, names))) {
        const run = (offTopicRun.get(key) ?? 0) + 1;
        offTopicRun.set(key, run);
        const deflector = others.find((b) => !capped(gameId, state, b.player));
        if (run === 1 && deflector) {
          await store.withGameLock(gameId, async () => {
            const now = await store.load(gameId);
            if (now && !isOver(now.phase)) await postAs(gameId, now, deflector.player, voiceOf(now, deflector).offTopic, dm);
          });
        }
        return;
      }
      offTopicRun.delete(key);
    }
    for (const seat of others) if (!capped(gameId, state, seat.player)) wake(gameId, seat, dm, byBot);
    await decideAgain(gameId, heard);
  };
  /** Per game and bot, the window it last decided again on chat in, and how often there. Memory only. */
  const redecides = new Map<string, { window: string; n: number }>();
  /** Counts one re-decision on chat for a holding bot; false once it has had its BOT_REDECIDES_PER_WINDOW in this window. */
  const redecide = (gameId: string, state: GameState, player: PlayerId) => {
    const key = `${gameId}\0${player}`;
    const window = JSON.stringify(state.phase);
    const seen = redecides.get(key);
    const n = seen?.window === window ? seen.n : 0;
    if (n >= BOT_REDECIDES_PER_WINDOW) return false;
    redecides.set(key, { window, n: n + 1 });
    return true;
  };
  /** Bots of the game holding off their move that `which` picks decide again on their current view (settle). */
  const decideAgain = async (gameId: string, which: (player: PlayerId) => boolean) => {
    const players = [...holding].filter((k) => k.startsWith(`${gameId}\0`)).map((k) => k.slice(gameId.length + 1)).filter(which);
    if (players.length === 0) return;
    for (const p of players) {
      holding.delete(`${gameId}\0${p}`);
      botSeen.get(gameId)?.delete(p);
    }
    await live.settle(gameId);
  };
  /** A new round's planning or an opened meeting wakes every bot once: bots start conversations too. */
  const wakeForMoment = async (gameId: string, state: GameState) => {
    const { phase } = state;
    const moment = phase.kind === "planning" ? `round ${phase.round}` : phase.kind === "meeting" ? `meeting ${phase.meetingId}` : null;
    if (!moment || !(await talkFor(gameId, state))) return;
    for (const seat of await botsFor(gameId)) {
      const key = `${gameId}\0${seat.player}`;
      if (lastMoment.get(key) === moment) continue;
      lastMoment.set(key, moment);
      wake(gameId, seat);
    }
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

  /** After a change: bots, then every seat's fresh view. An ended game's bots are dropped. */
  const afterChange = async (gameId: string, state: GameState) => {
    const thoughts: Thought[] = [];
    const settled = await runBots(gameId, state, thoughts);
    if (isOver(settled.phase)) {
      bots.delete(gameId);
      botSeen.delete(gameId);
      brains.delete(gameId);
      talking.delete(gameId);
      for (const m of [offTopicRun, lastMoment, holding, linesIn, lastAsked, redecides]) for (const k of m.keys()) if (k.startsWith(`${gameId}\0`)) m.delete(k);
      // Thoughts still in flight are discarded by the lock: stop their provider calls (design §19.4).
      for (const [k, stop] of thinkingStop) if (k.startsWith(`${gameId}\0`)) { stop.abort(); thinkingStop.delete(k); }
    } else await wakeForMoment(gameId, settled);
    await options.onChange?.(gameId, settled).catch((err: unknown) => app.log.error({ err, gameId }, "after-change hook failed"));
    const brain = thoughts.length > 0 ? await brainFor(gameId) : null;
    if (brain) {
      const budget = await brainBudget(gameId);
      for (const t of thoughts) think(gameId, brain, t, budget);
    }
    await push(gameId, settled);
    if (isOver(settled.phase)) controls.delete(gameId);
    return settled;
  };

  /** Applies a system command; the caller holds the game's lock. */
  const runSystem = async (gameId: string, command: SystemCommand) => {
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
        return due.length === 0 ? DEADLINE_SKIPPED : runSystem(gameId, command);
      }),
    hostAction: (gameId, fn) =>
      store.withGameLock(gameId, async () => {
        const state = await store.load(gameId);
        if (!state) throw new HttpError(404, "game not found or not started");
        const out = await fn(state);
        controls.delete(gameId);
        bots.delete(gameId);
        botSeen.delete(gameId);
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
    async lastCalls() {
      for (const gameId of new Set([...holding].map((k) => k.split("\0")[0]!))) {
        // Within one decision of the deadline (BRAIN_MS) but not past it: no running deadline (a pause) never calls.
        if ((await brainBudget(gameId)) < BRAIN_MS) await decideAgain(gameId, () => true).catch((err: unknown) => app.log.error({ err, gameId }, "a bot's last call failed"));
      }
    },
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
          const chatMsg = isBinary ? null : chatPart(String(data));
          const parsed = isBinary ? { ok: false as const, reason: "messages must be text" } : parseClientMessage(String(data), conn.player);
          const msgId = chatMsg ? chatMsg.id : parsed.id;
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
                const r = await chat.post(gameId, state, conn.player, req.value, await botsRead(gameId, state));
                if (!r.ok) return reply({ rejected: true, reason: r.reason, ...id });
                reply({ ok: true, ...id });
                deliver(gameId, r.value.message, r.value.notice);
                // After the lock: bots read it and may answer (never awaited here, as the gate may post in the lock).
                return track(hearChat(gameId, r.value.message, false).catch((err: unknown) => app.log.error({ err, gameId }, "bots hearing chat failed")));
              }
              if (!parsed.ok) return reply({ rejected: true, reason: parsed.reason, ...id });
              const state = await store.load(gameId);
              if (!state) return reply({ rejected: true, reason: "game not found", ...id });
              if ((await controlRows(gameId)).standIns.includes(conn.player)) {
                return reply({ rejected: true, reason: "a bot is playing your seat; take it back first", ...id });
              }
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
