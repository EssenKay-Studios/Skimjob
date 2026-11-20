// The LLM layer (design §19.4): the one call the server makes, reading what a
// person typed in crew chat (read.ts). Picks the configured provider, honours
// the kill switch, times out, retries once, adds each call to the game's cost
// total, and never throws.
import type { Queryable } from "../db";
import type { LlmConfig, LlmModelConfig } from "../config";
import { anthropicAdapter } from "./anthropic";
import { addCost } from "./cost";
import { geminiAdapter } from "./gemini";
import { openaiAdapter } from "./openai";
import { LlmHttpError, type Fetch, type LlmAdapter, type LlmProvider, type LlmResult } from "./types";

const TIMEOUT_MS = 30_000;
const RETRY_DELAY_MS = 1_000;

function realAdapter(m: LlmModelConfig, fetchFn: Fetch): LlmAdapter {
  const common = { apiKey: m.apiKey, model: m.model, fetch: fetchFn };
  switch (m.provider) {
    case "anthropic":
      return anthropicAdapter(common);
    case "gemini":
      return geminiAdapter(common);
    case "openai":
      return openaiAdapter({ ...common, provider: "openai", baseUrl: "https://api.openai.com/v1", dialect: "openai" });
    case "deepseek":
      return openaiAdapter({ ...common, provider: "deepseek", baseUrl: "https://api.deepseek.com", dialect: "compatible" });
  }
}

/** A provider's 4xx (bad request, bad key) won't change on a retry; rate limits, 5xx, timeouts and bad replies might. */
const retryable = (err: unknown) => !(err instanceof LlmHttpError) || err.status === 429 || err.status >= 500;

const describe = (err: unknown) =>
  err instanceof Error ? (err.name === "TimeoutError" || err.name === "AbortError" ? "timed out" : err.message || err.name) : String(err);

export function llmLayer(deps: {
  config: LlmConfig;
  db: Queryable;
  fetch?: Fetch;
  /** Tests and CI pass a fake (fake.ts); CI never calls a real provider. */
  adapterFor?: (m: LlmModelConfig) => LlmAdapter;
  timeoutMs?: number;
  retryDelayMs?: number;
}): (gameId: string) => LlmProvider {
  const { config, db, timeoutMs = TIMEOUT_MS, retryDelayMs = RETRY_DELAY_MS } = deps;
  const adapter = config.model && (deps.adapterFor ?? ((m: LlmModelConfig) => realAdapter(m, deps.fetch ?? fetch)))(config.model);

  return (gameId) => ({
    async send(request): Promise<LlmResult> {
      if (config.off || !config.model || !adapter) return { ok: false, error: "LLM off" };
      let error = "";
      for (let attempt = 0; attempt < 2; attempt++) {
        if (attempt > 0) await new Promise((r) => setTimeout(r, retryDelayMs));
        try {
          const reply = await adapter.complete(request, AbortSignal.timeout(timeoutMs));
          try {
            await addCost(db, gameId, config.model.model, reply.usage);
          } catch (err) {
            console.error(`llm: cost not recorded for game ${gameId}: ${describe(err)}`);
          }
          return { ok: true, reply };
        } catch (err) {
          error = describe(err);
          if (!retryable(err)) break;
        }
      }
      console.error(`llm: call failed for game ${gameId}: ${error}`);
      return { ok: false, error };
    },
  });
}
