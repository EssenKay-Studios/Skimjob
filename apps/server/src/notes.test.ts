// Per-seat notes (M2-10): the "last seen" seq for "while you were away" (design
// §13) and the case board's pins (design §15.3, §15.4).
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { WebSocket } from "ws";
import { SESSION_COOKIE } from "./auth";
import { fakeClock } from "./clock";
import type { Db } from "./db";
import type { LobbyView } from "./lobby";
import { topSeq, type SeatNotes } from "./notes";
import { buildServer } from "./server";
import { PIN_RATE, PINS_MAX } from "./settings";
import { createGameStore, type GameStore } from "./store";
import { testDb } from "./testkit";

const clock = fakeClock(Date.UTC(2026, 10, 2));
let db: Db;
let app: FastifyInstance;
let store: GameStore;
beforeAll(async () => {
  db = await testDb();
  store = createGameStore(db);
  app = buildServer({ db, clock, store });
  await app.ready();
}, 30_000);
afterAll(async () => {
  await app.close();
  await db.close();
});

const call = async (method: "GET" | "POST" | "PATCH", url: string, who: string | null, payload?: Record<string, unknown>) => {
  const res = await app.inject({ method, url, ...(payload ? { payload } : {}), cookies: who ? { [SESSION_COOKIE]: who } : {} });
  return { status: res.statusCode, body: res.json() as Record<string, unknown>, session: res.cookies.find((c) => c.name === SESSION_COOKIE)?.value ?? null };
};

/** A started game: `people` humans (host first) and two bots. */
async function startGame(people: number) {
  const host = (await call("POST", "/auth/guest", null, { nickname: "Host" })).session!;
  const game = (await call("POST", "/games", host, { settings: {} })).body as unknown as LobbyView;
  const sessions = [host];
  for (let i = 1; i < people; i++) sessions.push((await call("POST", `/invites/${game.inviteCode}/join`, null, { nickname: `Guest ${i}` })).session!);
  await call("POST", `/games/${game.id}/bots`, host, {});
  await call("POST", `/games/${game.id}/bots`, host, {});
  const started = (await call("POST", `/games/${game.id}/start`, host)).body as unknown as LobbyView;
  const humans = [];
  for (const who of sessions) {
    const view = (await call("GET", `/games/${game.id}`, who)).body as unknown as LobbyView;
    humans.push({ who, player: view.seats.find((s) => s.you)!.playerId! });
  }
  const bots = started.seats.filter((s) => s.bot).map((s) => s.playerId!);
  return { id: game.id, humans, bots, lobbyCode: game.inviteCode };
}

const notes = async (id: string, who: string) => (await call("GET", `/games/${id}/notes`, who)).body as unknown as SeatNotes;

describe("last seen seq (design §13, while you were away)", () => {
  it("starts at -1, only moves forward, and never past the seat's own view", async () => {
    const { id, humans } = await startGame(2);
    const [a, b] = humans;
    expect(await notes(id, a!.who)).toEqual({ lastSeen: -1, pins: [] });
    const top = topSeq((await store.load(id))!, a!.player);
    expect(top).toBeGreaterThan(0);

    expect((await call("PATCH", `/games/${id}/notes/seen`, a!.who, { seq: 2 })).body).toEqual({ lastSeen: 2 });
    // Backwards (another tab, a stale page) is ignored.
    expect((await call("PATCH", `/games/${id}/notes/seen`, a!.who, { seq: 1 })).body).toEqual({ lastSeen: 2 });
    // Past the view: capped, so the mark never counts events this seat can't see.
    expect((await call("PATCH", `/games/${id}/notes/seen`, a!.who, { seq: 10_000 })).body).toEqual({ lastSeen: top });
    expect((await notes(id, a!.who)).lastSeen).toBe(top);
    // Per seat.
    expect((await notes(id, b!.who)).lastSeen).toBe(-1);
  });

  it("refuses bad seqs, strangers and lobby games", async () => {
    const { id, humans } = await startGame(1);
    for (const seq of ["3", 1.5, -2, null]) expect((await call("PATCH", `/games/${id}/notes/seen`, humans[0]!.who, { seq })).status).toBe(400);
    expect((await call("GET", `/games/${id}/notes`, null)).status).toBe(401);
    const stranger = (await call("POST", "/auth/guest", null, { nickname: "Nosy" })).session!;
    expect((await call("GET", `/games/${id}/notes`, stranger)).status).toBe(404);
    expect((await call("PATCH", `/games/${id}/notes/seen`, stranger, { seq: 0 })).status).toBe(404);

    const host = (await call("POST", "/auth/guest", null, { nickname: "Host" })).session!;
    const lobby = (await call("POST", "/games", host, { settings: {} })).body as unknown as LobbyView;
    expect((await call("GET", `/games/${lobby.id}/notes`, host)).status).toBe(404);
  });
});

describe("no notes on players (#378, design §15.3)", () => {
  it("has no note route and no notes in GET /notes: pins on a player replace them", async () => {
    const { id, humans } = await startGame(2);
    const [a, b] = humans;
    expect((await call("PATCH", `/games/${id}/notes/board`, a!.who, { subject: b!.player, note: "x" })).status).toBe(404);
    expect(Object.keys(await notes(id, a!.who)).sort()).toEqual(["lastSeen", "pins"]);
  });
});

describe("case board pins (design §15.4)", () => {
  it("keeps the seat's pinned ids across reads, private to the seat", async () => {
    const { id, humans } = await startGame(2);
    const [a, b] = humans;
    const put = (who: string, payload: unknown) => app.inject({ method: "PUT", url: `/games/${id}/notes/pins`, payload: payload as object, cookies: { [SESSION_COOKIE]: who } });
    // A lead on nobody yet, and a lead pinned on a player (`leadId:playerId`).
    expect((await put(a!.who, { pins: ["r4.room.vault", "r4.haul:p2"] })).json()).toEqual({ pins: ["r4.room.vault", "r4.haul:p2"] });
    expect((await notes(id, a!.who)).pins).toEqual(["r4.room.vault", "r4.haul:p2"]);
    // A change replaces the list; unpinning everything empties it.
    await put(a!.who, { pins: ["r4.haul:p2"] });
    expect((await notes(id, a!.who)).pins).toEqual(["r4.haul:p2"]);
    expect((await notes(id, b!.who)).pins).toEqual([]);
    await put(a!.who, { pins: [] });
    expect((await notes(id, a!.who)).pins).toEqual([]);
  });

  it("refuses bad lists, extra fields, strangers and the signed out", async () => {
    const { id, humans } = await startGame(1);
    const put = (who: string | null, payload: unknown) => app.inject({ method: "PUT", url: `/games/${id}/notes/pins`, payload: payload as object, cookies: who ? { [SESSION_COOKIE]: who } : {} });
    const who = humans[0]!.who;
    for (const pins of ["x", [1], ["has space"], ["a", "a"], [""], ["x".repeat(81)], Array.from({ length: PINS_MAX + 1 }, (_, i) => `p${i}`)]) {
      expect((await put(who, { pins })).statusCode, JSON.stringify(pins).slice(0, 40)).toBe(400);
    }
    expect((await put(who, { pins: [], extra: 1 })).statusCode).toBe(400);
    expect((await put(who, { pins: Array.from({ length: PINS_MAX }, (_, i) => `p${i}`) })).statusCode).toBe(200);
    expect((await put(null, { pins: [] })).statusCode).toBe(401);
    const stranger = (await call("POST", "/auth/guest", null, { nickname: "Nosy" })).session!;
    expect((await put(stranger, { pins: [] })).statusCode).toBe(404);
  });
});

describe("write limits (follow-up #114)", () => {
  it("allows PIN_RATE.writes pin changes per window per seat, then 429 until the window passes", async () => {
    const { id, humans } = await startGame(2);
    const [a, b] = humans;
    const pin = (who: string) => app.inject({ method: "PUT", url: `/games/${id}/notes/pins`, payload: { pins: [] }, cookies: { [SESSION_COOKIE]: who } });
    for (let i = 0; i < PIN_RATE.writes; i++) expect((await pin(a!.who)).statusCode).toBe(200);
    expect((await pin(a!.who)).statusCode).toBe(429);
    // Per seat: the other seat is not slowed down.
    expect((await pin(b!.who)).statusCode).toBe(200);
    clock.advance(PIN_RATE.windowMs + 1);
    expect((await pin(a!.who)).statusCode).toBe(200);
  });
});
