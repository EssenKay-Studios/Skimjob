// QA (#351 merged with #350): a person's DM to a bot makes only that bot
// decide again while it holds off its move, with or without a talk model; a DM
// between people and an off-topic DM make no bot decide again. design §15.2, §19.3
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { WebSocket } from "ws";
import { SESSION_COOKIE } from "./auth";
import { fakeClock } from "./clock";
import type { Db } from "./db";
import { fakeAdapter, fakeReply } from "./llm/fake";
import { llmLayer } from "./llm/layer";
import type { LlmReply, LlmRequest } from "./llm/types";
import type { LobbyView } from "./lobby";
import { buildServer } from "./server";
import { createGameStore, type GameStore } from "./store";
import { testDb } from "./testkit";

const json = (j: unknown): LlmReply => ({ ...fakeReply(""), json: j });
const quick = { interval: 1, timeout: 5000 };
let onTopic = true;
// Every decision waits (holds off its move); talk stays silent.
const fake = fakeAdapter((r) => {
  if (r.schema?.name === "decision") return json({ plan: "p", goal: { crew: 1, few: 0, alone: 0 }, notes: "n", command: "" });
  if (r.schema?.name === "topic") return json({ onTopic });
  return json({ say: "", lie: false, opinion: "o" });
});
const decisions = () => fake.calls.filter((c) => c.schema?.name === "decision");
const userText = (r: LlmRequest) => r.messages.flatMap((m) => (m.role === "user" ? [m.text] : [])).join("\n");

let db: Db;
let store: GameStore;
const apps: FastifyInstance[] = [];
const model = { provider: "anthropic", model: "claude-haiku-5-5", apiKey: "k" } as const;
beforeAll(async () => {
  db = await testDb();
  store = createGameStore(db);
  for (const talk of [model, null]) {
    const app = buildServer({ db, clock: fakeClock(Date.UTC(2026, 10, 1)), store, llm: llmLayer({ config: { off: false, decision: model, talk }, db, adapterFor: () => fake, retryDelayMs: 0 }) });
    await app.ready();
    apps.push(app);
  }
}, 30_000);
afterAll(async () => {
  for (const app of apps) await app.close();
  await db.close();
});

async function holdingGame(app: FastifyInstance) {
  const call = async (url: string, who: string | null, payload: Record<string, unknown> = {}) => {
    const res = await app.inject({ method: "POST", url, payload, cookies: who ? { [SESSION_COOKIE]: who } : {} });
    return { body: res.json() as LobbyView, session: res.cookies.find((c) => c.name === SESSION_COOKIE)?.value ?? null };
  };
  const host = (await call("/auth/guest", null, { nickname: "Host" })).session!;
  const game = (await call("/games", host, { settings: { talkingBots: true } })).body;
  const guest = (await call(`/invites/${game.inviteCode}/join`, null, { nickname: "Guest" })).session!;
  for (let i = 0; i < 3; i++) await call(`/games/${game.id}/bots`, host, { personality: "honest" });
  await call(`/games/${game.id}/start`, host);
  await app.live.botsIdle();
  const state = (await store.load(game.id))!;
  const bots = state.playerOrder.filter((p) => state.players[p]!.isBot);
  const guestId = state.playerOrder.find((p) => state.players[p]!.name === "Guest")!;
  expect(bots.map((p) => state.moves[p])).toEqual([undefined, undefined, undefined]);
  const raw: string[] = [];
  const ws: WebSocket = await app.injectWS(`/games/${game.id}/ws`, { headers: { cookie: `${SESSION_COOKIE}=${host}` } }, { onInit: (s) => s.on("message", (d) => raw.push(String(d))) });
  let n = 0;
  const chat = async (body: Record<string, unknown>) => {
    const id = `h${++n}`;
    fake.calls.length = 0;
    ws.send(JSON.stringify({ chat: body, id }));
    await vi.waitFor(() => expect(raw.some((t) => (JSON.parse(t) as { id?: string }).id === id)).toBe(true), quick);
    await app.live.botsIdle();
  };
  return { bots, guestId, chat, close: () => ws.terminate() };
}

describe("QA: DMs and held moves (#351, #350; design §15.2, §19.3)", () => {
  for (const [label, i] of [["with a talk model", 0], ["with no talk model", 1]] as const) {
    it(`${label}, a DM to a holding bot makes only that bot decide again, reading the DM`, async () => {
      onTopic = true;
      const g = await holdingGame(apps[i]!);
      await g.chat({ text: "psst, vault with me?", to: g.bots[1] });
      expect(decisions()).toHaveLength(1);
      const text = userText(decisions()[0]!) + decisions()[0]!.system;
      expect(text).toContain("psst, vault with me?");
      expect(text).toContain(`"me":{"id":"${g.bots[1]}"`);
      // A DM between people: no bot reads it, so none decides again.
      await g.chat({ text: "guest, you in?", to: g.guestId });
      expect(decisions()).toEqual([]);
      g.close();
    });
  }

  it("an off-topic DM to a holding bot makes no bot decide again", async () => {
    onTopic = false;
    const g = await holdingGame(apps[0]!);
    await g.chat({ text: "what's the weather like?", to: g.bots[0] });
    expect(decisions()).toEqual([]);
    onTopic = true;
    g.close();
  });
});
