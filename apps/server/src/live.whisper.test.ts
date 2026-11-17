// Bot-to-bot DMs in a live game (Talking bots 8/10, #352; design §15.2,
// §19.3): with Talking bots on, each bot whispers to another bot once a round
// while planning, with no LLM; people get only the DM notice (when the host
// left notices on), never the text or its structure; the receiving bot's LLM
// brain reads what it was told.
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { WebSocket } from "ws";
import { SESSION_COOKIE } from "./auth";
import type { ChatHistory } from "./chat";
import { fakeClock } from "./clock";
import type { Db } from "./db";
import type { ServerMessage } from "./live";
import { fakeAdapter, fakeReply } from "./llm/fake";
import { llmLayer } from "./llm/layer";
import type { LobbyView } from "./lobby";
import { buildServer } from "./server";
import type { LobbySettings } from "./settings";
import { createGameStore, type GameStore } from "./store";
import { testDb } from "./testkit";

const quick = { interval: 1, timeout: 5000 };
const clock = fakeClock(Date.UTC(2026, 10, 1));
let db: Db;
let store: GameStore;
/** No LLM configured at all: whispers need none. */
let app: FastifyInstance;
/** The LLM brain on (the fake client), to see whispers reach its prompt. */
let brainApp: FastifyInstance;
const fake = fakeAdapter(() => ({ ...fakeReply(""), json: { plan: "p", goal: { crew: 1, few: 0, alone: 0 }, notes: "", command: '{"type":"submitMove","move":{"room":"lobby","duffel":1,"pocket":0}}' } }));
beforeAll(async () => {
  db = await testDb();
  store = createGameStore(db);
  app = buildServer({ db, clock, store });
  const config = { off: false, decision: { provider: "anthropic", model: "claude-haiku-5-5", apiKey: "k" }, talk: null } as const;
  brainApp = buildServer({ db, clock, store, llm: llmLayer({ config, db, adapterFor: () => fake, retryDelayMs: 0 }) });
  await Promise.all([app.ready(), brainApp.ready()]);
}, 30_000);
afterAll(async () => {
  await Promise.all([app.close(), brainApp.close()]);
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
  it("each bot whispers once a round to another bot, with no LLM configured", async () => {
    const { id, bots } = await startGame(app);
    const round1 = await whispersOf(id);
    expect(round1.map((r) => r.from_player).sort()).toEqual([...bots].sort());
    for (const r of round1) {
      expect(bots).toContain(r.to_player);
      expect(r.to_player).not.toBe(r.from_player);
      expect(r.whisper.round).toBe(1);
      expect(r.text.length).toBeGreaterThan(0);
    }
    // A settle (a restart, say) doesn't whisper again in the same round.
    await app.live.settle(id);
    expect(await whispersOf(id)).toHaveLength(3);
    await toRound(app, id, 2);
    const all = await whispersOf(id);
    expect(all.filter((r) => r.whisper.round === 2).map((r) => r.from_player).sort()).toEqual([...bots].sort());
  });

  it("whispers to the bot its LLM notes trust most; without notes, by its case board (owner ruling, #378; design §19.3)", async () => {
    const { id, bots } = await startGame(app);
    const [a, b, c] = bots as [string, string, string];
    // a's notes trust a person-less id first, then c: the first bot in the list wins.
    await db.query("update seats set bot_notes = $3::jsonb where game_id = $1 and player_id = $2", [id, a, JSON.stringify({ round: 1, goal: { crew: 1, few: 0, alone: 0 }, text: "", trusted: ["p1", c, b] })]);
    // b's old notes have no trusted list: the board decides, as before.
    await db.query("update seats set bot_notes = $3::jsonb where game_id = $1 and player_id = $2", [id, b, JSON.stringify({ round: 1, goal: { crew: 1, few: 0, alone: 0 }, text: "" })]);
    await toRound(app, id, 2);
    const round2 = (await whispersOf(id)).filter((r) => r.whisper.round === 2);
    expect(round2.find((r) => r.from_player === a)?.to_player).toBe(c);
    expect([a, c]).toContain(round2.find((r) => r.from_player === b)?.to_player);
  });

  it("leak test: the host gets only DM notices, never a whisper's text or structure", async () => {
    const { id, host } = await startGame(app);
    const first = await open(app, id, host);
    const round1 = await whispersOf(id);
    expect(first.history.messages).toEqual([]);
    expect(first.history.dmNotices.map((n) => [n.from, n.to])).toEqual(round1.map((r) => [r.from_player, r.to_player]));
    // Live: round 2's whispers reach the open socket as notices only.
    await toRound(app, id, 2);
    const round2 = (await whispersOf(id)).filter((r) => r.whisper.round === 2);
    await vi.waitFor(() => expect(first.frames().flatMap((m) => ("dmNotice" in m ? [m.dmNotice] : []))).toHaveLength(3), quick);
    const notices = first.frames().flatMap((m) => ("dmNotice" in m ? [[m.dmNotice.from, m.dmNotice.to]] : []));
    expect(notices).toEqual(round2.map((r) => [r.from_player, r.to_player]));
    expect(first.frames().filter((m) => "chat" in m)).toEqual([]);
    const all = first.raw.join("\n");
    expect(all).not.toContain('"whisper"');
    expect(all).not.toContain('"kind":"distrust"');
    for (const r of [...round1, ...round2]) expect(all).not.toContain(JSON.stringify(r.text).slice(1, -1));
    first.ws.close();
  });

  it("with DM notices off the host gets nothing at all about them", async () => {
    const { id, host } = await startGame(app, { dmNotices: false });
    expect(await whispersOf(id)).toHaveLength(3);
    const { ws, history, frames } = await open(app, id, host);
    expect(history).toEqual({ messages: [], dmNotices: [] });
    await toRound(app, id, 2);
    expect(frames().filter((m) => "dmNotice" in m || "chat" in m)).toEqual([]);
    ws.close();
  });

  it("with Talking bots off, bots don't whisper", async () => {
    const { id } = await startGame(app, { talkingBots: false });
    await toRound(app, id, 2);
    expect(await whispersOf(id)).toEqual([]);
  });

  it("the receiving bot's LLM brain reads its whispers; sending one costs no LLM call", async () => {
    fake.calls.length = 0;
    const { id, bots } = await startGame(brainApp);
    const sent = await whispersOf(id);
    expect(sent).toHaveLength(3);
    // Every call is a bot's decision, none a whisper.
    expect(fake.calls.length).toBeGreaterThanOrEqual(bots.length);
    for (const call of fake.calls) expect(call.schema?.name).toBe("decision");
    for (const to of new Set(sent.map((r) => r.to_player))) {
      const call = fake.calls.find((c) => c.system?.includes(`You play as ${to},`));
      const prompt = call?.messages[0];
      const text = prompt?.role === "user" ? prompt.text : "";
      expect(text).toContain("# Whispers to you");
      for (const r of sent.filter((x) => x.to_player === to)) expect(text).toContain(JSON.stringify({ from: r.from_player, whisper: r.whisper }));
    }
  });
});
