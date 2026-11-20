// The four providers behind one LlmProvider (#345; design §19.4): switching
// LLM_PROVIDER needs no code change, and the one structured call works
// through every adapter. Every reply here is a recorded fake; no network.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "../config";
import type { Db } from "../db";
import { testDb } from "../testkit";
import { llmLayer } from "./layer";
import type { Fetch, LlmRequest } from "./types";

const KEY = "test-key-not-real";

/** A recorded reply per provider: one tool call, then one structured answer. */
/** A recorded structured reply per provider. */
const RECORDED: Record<string, { model: string; keyVar: string; url: string; structured: unknown }> = {
  anthropic: {
    model: "claude-haiku-5-5",
    keyVar: "ANTHROPIC_API_KEY",
    url: "https://api.anthropic.com/v1/messages",
    structured: { content: [{ type: "text", text: '{"room":"vault"}' }], stop_reason: "end_turn", usage: { input_tokens: 200, output_tokens: 10 } },
  },
  openai: {
    model: "gpt-5-mini",
    keyVar: "OPENAI_API_KEY",
    url: "https://api.openai.com/v1/chat/completions",
    structured: { choices: [{ message: { role: "assistant", content: '{"room":"vault"}' } }], usage: { prompt_tokens: 200, completion_tokens: 10 } },
  },
  deepseek: {
    model: "deepseek-chat",
    keyVar: "DEEPSEEK_API_KEY",
    url: "https://api.deepseek.com/chat/completions",
    structured: { choices: [{ message: { role: "assistant", content: '{"room":"vault"}' } }], usage: { prompt_tokens: 200, completion_tokens: 10 } },
  },
  gemini: {
    model: "gemini-2.5-flash",
    keyVar: "GEMINI_API_KEY",
    url: "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
    structured: {
      candidates: [{ content: { role: "model", parts: [{ text: "thinking", thought: true }, { text: '{"room":"vault"}' }] } }],
      usageMetadata: { promptTokenCount: 200, candidatesTokenCount: 6, thoughtsTokenCount: 4 },
    },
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

const ASK: LlmRequest = { system: "Sys", user: "Go", schema: SCHEMA, maxTokens: 500 };

describe.each(Object.keys(RECORDED))("%s adapter", (provider) => {
  const rec = RECORDED[provider]!;

  it("is chosen by LLM_PROVIDER alone and returns the structured output; the key travels only in a header", async () => {
    const config = loadConfig({ LLM_PROVIDER: provider, LLM_MODEL: rec.model, [rec.keyVar]: KEY }).llm;
    const sent: Sent[] = [];
    const res = await llmLayer({ config, db, fetch: recordedFetch([rec.structured], sent) })(gameId).send(ASK);
    expect(res).toEqual({ ok: true, reply: { json: { room: "vault" }, usage: { inputTokens: 200, outputTokens: 10 } } });
    expect(sent.map((s) => s.url)).toEqual([rec.url]);
    expect(Object.values(sent[0]!.headers)).toContain(provider === "openai" || provider === "deepseek" ? `Bearer ${KEY}` : KEY);
    expect(sent[0]!.url + JSON.stringify(sent[0]!.body)).not.toContain(KEY);
  });
});

describe("request shapes", () => {
  const sentFor = async (provider: string, model = RECORDED[provider]!.model) => {
    const rec = RECORDED[provider]!;
    const config = loadConfig({ LLM_PROVIDER: provider, LLM_MODEL: model, [rec.keyVar]: KEY }).llm;
    const sent: Sent[] = [];
    await llmLayer({ config, db, fetch: recordedFetch([rec.structured], sent) })(gameId).send(ASK);
    return sent[0]!.body;
  };

  it("anthropic: the system text, one user message and a closed json_schema output", async () => {
    const body = await sentFor("anthropic");
    expect(body).toMatchObject({ model: "claude-haiku-5-5", max_tokens: 500, system: "Sys", messages: [{ role: "user", content: "Go" }] });
    expect(body).not.toHaveProperty("tools");
    // Anthropic rejects an object schema unless every object, nested ones too, is closed.
    expect(body.output_config).toEqual({
      format: {
        type: "json_schema",
        schema: { ...SCHEMA.schema, additionalProperties: false, properties: { room: { type: "string" }, goal: { type: "object", properties: { crew: { type: "number" } }, required: ["crew"], additionalProperties: false } } },
      },
    });
  });

  it("anthropic: thinking is turned off for Haiku only (Sonnet rejects `disabled`)", async () => {
    expect((await sentFor("anthropic")).thinking).toEqual({ type: "disabled" });
    expect(await sentFor("anthropic", "claude-sonnet-5-5")).not.toHaveProperty("thinking");
  });

  it("openai: json_schema response format and max_completion_tokens", async () => {
    const body = await sentFor("openai");
    expect(body).toMatchObject({ model: "gpt-5-mini", max_completion_tokens: 500 });
    expect(body.response_format).toEqual({ type: "json_schema", json_schema: SCHEMA });
    expect(body.messages).toEqual([
      { role: "system", content: "Sys" },
      { role: "user", content: "Go" },
    ]);
  });

  it("deepseek (OpenAI-compatible): its own base URL, max_tokens, JSON mode with the schema in the system prompt", async () => {
    const body = await sentFor("deepseek");
    expect(body).toMatchObject({ model: "deepseek-chat", max_tokens: 500 });
    expect(body.response_format).toEqual({ type: "json_object" });
    const [system, user] = body.messages as { role: string; content: string }[];
    expect(system!.role).toBe("system");
    expect(system!.content).toContain("Sys");
    expect(system!.content).toContain(JSON.stringify(SCHEMA.schema));
    expect(user).toEqual({ role: "user", content: "Go" });
  });

  it("gemini: system instruction, JSON response schema, thought parts skipped and thinking tokens billed as output", async () => {
    const body = await sentFor("gemini");
    expect(body).toEqual({
      systemInstruction: { parts: [{ text: "Sys" }] },
      contents: [{ role: "user", parts: [{ text: "Go" }] }],
      generationConfig: { maxOutputTokens: 500, responseMimeType: "application/json", responseJsonSchema: SCHEMA.schema },
    });
  });
});

describe("bad replies", () => {
  it("structured output that isn't JSON is a clean error, not a throw", async () => {
    const config = loadConfig({ LLM_PROVIDER: "openai", LLM_MODEL: "gpt-5-mini", OPENAI_API_KEY: KEY }).llm;
    const notJson = { choices: [{ message: { content: "the vault" } }], usage: { prompt_tokens: 1, completion_tokens: 1 } };
    const llm = llmLayer({ config, db, fetch: recordedFetch([notJson, notJson], []), retryDelayMs: 0 })(gameId);
    expect(await llm.send(ASK)).toEqual({ ok: false, error: "openai: reply is not valid JSON" });
  });
});
