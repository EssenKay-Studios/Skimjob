// OpenAI Chat Completions adapter, plain fetch. DeepSeek (and any other
// OpenAI-compatible API) uses it too, with its own base URL and the
// "compatible" dialect: `max_tokens` and JSON mode with the schema in the
// system prompt, which those APIs take where OpenAI's json_schema isn't.
import { parseJson, postJson, type Fetch, type LlmAdapter, type LlmMessage, type LlmRequest } from "./types";

interface Reply {
  choices: { message: { content: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[] } }[];
  usage: { prompt_tokens: number; completion_tokens: number };
}

function messages(m: LlmMessage): unknown[] {
  if (m.role === "user") return [{ role: "user", content: m.text }];
  if (m.role === "tool") return m.results.map((r) => ({ role: "tool", tool_call_id: r.id, content: r.content }));
  return [
    {
      role: "assistant",
      content: m.text || null,
      ...(m.toolCalls.length ? { tool_calls: m.toolCalls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: JSON.stringify(c.input) } })) } : {}),
    },
  ];
}

export function openaiAdapter(opts: {
  provider: string;
  baseUrl: string;
  dialect: "openai" | "compatible";
  apiKey: string;
  model: string;
  fetch: Fetch;
}): LlmAdapter {
  return {
    async complete(req: LlmRequest, signal) {
      const openai = opts.dialect === "openai";
      const system = [req.system, !openai && req.schema ? `Answer with JSON only, matching this JSON Schema:\n${JSON.stringify(req.schema.schema)}` : undefined].filter(Boolean).join("\n\n");
      const body = {
        model: opts.model,
        [openai ? "max_completion_tokens" : "max_tokens"]: req.maxTokens,
        messages: [...(system ? [{ role: "system", content: system }] : []), ...req.messages.flatMap(messages)],
        ...(req.tools?.length ? { tools: req.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } })) } : {}),
        ...(req.schema
          ? { response_format: openai ? { type: "json_schema", json_schema: { name: req.schema.name, schema: req.schema.schema } } : { type: "json_object" } }
          : {}),
      };
      const res = (await postJson(opts.fetch, opts.provider, `${opts.baseUrl}/chat/completions`, { authorization: `Bearer ${opts.apiKey}` }, body, signal)) as Reply;
      const msg = res.choices[0]!.message;
      const text = msg.content ?? "";
      const toolCalls = (msg.tool_calls ?? []).map((c) => ({ id: c.id, name: c.function.name, input: parseJson(opts.provider, c.function.arguments) }));
      return {
        message: { role: "assistant", text, toolCalls },
        ...(req.schema && toolCalls.length === 0 ? { json: parseJson(opts.provider, text) } : {}),
        usage: { inputTokens: res.usage.prompt_tokens, outputTokens: res.usage.completion_tokens },
      };
    },
  };
}
