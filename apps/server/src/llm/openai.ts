// OpenAI Chat Completions adapter, plain fetch. DeepSeek (and any other
// OpenAI-compatible API) uses it too, with its own base URL and the
// "compatible" dialect: `max_tokens` and JSON mode with the schema in the
// system prompt, which those APIs take where OpenAI's json_schema isn't.
import { parseJson, postJson, type Fetch, type LlmAdapter, type LlmRequest } from "./types";

interface Reply {
  choices: { message: { content: string | null } }[];
  usage: { prompt_tokens: number; completion_tokens: number };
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
      const system = openai ? req.system : `${req.system}\n\nAnswer with JSON only, matching this JSON Schema:\n${JSON.stringify(req.schema.schema)}`;
      const body = {
        model: opts.model,
        [openai ? "max_completion_tokens" : "max_tokens"]: req.maxTokens,
        messages: [
          { role: "system", content: system },
          { role: "user", content: req.user },
        ],
        response_format: openai ? { type: "json_schema", json_schema: { name: req.schema.name, schema: req.schema.schema } } : { type: "json_object" },
      };
      const res = (await postJson(opts.fetch, opts.provider, `${opts.baseUrl}/chat/completions`, { authorization: `Bearer ${opts.apiKey}` }, body, signal)) as Reply;
      return { json: parseJson(opts.provider, res.choices[0]!.message.content ?? ""), usage: { inputTokens: res.usage.prompt_tokens, outputTokens: res.usage.completion_tokens } };
    },
  };
}
