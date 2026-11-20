// Gemini generateContent adapter, plain fetch. The key goes in a header, never
// in the URL (URLs end up in logs).
import { parseJson, postJson, type Fetch, type LlmAdapter, type LlmRequest } from "./types";

interface Reply {
  candidates: { content: { parts: { text?: string; thought?: boolean }[] } }[];
  usageMetadata: { promptTokenCount: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
}

export function geminiAdapter(opts: { apiKey: string; model: string; fetch: Fetch }): LlmAdapter {
  return {
    async complete(req: LlmRequest, signal) {
      const body = {
        systemInstruction: { parts: [{ text: req.system }] },
        contents: [{ role: "user", parts: [{ text: req.user }] }],
        generationConfig: { maxOutputTokens: req.maxTokens, responseMimeType: "application/json", responseJsonSchema: req.schema.schema },
      };
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(opts.model)}:generateContent`;
      const res = (await postJson(opts.fetch, "gemini", url, { "x-goog-api-key": opts.apiKey }, body, signal)) as Reply;
      const text = res.candidates[0]!.content.parts.flatMap((p) => (p.text !== undefined && !p.thought ? [p.text] : [])).join("");
      const u = res.usageMetadata;
      // Thinking tokens are billed as output.
      return { json: parseJson("gemini", text), usage: { inputTokens: u.promptTokenCount, outputTokens: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0) } };
    },
  };
}
