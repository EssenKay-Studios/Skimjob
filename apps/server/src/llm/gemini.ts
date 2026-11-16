// Gemini generateContent adapter, plain fetch. The key goes in a header, never
// in the URL (URLs end up in logs).
import { parseJson, postJson, type Fetch, type LlmAdapter, type LlmMessage, type LlmRequest } from "./types";

interface Part {
  text?: string;
  thought?: boolean;
  functionCall?: { id?: string; name: string; args?: unknown };
}
interface Reply {
  candidates: { content: { parts: Part[] } }[];
  usageMetadata: { promptTokenCount: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
}

// Function responses are matched to calls by name and order, so they carry no
// id (older models give none).
function content(m: LlmMessage): unknown {
  if (m.role === "user") return { role: "user", parts: [{ text: m.text }] };
  if (m.role === "tool") return { role: "user", parts: m.results.map((r) => ({ functionResponse: { name: r.name, response: { result: r.content } } })) };
  if (m.raw?.provider === "gemini") return { role: "model", parts: m.raw.content };
  return { role: "model", parts: [...(m.text ? [{ text: m.text }] : []), ...m.toolCalls.map((c) => ({ functionCall: { name: c.name, args: c.input } }))] };
}

export function geminiAdapter(opts: { apiKey: string; model: string; fetch: Fetch }): LlmAdapter {
  return {
    async complete(req: LlmRequest, signal) {
      const body = {
        ...(req.system ? { systemInstruction: { parts: [{ text: req.system }] } } : {}),
        contents: req.messages.map(content),
        ...(req.tools?.length
          ? { tools: [{ functionDeclarations: req.tools.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: t.parameters })) }] }
          : {}),
        generationConfig: {
          maxOutputTokens: req.maxTokens,
          ...(req.schema ? { responseMimeType: "application/json", responseJsonSchema: req.schema.schema } : {}),
        },
      };
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(opts.model)}:generateContent`;
      const res = (await postJson(opts.fetch, "gemini", url, { "x-goog-api-key": opts.apiKey }, body, signal)) as Reply;
      const parts = res.candidates[0]!.content.parts;
      const text = parts.flatMap((p) => (p.text !== undefined && !p.thought ? [p.text] : [])).join("");
      const toolCalls = parts.flatMap((p, i) => (p.functionCall ? [{ id: p.functionCall.id ?? `call_${i}`, name: p.functionCall.name, input: p.functionCall.args ?? {} }] : []));
      const u = res.usageMetadata;
      return {
        message: { role: "assistant", text, toolCalls, raw: { provider: "gemini", content: parts } },
        ...(req.schema && toolCalls.length === 0 ? { json: parseJson("gemini", text) } : {}),
        // Thinking tokens are billed as output.
        usage: { inputTokens: u.promptTokenCount, outputTokens: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0) },
      };
    },
  };
}
