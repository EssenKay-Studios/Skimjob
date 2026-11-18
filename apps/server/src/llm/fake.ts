// The fake LLM client for tests and CI (#345): answers from a script, counts
// calls, never touches the network. Pass it as `llmLayer({ adapterFor })`.
import type { LlmAdapter, LlmReply, LlmRequest } from "./types";

/** Each call runs `answer` with the request; a thrown error is a failed call, like a provider's. */
export function fakeAdapter(answer: (request: LlmRequest, call: number, signal: AbortSignal) => LlmReply | Promise<LlmReply>): LlmAdapter & { readonly calls: LlmRequest[] } {
  const calls: LlmRequest[] = [];
  return {
    calls,
    async complete(request, signal) {
      calls.push(request);
      const reply = answer(request, calls.length, signal);
      // A reply that never settles stays pending until the layer's timeout aborts it.
      return Promise.race([
        reply,
        new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason as Error), { once: true })),
      ]);
    },
  };
}

/** A plain text reply with the given usage. */
export function fakeReply(text: string, usage = { inputTokens: 100, outputTokens: 20 }): LlmReply {
  return { message: { role: "assistant", text, toolCalls: [] }, usage };
}
