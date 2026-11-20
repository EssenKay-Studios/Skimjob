// The LLM layer's plain data types (design §19.4). The server's reader
// sees only LlmProvider; the adapters (anthropic.ts, openai.ts, gemini.ts)
// turn these into each provider's HTTP API.

/** A JSON Schema object (structured output). */
export type JsonSchema = Readonly<Record<string, unknown>>;

/** One structured call: a system text, one user message, and the schema the reply must match. */
export interface LlmRequest {
  readonly system: string;
  readonly user: string;
  /** The reply's text is JSON matching this schema, parsed into `LlmReply.json`. */
  readonly schema: { readonly name: string; readonly schema: JsonSchema };
  readonly maxTokens: number;
}

export interface LlmUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
}

export interface LlmReply {
  /** The parsed structured output. */
  readonly json: unknown;
  readonly usage: LlmUsage;
}

/** Never thrown: a failure is a value (the message just isn't read). */
export type LlmResult = { readonly ok: true; readonly reply: LlmReply } | { readonly ok: false; readonly error: string };

/** What the server's reader talks to, for one game. Never throws. */
export interface LlmProvider {
  send(request: LlmRequest): Promise<LlmResult>;
}

/** One provider's HTTP API. Throws LlmHttpError (or a network/abort error) on failure. */
export interface LlmAdapter {
  complete(request: LlmRequest, signal: AbortSignal): Promise<LlmReply>;
}

export type Fetch = typeof fetch;

/** A provider answered with a non-2xx status. Carries no body or key, so it is safe to log. */
export class LlmHttpError extends Error {
  constructor(
    readonly provider: string,
    readonly status: number,
  ) {
    super(`${provider}: HTTP ${status}`);
  }
}

/** POSTs JSON and returns the parsed JSON reply, or throws LlmHttpError. */
export async function postJson(fetchFn: Fetch, provider: string, url: string, headers: Record<string, string>, body: unknown, signal: AbortSignal): Promise<unknown> {
  const res = await fetchFn(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal });
  if (!res.ok) throw new LlmHttpError(provider, res.status);
  return res.json();
}

/** Parses structured output text; a reply that isn't JSON is a provider failure. */
export function parseJson(provider: string, text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${provider}: reply is not valid JSON`);
  }
}
