// The Skip: every person taps to skip the rest of a window's timer. design §17.3, §16, §14, §18
import type { GameState } from "@skimjob/engine";
import type { FastifyInstance } from "fastify";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { WebSocket } from "ws";
import { SESSION_COOKIE } from "./auth";
import { fakeClock, type FakeClock } from "./clock";
import type { Db } from "./db";
import type { Control, ServerMessage } from "./live";
import type { LobbyView } from "./lobby";
import { buildServer } from "./server";
import type { LobbySettings } from "./settings";
import { createGameStore, type GameStore } from "./store";
import { testDb } from "./testkit";

const quick = { interval: 1, timeout: 5000 };
const HOUR: Partial<LobbySettings> = { sessionLength: "1h", roleList: "possible" };

let db: Db;
let clock: FakeClock;
let store: GameStore;
let app: FastifyInstance;

/** A server on the shared database, as a fresh process would build it (its own store and memory). */
async function boot() {
  store = createGameStore(db);
  app = buildServer({ db, clock, store, gameSeed: () => "skip-seed" });
  await app.ready();
}
beforeAll(async () => {
  db = await testDb();
  clock = fakeClock(Date.UTC(2026, 10, 3, 9));
  await boot();
}, 30_000);
afterEach(async () => {
  await db.query("delete from deadlines");
  await db.query("update games set status = 'ended' where status = 'running'");
});
afterAll(async () => {
  await app.close();
  await db.close();
});

const req = async (method: "POST" | "GET", url: string, who: string | null, payload?: Record<string, unknown>) => {
  const res = await app.inject({ method, url, ...(payload ? { payload } : {}), cookies: who ? { [SESSION_COOKIE]: who } : {} });
  return { status: res.statusCode, body: res.json() as LobbyView, session: res.cookies.find((c) => c.name === SESSION_COOKIE)?.value ?? null };
};

interface Seat {
  readonly who: string;
  readonly player: string;
  readonly seat: number;
}
/** The host, `guests` people and `bots` bots, started. */
async function startGame(guests: number, bots = 0, settings: Partial<LobbySettings> = HOUR) {
  const host = (await req("POST", "/auth/guest", null, { nickname: "Host" })).session!;
  const game = (await req("POST", "/games", host, { settings })).body;
  const sessions = [host];
  for (let i = 0; i < guests; i++) sessions.push((await req("POST", `/invites/${game.inviteCode}/join`, null, { nickname: `Guest ${i}` })).session!);
  for (let i = 0; i < bots; i++) await req("POST", `/games/${game.id}/bots`, host);
  await req("POST", `/games/${game.id}/start`, host);
  return { id: game.id, seats: await seatsOf(game.id, sessions) };
}
async function seatsOf(id: string, sessions: readonly string[]): Promise<Seat[]> {
  const out: Seat[] = [];
  for (const who of sessions) {
    const me = (await req("GET", `/games/${id}`, who)).body.seats.find((x) => x.you)!;
    out.push({ who, player: me.playerId!, seat: me.seat });
  }
  return out;
}

const load = async (id: string): Promise<GameState> => (await store.load(id))!;
const keys = async (id: string) => (await db.query<{ key: string }>("select key from deadlines where game_id = $1 order by key", [id])).map((r) => r.key);
/** Jumps the clock to the next unpaused deadline and ticks. */
async function step(id: string) {
  const [next] = await db.query<{ due: number }>("select (extract(epoch from due_at) * 1000)::float8 as due from deadlines where game_id = $1 and paused_at is null order by due_at limit 1", [id]);
  if (!next) throw new Error("no deadline pending");
  clock.advance(Math.max(0, Math.round(Number(next.due)) - clock.now()));
  return app.scheduler.tick();
}
/** Steps the deadlines until the game is in `kind`. */
async function until(id: string, kind: GameState["phase"]["kind"]) {
  for (let i = 0; i < 30 && (await load(id)).phase.kind !== kind; i++) await step(id);
  expect((await load(id)).phase.kind).toBe(kind);
}

class Client {
  readonly raw: string[] = [];
  private n = 0;
  ws!: WebSocket;
  static async open(gameId: string, who: string) {
    const c = new Client();
    c.ws = await app.injectWS(`/games/${gameId}/ws`, { headers: { cookie: `${SESSION_COOKIE}=${who}` } }, { onInit: (ws) => ws.on("message", (d) => c.raw.push(String(d))) });
    await vi.waitFor(() => expect(c.messages.some((m) => "presence" in m)).toBe(true), quick);
    return c;
  }
  get messages(): ServerMessage[] {
    return this.raw.map((t) => JSON.parse(t) as ServerMessage);
  }
  control(): Control {
    return this.messages.flatMap((m) => ("control" in m ? [m.control] : [])).at(-1)!;
  }
  async send(msg: Record<string, unknown>): Promise<ServerMessage> {
    const id = `m${++this.n}`;
    this.ws.send(JSON.stringify({ ...msg, id }));
    let reply: ServerMessage | undefined;
    await vi.waitFor(() => {
      reply = this.messages.find((m) => "id" in m && m.id === id);
      expect(reply).toBeDefined();
    }, quick);
    return reply!;
  }
  /** Taps (or takes back) the Skip of `window`: by default the one this socket was last shown. */
  async tap(on = true, window?: string) {
    if (window === undefined) await this.barrier(); // the latest view first, as a player taps what they see
    return this.send({ skip: { window: window ?? this.control().skip?.window ?? "none", tap: on } });
  }
  barrier() {
    return this.send({});
  }
}
const lobbyMove = { type: "submitMove", move: { room: "lobby", duffel: 1, pocket: 0 } };
const ok = { ok: true };

describe("Skip in the result window (design §17.3, §9.3)", () => {
  it("one tap skips nothing; every person's tap closes it now with its deadline's command; the taps clear for the next window", async () => {
    const { id, seats } = await startGame(2);
    const [host, guest, third] = await Promise.all(seats.map((s) => Client.open(id, s.who))) as [Client, Client, Client];
    await until(id, "result");
    await host.barrier();
    // The result window owes no act: the Skip shows at once, for every person.
    expect(host.control().skip).toEqual({ window: "result:1", tapped: [], of: 3 });
    expect(await host.tap()).toMatchObject(ok);
    expect(await third.tap()).toMatchObject(ok);
    await guest.barrier();
    expect(guest.control().skip).toMatchObject({ tapped: [seats[0]!.player, seats[2]!.player], of: 3 });
    expect((await load(id)).phase).toEqual({ kind: "result", round: 1 });
    expect(await keys(id)).toEqual(["result:1"]);
    // A tap can be taken back, and given again.
    expect(await host.tap(false)).toMatchObject(ok);
    await guest.barrier();
    expect(guest.control().skip).toMatchObject({ tapped: [seats[2]!.player], of: 3 });
    expect(await host.tap()).toMatchObject(ok);
    const at = clock.now();
    expect(await guest.tap()).toMatchObject(ok);
    // The window closed now, as `result:1` would have: the next round's planning, re-planned from now.
    const s = await load(id);
    expect(s.phase).toEqual({ kind: "planning", round: 2 });
    expect(s.log.some((e) => e.type === "roundStarted" && e.round === 2)).toBe(true);
    expect(clock.now()).toBe(at);
    expect(await keys(id)).toEqual(["round:2"]);
    // Planning owes moves: no Skip (hidden), and a tap is refused.
    await host.barrier();
    expect(host.control().skip).toBeNull();
    expect(await host.tap()).toMatchObject({ rejected: true, reason: "nothing to skip now" });
    // Once both lock in, the new window shows the Skip with no taps: the result window's taps don't carry over.
    for (const c of [host, guest, third]) await c.send({ cmd: lobbyMove });
    await host.barrier();
    expect(host.control().skip).toMatchObject({ tapped: [], of: 3 });
    expect(await host.tap()).toMatchObject(ok);
    expect((await load(id)).phase).toEqual({ kind: "planning", round: 2 });
  });

  it("refuses what isn't a tap", async () => {
    const { id, seats } = await startGame(2);
    const host = await Client.open(id, seats[0]!.who);
    await until(id, "result");
    expect(await host.send({ skip: true })).toMatchObject({ rejected: true, reason: "expected { skip: { window, tap } }" });
    expect(await host.send({ skip: { window: "result:1", tap: "yes" } })).toMatchObject({ rejected: true, reason: "expected { skip: { window, tap } }" });
  });
});

describe("Skip waits for every required act (design §17.3)", () => {
  it("planning: hidden until every seat has locked in (bots lock in after the people); then all taps resolve the round now, the early end with it", async () => {
    const { id, seats } = await startGame(1, 2);
    const [host, guest] = await Promise.all(seats.map((s) => Client.open(id, s.who))) as [Client, Client];
    await host.send({ cmd: lobbyMove });
    await host.barrier();
    expect(host.control().skip).toBeNull();
    expect(await host.tap()).toMatchObject({ rejected: true, reason: "nothing to skip now" });
    await guest.send({ cmd: lobbyMove });
    await app.live.botsIdle();
    await host.barrier();
    // Bots never tap and are never waited for: two people must.
    expect(host.control().skip).toMatchObject({ tapped: [], of: 2 });
    expect(await keys(id)).toEqual(["round:1", "roundEarly:1"]);
    await host.tap();
    expect((await load(id)).resolvedRound).toBe(0);
    await guest.tap();
    const s = await load(id);
    expect(s.resolvedRound).toBe(1);
    expect(s.phase).toEqual({ kind: "alibi", round: 1 });
    // The alibi window owes the alibis: hidden again, and the planning taps are gone.
    await host.barrier();
    expect(host.control().skip).toBeNull();
    expect(await keys(id)).toEqual(["alibi:1"]);
  });

  it("the alibi window: once everyone has posted, every person's tap closes it", async () => {
    const { id, seats } = await startGame(2);
    const cs = await Promise.all(seats.map((s) => Client.open(id, s.who)));
    await until(id, "alibi");
    for (const c of cs.slice(0, 2)) await c.send({ cmd: { type: "postAlibi", round: 1, room: "lobby" } });
    await cs[0]!.barrier();
    expect(cs[0]!.control().skip).toBeNull();
    await cs[2]!.send({ cmd: { type: "postAlibi", round: 1, room: "lobby" } });
    await cs[0]!.barrier();
    expect(cs[0]!.control().skip).toMatchObject({ tapped: [], of: 3 });
    for (const c of cs) await c.tap();
    expect((await load(id)).phase.kind).not.toBe("alibi");
  });
});

describe("a late tap never counts in the next window (design §17.3)", () => {
  it("with several people: a tap for the closed alibi window is refused, and so is taking one back", async () => {
    const { id, seats } = await startGame(2);
    const cs = await Promise.all(seats.map((s) => Client.open(id, s.who)));
    await until(id, "alibi");
    for (const c of cs) await c.send({ cmd: { type: "postAlibi", round: 1, room: "lobby" } });
    await cs[0]!.barrier();
    expect(cs[0]!.control().skip).toMatchObject({ window: "alibi:1" });
    await cs[0]!.tap();
    await until(id, "result"); // its early end closes it
    for (const c of cs) {
      expect(await c.tap(true, "alibi:1")).toMatchObject({ rejected: true, reason: "that window has closed" });
      expect(await c.tap(false, "alibi:1")).toMatchObject({ rejected: true, reason: "that window has closed" });
    }
    await cs[0]!.barrier();
    expect(cs[0]!.control().skip).toEqual({ window: "result:1", tapped: [], of: 3 });
    expect((await load(id)).phase).toEqual({ kind: "result", round: 1 });
  });

  it("with one person (Learn the game): a late tap for the alibi window doesn't skip the result window", async () => {
    const who = (await req("POST", "/auth/guest", null, { nickname: "Kit" })).session!;
    const gameId = (await req("POST", "/games/learn", who, {})).body.id;
    const me = await Client.open(gameId, who);
    await me.send({ cmd: lobbyMove });
    await app.live.botsIdle();
    await me.tap();
    expect((await load(gameId)).phase).toEqual({ kind: "alibi", round: 1 });
    await me.send({ cmd: { type: "postAlibi", round: 1, room: "lobby" } });
    await app.live.botsIdle();
    await until(gameId, "result");
    expect(await me.tap(true, "alibi:1")).toMatchObject({ rejected: true, reason: "that window has closed" });
    expect((await load(gameId)).phase).toEqual({ kind: "result", round: 1 });
    await me.barrier();
    expect(me.control().skip).toEqual({ window: "result:1", tapped: [], of: 1 });
  });
});

describe("Skip and the host controls (design §16)", () => {
  it("while paused the Skip shows but takes no tap and nothing skips; the taps made stay; after resume the last tap skips", async () => {
    const { id, seats } = await startGame(2);
    const [host, guest, third] = await Promise.all(seats.map((s) => Client.open(id, s.who))) as [Client, Client, Client];
    await until(id, "result");
    await host.tap();
    await third.tap();
    expect((await req("POST", `/games/${id}/pause`, seats[0]!.who)).status).toBe(200);
    expect(await guest.tap()).toMatchObject({ rejected: true, reason: "the game is paused" });
    expect(await host.tap(false)).toMatchObject({ rejected: true, reason: "the game is paused" });
    await guest.barrier();
    expect(guest.control().skip).toMatchObject({ tapped: [seats[0]!.player, seats[2]!.player], of: 3 });
    expect(guest.control().pausedAt).not.toBeNull();
    expect((await load(id)).phase).toEqual({ kind: "result", round: 1 });
    expect((await req("POST", `/games/${id}/resume`, seats[0]!.who)).status).toBe(200);
    expect(await guest.tap()).toMatchObject(ok);
    expect((await load(id)).phase).toEqual({ kind: "planning", round: 2 });
  });

  it("a full set of taps made during a pause (a stand-in for the last one) skips on resume", async () => {
    const { id, seats } = await startGame(2);
    const [host, guest] = await Promise.all(seats.slice(0, 2).map((s) => Client.open(id, s.who))) as [Client, Client];
    await until(id, "result");
    await host.tap();
    await guest.tap();
    expect((await req("POST", `/games/${id}/pause`, seats[0]!.who)).status).toBe(200);
    await app.live.hostAction(id, () => db.query("update seats set stand_in = 'cautious', stand_in_round = 1 where game_id = $1 and player_id = $2", [id, seats[2]!.player]));
    expect((await load(id)).phase).toEqual({ kind: "result", round: 1 });
    expect((await req("POST", `/games/${id}/resume`, seats[0]!.who)).status).toBe(200);
    expect((await load(id)).phase).toEqual({ kind: "planning", round: 2 });
  });

  it("after the host's extend the taps still close the window now", async () => {
    const { id, seats } = await startGame(2);
    const [host, guest, third] = await Promise.all(seats.map((s) => Client.open(id, s.who))) as [Client, Client, Client];
    await until(id, "result");
    await host.tap();
    await third.tap();
    expect((await req("POST", `/games/${id}/extend`, seats[0]!.who)).status).toBe(200);
    await guest.barrier();
    expect(guest.control().skip).toMatchObject({ tapped: [seats[0]!.player, seats[2]!.player], of: 3 });
    await guest.tap();
    expect((await load(id)).phase).toEqual({ kind: "planning", round: 2 });
  });

  it("a seat a bot stands in for neither taps nor is waited for; standing one in skips if everyone else has tapped", async () => {
    const { id, seats } = await startGame(2);
    const [host, guest] = await Promise.all(seats.slice(0, 2).map((s) => Client.open(id, s.who))) as [Client, Client];
    const away = await Client.open(id, seats[2]!.who);
    await until(id, "result");
    await host.tap();
    await guest.tap();
    await host.barrier();
    expect(host.control().skip).toMatchObject({ tapped: [seats[0]!.player, seats[1]!.player], of: 3 });
    expect((await load(id)).phase).toEqual({ kind: "result", round: 1 });
    // The host's stand-in (as M2-13 does it, without the two missed rounds): the rest have all tapped.
    await app.live.hostAction(id, () => db.query("update seats set stand_in = 'cautious', stand_in_round = 1 where game_id = $1 and player_id = $2", [id, seats[2]!.player]));
    expect((await load(id)).phase).toEqual({ kind: "planning", round: 2 });
    await host.send({ cmd: lobbyMove });
    await guest.send({ cmd: lobbyMove });
    await app.live.botsIdle();
    await away.barrier();
    expect(away.control().skip).toMatchObject({ tapped: [], of: 2 });
    expect(await away.tap()).toMatchObject({ rejected: true, reason: "a bot is playing your seat; take it back first" });
  });

  it("a person who is offline simply hasn't tapped: no skip", async () => {
    const { id, seats } = await startGame(2);
    const [host, guest] = await Promise.all(seats.slice(0, 2).map((s) => Client.open(id, s.who))) as [Client, Client];
    await until(id, "result");
    await host.tap();
    await guest.tap();
    await host.barrier();
    expect(host.control().skip).toMatchObject({ tapped: [seats[0]!.player, seats[1]!.player], of: 3 });
    expect((await load(id)).phase).toEqual({ kind: "result", round: 1 });
  });
});

describe("Skip in Learn the game (design §14)", () => {
  it("the one person's tap skips: the 10 s early end after their move, and the result window", async () => {
    const who = (await req("POST", "/auth/guest", null, { nickname: "Kit" })).session!;
    const gameId = (await req("POST", "/games/learn", who, {})).body.id;
    const me = await Client.open(gameId, who);
    await me.barrier();
    // No clock on the person and a move owed: nothing to skip.
    expect((await keys(gameId)).filter((k) => !k.startsWith("bot"))).toEqual([]);
    expect(me.control().skip).toBeNull();
    await me.send({ cmd: lobbyMove });
    await app.live.botsIdle();
    await me.barrier();
    expect(me.control().skip).toMatchObject({ tapped: [], of: 1 });
    await me.tap();
    expect((await load(gameId)).phase).toEqual({ kind: "alibi", round: 1 });
    await me.send({ cmd: { type: "postAlibi", round: 1, room: "lobby" } });
    await me.tap();
    await app.live.botsIdle();
    expect((await load(gameId)).phase).toEqual({ kind: "result", round: 1 });
    await me.barrier();
    expect(me.control().skip).toMatchObject({ tapped: [], of: 1 });
    await me.tap();
    expect((await load(gameId)).phase).toEqual({ kind: "planning", round: 2 });
  });
});

describe("Skip across a restart (design §17.3)", () => {
  it("taps are lost with the server's memory: never a skip without every person's tap in this window", async () => {
    const { id, seats } = await startGame(2);
    const [host, guest] = await Promise.all(seats.slice(0, 2).map((s) => Client.open(id, s.who))) as [Client, Client];
    await until(id, "result");
    await host.tap();
    await guest.tap();
    host.ws.terminate();
    guest.ws.terminate();
    await app.close();
    await boot();
    const third = await Client.open(id, seats[2]!.who);
    expect(third.control().skip).toMatchObject({ tapped: [], of: 3 });
    await third.tap();
    expect((await load(id)).phase).toEqual({ kind: "result", round: 1 });
  });
});

describe("Skip shows nothing hidden (design §18)", () => {
  it("every seat gets the same skip, naming only people who tapped; a bot's seat never counts; it is null once the game is over", async () => {
    const { id, seats } = await startGame(1, 2);
    const [host, guest] = await Promise.all(seats.map((s) => Client.open(id, s.who))) as [Client, Client];
    await host.send({ cmd: lobbyMove });
    await guest.send({ cmd: lobbyMove });
    await app.live.botsIdle();
    await host.tap();
    await guest.barrier();
    await host.barrier();
    expect(guest.control()).toEqual(host.control());
    expect(host.control().skip).toMatchObject({ tapped: [seats[0]!.player], of: 2 });
    // It is shown only from public marks: every seat (bots included) has locked in, which the views already say.
    const views = host.messages.flatMap((m) => ("view" in m ? [m.view] : []));
    expect(views.at(-1)!.lockedIn.length).toBe((await load(id)).playerOrder.length);
    expect((await req("POST", `/games/${id}/end`, seats[0]!.who)).status).toBe(200);
    await host.barrier();
    expect(host.control().skip).toBeNull();
  });
});
