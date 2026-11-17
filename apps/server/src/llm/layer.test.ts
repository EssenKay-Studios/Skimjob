// The LLM layer around the adapters (#345; design §19.4): config from env,
// the kill switch, timeouts, one retry, clean errors (never a throw), and the
// per-game running cost total with its report. Uses the fake client only.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig, StartupError, type LlmConfig } from "../config";
import type { Db } from "../db";
import { testDb } from "../testkit";
import { costReport } from "./cost";
import { fakeAdapter, fakeReply } from "./fake";
import { llmLayer } from "./layer";
import { LlmHttpError, type LlmReply, type LlmRequest } from "./types";

const ASK: LlmRequest = { messages: [{ role: "user", text: "Hi" }], maxTokens: 50 };
const ANTHROPIC = { provider: "anthropic", model: "claude-haiku-5-5", apiKey: "k" } as const;
const ON: LlmConfig = { off: false, decision: ANTHROPIC, talk: { provider: "deepseek", model: "deepseek-chat", apiKey: "k" } };

let db: Db;
let host: string;
let n = 0;
async function newGame(): Promise<string> {
  const [game] = await db.query<{ id: string }>("insert into games (host_user_id, invite_code) values ($1, $2) returning id", [host, `LLM${n++}`]);
  return game!.id;
}
const costs = (gameId: string) => db.query("select tokens_in::int as tokens_in, tokens_out::int as tokens_out, dollars::float as dollars from llm_costs where game_id = $1", [gameId]);

beforeAll(async () => {
  db = await testDb();
  [{ id: host }] = (await db.query<{ id: string }>("insert into users (display_name) values ('Host') returning id")) as [{ id: string }];
}, 60_000);
afterAll(() => db.close());

describe("config (env only)", () => {
  it("reads both roles separately, each with its provider's key", () => {
    const llm = loadConfig({
      LLM_PROVIDER: "anthropic",
      LLM_MODEL: "claude-haiku-5-5",
      LLM_TALK_PROVIDER: "gemini",
      LLM_TALK_MODEL: "gemini-2.5-flash",
      ANTHROPIC_API_KEY: "a",
      GEMINI_API_KEY: "g",
    }).llm;
    expect(llm).toEqual({
      off: false,
      decision: { provider: "anthropic", model: "claude-haiku-5-5", apiKey: "a" },
      talk: { provider: "gemini", model: "gemini-2.5-flash", apiKey: "g" },
    });
  });

  it("is off with nothing set, and LLM_OFF=1 is the kill switch", () => {
    expect(loadConfig({}).llm).toEqual({ off: false, decision: null, talk: null });
    expect(loadConfig({ LLM_OFF: "1", LLM_PROVIDER: "openai", LLM_MODEL: "gpt-5", OPENAI_API_KEY: "o" }).llm.off).toBe(true);
  });

  it.each([
    [{ LLM_PROVIDER: "anthropic" }, /LLM_PROVIDER and LLM_MODEL go together/],
    [{ LLM_TALK_MODEL: "gpt-5" }, /LLM_TALK_PROVIDER and LLM_TALK_MODEL go together/],
    [{ LLM_PROVIDER: "mistral", LLM_MODEL: "gpt-5" }, /LLM_PROVIDER must be one of anthropic, openai, gemini, deepseek/],
    [{ LLM_PROVIDER: "openai", LLM_MODEL: "gpt-9" }, /LLM_MODEL=gpt-9 has no price/],
    [{ LLM_PROVIDER: "deepseek", LLM_MODEL: "deepseek-chat" }, /LLM_PROVIDER=deepseek needs DEEPSEEK_API_KEY/],
  ])("refuses to start on a bad setting: %j", (env, message) => {
    expect(() => loadConfig(env)).toThrow(StartupError);
    expect(() => loadConfig(env)).toThrow(message);
  });

  it("never puts a key in a start-up error", () => {
    let message = "";
    try {
      loadConfig({ LLM_PROVIDER: "openai", LLM_MODEL: "gpt-9", OPENAI_API_KEY: "sk-secret" });
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).not.toContain("sk-secret");
  });
});

describe("llmLayer", () => {
  it("sends each role to its own model", async () => {
    const seen: string[] = [];
    const llm = llmLayer({ config: ON, db, adapterFor: (m) => fakeAdapter(() => (seen.push(m.model), fakeReply(m.model))) });
    const gameId = await newGame();
    const talk = await llm(gameId, "talk").send(ASK);
    const decision = await llm(gameId, "decision").send(ASK);
    expect([talk.ok && talk.reply.message.text, decision.ok && decision.reply.message.text]).toEqual(["deepseek-chat", "claude-haiku-5-5"]);
    expect(seen).toEqual(["deepseek-chat", "claude-haiku-5-5"]);
  });

  it("kill switch: LLM_OFF stops every call, for both roles", async () => {
    const fake = fakeAdapter(() => fakeReply("no"));
    const llm = llmLayer({ config: { ...ON, off: true }, db, adapterFor: () => fake });
    const gameId = await newGame();
    expect(await llm(gameId, "decision").send(ASK)).toEqual({ ok: false, error: "LLM off" });
    expect(await llm(gameId, "talk").send(ASK)).toEqual({ ok: false, error: "LLM off" });
    expect(fake.calls).toHaveLength(0);
    expect(await costs(gameId)).toEqual([]);
  });

  it("a role with no model configured makes no call", async () => {
    const fake = fakeAdapter(() => fakeReply("no"));
    const llm = llmLayer({ config: { ...ON, talk: null }, db, adapterFor: () => fake });
    expect(await llm(await newGame(), "talk").send(ASK)).toEqual({ ok: false, error: "LLM off" });
    expect(fake.calls).toHaveLength(0);
  });

  it("times out a call that hangs, retries once, then returns a clean error", async () => {
    const fake = fakeAdapter(() => new Promise<LlmReply>(() => {}));
    const llm = llmLayer({ config: ON, db, adapterFor: () => fake, timeoutMs: 20, retryDelayMs: 0 });
    expect(await llm(await newGame(), "decision").send(ASK)).toEqual({ ok: false, error: "decision: timed out" });
    expect(fake.calls).toHaveLength(2);
  });

  it("an aborted call stops the provider call, is an error (no throw, no retry) and counts no tokens (design §19.4)", async () => {
    const fake = fakeAdapter(() => new Promise<LlmReply>(() => {}));
    const llm = llmLayer({ config: ON, db, adapterFor: () => fake, retryDelayMs: 0 });
    const gameId = await newGame();
    const stop = new AbortController();
    const pending = llm(gameId, "decision").send(ASK, stop.signal);
    stop.abort();
    expect(await pending).toEqual({ ok: false, error: "decision: timed out" });
    expect(fake.calls).toHaveLength(1);
    // Already aborted: no call at all.
    expect((await llm(gameId, "decision").send(ASK, stop.signal)).ok).toBe(false);
    expect(fake.calls).toHaveLength(1);
    expect(await costs(gameId)).toEqual([]);
    // The total still adds up for a call that finishes.
    await llmLayer({ config: ON, db, adapterFor: () => fakeAdapter(() => fakeReply("ok")) })(gameId, "decision").send(ASK, new AbortController().signal);
    expect(await costs(gameId)).toMatchObject([{ tokens_in: 100, tokens_out: 20 }]);
  });

  it("a retry that succeeds is a success", async () => {
    const fake = fakeAdapter((_, call) => {
      if (call === 1) throw new LlmHttpError("anthropic", 529);
      return fakeReply("second time");
    });
    const llm = llmLayer({ config: ON, db, adapterFor: () => fake, retryDelayMs: 0 });
    const result = await llm(await newGame(), "decision").send(ASK);
    expect(result.ok && result.reply.message.text).toBe("second time");
    expect(fake.calls).toHaveLength(2);
  });

  it.each([
    [429, 2],
    [500, 2],
    [400, 1],
    [401, 1],
  ])("HTTP %i: %i attempt(s), then a clean error", async (status, attempts) => {
    const fake = fakeAdapter(() => {
      throw new LlmHttpError("anthropic", status);
    });
    const llm = llmLayer({ config: ON, db, adapterFor: () => fake, retryDelayMs: 0 });
    expect(await llm(await newGame(), "decision").send(ASK)).toEqual({ ok: false, error: `decision: anthropic: HTTP ${status}` });
    expect(fake.calls).toHaveLength(attempts);
  });

  it("a network failure is retried and never thrown", async () => {
    const fake = fakeAdapter(() => {
      throw new TypeError("fetch failed");
    });
    const llm = llmLayer({ config: ON, db, adapterFor: () => fake, retryDelayMs: 0 });
    await expect(llm(await newGame(), "decision").send(ASK)).resolves.toEqual({ ok: false, error: "decision: fetch failed" });
    expect(fake.calls).toHaveLength(2);
  });

  it("the game's cost total grows with each call: one row per game, priced by model", async () => {
    // claude-haiku-5-5: $0.10 in, $0.50 out per million tokens (prices.ts).
    const llm = llmLayer({ config: ON, db, adapterFor: () => fakeAdapter(() => fakeReply("ok", { inputTokens: 1_000_000, outputTokens: 100_000 })) });
    const gameId = await newGame();
    await llm(gameId, "decision").send(ASK);
    expect(await costs(gameId)).toEqual([{ tokens_in: 1_000_000, tokens_out: 100_000, dollars: 0.15 }]);
    await llm(gameId, "decision").send(ASK);
    expect(await costs(gameId)).toEqual([{ tokens_in: 2_000_000, tokens_out: 200_000, dollars: 0.3 }]);
    expect(await costs(await newGame())).toEqual([]);
  });

  it("a failed call adds nothing", async () => {
    const llm = llmLayer({ config: ON, db, adapterFor: () => fakeAdapter(() => Promise.reject(new LlmHttpError("anthropic", 400))) });
    const gameId = await newGame();
    await llm(gameId, "decision").send(ASK);
    expect(await costs(gameId)).toEqual([]);
  });

  it("a cost that can't be written still returns the reply", async () => {
    const llm = llmLayer({ config: ON, db, adapterFor: () => fakeAdapter(() => fakeReply("ok")) });
    const result = await llm("00000000-0000-0000-0000-000000000000", "decision").send(ASK); // no such game: the row is refused
    expect(result.ok).toBe(true);
  });
});

describe("costReport (the cost script)", () => {
  it("prints per-game totals and games per day", async () => {
    await db.exec("delete from llm_costs");
    const [a, b, c] = [await newGame(), await newGame(), await newGame()];
    await db.query(
      `insert into llm_costs (game_id, tokens_in, tokens_out, dollars, created_at) values
       ($1, 1000, 200, 0.5, '2026-11-14T10:00:00Z'), ($2, 3000, 400, 1.25, '2026-11-15T09:00:00Z'), ($3, 10, 2, 0.0001, '2026-11-15T23:00:00Z')`,
      [a, b, c],
    );
    // Rows older than migration 021 read 0 for the decision, talk and bot-to-bot parts.
    const line = (i: number, o: number, d: string) =>
      `total ${i} in / ${o} out, $${d} | decisions 0 in / 0 out, $0.0000 | talk 0 in / 0 out, $0.0000 | bot-to-bot talk 0 in / 0 out, $0.0000`;
    const report = { text: await costReport(db), a, b, c };
    expect(report.text).toBe(
      [
        "Per game (game, first call UTC, then tokens in / out and dollars for the total, decisions, talk, and the bot-to-bot part of talk):",
        `  ${report.c}  2026-11-15  ${line(10, 2, "0.0001")}`,
        `  ${report.b}  2026-11-15  ${line(3000, 400, "1.2500")}`,
        `  ${report.a}  2026-11-14  ${line(1000, 200, "0.5000")}`,
        "",
        "Per day (UTC day, games, dollars):",
        "  2026-11-15  2  $1.2501",
        "  2026-11-14  1  $0.5000",
        "",
        "Average per game:",
        `  ${line(1337, 201, "0.5834")}`,
        "",

      ].join("\n"),
    );
  });
});
