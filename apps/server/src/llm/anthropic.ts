// Anthropic Messages API adapter, plain fetch (no SDK; #345 Decisions).
import { parseJson, postJson, type Fetch, type LlmAdapter, type LlmRequest } from "./types";

const URL_ = "https://api.anthropic.com/v1/messages";
const VERSION = "2026-10-21";

interface Reply {
  content: { type: string; text?: string }[];
  usage: { input_tokens: number; output_tokens: number };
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
        // Haiku thinks by default: its thinking tokens count against max_tokens (cut-off JSON) and add seconds to a small read.
        // Sonnet doesn't think before it answers, and rejects "disabled".
        ...(opts.model.includes("haiku") ? { thinking: { type: "disabled" } } : {}),
        system: req.system,
        messages: [{ role: "user", content: req.user }],
        output_config: { format: { type: "json_schema", schema: closed(req.schema.schema) } },
      };
      const res = (await postJson(opts.fetch, "anthropic", URL_, { "x-api-key": opts.apiKey, "anthropic-version": VERSION }, body, signal)) as Reply;
      const text = res.content.flatMap((b) => (b.type === "text" && b.text !== undefined ? [b.text] : [])).join("");
      return { json: parseJson("anthropic", text), usage: { inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens } };
    },
  };
}
