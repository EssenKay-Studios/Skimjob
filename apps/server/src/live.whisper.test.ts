// Bot-to-bot DMs in a live game (design §15.2, §19.3): a bot with something to
// pass on whispers to another bot, at most once a round while planning, with
// no LLM; people get only the DM notice (when the host left notices on), never
// the text or its structure.
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { WebSocket } from "ws";
import { SESSION_COOKIE } from "./auth";
import type { ChatHistory } from "./chat";
import { fakeClock } from "./clock";
import type { Db } from "./db";
import type { ServerMessage } from "./live";
import type { LobbyView } from "./lobby";
import { buildServer } from "./server";
import type { LobbySettings } from "./settings";
import { createGameStore, type GameStore } from "./store";
import { testDb } from "./testkit";

const quick = { interval: 1, timeout: 5000 };
const SEED = "whisper-seed-1";
const clock = fakeClock(Date.UTC(2026, 10, 1));
let db: Db;
let store: GameStore;
/** No LLM configured at all: whispers need none. One fixed game seed, so every game here is the same one. */
let app: FastifyInstance;
beforeAll(async () => {
  db = await testDb();
  store = createGameStore(db);
  app = buildServer({ db, clock, store, gameSeed: () => SEED });
  await app.ready();
}, 30_000);
afterAll(async () => {
  await app.close();
  await db.close();
});

/** A started game on `server`: one signed-in host and three bots. */
async function startGame(server: FastifyInstance, settings: Partial<LobbySettings> = {}) {
  const call = async (url: string, who: string | null, payload: Record<string, unknown> = {}) => {
    const res = await server.inject({ method: "POST", url, payload, cookies: who ? { [SESSION_COOKIE]: who } : {} });
    return { body: res.json() as LobbyView, session: res.cookies.find((c) => c.name === SESSION_COOKIE)?.value ?? null };
  };
  const host = (await call("/auth/guest", null, { nickname: "Host" })).session!;
  const game = (await call("/games", host, { settings })).body;
  for (let i = 0; i < 3; i++) await call(`/games/${game.id}/bots`, host, {});
  const started = (await call(`/games/${game.id}/start`, host)).body;
  await server.live.botsIdle();
  return { id: game.id, host, bots: started.seats.filter((s) => s.bot).map((s) => s.playerId!) };
}

type Row = { from_player: string; to_player: string; text: string; whisper: { kind: string; round: number } };
const whispersOf = (gameId: string) =>
  db.query<Row>("select from_player, to_player, text, whisper from chat_messages where game_id = $1 and whisper is not null order by n", [gameId]);
/** Plays on until a round whose planning has whispers (a sighting or a suspect to pass on); returns that round. */
async function toWhispers(server: FastifyInstance, gameId: string, after = 0): Promise<number> {
  for (let round = after + 1; round <= 10; round++) {
    await toRound(server, gameId, round);
    if ((await whispersOf(gameId)).some((r) => r.whisper.round === round && r.whisper.kind !== "plan")) return round;
  }
  throw new Error("no bot ever whispered");
}

/** The host's socket and every frame it got. */
async function open(server: FastifyInstance, gameId: string, who: string) {
  const raw: string[] = [];
  const ws: WebSocket = await server.injectWS(`/games/${gameId}/ws`, { headers: { cookie: `${SESSION_COOKIE}=${who}` } }, { onInit: (w) => w.on("message", (d) => raw.push(String(d))) });
  const frames = () => raw.map((t) => JSON.parse(t) as ServerMessage);
  await vi.waitFor(() => expect(frames().some((m) => "presence" in m)).toBe(true), quick);
  const history = frames().flatMap((m) => ("chatHistory" in m ? [m.chatHistory] : []))[0] as ChatHistory;
  return { ws, raw, frames, history };
}

/** Runs the game's deadlines until round `round` is being planned (the host never moves). */
async function toRound(server: FastifyInstance, gameId: string, round: number) {
  for (let i = 0; i < 20; i++) {
    const { phase } = (await store.load(gameId))!;
    if (phase.kind === "planning" && phase.round === round) return;
    const [next] = await server.scheduler.timers(gameId);
    clock.advance(next!.dueAt - clock.now());
    await server.scheduler.tick();
    await server.live.botsIdle();
  }
  throw new Error(`round ${round} never came`);
}

describe("bot-to-bot whispers (design §15.2, §19.3)", () => {
  it("a bot whispers at most once a round, to another bot, with no LLM configured", async () => {
    const { id, bots } = await startGame(app);
    const round = await toWhispers(app, id);
    // Plans go to every bot (live.plan.test.ts); a sighting or a warning to one.
    const sent = (await whispersOf(id)).filter((r) => r.whisper.kind !== "plan");
    for (const r of sent) {
      expect(bots).toContain(r.from_player);
      expect(bots).toContain(r.to_player);
      expect(r.to_player).not.toBe(r.from_player);
      expect(["seen", "distrust"]).toContain(r.whisper.kind);
      expect(r.text.length).toBeGreaterThan(0);
    }
    const perRound = sent.map((r) => `${r.whisper.round}/${r.from_player}`);
    expect(new Set(perRound).size).toBe(perRound.length);
    // A settle (a restart, say) doesn't whisper again in the same round.
    await app.live.settle(id);
    expect((await whispersOf(id)).filter((r) => r.whisper.round === round && r.whisper.kind !== "plan")).toHaveLength(sent.filter((r) => r.whisper.round === round).length);
  });

  it("leak test: the host gets only DM notices, never a whisper's text or structure", async () => {
    const { id, host } = await startGame(app);
    const first = await open(app, id, host);
    const before = await whispersOf(id);
    expect(first.history.messages.every((m) => m.to === null)).toBe(true);
    expect(first.history.dmNotices.map((n) => [n.from, n.to])).toEqual(before.map((r) => [r.from_player, r.to_player]));
    // Live: a later round's whispers reach the open socket as notices only.
    await toWhispers(app, id, 1);
    const sent = (await whispersOf(id)).slice(before.length);
    await vi.waitFor(() => expect(first.frames().flatMap((m) => ("dmNotice" in m ? [m.dmNotice] : []))).toHaveLength(sent.length), quick);
    const notices = first.frames().flatMap((m) => ("dmNotice" in m ? [[m.dmNotice.from, m.dmNotice.to]] : []));
    expect(notices).toEqual(sent.map((r) => [r.from_player, r.to_player]));
    // The only chat frames are the bots' crew lines.
    expect(first.frames().flatMap((m) => ("chat" in m && m.chat.to !== null ? [m.chat] : []))).toEqual([]);
    const all = first.raw.join("\n");
    expect(all).not.toContain('"whisper"');
    expect(all).not.toContain('"kind":"distrust"');
    expect(all).not.toContain('"kind":"seen"');
    for (const r of [...before, ...sent]) expect(all).not.toContain(JSON.stringify(r.text).slice(1, -1));
    // On reconnect: the same notices, and still no whisper.
    const again = await open(app, id, host);
    expect(again.history.dmNotices.map((n) => [n.from, n.to])).toEqual([...before.map((r) => [r.from_player, r.to_player]), ...notices]);
    expect(again.history.messages.every((m) => m.to === null)).toBe(true);
    expect(again.raw.join("\n")).not.toContain('"whisper"');
    first.ws.close();
    again.ws.close();
  });

  it("with DM notices off the host gets nothing at all about them", async () => {
    const { id, host } = await startGame(app, { dmNotices: false });
    const { ws, frames, history } = await open(app, id, host);
    expect(history.dmNotices).toEqual([]);
    await toWhispers(app, id, 1);
    expect(frames().filter((m) => "dmNotice" in m || ("chat" in m && m.chat.to !== null))).toEqual([]);
    const again = await open(app, id, host);
    expect(again.history.dmNotices).toEqual([]);
    ws.close();
    again.ws.close();
  });
});
