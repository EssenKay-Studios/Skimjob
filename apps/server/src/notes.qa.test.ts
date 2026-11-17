// QA (M2-10, PR #46): hostile calls to the per-seat notes routes — the "last
// seen" seq (design §13). The case board pins have their own QA (pins.qa.test.ts).
import type { FastifyInstance } from "fastify";
import { handleCommand, type GameState, type SystemCommand } from "@skimjob/engine";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SESSION_COOKIE } from "./auth";
import { fakeClock } from "./clock";
import type { Db } from "./db";
import type { LobbyView } from "./lobby";
import { topSeq, type SeatNotes } from "./notes";
import { buildServer } from "./server";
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

type Method = "GET" | "POST" | "PATCH";
const call = async (method: Method, url: string, who: string | null, payload?: unknown) => {
  const res = await app.inject({ method, url, ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}), cookies: who ? { [SESSION_COOKIE]: who } : {} });
  return { status: res.statusCode, body: res.json() as Record<string, unknown>, session: res.cookies.find((c) => c.name === SESSION_COOKIE)?.value ?? null, type: res.headers["content-type"] };
};
/** A raw body with a chosen content type. */
const raw = async (method: Method, url: string, who: string, body: string, contentType: string | null) => {
  const res = await app.inject({ method, url, payload: body, headers: contentType ? { "content-type": contentType } : {}, cookies: { [SESSION_COOKIE]: who } });
  return res.statusCode;
};

/** A started game: `people` humans (host first) and `bots` bots. */
async function startGame(people: number, bots = 0) {
  const host = (await call("POST", "/auth/guest", null, { nickname: "Host" })).session!;
  const game = (await call("POST", "/games", host, { settings: {} })).body as unknown as LobbyView;
  const sessions = [host];
  for (let i = 1; i < people; i++) sessions.push((await call("POST", `/invites/${game.inviteCode}/join`, null, { nickname: `Guest ${i}` })).session!);
  for (let i = 0; i < bots; i++) expect((await call("POST", `/games/${game.id}/bots`, host, {})).status).toBeLessThan(300);
  const started = await call("POST", `/games/${game.id}/start`, host);
  expect(started.status).toBeLessThan(300);
  const humans = [];
  for (const who of sessions) {
    const view = (await call("GET", `/games/${game.id}`, who)).body as unknown as LobbyView;
    humans.push({ who, player: view.seats.find((s) => s.you)!.playerId! });
  }
  const botIds = (started.body as unknown as LobbyView).seats.filter((s) => s.bot).map((s) => s.playerId!);
  return { id: game.id, humans, bots: botIds };
}
const notes = async (id: string, who: string) => (await call("GET", `/games/${id}/notes`, who)).body as unknown as SeatNotes;
const seen = (id: string, who: string, payload: unknown) => call("PATCH", `/games/${id}/notes/seen`, who, payload);

/** Plays the game on the server with system commands only (default moves, skipped meetings) until `stop` or the end. */
async function playOn(id: string, stop: (s: GameState) => boolean = () => false): Promise<GameState> {
  let s = (await store.load(id))!;
  for (let guard = 0; guard < 400 && s.phase.kind !== "ended" && !stop(s); guard++) {
    const p = s.phase;
    let cmd: SystemCommand;
    if (p.kind === "planning") cmd = { type: "advance", deadline: { kind: "round", round: p.round } };
    else if (p.kind === "alibi") cmd = { type: "advance", deadline: { kind: "alibi", round: p.round } }; // design §10
    else if (p.kind === "result") cmd = { type: "advance", deadline: { kind: "result", round: p.round } };
    else if (p.kind === "awaitingMeeting" && !s.scheduledMeeting) cmd = { type: "scheduleMeeting", meetingId: p.meetingId, slot: `qa-${p.meetingId}` };
    else if (p.kind === "awaitingMeeting") cmd = { type: "advance", deadline: { kind: "openMeeting", meetingId: s.scheduledMeeting!.meetingId } };
    else if (p.kind === "meeting") cmd = { type: "advance", deadline: { kind: "closeMeeting", meetingId: p.meetingId } };
    else if (p.kind === "shakedownPending") cmd = { type: "advance", deadline: { kind: "resolveShakedown", meetingId: p.meetingId } };
    else throw new Error(`unexpected phase ${p.kind}`);
    const r = handleCommand(s, cmd);
    if (!r.ok) throw new Error(`${cmd.type}: ${r.reason}`);
    s = await store.append(id, r.events);
  }
  return s;
}

describe("QA: another seat, another game, not seated (design §15.3, §13)", () => {
  it("a seat can only ever read and write its own last seen, by game", async () => {
    const g1 = await startGame(3);
    const g2 = await startGame(2, 1);
    const [a, b] = g1.humans;
    const [x, y] = g2.humans;
    expect((await seen(g1.id, a!.who, { seq: 3 })).body).toEqual({ lastSeen: 3 });

    expect((await notes(g1.id, b!.who)).lastSeen).toBe(-1);

    // A seat in game 2 asking about game 1 (same player ids p1, p2, …): not found, both ways.
    for (const who of [x!.who, y!.who]) {
      expect((await call("GET", `/games/${g1.id}/notes`, who)).status).toBe(404);
      expect((await seen(g1.id, who, { seq: 0 })).status).toBe(404);
    }
    expect((await notes(g1.id, a!.who)).lastSeen).toBe(3);
  });

  it("not signed in, a forged session, a stranger, a lobby game, unknown and non-uuid ids", async () => {
    const g = await startGame(2, 1);
    const [a, b] = g.humans;
    const stranger = (await call("POST", "/auth/guest", null, { nickname: "Nosy" })).session!;
    for (const url of [`/games/${g.id}/notes`]) {
      expect((await call("GET", url, null)).status).toBe(401);
      expect((await call("GET", url, "not-a-real-session")).status).toBe(401);
      expect((await call("GET", url, stranger)).status).toBe(404);
    }
    expect((await seen(g.id, stranger, { seq: 0 })).status).toBe(404);
    for (const id of ["00000000-0000-0000-0000-000000000000", "nope", "'; drop table seats; --", "%00", "..%2F..%2Fhealth"]) {
      expect((await call("GET", `/games/${id}/notes`, a!.who)).status).toBe(404);
      expect((await seen(id, a!.who, { seq: 0 })).status).toBe(404);
    }
    // A seat in a game that hasn't started has no notes yet.
    const host = (await call("POST", "/auth/guest", null, { nickname: "Host" })).session!;
    const lobby = (await call("POST", "/games", host, { settings: {} })).body as unknown as LobbyView;
    expect((await seen(lobby.id, host, { seq: 0 })).status).toBe(404);
    // Nothing was written by any of it.
    expect(await notes(g.id, a!.who)).toEqual({ lastSeen: -1, pins: [] });
  });
});

describe("QA: bad bodies are 4xx, never 500 or a write", () => {
  it("bad JSON, wrong content types, arrays, null, strings, huge bodies", async () => {
    const g = await startGame(2, 1);
    const [a, b] = g.humans;
    for (const path of ["seen"]) {
      const url = `/games/${g.id}/notes/${path}`;
      for (const [body, type] of [
        ["{", "application/json"],
        ['{"seq": 1,}', "application/json"],
        ["", "application/json"],
        ["null", "application/json"],
        ["[]", "application/json"],
        ['"seq"', "application/json"],
        ["42", "application/json"],
        ["seq=1", "application/x-www-form-urlencoded"],
        ["seq=1", "text/plain"],
        ["<seq>1</seq>", "application/xml"],
        ['{"seq":1}', null],
      ] as const) {
        const status = await raw("PATCH", url, a!.who, body, type);
        expect(status, `${path} ${type} ${body}`).toBeGreaterThanOrEqual(400);
        expect(status, `${path} ${type} ${body}`).toBeLessThan(500);
      }
      // Far past any body limit.
      const huge = await raw("PATCH", url, a!.who, JSON.stringify({ seq: 1, subject: b!.player, note: "x".repeat(2_000_000) }), "application/json");
      expect(huge).toBe(413);
    }
    for (const seq of [Number.MAX_SAFE_INTEGER + 1, 1e308, -1e308, "1", true, [1], { n: 1 }, 2.000001]) expect((await seen(g.id, a!.who, { seq })).status, String(seq)).toBe(400);
    expect(await notes(g.id, a!.who)).toEqual({ lastSeen: -1, pins: [] });
  });

  it("-1 is allowed (and changes nothing); a seq only ever grows, also under a race", async () => {
    const g = await startGame(2, 1);
    const [a] = g.humans;
    expect((await seen(g.id, a!.who, { seq: -1 })).body).toEqual({ lastSeen: -1 });
    const top = topSeq((await store.load(g.id))!, a!.player);
    const seqs = Array.from({ length: 30 }, (_, i) => i % (top + 1));
    const results = await Promise.all(seqs.map((seq) => seen(g.id, a!.who, { seq })));
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect((await notes(g.id, a!.who)).lastSeen).toBe(Math.max(...seqs));
  });
});

describe("QA: last seen after the game ends", () => {
  it("after the end: last seen still reads and writes, and caps at the (same) view", async () => {
    const g = await startGame(3);
    const [a, b] = g.humans;
    const mid = await playOn(g.id, (s) => s.round >= 2);
    const midTop = topSeq(mid, a!.player);
    expect((await seen(g.id, a!.who, { seq: midTop })).body).toEqual({ lastSeen: midTop });
    const end = await playOn(g.id);
    expect(end.phase.kind).toBe("ended");
    const endTop = topSeq(end, a!.player);
    expect(endTop).toBeGreaterThan(midTop);
    // The mark set before the end still points into the same numbering (the reveal is apart).
    expect((await notes(g.id, a!.who)).lastSeen).toBe(midTop);
    expect((await seen(g.id, a!.who, { seq: 1e9 })).body).toEqual({ lastSeen: endTop });
  }, 60_000);
});
