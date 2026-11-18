// Dollars per million tokens, per model, for the per-game cost estimate
// (#345). A model must be listed here before LLM_MODEL / LLM_TALK_MODEL can
// name it (config.ts refuses to start otherwise). List prices, standard tier,
// short prompts; check them against the provider's page before a trial.
// Anthropic's prompt cache (#385): reads and 5-minute writes have their own prices
// (writes 1.25x input; reads 0.1x on Haiku 5.5, $0.10 on Sonnet 5.5 and $0.20 on Opus 5.5).
export const PRICES: Readonly<Record<string, { readonly input: number; readonly output: number; readonly cacheRead?: number; readonly cacheWrite?: number }>> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "gpt-5-mini": { input: 0.25, output: 2 },
  "gpt-5": { input: 1.25, output: 10 },
  "gemini-2.5-flash": { input: 0.3, output: 2.5 },
  "gemini-2.5-pro": { input: 1.25, output: 10 },
  "deepseek-chat": { input: 0.28, output: 0.42 },
};
