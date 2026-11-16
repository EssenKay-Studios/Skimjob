// Dollars per million tokens, per model, for the per-game cost estimate
// (#345). A model must be listed here before LLM_MODEL / LLM_TALK_MODEL can
// name it (config.ts refuses to start otherwise). List prices, standard tier,
// short prompts; check them against the provider's page before a trial.
export const PRICES: Readonly<Record<string, { readonly input: number; readonly output: number }>> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-opus-5-5": { input: 4, output: 20 },
  "gpt-5-mini": { input: 0.25, output: 2 },
  "gpt-5": { input: 1.25, output: 10 },
  "gemini-2.5-flash": { input: 0.3, output: 2.5 },
  "gemini-2.5-pro": { input: 1.25, output: 10 },
  "deepseek-chat": { input: 0.28, output: 0.42 },
};
