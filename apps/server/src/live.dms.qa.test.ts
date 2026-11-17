// QA for DMs between people and bots (Talking bots 7/10, #351; design §15.2,
// §19.3): after the end bots stop reading DMs, person-to-person DMs never wake
// a bot or count toward the off-topic run, the run is shared across two bots'
// DMs and an on-topic message resets it, a bot can't DM a bot through `post`
// even when bots read DMs, and the brain's DM read is scoped and capped.
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { WebSocket } from "ws";
import { SESSION_COOKIE } from "./auth";
import { createChat } from "./chat";
import { fakeClock } from "./clock";
import type { Db } from "./db";
import type { ServerMessage } from "./live";
import { fakeAdapter, fakeReply } from "./llm/fake";
import { llmLayer } from "./llm/layer";
import type { LlmReply, LlmRequest } from "./llm/types";
import type { LobbyView } from "./lobby";
import { buildServer } from "./server";
import { createGameStore, type GameStore } from "./store";
import { testDb } from "./testkit";

const LOBBY = { type: "submitMove", move: { room: "lobby", duffel: 1, pocket: 0 } };
const json = (j: unknown): LlmReply => ({ ...fakeReply(""), json: j });
const quick = { interval: 1, timeout: 5000 };

let db: Db;
let app: FastifyInstance;
let store: GameStore;
let talkAnswer: (request: LlmRequest) => LlmReply;
let onTopicAnswer: boolean;
const fake = fakeAdapter((request) => {
  if (request.schema?.name === "decision") return json({ plan: "p", goal: { crew: 1, few: 0, alone: 0 }, notes: "n", command: JSON.stringify(LOBBY) });
  if (request.schema?.name === "topic") return json({ onTopic: onTopicAnswer });
  return talkAnswer(request);
});
const callsOf = (name: string) => fake.calls.filter((c) => c.schema?.name === name);

beforeAll(async () => {
  db = await testDb();
  store = createGameStore(db);
  const model = { provider: "anthropic", model: "claude-haiku-5-5", apiKey: "k" } as const;
  app = buildServer({ db, clock: fakeClock(Date.UTC(2026, 10, 1)), store, llm: llmLayer({ config: { off: false, decision: model, talk: model }, db, adapterFor: () => fake, retryDelayMs: 0 }) });
  await app.ready();
}, 30_000);
afterAll(async () => {
  await app.close();
  await db.close();
});
beforeEach(() => {
  fake.calls.length = 0;
  talkAnswer = () => json({ say: "", lie: false, opinion: "o" });
  onTopicAnswer = true;
});

const call = async (url: string, who: string | null, payload: Record<string, unknown> = {}) => {
  const res = await app.inject({ method: "POST", url, payload, cookies: who ? { [SESSION_COOKIE]: who } : {} });
  return { body: res.json() as LobbyView, session: res.cookies.find((c) => c.name === SESSION_COOKIE)?.value ?? null };
};
const seatOf = async (gameId: string, who: string) =>
  (await app.inject({ method: "GET", url: `/games/${gameId}`, cookies: { [SESSION_COOKIE]: who } })).json<LobbyView>().seats.find((s) => s.you)!.playerId!;

/** A started game with Talking bots on: the host, one guest, then three bots. */
async function startGame() {
  const host = (await call("/auth/guest", null, { nickname: "Host" })).session!;
  const game = (await call("/games", host, { settings: { talkingBots: true } })).body;
  const guest = (await call(`/invites/${game.inviteCode}/join`, null, { nickname: "Guest" })).session!;
  for (let i = 0; i < 3; i++) await call(`/games/${game.id}/bots`, host);
  await call(`/games/${game.id}/start`, host);
  await app.live.botsIdle();
  const state = (await store.load(game.id))!;
  const bots = state.playerOrder.filter((p) => state.players[p]!.isBot);
  return { id: game.id, host, guest, bots, hostId: await seatOf(game.id, host), guestId: await seatOf(game.id, guest) };
}

async function open(gameId: string, who: string) {
  const raw: string[] = [];
  const ws: WebSocket = await app.injectWS(`/games/${gameId}/ws`, { headers: { cookie: `${SESSION_COOKIE}=${who}` } }, { onInit: (s) => s.on("message", (d) => raw.push(String(d))) });
  await vi.waitFor(() => expect(raw.some((t) => t.includes('"chatHistory"'))).toBe(true), quick);
  let n = 0;
  return {
    ws,
    async chat(chat: Record<string, unknown>) {
      const id = `q${++n}`;
      ws.send(JSON.stringify({ chat, id }));
      await vi.waitFor(() => expect(raw.some((t) => (JSON.parse(t) as { id?: string }).id === id)).toBe(true), quick);
      await app.live.botsIdle();
      return raw.map((t) => JSON.parse(t) as ServerMessage & { id?: string }).find((m) => m.id === id)!;
    },
  };
}

const dms = async (gameId: string) =>
  db.query<{ from_player: string; to_player: string; text: string }>(
    "select from_player, to_player, text from chat_messages where game_id = $1 and to_player is not null and whisper is null order by n",
    [gameId],
  );

describe("QA: DMs between people and bots (design §15.2, #351)", () => {
  it("after the game ends, a bot can't be DM'd and nothing is called; DMs between people still go through", async () => {
    const g = await startGame();
    const host = await open(g.id, g.host);
    expect((await app.inject({ method: "POST", url: `/games/${g.id}/end`, cookies: { [SESSION_COOKIE]: g.host } })).statusCode).toBe(200);
    fake.calls.length = 0;
    expect(await host.chat({ to: g.bots[0], text: "vault?" })).toMatchObject({ rejected: true, reason: "bots don't read messages" });
    expect(fake.calls).toEqual([]);
    host.ws.close();
  });

  it("a DM between two people wakes no bot and never counts toward the off-topic run", async () => {
    const g = await startGame();
    const host = await open(g.id, g.host);
    onTopicAnswer = false;
    fake.calls.length = 0;
    expect(await host.chat({ to: g.guestId, text: "seen the match last night?" })).toMatchObject({ ok: true });
    expect(fake.calls).toEqual([]);
    // So the next off-topic message to a bot is the first in a row: it gets the canned line.
    await host.chat({ to: g.bots[2], text: "and the weather, wow" });
    expect((await dms(g.id)).map((m) => [m.from_player, m.to_player])).toEqual([
      [g.hostId, g.guestId],
      [g.hostId, g.bots[2]],
      [g.bots[2], g.hostId],
    ]);
    expect(callsOf("talk")).toEqual([]);
    host.ws.close();
  });

  it("the run is shared across two bots' DMs; a message on topic ends it, so the next off-topic one is answered again", async () => {
    const g = await startGame();
    const host = await open(g.id, g.host);
    onTopicAnswer = false;
    await host.chat({ to: g.bots[0], text: "seen the match?" });
    await host.chat({ to: g.bots[1], text: "the weather, wow" });
    expect((await dms(g.id)).filter((m) => m.to_player === g.hostId).map((m) => m.from_player)).toEqual([g.bots[0]]);
    onTopicAnswer = true;
    fake.calls.length = 0;
    await host.chat({ to: g.bots[1], text: "ok, who's in the vault?" });
    expect(callsOf("talk")).toHaveLength(1);
    onTopicAnswer = false;
    await host.chat({ to: g.bots[1], text: "lunch plans?" });
    expect((await dms(g.id)).filter((m) => m.to_player === g.hostId).map((m) => m.from_player)).toEqual([g.bots[0], g.bots[1]]);
    host.ws.close();
  });

  it("a bot can never DM another bot through post, even while bots read DMs; a person can", async () => {
    const g = await startGame();
    const state = (await store.load(g.id))!;
    const chat = createChat(db, fakeClock(Date.UTC(2026, 10, 1)));
    expect(await chat.post(g.id, state, g.bots[0]!, { to: g.bots[1]!, text: "vault?" }, true)).toEqual({ ok: false, reason: "bots don't read messages" });
    expect(await chat.post(g.id, state, g.hostId, { to: g.bots[1]!, text: "vault?" }, false)).toEqual({ ok: false, reason: "bots don't read messages" });
    expect(await chat.post(g.id, state, g.hostId, { to: g.bots[1]!, text: "vault?" }, true)).toMatchObject({ ok: true });
    expect(await chat.post(g.id, state, g.bots[0]!, { to: g.hostId, text: "psst" }, false)).toMatchObject({ ok: true });
  });

  it("the brain's DM read: only that bot's DMs with people, never whispers, crew lines or others' DMs; the newest 30, oldest first", async () => {
    const g = await startGame();
    const [me, other] = [g.bots[0]!, g.bots[1]!];
    const insert = (from: string, to: string | null, text: string) =>
      db.query("insert into chat_messages (game_id, from_player, to_player, sent_at, text) values ($1, $2, $3, now(), $4)", [g.id, from, to, text]);
    for (let i = 0; i < 32; i++) await insert(i % 2 ? me : g.hostId, i % 2 ? g.hostId : me, `dm${i}`);
    await insert(g.hostId, null, "crew line");
    await insert(g.guestId, other, "not mine");
    await insert(g.hostId, g.guestId, "people only");
    const chat = createChat(db, fakeClock(Date.UTC(2026, 10, 1)));
    await chat.whisper(g.id, other, me, { kind: "distrust", round: 1, player: g.hostId }, "a whisper");
    const got = await chat.dms(g.id, me);
    expect(got.map((m) => ("text" in m ? m.text : ""))).toEqual(Array.from({ length: 30 }, (_, i) => `dm${i + 2}`));
  });
});
