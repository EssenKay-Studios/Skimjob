// The four providers behind one LlmProvider (#345; design §19.4): switching
// LLM_PROVIDER needs no code change, and tool calls and structured output work
// through every adapter. Every reply here is a recorded fake; no network.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "../config";
import type { Db } from "../db";
import { testDb } from "../testkit";
import { llmLayer } from "./layer";
import type { Fetch, LlmMessage, LlmRequest } from "./types";

const KEY = "test-key-not-real";

/** A recorded reply per provider: one tool call, then one structured answer. */
const RECORDED: Record<string, { model: string; keyVar: string; url: string; toolCall: unknown; structured: unknown }> = {
  anthropic: {
    model: "claude-haiku-5-5",
    keyVar: "ANTHROPIC_API_KEY",
    url: "https://api.anthropic.com/v1/messages",
    toolCall: {
      content: [
        { type: "thinking", thinking: "", signature: "sig" },
        { type: "text", text: "Checking." },
        { type: "tool_use", id: "toolu_1", name: "rule", input: { topic: "vault" } },
      ],
      stop_reason: "tool_use",
      usage: { input_tokens: 120, output_tokens: 30 },
    },
    structured: { content: [{ type: "text", text: '{"room":"vault"}' }], stop_reason: "end_turn", usage: { input_tokens: 200, output_tokens: 10 } },
  },
  openai: {
    model: "gpt-5-mini",
    keyVar: "OPENAI_API_KEY",
    url: "https://api.openai.com/v1/chat/completions",
    toolCall: {
      choices: [{ message: { role: "assistant", content: "Checking.", tool_calls: [{ id: "call_1", type: "function", function: { name: "rule", arguments: '{"topic":"vault"}' } }] } }],
      usage: { prompt_tokens: 120, completion_tokens: 30 },
    },
    structured: { choices: [{ message: { role: "assistant", content: '{"room":"vault"}' } }], usage: { prompt_tokens: 200, completion_tokens: 10 } },
  },
  deepseek: {
    model: "deepseek-chat",
    keyVar: "DEEPSEEK_API_KEY",
    url: "https://api.deepseek.com/chat/completions",
    toolCall: {
      choices: [{ message: { role: "assistant", content: "Checking.", tool_calls: [{ id: "call_1", type: "function", function: { name: "rule", arguments: '{"topic":"vault"}' } }] } }],
      usage: { prompt_tokens: 120, completion_tokens: 30 },
    },
    structured: { choices: [{ message: { role: "assistant", content: '{"room":"vault"}' } }], usage: { prompt_tokens: 200, completion_tokens: 10 } },
  },
  gemini: {
    model: "gemini-2.5-flash",
    keyVar: "GEMINI_API_KEY",
    url: "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
    toolCall: {
      candidates: [{ content: { role: "model", parts: [{ text: "thinking", thought: true }, { text: "Checking." }, { functionCall: { name: "rule", args: { topic: "vault" } }, thoughtSignature: "sig" }] } }],
      usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 20, thoughtsTokenCount: 10 },
    },
    structured: { candidates: [{ content: { role: "model", parts: [{ text: '{"room":"vault"}' }] } }], usageMetadata: { promptTokenCount: 200, candidatesTokenCount: 10 } },
  },
};

interface Sent {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

/** Answers each POST with the next recorded reply and keeps what was sent. */
function recordedFetch(replies: unknown[], sent: Sent[]): Fetch {
  return (async (url: string, init: RequestInit) => {
    sent.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(init.body as string) as Record<string, unknown> });
    return new Response(JSON.stringify(replies.shift()), { status: 200, headers: { "content-type": "application/json" } });
  }) as Fetch;
}

const TOOLS = [{ name: "rule", description: "Look up a rule", parameters: { type: "object", properties: { topic: { type: "string" } }, required: ["topic"] } }];
const SCHEMA = { name: "move", schema: { type: "object", properties: { room: { type: "string" }, goal: { type: "object", properties: { crew: { type: "number" } }, required: ["crew"] } }, required: ["room"] } };

let db: Db;
let gameId: string;
beforeAll(async () => {
  db = await testDb();
  const [user] = await db.query<{ id: string }>("insert into users (display_name) values ('Host') returning id");
  const [game] = await db.query<{ id: string }>("insert into games (host_user_id, invite_code) values ($1, 'LLMAD') returning id", [user!.id]);
  gameId = game!.id;
}, 60_000);
afterAll(() => db.close());

describe.each(Object.keys(RECORDED))("%s adapter", (provider) => {
  const rec = RECORDED[provider]!;

  it("passes the abort signal to fetch; an abort is an error result, not retried (design §19.4)", async () => {
    const config = loadConfig({ LLM_PROVIDER: provider, LLM_MODEL: rec.model, [rec.keyVar]: KEY }).llm;
    let calls = 0;
    const hang: typeof fetch = (_url, init) =>
      new Promise((_, reject) => {
        calls++;
        init!.signal!.addEventListener("abort", () => reject(init!.signal!.reason as Error));
      });
    const stop = new AbortController();
    const pending = llmLayer({ config, db, fetch: hang, retryDelayMs: 0 })(gameId, "decision").send({ messages: [{ role: "user", text: "Hi" }], maxTokens: 50 }, stop.signal);
    stop.abort();
    expect((await pending).ok).toBe(false);
    expect(calls).toBe(1);
  });

  it("is chosen by LLM_PROVIDER alone, and does a tool call round trip and structured output", async () => {
    const config = loadConfig({ LLM_PROVIDER: provider, LLM_MODEL: rec.model, [rec.keyVar]: KEY }).llm;
    const sent: Sent[] = [];
    const llm = llmLayer({ config, db, fetch: recordedFetch([rec.toolCall, rec.structured], sent) })(gameId, "decision");

    const ask: LlmRequest = { system: "You are a bot.", messages: [{ role: "user", text: "Pick a room." }], tools: TOOLS, maxTokens: 500 };
    const first = await llm.send(ask);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.reply.message.text).toBe("Checking.");
    expect(first.reply.message.toolCalls).toEqual([{ id: expect.any(String), name: "rule", input: { topic: "vault" } }]);
    expect(first.reply.usage).toMatchObject({ inputTokens: 120, outputTokens: 30 });

    const call = first.reply.message.toolCalls[0]!;
    const followUp: LlmMessage[] = [...ask.messages, first.reply.message, { role: "tool", results: [{ id: call.id, name: "rule", content: "The vault holds 3 coins." }] }];
    const second = await llm.send({ ...ask, messages: followUp, schema: SCHEMA });
    expect(second.ok && second.reply.json).toEqual({ room: "vault" });

    // The key travels only in a header: never in the URL or the body.
    expect(sent.map((s) => s.url)).toEqual([rec.url, rec.url]);
    for (const s of sent) {
      expect(Object.values(s.headers)).toContain(provider === "openai" || provider === "deepseek" ? `Bearer ${KEY}` : KEY);
      expect(s.url + JSON.stringify(s.body)).not.toContain(KEY);
    }
    expect(JSON.stringify(sent[0]!.body)).toContain("Look up a rule");
    expect(JSON.stringify(sent[1]!.body)).toContain("The vault holds 3 coins.");
  });
});

describe("request shapes", () => {
  const twoCalls = async (provider: string) => {
    const rec = RECORDED[provider]!;
    const config = loadConfig({ LLM_PROVIDER: provider, LLM_MODEL: rec.model, [rec.keyVar]: KEY }).llm;
    const sent: Sent[] = [];
    const llm = llmLayer({ config, db, fetch: recordedFetch([rec.toolCall, rec.structured], sent) })(gameId, "decision");
    const ask: LlmRequest = { system: "Sys", messages: [{ role: "user", text: "Go" }], tools: TOOLS, maxTokens: 500 };
    const first = await llm.send(ask);
    if (!first.ok) throw new Error(first.error);
    const call = first.reply.message.toolCalls[0]!;
    await llm.send({ ...ask, messages: [...ask.messages, first.reply.message, { role: "tool", results: [{ id: call.id, name: "rule", content: "ok" }] }], schema: SCHEMA });
    return sent.map((s) => s.body);
  };

  it("anthropic: tools, json_schema output, and the reply's own blocks (thinking too) sent back verbatim", async () => {
    const [first, second] = await twoCalls("anthropic");
    expect(first).toMatchObject({ model: "claude-haiku-5-5", max_tokens: 500, system: "Sys", tools: [{ name: "rule", input_schema: TOOLS[0]!.parameters }] });
    expect(first).not.toHaveProperty("tool_choice");
    // Anthropic rejects an object schema unless every object, nested ones too, is closed.
    expect(second!.output_config).toEqual({
      format: {
        type: "json_schema",
        schema: { ...SCHEMA.schema, additionalProperties: false, properties: { room: { type: "string" }, goal: { type: "object", properties: { crew: { type: "number" } }, required: ["crew"], additionalProperties: false } } },
      },
    });
    expect(second!.messages).toEqual([
      { role: "user", content: "Go" },
      { role: "assistant", content: (RECORDED.anthropic!.toolCall as { content: unknown }).content },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_1", content: "ok" }] },
    ]);
  });

  it("anthropic caching (#385): a cachePrefix request marks the end of its system text; cache reads and writes are counted at their prices", async () => {
    const config = loadConfig({ LLM_PROVIDER: "anthropic", LLM_MODEL: "claude-haiku-5-5", ANTHROPIC_API_KEY: KEY }).llm;
    const sent: Sent[] = [];
    const reply = { content: [{ type: "text", text: '{"room":"vault"}' }], usage: { input_tokens: 300, output_tokens: 10, cache_read_input_tokens: 2_000, cache_creation_input_tokens: 1_000 } };
    const [game] = await db.query<{ id: string }>("insert into games (host_user_id, invite_code) select host_user_id, 'LLMCACHE' from games where id = $1 returning id", [gameId]);
    const llm = llmLayer({ config, db, fetch: recordedFetch([reply, reply], sent) })(game!.id, "decision");
    const res = await llm.send({ system: "Sys", messages: [{ role: "user", text: "Go" }], tools: TOOLS, schema: SCHEMA, maxTokens: 500, cachePrefix: true });
    expect(res.ok && res.reply.usage).toEqual({ inputTokens: 300, outputTokens: 10, cacheReadTokens: 2_000, cacheWriteTokens: 1_000 });
    // Tools render before the system text, so the one breakpoint caches both; the per-call user message comes after it.
    expect(sent[0]!.body.system).toEqual([{ type: "text", text: "Sys", cache_control: { type: "ephemeral" } }]);
    expect(sent[0]!.body.messages).toEqual([{ role: "user", content: "Go" }]);
    // Without cachePrefix (talk) nothing is marked.
    await llm.send({ system: "Sys", messages: [{ role: "user", text: "Go" }], schema: SCHEMA, maxTokens: 500 });
    expect(sent[1]!.body.system).toBe("Sys");
    // Haiku 5.5: input $0.1, cache read $0.01, cache write $0.125, output $0.5 per million.
    const [row] = await db.query<{ tokens_in: number; dollars: number }>("select tokens_in, dollars from llm_costs where game_id = $1", [game!.id]);
    expect(row!.tokens_in).toBe(2 * 3_300);
    expect(row!.dollars).toBeCloseTo((2 * (300 * 0.1 + 2_000 * 0.01 + 1_000 * 0.125 + 10 * 0.5)) / 1_000_000, 12);
  });

  it("anthropic: thinking is turned off for Haiku only (Sonnet rejects `disabled`)", async () => {
    const sent: Sent[] = [];
    for (const model of ["claude-haiku-5-5", "claude-sonnet-5-5"]) {
      const config = loadConfig({ LLM_PROVIDER: "anthropic", LLM_MODEL: model, ANTHROPIC_API_KEY: KEY }).llm;
      const llm = llmLayer({ config, db, fetch: recordedFetch([RECORDED.anthropic!.structured], sent) })(gameId, "decision");
      await llm.send({ messages: [{ role: "user", text: "Go" }], maxTokens: 50 });
    }
    expect(sent[0]!.body.thinking).toEqual({ type: "disabled" });
    expect(sent[1]!.body).not.toHaveProperty("thinking");
  });

  it("openai: json_schema response format and max_completion_tokens", async () => {
    const [first, second] = await twoCalls("openai");
    expect(first).toMatchObject({ model: "gpt-5-mini", max_completion_tokens: 500, tools: [{ type: "function", function: { name: "rule", parameters: TOOLS[0]!.parameters } }] });
    expect(second!.response_format).toEqual({ type: "json_schema", json_schema: SCHEMA });
    expect(second!.messages).toEqual([
      { role: "system", content: "Sys" },
      { role: "user", content: "Go" },
      { role: "assistant", content: "Checking.", tool_calls: [{ id: "call_1", type: "function", function: { name: "rule", arguments: '{"topic":"vault"}' } }] },
      { role: "tool", tool_call_id: "call_1", content: "ok" },
    ]);
  });

  it("deepseek (OpenAI-compatible): its own base URL, max_tokens, JSON mode with the schema in the system prompt", async () => {
    const [first, second] = await twoCalls("deepseek");
    expect(first).toMatchObject({ model: "deepseek-chat", max_tokens: 500 });
    expect(second!.response_format).toEqual({ type: "json_object" });
    const system = (second!.messages as { role: string; content: string }[])[0]!;
    expect(system.role).toBe("system");
    expect(system.content).toContain("Sys");
    expect(system.content).toContain(JSON.stringify(SCHEMA.schema));
  });

  it("gemini: function declarations, JSON response schema, thinking tokens billed as output, parts sent back verbatim", async () => {
    const [first, second] = await twoCalls("gemini");
    expect(first).toMatchObject({
      systemInstruction: { parts: [{ text: "Sys" }] },
      tools: [{ functionDeclarations: [{ name: "rule", parametersJsonSchema: TOOLS[0]!.parameters }] }],
      generationConfig: { maxOutputTokens: 500 },
    });
    expect(second!.generationConfig).toEqual({ maxOutputTokens: 500, responseMimeType: "application/json", responseJsonSchema: SCHEMA.schema });
    expect(second!.contents).toEqual([
      { role: "user", parts: [{ text: "Go" }] },
      { role: "model", parts: (RECORDED.gemini!.toolCall as { candidates: { content: { parts: unknown } }[] }).candidates[0]!.content.parts },
      { role: "user", parts: [{ functionResponse: { name: "rule", response: { result: "ok" } } }] },
    ]);
  });

  it("an assistant message from another provider is rebuilt from its text and tool calls", async () => {
    const config = loadConfig({ LLM_PROVIDER: "gemini", LLM_MODEL: "gemini-2.5-flash", GEMINI_API_KEY: KEY }).llm;
    const sent: Sent[] = [];
    const llm = llmLayer({ config, db, fetch: recordedFetch([RECORDED.gemini!.structured], sent) })(gameId, "decision");
    const foreign: LlmMessage = { role: "assistant", text: "Hm.", toolCalls: [{ id: "toolu_1", name: "rule", input: { topic: "x" } }], raw: { provider: "anthropic", content: [] } };
    await llm.send({ messages: [{ role: "user", text: "Go" }, foreign], maxTokens: 50 });
    expect((sent[0]!.body.contents as unknown[])[1]).toEqual({ role: "model", parts: [{ text: "Hm." }, { functionCall: { name: "rule", args: { topic: "x" } } }] });
  });
});

describe("bad replies", () => {
  it("structured output that isn't JSON is a clean error, not a throw", async () => {
    const config = loadConfig({ LLM_PROVIDER: "openai", LLM_MODEL: "gpt-5-mini", OPENAI_API_KEY: KEY }).llm;
    const notJson = { choices: [{ message: { content: "the vault" } }], usage: { prompt_tokens: 1, completion_tokens: 1 } };
    const llm = llmLayer({ config, db, fetch: recordedFetch([notJson, notJson], []), retryDelayMs: 0 })(gameId, "decision");
    expect(await llm.send({ messages: [{ role: "user", text: "Go" }], schema: SCHEMA, maxTokens: 50 })).toEqual({ ok: false, error: "decision: openai: reply is not valid JSON" });
  });
});
