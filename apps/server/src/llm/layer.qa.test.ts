// QA edge cases for the LLM layer (#345; design §19.4): concurrent calls on one
// game's cost total, malformed or hanging provider replies through the real
// adapters, keys never in an error or a log, and kill-switch boundaries.
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { loadConfig, type LlmConfig, type LlmModelConfig } from "../config";
import type { Db } from "../db";
import { testDb } from "../testkit";
import { fakeAdapter, fakeReply } from "./fake";
import { llmLayer } from "./layer";
import { LlmHttpError, type Fetch, type LlmRequest } from "./types";

const KEY = "qa-secret-key-not-real";
const ASK: LlmRequest = {
  messages: [{ role: "user", text: "Hi" }],
  maxTokens: 50,
};
const MODELS: Record<string, LlmModelConfig> = {
  anthropic: { provider: "anthropic", model: "claude-haiku-5-5", apiKey: KEY },
  openai: { provider: "openai", model: "gpt-5-mini", apiKey: KEY },
  deepseek: { provider: "deepseek", model: "deepseek-chat", apiKey: KEY },
  gemini: { provider: "gemini", model: "gemini-2.5-flash", apiKey: KEY },
};
const configFor = (m: LlmModelConfig): LlmConfig => ({
  off: false,
  decision: m,
  talk: m,
});

let db: Db;
let host: string;
let n = 0;
async function newGame(): Promise<string> {
  const [game] = await db.query<{ id: string }>(
    "insert into games (host_user_id, invite_code) values ($1, $2) returning id",
    [host, `LQA${n++}`],
  );
  return game!.id;
}
const costs = (gameId: string) =>
  db.query(
    "select tokens_in::int as tokens_in, tokens_out::int as tokens_out, dollars::float as dollars from llm_costs where game_id = $1",
    [gameId],
  );

beforeAll(async () => {
  db = await testDb();
  [{ id: host }] = (await db.query<{ id: string }>(
    "insert into users (display_name) values ('Host') returning id",
  )) as [{ id: string }];
}, 60_000);
afterAll(() => db.close());
afterEach(() => vi.restoreAllMocks());

/** A fetch that answers every call with the same status and body text. */
const fixedFetch =
  (status: number, body: string, calls: { n: number } = { n: 0 }): Fetch =>
  async () => {
    calls.n++;
    return new Response(body, {
      status,
      headers: { "content-type": "application/json" },
    });
  };

describe("cost total under concurrent calls", () => {
  it("ten calls at once on one game add up exactly, in one row", async () => {
    const llm = llmLayer({
      config: configFor(MODELS.anthropic!),
      db,
      adapterFor: () =>
        fakeAdapter(() =>
          fakeReply("ok", { inputTokens: 1_000_000, outputTokens: 0 }),
        ),
    });
    const gameId = await newGame();
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        llm(gameId, i % 2 ? "talk" : "decision").send(ASK),
      ),
    );
    expect(results.every((r) => r.ok)).toBe(true);
    // claude-haiku-5-5: $0.10 per million input tokens.
    expect(await costs(gameId)).toEqual([
      { tokens_in: 10_000_000, tokens_out: 0, dollars: 1 },
    ]);
  });

  it("a reply with zero tokens still creates the game's row, at $0", async () => {
    const llm = llmLayer({
      config: configFor(MODELS.anthropic!),
      db,
      adapterFor: () =>
        fakeAdapter(() => fakeReply("ok", { inputTokens: 0, outputTokens: 0 })),
    });
    const gameId = await newGame();
    await llm(gameId, "decision").send(ASK);
    expect(await costs(gameId)).toEqual([
      { tokens_in: 0, tokens_out: 0, dollars: 0 },
    ]);
  });
});

describe.each(Object.keys(MODELS))(
  "%s adapter: bad replies are clean errors, never throws",
  (name) => {
    const model = MODELS[name]!;

    it.each([
      ["an empty JSON object", "{}"],
      ["a body that isn't JSON", "<html>oops</html>"],
    ])(
      "%s: retried once, then { ok: false }, nothing recorded",
      async (_, body) => {
        const calls = { n: 0 };
        const llm = llmLayer({
          config: configFor(model),
          db,
          fetch: fixedFetch(200, body, calls),
          retryDelayMs: 0,
        });
        const gameId = await newGame();
        const result = await llm(gameId, "decision").send(ASK);
        expect(result.ok).toBe(false);
        expect(calls.n).toBe(2);
        expect(await costs(gameId)).toEqual([]);
      },
    );

    it("an HTTP error whose body echoes the key never puts the key in the error", async () => {
      const llm = llmLayer({
        config: configFor(model),
        db,
        fetch: fixedFetch(401, JSON.stringify({ error: `bad key ${KEY}` })),
        retryDelayMs: 0,
      });
      const result = await llm(await newGame(), "decision").send(ASK);
      expect(result).toEqual({
        ok: false,
        error: `decision: ${name}: HTTP 401`,
      });
    });

    it("a fetch that never answers is timed out on both attempts", async () => {
      let calls = 0;
      const hanging: Fetch = (_url, init) =>
        new Promise((_, reject) => {
          calls++;
          init!.signal!.addEventListener(
            "abort",
            () => reject(init!.signal!.reason as Error),
            { once: true },
          );
        });
      const llm = llmLayer({
        config: configFor(model),
        db,
        fetch: hanging,
        timeoutMs: 20,
        retryDelayMs: 0,
      });
      expect(await llm(await newGame(), "talk").send(ASK)).toEqual({
        ok: false,
        error: "talk: timed out",
      });
      expect(calls).toBe(2);
    });
  },
);

describe("no choice / no candidate (a safety block): a clean error, retried", () => {
  it.each([
    [
      "openai",
      { choices: [], usage: { prompt_tokens: 10, completion_tokens: 0 } },
    ],
    [
      "deepseek",
      { choices: [], usage: { prompt_tokens: 10, completion_tokens: 0 } },
    ],
    [
      "gemini",
      {
        candidates: [],
        promptFeedback: { blockReason: "SAFETY" },
        usageMetadata: { promptTokenCount: 10 },
      },
    ],
  ])("%s", async (name, body) => {
    const calls = { n: 0 };
    const llm = llmLayer({
      config: configFor(MODELS[name]!),
      db,
      fetch: fixedFetch(200, JSON.stringify(body), calls),
      retryDelayMs: 0,
    });
    const result = await llm(await newGame(), "decision").send(ASK);
    expect(result.ok).toBe(false);
    expect(calls.n).toBe(2);
  });

  it("anthropic: an empty content list is a valid, empty reply, and its cost is recorded", async () => {
    const body = {
      content: [],
      stop_reason: "end_turn",
      usage: { input_tokens: 1_000_000, output_tokens: 0 },
    };
    const llm = llmLayer({
      config: configFor(MODELS.anthropic!),
      db,
      fetch: fixedFetch(200, JSON.stringify(body)),
    });
    const gameId = await newGame();
    const result = await llm(gameId, "decision").send(ASK);
    expect(result.ok && result.reply.message).toMatchObject({
      text: "",
      toolCalls: [],
    });
    expect(await costs(gameId)).toEqual([
      { tokens_in: 1_000_000, tokens_out: 0, dollars: 0.1 },
    ]);
  });
});

describe("retry edges", () => {
  it("a 5xx then a 400: two attempts, the second error is reported", async () => {
    const fake = fakeAdapter((_, call) => {
      throw new LlmHttpError("anthropic", call === 1 ? 503 : 400);
    });
    const llm = llmLayer({
      config: configFor(MODELS.anthropic!),
      db,
      adapterFor: () => fake,
      retryDelayMs: 0,
    });
    expect(await llm(await newGame(), "decision").send(ASK)).toEqual({
      ok: false,
      error: "decision: anthropic: HTTP 400",
    });
    expect(fake.calls).toHaveLength(2);
  });

  it("a thrown non-Error value is still a clean error", async () => {
    const fake = fakeAdapter(() => {
      throw "boom";
    });
    const llm = llmLayer({
      config: configFor(MODELS.anthropic!),
      db,
      adapterFor: () => fake,
      retryDelayMs: 0,
    });
    expect(await llm(await newGame(), "decision").send(ASK)).toEqual({
      ok: false,
      error: "decision: boom",
    });
  });

  it("a cost-write failure logs the game but never the key", async () => {
    const logged: string[] = [];
    vi.spyOn(console, "error").mockImplementation(
      (...args: unknown[]) => void logged.push(args.join(" ")),
    );
    const llm = llmLayer({
      config: configFor(MODELS.anthropic!),
      db,
      adapterFor: () => fakeAdapter(() => fakeReply("ok")),
    });
    const result = await llm("not-a-uuid", "decision").send(ASK);
    expect(result.ok).toBe(true);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toContain("not-a-uuid");
    expect(logged.join("\n")).not.toContain(KEY);
  });
});

describe("kill switch boundaries (env)", () => {
  const ENV = {
    LLM_PROVIDER: "openai",
    LLM_MODEL: "gpt-5",
    OPENAI_API_KEY: KEY,
  };

  it.each(["0", "", "true", "yes", "on"])(
    "LLM_OFF=%j is not the kill switch (only exactly 1 is)",
    (value) => {
      expect(loadConfig({ ...ENV, LLM_OFF: value }).llm.off).toBe(false);
    },
  );

  it("the kill switch makes no fetch at all through a real adapter", async () => {
    const calls = { n: 0 };
    const llm = llmLayer({
      config: { ...loadConfig({ ...ENV, LLM_OFF: "1" }).llm },
      db,
      fetch: fixedFetch(200, "{}", calls),
    });
    expect(await llm(await newGame(), "decision").send(ASK)).toEqual({
      ok: false,
      error: "LLM off",
    });
    expect(calls.n).toBe(0);
  });

  it("provider and model are trimmed; the key is trimmed too", () => {
    expect(
      loadConfig({
        LLM_TALK_PROVIDER: " gemini ",
        LLM_TALK_MODEL: " gemini-2.5-flash ",
        GEMINI_API_KEY: ` ${KEY}\n`,
      }).llm.talk,
    ).toEqual(MODELS.gemini);
  });
});
