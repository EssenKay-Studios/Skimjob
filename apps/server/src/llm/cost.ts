// The per-game LLM cost total (migration 015) and the report the cost script prints.
import type { Queryable } from "../db";
import { PRICES } from "./prices";
import type { LlmUsage } from "./types";

/** Estimated dollars for one call. config.ts only accepts priced models. */
function dollarsFor(model: string, usage: LlmUsage): number {
  const price = PRICES[model];
  if (!price) throw new Error(`no price for model ${model}`);
  // Only Anthropic reports cache tokens, and its models list both cache prices.
  const { cacheReadTokens: read = 0, cacheWriteTokens: write = 0 } = usage;
  return (usage.inputTokens * price.input + read * (price.cacheRead ?? price.input) + write * (price.cacheWrite ?? price.input) + usage.outputTokens * price.output) / 1_000_000;
}

/** Adds one call to the game's running total (one row per game). */
export async function addCost(db: Queryable, gameId: string, model: string, usage: LlmUsage): Promise<void> {
  // Tokens in counts every prompt token, cached or not; the dollars price each kind.
  const tokensIn = usage.inputTokens + (usage.cacheReadTokens ?? 0) + (usage.cacheWriteTokens ?? 0);
  await db.query(
    `insert into llm_costs (game_id, tokens_in, tokens_out, dollars) values ($1, $2, $3, $4)
     on conflict (game_id) do update set
       tokens_in = llm_costs.tokens_in + excluded.tokens_in,
       tokens_out = llm_costs.tokens_out + excluded.tokens_out,
       dollars = llm_costs.dollars + excluded.dollars,
       updated_at = now()`,
    [gameId, tokensIn, usage.outputTokens, dollarsFor(model, usage)],
  );
}

const total = (r: { tokens_in: string; tokens_out: string; dollars: string }, n = 1) =>
  `${Math.round(Number(r.tokens_in) / n)} in / ${Math.round(Number(r.tokens_out) / n)} out, $${(Number(r.dollars) / n).toFixed(4)}`;

/** Per-game totals (newest first), games and dollars per day (UTC), then the average per game, as plain text. */
export async function costReport(db: Queryable): Promise<string> {
  const games = await db.query<{ game_id: string; day: string; tokens_in: string; tokens_out: string; dollars: string }>(
    `select game_id, to_char(created_at at time zone 'UTC', 'YYYY-MM-DD') as day, tokens_in::text, tokens_out::text, dollars::text from llm_costs order by created_at desc, game_id`,
  );
  const days = await db.query<{ day: string; games: string; dollars: string }>(
    `select to_char(created_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::text as games, sum(dollars)::text as dollars
     from llm_costs group by 1 order by 1 desc`,
  );
  const [sum] = await db.query<{ tokens_in: string; tokens_out: string; dollars: string }>("select sum(tokens_in)::text as tokens_in, sum(tokens_out)::text as tokens_out, sum(dollars)::text as dollars from llm_costs");
  return [
    "Per game (game, first call UTC, tokens in / out, dollars):",
    ...(games.length ? games.map((g) => `  ${g.game_id}  ${g.day}  ${total(g)}`) : ["  none"]),
    "",
    "Per day (UTC day, games, dollars):",
    ...(days.length ? days.map((d) => `  ${d.day}  ${d.games}  $${Number(d.dollars).toFixed(4)}`) : ["  none"]),
    "",
    "Average per game:",
    `  ${games.length && sum ? total(sum, games.length) : "none"}`,
    "",
  ].join("\n");
}
