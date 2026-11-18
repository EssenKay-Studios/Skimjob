// The LLM layer's plain data types (talking bots, #340; design §19.4). Bot code
// sees only LlmProvider; the adapters (anthropic.ts, openai.ts, gemini.ts)
// turn these into each provider's HTTP API.

/** A JSON Schema object (tool parameters, structured output). */
export type JsonSchema = Readonly<Record<string, unknown>>;

export interface LlmToolCall {
  readonly id: string;
  readonly name: string;
  readonly input: unknown;
}

export interface LlmToolResult {
  /** The id of the tool call this answers. */
  readonly id: string;
  readonly name: string;
  /** Plain text or JSON text. */
  readonly content: string;
}

export type LlmMessage =
  | { readonly role: "user"; readonly text: string }
  /** An earlier reply (`LlmReply.message`), sent back as it came. */
  | {
      readonly role: "assistant";
      readonly text: string;
      readonly toolCalls: readonly LlmToolCall[];
      /** The provider's own content (thinking blocks, thought signatures), sent back verbatim to the same provider only. */
      readonly raw?: { readonly provider: string; readonly content: unknown };
    }
  /** Answers to every tool call of the assistant message just before it. */
  | { readonly role: "tool"; readonly results: readonly LlmToolResult[] };

export interface LlmTool {
  readonly name: string;
  readonly description: string;
  readonly parameters: JsonSchema;
}

export interface LlmRequest {
  readonly system?: string;
  readonly messages: readonly LlmMessage[];
  /** Tools the model may call (the model chooses; never forced). */
  readonly tools?: readonly LlmTool[];
  /** Structured output: the reply's text is JSON matching this schema, parsed into `LlmReply.json`. */
  readonly schema?: { readonly name: string; readonly schema: JsonSchema };
  readonly maxTokens: number;
  /** The tools, system text and schema are the same on every call of this kind: providers that need it marked (Anthropic) cache them (#385). */
  readonly cachePrefix?: boolean;
}

export interface LlmUsage {
  /** Input tokens at the full price (with Anthropic caching: those not read from or written to the cache). */
  readonly inputTokens: number;
  readonly outputTokens: number;
  /** Input tokens read from the provider's prompt cache (Anthropic). */
  readonly cacheReadTokens?: number;
  /** Input tokens written to the provider's prompt cache (Anthropic). */
  readonly cacheWriteTokens?: number;
}

export type LlmAssistantMessage = Extract<LlmMessage, { role: "assistant" }>;

export interface LlmReply {
  /** The reply's text and tool calls; append it to the messages to continue the conversation. */
  readonly message: LlmAssistantMessage;
  /** The parsed structured output, when the request had a schema and the model answered in text. */
  readonly json?: unknown;
  readonly usage: LlmUsage;
}

/** Never thrown: a failure is a value the caller falls back on (today's bot). */
export type LlmResult = { readonly ok: true; readonly reply: LlmReply } | { readonly ok: false; readonly error: string };

/** What bot code talks to: one game, one role (decision or talk). Never throws. */
export interface LlmProvider {
  /** An aborted `signal` stops the provider call (no retry) and gives an error result. */
  send(request: LlmRequest, signal?: AbortSignal): Promise<LlmResult>;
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
