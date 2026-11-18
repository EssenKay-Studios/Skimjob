// Anthropic Messages API adapter, plain fetch (no SDK; #345 Decisions).
import { parseJson, postJson, type Fetch, type LlmAdapter, type LlmMessage, type LlmRequest } from "./types";

const URL_ = "https://api.anthropic.com/v1/messages";
const VERSION = "2026-10-21";

type Block = { type: "text"; text: string } | { type: "tool_use"; id: string; name: string; input: unknown } | { type: string };
interface Reply {
  content: Block[];
  usage: { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null };
}

function message(m: LlmMessage): unknown {
  if (m.role === "user") return { role: "user", content: m.text };
  if (m.role === "tool") return { role: "user", content: m.results.map((r) => ({ type: "tool_result", tool_use_id: r.id, content: r.content })) };
  if (m.raw?.provider === "anthropic") return { role: "assistant", content: m.raw.content };
  return {
    role: "assistant",
    content: [...(m.text ? [{ type: "text", text: m.text }] : []), ...m.toolCalls.map((c) => ({ type: "tool_use", id: c.id, name: c.name, input: c.input }))],
  };
}

/** Structured output refuses an object schema that doesn't say `additionalProperties: false`, at every level. */
const closed = (s: unknown): unknown => {
  if (Array.isArray(s)) return s.map(closed);
  if (typeof s !== "object" || s === null) return s;
  const out = Object.fromEntries(Object.entries(s).map(([k, v]) => [k, closed(v)]));
  return (s as { type?: unknown }).type === "object" ? { ...out, additionalProperties: false } : out;
};

export function anthropicAdapter(opts: { apiKey: string; model: string; fetch: Fetch }): LlmAdapter {
  return {
    async complete(req: LlmRequest, signal) {
      const body = {
        model: opts.model,
        max_tokens: req.maxTokens,
        // Haiku thinks by default: its thinking tokens count against max_tokens (cut-off JSON) and add seconds to a decision with a short budget.
        // Sonnet doesn't think before it answers, and rejects "disabled".
        ...(opts.model.includes("haiku") ? { thinking: { type: "disabled" } } : {}),
        // #385: one cache breakpoint at the end of the system text caches the tools and system (render order: tools, system, messages).
        ...(req.system ? { system: req.cachePrefix ? [{ type: "text", text: req.system, cache_control: { type: "ephemeral" } }] : req.system } : {}),
        messages: req.messages.map(message),
        ...(req.tools?.length ? { tools: req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters })) } : {}),
        ...(req.schema ? { output_config: { format: { type: "json_schema", schema: closed(req.schema.schema) } } } : {}),
      };
      const res = (await postJson(opts.fetch, "anthropic", URL_, { "x-api-key": opts.apiKey, "anthropic-version": VERSION }, body, signal)) as Reply;
      const text = res.content.flatMap((b) => (b.type === "text" && "text" in b ? [b.text] : [])).join("");
      const toolCalls = res.content.flatMap((b) => (b.type === "tool_use" && "id" in b ? [{ id: b.id, name: b.name, input: b.input }] : []));
      return {
        message: { role: "assistant", text, toolCalls, raw: { provider: "anthropic", content: res.content } },
        ...(req.schema && toolCalls.length === 0 ? { json: parseJson("anthropic", text) } : {}),
        usage: {
          inputTokens: res.usage.input_tokens,
          outputTokens: res.usage.output_tokens,
          cacheReadTokens: res.usage.cache_read_input_tokens ?? 0,
          cacheWriteTokens: res.usage.cache_creation_input_tokens ?? 0,
        },
      };
    },
  };
}
