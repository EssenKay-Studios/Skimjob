// Per-seat notes the server keeps outside the engine log (M2-10):
//
// - "Last seen" (design §13, "while you were away"): the highest view `seq`
//   the seat has seen, in `seats.last_seen_seq` (-1: never). The client reads
//   it on return to build its recap from `eventsSince(view, lastSeen)`, and
//   moves it forward as the player looks. It only ever moves forward, and never
//   past the seat's own view (a view's seq counts only what that player can
//   see, so it says nothing about others' hidden events).
// - The case board's pins (design §15.3, §15.4): the seat's own, each a lead,
//   on a player or on nobody yet. Only that seat can read them; never sent over
//   the live channel, never in the engine log and never in the end-of-game reveal.
//
// Routes (signed in, seated in a started game, else 401 / 404):
//   GET   /games/:id/notes        → { lastSeen, pins }
//   PATCH /games/:id/notes/seen   { seq } → { lastSeen }
//   PUT   /games/:id/notes/pins   { pins } → { pins }   (design §15.4: `leadId`, or `leadId:playerId` for a pin on a player)
import type { FastifyInstance, FastifyRequest } from "fastify";
import { viewFor, type GameState, type PlayerId } from "@skimjob/engine";
import type { Sessions } from "./auth";
import type { Db } from "./db";
import { HttpError, playerIdOf } from "./lobby";
import type { Clock } from "./clock";
import { PIN_ID_PATTERN, PIN_RATE, PINS_MAX, SEEN_RATE } from "./settings";
import type { GameStore } from "./store";

export interface SeatNotes {
  /** The highest view seq this seat has seen; -1 if it never opened the game. */
  readonly lastSeen: number;
  /** This seat's pins (design §15.4): a lead id, or `leadId:playerId` for a lead pinned on a player. */
  readonly pins: readonly string[];
}

type Result<T> = { ok: true; value: T } | { ok: false; reason: string };

/** A pin list from the client: at most PINS_MAX distinct ids, each PIN_ID_PATTERN. design §15.4 */
function parsePins(body: unknown): Result<string[]> {
  const raw = typeof body === "object" && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  if (!raw || Object.keys(raw).some((k) => k !== "pins") || !Array.isArray(raw.pins)) return { ok: false, reason: "expected { pins: [ids] }" };
  const pins = raw.pins as unknown[];
  if (pins.length > PINS_MAX) return { ok: false, reason: `at most ${PINS_MAX} pins` };
  if (!pins.every((p): p is string => typeof p === "string" && PIN_ID_PATTERN.test(p))) return { ok: false, reason: "pins must be lead or fact ids" };
  if (new Set(pins).size !== pins.length) return { ok: false, reason: "pins must be distinct" };
  return { ok: true, value: pins };
}

/** The highest seq in `player`'s view (-1 for an empty one). The ledger and case file share one gap-free seq. */
export const topSeq = (state: GameState, player: PlayerId): number => {
  const view = viewFor(state, player);
  return view.ledger.length + view.caseFile.length - 1;
};

/**
 * A per-key sliding-window limit (memory only): `allow(key)` is false once `limit.writes`
 * were allowed for that key within `limit.windowMs`. Keys with nothing in the window are swept.
 */
function rateLimiter(clock: Clock, limit: { readonly writes: number; readonly windowMs: number }) {
  const recent = new Map<string, number[]>();
  let lastSweep = clock.now();
  return {
    allow(key: string): boolean {
      const now = clock.now();
      if (now - lastSweep >= limit.windowMs) {
        lastSweep = now;
        for (const [k, times] of recent) if (times.every((t) => t <= now - limit.windowMs)) recent.delete(k);
      }
      const times = (recent.get(key) ?? []).filter((t) => t > now - limit.windowMs);
      if (times.length >= limit.writes) return false;
      recent.set(key, [...times, now]);
      return true;
    },
    tracked: () => recent.size,
  };
}

export function notesRoutes(app: FastifyInstance, db: Db, store: GameStore, s: Sessions, clock: Clock): void {
  const seenRate = rateLimiter(clock, SEEN_RATE);
  const pinRate = rateLimiter(clock, PIN_RATE);
  /** The caller's seat in a started game, and its state; 401 / 404 otherwise. */
  const seat = async (req: FastifyRequest<{ Params: { id: string } }>): Promise<{ gameId: string; player: PlayerId; state: GameState }> => {
    const user = await s.user(req);
    if (!user) throw new HttpError(401, "not signed in");
    const gameId = req.params.id;
    const player = await playerIdOf(db, gameId, user.id);
    const state = player ? await store.load(gameId) : null;
    if (!player || !state) throw new HttpError(404, "game not found or not started");
    return { gameId, player, state };
  };

  const lastSeenOf = async (gameId: string, player: PlayerId): Promise<number> => {
    const [row] = await db.query<{ last_seen_seq: number }>("select last_seen_seq from seats where game_id = $1 and player_id = $2", [gameId, player]);
    return row?.last_seen_seq ?? -1;
  };

  const pinsOf = async (gameId: string, player: PlayerId): Promise<string[]> => {
    const [row] = await db.query<{ pins: string[] }>("select pins from seats where game_id = $1 and player_id = $2", [gameId, player]);
    return row?.pins ?? [];
  };

  app.get<{ Params: { id: string } }>("/games/:id/notes", async (req): Promise<SeatNotes> => {
    const { gameId, player } = await seat(req);
    return { lastSeen: await lastSeenOf(gameId, player), pins: await pinsOf(gameId, player) };
  });

  app.put<{ Params: { id: string } }>("/games/:id/notes/pins", async (req) => {
    const { gameId, player } = await seat(req);
    if (!pinRate.allow(`${gameId}\0${player}`)) throw new HttpError(429, "slow down: too many changes to your pins");
    const parsed = parsePins(req.body);
    if (!parsed.ok) throw new HttpError(400, parsed.reason);
    await db.query("update seats set pins = $3::jsonb where game_id = $1 and player_id = $2", [gameId, player, JSON.stringify(parsed.value)]);
    return { pins: parsed.value };
  });

  app.patch<{ Params: { id: string } }>("/games/:id/notes/seen", async (req) => {
    const { gameId, player, state } = await seat(req);
    if (!seenRate.allow(`${gameId}\0${player}`)) throw new HttpError(429, "slow down: too many updates");
    const seq = (req.body as { seq?: unknown } | null)?.seq;
    if (!Number.isSafeInteger(seq) || (seq as number) < -1) throw new HttpError(400, "seq must be a whole number");
    // Never past what this seat can see, and never backwards (two tabs may race).
    const capped = Math.min(seq as number, topSeq(state, player));
    const [row] = await db.query<{ last_seen_seq: number }>(
      "update seats set last_seen_seq = greatest(last_seen_seq, $3) where game_id = $1 and player_id = $2 returning last_seen_seq",
      [gameId, player, capped],
    );
    return { lastSeen: row?.last_seen_seq ?? capped };
  });
}
