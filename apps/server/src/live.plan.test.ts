// Bots plan rooms together in a live game (design §15.2, §17.3, §19.3): one
// after another in the round's plan order, 1–4 s apart on the server's clock,
// each whispering its plan to every other bot and saying it in crew chat; they
// lock in only after every person has (at the latest just before the round's
// deadline), never waiting on each other; a restart carries on; people get
// only DM notices of the whispers; and the LLM reads people's plans and split
// offers.
import { createHash } from "node:crypto";
import { planOrder } from "@skimjob/bots";
import { PHRASES, VOICES } from "@skimjob/content";
import { lockedIn, type GameState } from "@skimjob/engine";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { WebSocket } from "ws";
import { SESSION_COOKIE } from "./auth";
import { fakeClock } from "./clock";
import type { Db } from "./db";
import type { ServerMessage } from "./live";
import { fakeAdapter, fakeReply } from "./llm/fake";
import { llmLayer } from "./llm/layer";
import type { LlmReply } from "./llm/types";
import type { LobbyView } from "./lobby";
import { buildServer } from "./server";
import type { LobbySettings } from "./settings";
import { createGameStore, type GameStore } from "./store";
import { testDb } from "./testkit";
import { TIMINGS } from "./timing";

const quick = { interval: 1, timeout: 5000 };
const T = TIMINGS["1h"];
const clock = fakeClock(Date.UTC(2026, 10, 1));
let db: Db;
let store: GameStore;
/** No LLM configured: bots still plan and talk. */
let app: FastifyInstance;
/** The LLM layer on the fake client: it reads people's plans and offers. */
let reading: FastifyInstance;
let answer: () => LlmReply;
const fake = fakeAdapter(() => answer());
const note = (fields: Record<string, string>): LlmReply => ({ ...fakeReply(""), json: { kind: "none", player: "", room: "", ask: "", coins: "", ...fields } });
let seedN = 0;

const boot = (llm = false) =>
  buildServer({
    db,
    clock,
    store,
    gameSeed: () => `plan-seed-${++seedN}`,
    ...(llm ? { llm: llmLayer({ config: { off: false, model: { provider: "anthropic", model: "claude-haiku-5-5", apiKey: "k" } }, db, adapterFor: () => fake, retryDelayMs: 0, timeoutMs: 50 }) } : {}),
  });
beforeAll(async () => {
  db = await testDb();
  store = createGameStore(db);
  app = boot();
  reading = boot(true);
  await Promise.all([app.ready(), reading.ready()]);
}, 30_000);
afterAll(async () => {
  await Promise.all([app.close(), reading.close()]);
  await db.close();
});
beforeEach(() => {
  answer = () => note({});
});

const call = async (server: FastifyInstance, url: string, who: string | null, payload: Record<string, unknown> = {}) => {
  const res = await server.inject({ method: "POST", url, payload, cookies: who ? { [SESSION_COOKIE]: who } : {} });
  return { status: res.statusCode, body: res.json() as LobbyView, session: res.cookies.find((c) => c.name === SESSION_COOKIE)?.value ?? null };
};

/** A started game: the host, `guests` more people, then `bots` bots. */
async function startGame(server: FastifyInstance, guests: number, bots: number, settings: Partial<LobbySettings> = { sessionLength: "1h" }) {
  const host = (await call(server, "/auth/guest", null, { nickname: "Host" })).session!;
  const game = (await call(server, "/games", host, { settings })).body;
  const people = [host];
  for (let i = 0; i < guests; i++) people.push((await call(server, `/invites/${game.inviteCode}/join`, null, { nickname: `Guest${i}` })).session!);
  for (let i = 0; i < bots; i++) await call(server, `/games/${game.id}/bots`, host);
  await call(server, `/games/${game.id}/start`, host);
  return seated(server, game.id, people);
}
async function seated(server: FastifyInstance, id: string, people: readonly string[]) {
  await server.live.botsIdle();
  const state = (await store.load(id))!;
  const humans: { who: string; player: string; seat: number }[] = [];
  for (const who of people) {
    const res = await server.inject({ method: "GET", url: `/games/${id}`, cookies: { [SESSION_COOKIE]: who } });
    const me = (res.json() as LobbyView).seats.find((s) => s.you)!;
    humans.push({ who, player: me.playerId!, seat: me.seat });
  }
  return { id, humans, bots: state.playerOrder.filter((p) => state.players[p]!.isBot) };
}

const load = async (id: string): Promise<GameState> => (await store.load(id))!;
type Msg = { from_player: string; to_player: string | null; text: string | null; whisper: { kind: string; round: number; room?: string; coins?: number | null } | null };
const messages = (id: string) => db.query<Msg>("select from_player, to_player, text, whisper from chat_messages where game_id = $1 order by n", [id]);
const planWhispers = async (id: string, round = 1) => (await messages(id)).filter((m) => m.to_player !== null && m.whisper?.kind === "plan" && m.whisper.round === round);
const told = async (id: string) =>
  new Map((await db.query<{ player_id: string; bot_plan: { round: number; room: string; coins: number; said: boolean } | null }>("select player_id, bot_plan from seats where game_id = $1", [id])).filter((r) => r.bot_plan).map((r) => [r.player_id, r.bot_plan!]));
const rows = async (id: string) => db.query<{ key: string; due: number }>("select key, (extract(epoch from due_at) * 1000)::float8 as due from deadlines where game_id = $1 order by due_at, key", [id]);
const sha = (t: string) => createHash("sha256").update(t).digest("hex");
/** Runs every row due by `at` (the clock moves there). */
async function until(server: FastifyInstance, at: number) {
  clock.advance(Math.max(0, at - clock.now()));
  await server.scheduler.tick();
  await server.live.botsIdle();
}
/** Runs the bots' plan turns one by one, until every bot has planned. */
async function planAll(server: FastifyInstance, id: string) {
  for (let i = 0; i < 20; i++) {
    const turn = (await rows(id)).find((r) => r.key.startsWith("botPlan:"));
    if (!turn) return;
    await until(server, Math.round(Number(turn.due)));
  }
  throw new Error("the bots never finished planning");
}
const move = { type: "submitMove", move: { room: "rooftop", duffel: 0, pocket: 0 } };
async function send(server: FastifyInstance, id: string, who: string, cmd: unknown) {
  const raw: string[] = [];
  const ws: WebSocket = await server.injectWS(`/games/${id}/ws`, { headers: { cookie: `${SESSION_COOKIE}=${who}` } }, { onInit: (s) => s.on("message", (d) => raw.push(String(d))) });
  await vi.waitFor(() => expect(raw.some((t) => t.includes('"presence"'))).toBe(true), quick);
  ws.send(JSON.stringify({ cmd, id: "m" }));
  await vi.waitFor(() => expect(raw.some((t) => (JSON.parse(t) as { id?: string }).id === "m")).toBe(true), quick);
  ws.close();
}
/** The catalog's lines of `kind` in every voice, as patterns, slots as wildcards. */
const linesOf = (kind: "plan" | "going" | "deal" | "nodeal") => VOICES.flatMap((v) => PHRASES[v.id][kind]).map((l) => new RegExp(`^${l.replace(/[.*+?^$()|[\]\\!]/g, "\\$&").replace(/\{room\}|\{n\}/g, ".+")}$`));

describe("the plan round: the bots settle first, then say their plans one after another (design §19.3)", () => {
  it("as planning starts every bot's plan is settled and whispered to every other bot; each says it in crew chat 1–4 s after the one before, in the round's order; none locks in", async () => {
    const { id, bots } = await startGame(app, 0, 3);
    const s = await load(id);
    const order = planOrder(sha(`crew\0${s.config.seed}`), 1, bots);
    const plans = await told(id);
    expect([...plans.keys()].sort()).toEqual([...bots].sort());
    const said = async () => (await messages(id)).filter((m) => m.to_player === null && bots.includes(m.from_player) && [...linesOf("plan"), ...linesOf("going")].some((r) => r.test(m.text ?? ""))).map((m) => m.from_player);
    expect(await said()).toEqual([]);
    let last = clock.now();
    for (let k = 0; k < bots.length; k++) {
      const turn = (await rows(id)).find((r) => r.key.startsWith("botPlan:"))!;
      expect(turn.key).toBe(`botPlan:1:${k}`);
      const due = Math.round(Number(turn.due));
      expect(due - last).toBeGreaterThanOrEqual(T.botPlanGapMs[0]);
      expect(due - last).toBeLessThanOrEqual(T.botPlanGapMs[1]);
      await until(app, due - 1);
      expect(await said()).toEqual(order.slice(0, k));
      await until(app, due);
      last = due;
      expect(await said()).toEqual(order.slice(0, k + 1));
    }
    // The lines said the settled plans: nothing was told twice.
    expect(await told(id)).toEqual(new Map([...plans].map(([p, x]) => [p, { ...x, said: true }])));
    const whispers = await planWhispers(id);
    for (const bot of bots) {
      const mine = whispers.filter((w) => w.from_player === bot);
      expect(mine.map((w) => w.to_player).sort()).toEqual(bots.filter((b) => b !== bot).sort());
      for (const w of mine) expect({ room: w.whisper!.room, coins: w.whisper!.coins }).toEqual({ room: plans.get(bot)!.room, coins: plans.get(bot)!.coins });
    }
    const lines = (await messages(id)).filter((m) => m.to_player === null && bots.includes(m.from_player) && [...linesOf("plan"), ...linesOf("going")].some((r) => r.test(m.text ?? "")));
    expect(new Set(lines.map((m) => m.from_player))).toEqual(new Set(bots));
    // design §17.3: the host hasn't locked in, so no bot has.
    expect((await load(id)).moves).toEqual({});
    expect((await rows(id)).map((r) => r.key)).toEqual(["botsLockIn:1", "round:1"]);
  });
});

describe("lock-in order: the bots go after the people (design §17.3)", () => {
  it("bots hold until the last person locks in, then lock in at once", async () => {
    const { id, humans, bots } = await startGame(app, 1, 3);
    await send(app, id, humans[0]!.who, move);
    await app.live.botsIdle();
    expect(lockedIn(await load(id))).toEqual([humans[0]!.player]);
    await send(app, id, humans[1]!.who, move);
    await app.live.botsIdle();
    const s = await load(id);
    expect(s.phase).toMatchObject({ kind: "planning", round: 1 });
    expect(lockedIn(s).sort()).toEqual([...humans.map((h) => h.player), ...bots].sort());
    // Every bot planned and told first; the round now ends early, and the bots' rows are gone.
    expect([...(await told(id)).keys()].sort()).toEqual([...bots].sort());
    expect((await rows(id)).map((r) => r.key)).toEqual(["roundEarly:1", "round:1"]);
    expect(app.live.botRefusals.filter((r) => r.gameId === id)).toEqual([]);
  });

  it("a silent person: shortly before the round's deadline every bot locks in its plan, and the round still resolves on time", async () => {
    const { id, bots } = await startGame(app, 0, 3);
    const start = clock.now();
    await until(app, start + T.roundMs - T.botsLockInMarginMs - 1);
    expect(lockedIn(await load(id))).toEqual([]);
    await until(app, start + T.roundMs - T.botsLockInMarginMs);
    const s = await load(id);
    expect(s.phase).toMatchObject({ kind: "planning", round: 1 });
    expect(lockedIn(s).sort()).toEqual([...bots].sort());
    await until(app, start + T.roundMs);
    // Only the person missed the round (design §3.3).
    const after = await load(id);
    expect(after.phase).toMatchObject({ kind: "alibi", round: 1 });
    expect(after.log.filter((e) => e.type === "defaultMoveAssigned").map((e) => (e as { player: string }).player)).toEqual(after.playerOrder.filter((p) => !bots.includes(p)));
  });

  it("a hard stop planned late in the round (a stand-in, a deploy) is due by the round's deadline, not after it", async () => {
    const { id, bots } = await startGame(app, 0, 3);
    const start = clock.now();
    await db.query("delete from deadlines where game_id = $1 and key = 'botsLockIn:1'", [id]);
    clock.advance(T.roundMs - 2_000);
    await app.live.settle(id);
    const stop = (await rows(id)).find((r) => r.key === "botsLockIn:1")!;
    expect(Math.round(Number(stop.due))).toBe(clock.now());
    await until(app, clock.now());
    expect(lockedIn(await load(id)).sort()).toEqual([...bots].sort());
    expect((await load(id)).phase).toMatchObject({ kind: "planning", round: 1 });
    expect(clock.now()).toBeLessThan(start + T.roundMs);
  });

  it("untimed (Learn the game): no hard stop; the bots whisper their plans, say none in crew chat, wait for the person and lock in as soon as they have", async () => {
    const host = (await call(app, "/auth/guest", null, { nickname: "Kit" })).session!;
    const res = await app.inject({ method: "POST", url: "/games/learn", payload: {}, cookies: { [SESSION_COOKIE]: host } });
    const { id, humans, bots } = await seated(app, (res.json() as LobbyView).id, [host]);
    expect((await load(id)).config.ruleset).toBe("learn");
    await planAll(app, id);
    expect((await rows(id)).map((r) => r.key)).toEqual([]);
    expect((await planWhispers(id)).length).toBe(bots.length * (bots.length - 1));
    const crew = (await messages(id)).filter((m) => m.to_player === null && bots.includes(m.from_player));
    expect(crew.filter((m) => [...linesOf("plan"), ...linesOf("going")].some((r) => r.test(m.text ?? "")))).toEqual([]);
    clock.advance(24 * 3600_000);
    await app.scheduler.tick();
    expect(lockedIn(await load(id))).toEqual([]);
    await send(app, id, humans[0]!.who, move);
    await app.live.botsIdle();
    expect(lockedIn(await load(id)).sort()).toEqual([humans[0]!.player, ...bots].sort());
  });

  it("a stand-in never whispers, waits for the people with the bots and locks in with them", async () => {
    const { id, humans, bots } = await startGame(app, 2, 2);
    const [host, guest, other] = humans as [(typeof humans)[number], (typeof humans)[number], (typeof humans)[number]];
    // The guest misses two rounds (the bots lock in at each hard stop), then a bot stands in for them.
    for (let round = 1; round <= 2; round++) {
      await send(app, id, host.who, move);
      await send(app, id, other.who, move);
      for (let i = 0; i < 20 && (await load(id)).round === round; i++) {
        const next = (await rows(id))[0]!;
        await until(app, Math.round(Number(next.due)));
      }
      while ((await load(id)).phase.kind !== "planning") await until(app, Math.round(Number((await rows(id))[0]!.due)));
    }
    expect((await call(app, `/games/${id}/seats/${guest.seat}/stand-in`, host.who)).status).toBe(200);
    await app.live.botsIdle();
    expect(lockedIn(await load(id))).toEqual([]);
    await send(app, id, host.who, move);
    await app.live.botsIdle();
    expect(lockedIn(await load(id))).toEqual([host.player]);
    await send(app, id, other.who, move);
    await app.live.botsIdle();
    expect(lockedIn(await load(id)).sort()).toEqual([host.player, other.player, guest.player, ...bots].sort());
    // Its seat is a person's: no DM, whisper or told plan from it.
    expect((await messages(id)).filter((m) => m.from_player === guest.player && m.to_player !== null)).toEqual([]);
    expect((await told(id)).has(guest.player)).toBe(false);
  }, 30_000);

  it("a restart mid-planning (server state rebuilt) still ends with every bot locked in, each plan told once", async () => {
    let server = boot();
    await server.ready();
    const { id, bots } = await startGame(server, 0, 3);
    const start = clock.now();
    const said = async () => [...(await told(id)).values()].filter((p) => p.said).length;
    expect((await told(id)).size).toBe(bots.length);
    const first = (await rows(id)).find((r) => r.key === "botPlan:1:0")!;
    await until(server, Math.round(Number(first.due)));
    expect(await said()).toBe(1);
    await server.close();
    server = boot();
    await server.ready();
    await server.live.botsIdle();
    expect(await said()).toBe(1);
    await planAll(server, id);
    await until(server, start + T.roundMs - T.botsLockInMarginMs);
    const s = await load(id);
    expect(s.phase).toMatchObject({ kind: "planning", round: 1 });
    expect(lockedIn(s).sort()).toEqual([...bots].sort());
    const whispers = await planWhispers(id);
    for (const bot of bots) expect(whispers.filter((w) => w.from_player === bot)).toHaveLength(bots.length - 1);
    await server.close();
  }, 30_000);
});

describe("leak test: plans reach people only as DM notices and crew lines (design §15.2, §18)", () => {
  it("the host's socket never gets a whisper's text or structure, a told plan or a bot row's timer", async () => {
    const { id, humans, bots } = await startGame(app, 0, 3);
    const raw: string[] = [];
    const ws: WebSocket = await app.injectWS(`/games/${id}/ws`, { headers: { cookie: `${SESSION_COOKIE}=${humans[0]!.who}` } }, { onInit: (s) => s.on("message", (d) => raw.push(String(d))) });
    await vi.waitFor(() => expect(raw.some((t) => t.includes('"presence"'))).toBe(true), quick);
    await planAll(app, id);
    const whispers = await planWhispers(id);
    expect(whispers.length).toBe(bots.length * (bots.length - 1));
    const frames = raw.map((t) => JSON.parse(t) as ServerMessage);
    // The plans were whispered as planning started: their notices came in the chat history, any later ones live.
    const notices = () => raw.map((t) => JSON.parse(t) as ServerMessage).flatMap((m) => ("dmNotice" in m ? [m.dmNotice] : "chatHistory" in m ? m.chatHistory.dmNotices : []));
    const dms = (await messages(id)).filter((m) => m.to_player !== null);
    await vi.waitFor(() => expect(notices()).toHaveLength(dms.length), quick);
    const all = raw.join("\n");
    expect(all).not.toContain('"whisper"');
    expect(all).not.toContain("bot_plan");
    for (const w of whispers) expect(all).not.toContain(JSON.stringify(w.text));
    for (const m of frames) if ("chat" in m) expect(m.chat.to).toBeNull();
    for (const m of raw.map((t) => JSON.parse(t) as ServerMessage)) if ("view" in m) expect(m.timers.filter((t) => t.key.startsWith("bot"))).toEqual([]);
    ws.close();
  });
});

describe("reading people's plans and split offers (design §19.3)", () => {
  it("a person's plan is filed for the bots; an offer that fits gets a deal and the bot keeps to it; one that doesn't gets what fits", async () => {
    const { id, humans, bots } = await startGame(reading, 0, 3);
    await planAll(reading, id);
    const plans = await told(id);
    const [bot, plan] = [...plans].find(([, p]) => p.coins > 0)!;
    const raw: string[] = [];
    const ws: WebSocket = await reading.injectWS(`/games/${id}/ws`, { headers: { cookie: `${SESSION_COOKIE}=${humans[0]!.who}` } }, { onInit: (s) => s.on("message", (d) => raw.push(String(d))) });
    await vi.waitFor(() => expect(raw.some((t) => t.includes('"presence"'))).toBe(true), quick);
    let n = 0;
    const say = async (text: string) => {
      clock.advance(2_000);
      ws.send(JSON.stringify({ chat: { text }, id: `c${++n}` }));
      await vi.waitFor(() => expect(raw.some((t) => (JSON.parse(t) as { id?: string }).id === `c${n}`)).toBe(true), quick);
      await reading.live.botsIdle();
    };
    answer = () => note({ kind: "plan", room: plan.room, coins: "1" });
    await say("I'm in there too, taking 1");
    const filed = (await messages(id)).filter((m) => m.from_player === humans[0]!.player && m.whisper);
    expect(filed.map((m) => m.whisper)).toEqual([{ kind: "plan", round: 1, room: plan.room, coins: 1 }]);
    const before = (await messages(id)).length;
    // 4 each: past any room's limit (the most a plan can name, a Vault with an event's surge).
    answer = () => note({ kind: "split", room: plan.room, coins: "4" });
    await say("4 each?");
    const nodeal = (await messages(id)).slice(before).filter((m) => m.from_player === bot && m.to_player === null);
    expect(nodeal.some((m) => linesOf("nodeal").some((r) => r.test(m.text ?? "")))).toBe(true);
    const mid = (await messages(id)).length;
    answer = () => note({ kind: "split", room: plan.room, coins: "1" });
    await say("1 each?");
    const deal = (await messages(id)).slice(mid).filter((m) => m.from_player === bot && m.to_player === null);
    expect(deal.some((m) => linesOf("deal").some((r) => r.test(m.text ?? "")))).toBe(true);
    expect((await told(id)).get(bot)).toMatchObject({ round: 1, room: plan.room, coins: 1 });
    ws.close();
    expect(bots).toContain(bot);
  }, 30_000);

  it("a person's plan after the bots' lines changes the split: at lock-in the bot tells and says its new plan, and an honest one locks in that", async () => {
    const { id, humans, bots } = await startGame(reading, 0, 3);
    await planAll(reading, id);
    const before = await told(id);
    const [bot, was] = [...before].sort((a, b) => b[1].coins - a[1].coins)[0]!;
    expect(was.coins).toBeGreaterThan(0);
    // The person takes all the room's bell can still take (up to the most a plan can name): at most 1 ring is left for the bots there.
    const coins = Math.min(4, 5 - ((await load(id)).bells[was.room] ?? 0));
    const raw: string[] = [];
    const ws: WebSocket = await reading.injectWS(`/games/${id}/ws`, { headers: { cookie: `${SESSION_COOKIE}=${humans[0]!.who}` } }, { onInit: (s) => s.on("message", (d) => raw.push(String(d))) });
    await vi.waitFor(() => expect(raw.some((t) => t.includes('"presence"'))).toBe(true), quick);
    answer = () => note({ kind: "plan", room: was.room, coins: String(coins) });
    clock.advance(2_000);
    ws.send(JSON.stringify({ chat: { text: "that room is mine" }, id: "c1" }));
    await vi.waitFor(() => expect(raw.some((t) => (JSON.parse(t) as { id?: string }).id === "c1")).toBe(true), quick);
    await reading.live.botsIdle();
    const lines = async () => (await messages(id)).filter((m) => m.from_player === bot && m.to_player === null && [...linesOf("plan"), ...linesOf("going")].some((r) => r.test(m.text ?? ""))).length;
    const said = await lines();
    ws.send(JSON.stringify({ cmd: move, id: "m" }));
    await vi.waitFor(() => expect(raw.some((t) => (JSON.parse(t) as { id?: string }).id === "m")).toBe(true), quick);
    await reading.live.botsIdle();
    const now = (await told(id)).get(bot)!;
    expect({ room: now.room, coins: now.coins }).not.toEqual({ room: was.room, coins: was.coins });
    expect(now.said).toBe(true);
    expect(await lines()).toBe(said + 1);
    const whispers = (await planWhispers(id)).filter((w) => w.from_player === bot);
    expect(whispers.at(-1)!.whisper).toMatchObject({ room: now.room, coins: now.coins });
    const s = await load(id);
    expect(lockedIn(s).sort()).toEqual([humans[0]!.player, ...bots].sort());
    const p = (await db.query<{ p: string }>("select bot_personality as p from seats where game_id = $1 and player_id = $2", [id, bot]))[0]!.p;
    if (p === "honest" || p === "cautious") expect({ room: s.moves[bot]!.room, coins: s.moves[bot]!.duffel + s.moves[bot]!.pocket }).toEqual({ room: now.room, coins: now.coins });
    ws.close();
  }, 30_000);

  it("with the LLM call failing, nothing a person says is filed (the bots still plan among themselves)", async () => {
    const { id, humans, bots } = await startGame(reading, 0, 3);
    answer = () => {
      throw new Error("provider down");
    };
    const raw: string[] = [];
    const ws: WebSocket = await reading.injectWS(`/games/${id}/ws`, { headers: { cookie: `${SESSION_COOKIE}=${humans[0]!.who}` } }, { onInit: (s) => s.on("message", (d) => raw.push(String(d))) });
    await vi.waitFor(() => expect(raw.some((t) => t.includes('"presence"'))).toBe(true), quick);
    clock.advance(2_000);
    ws.send(JSON.stringify({ chat: { text: "Vault, 2 for me" }, id: "x" }));
    await vi.waitFor(() => expect(raw.some((t) => (JSON.parse(t) as { id?: string }).id === "x")).toBe(true), quick);
    await reading.live.botsIdle();
    await planAll(reading, id);
    expect((await messages(id)).filter((m) => m.from_player === humans[0]!.player && m.whisper)).toEqual([]);
    expect((await told(id)).size).toBe(bots.length);
    ws.close();
  }, 30_000);
});
