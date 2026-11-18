// QA (#386; design §16): with the fake client, a bot's repeats of its own line
// never reach the chat and don't count toward the talk cap (#383), so it still
// gets its full BOT_LINES_PER_WINDOW new lines in the window.
import { BOT_LINES_PER_WINDOW } from "@skimjob/content";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { WebSocket } from "ws";
import { SESSION_COOKIE } from "./auth";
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

const LOBBY = JSON.stringify({ type: "submitMove", move: { room: "lobby", duffel: 1, pocket: 0 } });
const json = (j: unknown): LlmReply => ({ ...fakeReply(""), json: j });
const say = (text: string) => json({ say: text, lie: false, opinion: "o", for: [] });

let db: Db;
let app: FastifyInstance;
let store: GameStore;
const clock = fakeClock(Date.UTC(2026, 10, 1));
let talkAnswer: (request: LlmRequest) => LlmReply = () => say("");
const fake = fakeAdapter((request) => {
  if (request.schema?.name === "decision") return json({ plan: "p", goal: { crew: 1, few: 0, alone: 0 }, notes: "n", command: LOBBY });
  if (request.schema?.name === "topic") return json({ onTopic: true });
  return talkAnswer(request);
});

beforeAll(async () => {
  db = await testDb();
  store = createGameStore(db);
  const model = { provider: "anthropic", model: "claude-haiku-5-5", apiKey: "k" } as const;
  app = buildServer({ db, clock, store, llm: llmLayer({ config: { off: false, decision: model, talk: model }, db, adapterFor: () => fake, retryDelayMs: 0 }) });
  await app.ready();
}, 30_000);
afterAll(async () => {
  await app.close();
  await db.close();
});

const call = async (url: string, who: string | null, payload: Record<string, unknown> = {}) => {
  const res = await app.inject({ method: "POST", url, payload, cookies: who ? { [SESSION_COOKIE]: who } : {} });
  return { body: res.json() as LobbyView, session: res.cookies.find((c) => c.name === SESSION_COOKIE)?.value ?? null };
};

describe("repeats never post and don't count toward the cap (design §16, #386)", () => {
  it("a bot repeating itself posts the line once, then still gets its full count of new lines", async () => {
    const host = (await call("/auth/guest", null, { nickname: "Host" })).session!;
    const game = (await call("/games", host, { settings: { talkingBots: true } })).body;
    for (let i = 0; i < 3; i++) await call(`/games/${game.id}/bots`, host);
    let speaker: string | null = null;
    let calls = 0;
    const REPEATS = 3;
    // The first bot to talk says "Same vault line." (posted), then the same line in other casing/punctuation REPEATS times, then new lines.
    talkAnswer = (r) => {
      const me = /You play as (\w+),/.exec(r.system!)![1]!;
      speaker ??= me;
      if (me !== speaker) return say("");
      calls++;
      return calls === 1 ? say("Same vault line.") : calls <= 1 + REPEATS ? say(calls % 2 ? "SAME VAULT LINE" : "same, vault line!") : say(`New line ${calls}`);
    };
    await call(`/games/${game.id}/start`, host);
    await app.live.botsIdle();

    const raw: string[] = [];
    const ws: WebSocket = await app.injectWS(`/games/${game.id}/ws`, { headers: { cookie: `${SESSION_COOKIE}=${host}` } }, { onInit: (s) => s.on("message", (d) => raw.push(String(d))) });
    await vi.waitFor(() => expect(raw.some((t) => t.includes('"chatHistory"'))).toBe(true), { interval: 1, timeout: 5000 });
    // Each person's line wakes every bot once: REPEATS dropped repeats, then enough new lines to reach the cap (under the people's rate limit).
    for (let i = 0; i < REPEATS + BOT_LINES_PER_WINDOW - 1; i++) {
      const id = `m${i}`;
      ws.send(JSON.stringify({ chat: { text: `who took the vault coins? ${i}` }, id }));
      await vi.waitFor(() => expect(raw.some((t) => (JSON.parse(t) as ServerMessage & { id?: string }).id === id)).toBe(true), { interval: 1, timeout: 5000 });
      await app.live.botsIdle();
    }
    ws.close();

    const rows = await db.query<{ text: string }>("select text from chat_messages where game_id = $1 and from_player = $2 and whisper is null order by n", [game.id, speaker]);
    expect(calls).toBe(1 + REPEATS + BOT_LINES_PER_WINDOW - 1);
    expect(rows.map((r) => r.text)).toEqual(["Same vault line.", ...Array.from({ length: BOT_LINES_PER_WINDOW - 1 }, (_, i) => `New line ${i + 2 + REPEATS}`)]);
    expect((await store.load(game.id))!.phase.kind).toBe("planning");
  });
});
