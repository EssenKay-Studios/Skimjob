// The per-game LLM cost total (migration 015) and the report the cost script prints.
import type { Queryable } from "../db";
import { PRICES } from "./prices";
import type { LlmUsage } from "./types";

/** Estimated dollars for one call. config.ts only accepts priced models. */
function dollarsFor(model: string, usage: LlmUsage): number {
  const price = PRICES[model];
  if (!price) throw new Error(`no price for model ${model}`);
  return (usage.inputTokens * price.input + usage.outputTokens * price.output) / 1_000_000;
}

/** Adds one call to the game's running total (one row per game). */
export async function addCost(db: Queryable, gameId: string, model: string, usage: LlmUsage): Promise<void> {
  await db.query(
    `insert into llm_costs (game_id, tokens_in, tokens_out, dollars) values ($1, $2, $3, $4)
     on conflict (game_id) do update set
       tokens_in = llm_costs.tokens_in + excluded.tokens_in,
       tokens_out = llm_costs.tokens_out + excluded.tokens_out,
       dollars = llm_costs.dollars + excluded.dollars,
       updated_at = now()`,
    [gameId, usage.inputTokens, usage.outputTokens, dollarsFor(model, usage)],
  );
}

/** Per-game totals (newest first), then games and dollars per day (UTC), as plain text. */
export async function costReport(db: Queryable): Promise<string> {
  const games = await db.query<{ game_id: string; day: string; tokens_in: string; tokens_out: string; dollars: string }>(
    `select game_id, to_char(created_at at time zone 'UTC', 'YYYY-MM-DD') as day, tokens_in::text as tokens_in, tokens_out::text as tokens_out, dollars::text as dollars
     from llm_costs order by created_at desc, game_id`,
  );
  const days = await db.query<{ day: string; games: string; dollars: string }>(
    `select to_char(created_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::text as games, sum(dollars)::text as dollars
     from llm_costs group by 1 order by 1 desc`,
  );
  const usd = (d: string) => `$${Number(d).toFixed(4)}`;
  return [
    "Per game (game, first call UTC, tokens in, tokens out, dollars):",
    ...(games.length ? games.map((g) => `  ${g.game_id}  ${g.day}  ${g.tokens_in}  ${g.tokens_out}  ${usd(g.dollars)}`) : ["  none"]),
    "",
    "Per day (UTC day, games, dollars):",
    ...(days.length ? days.map((d) => `  ${d.day}  ${d.games}  ${usd(d.dollars)}`) : ["  none"]),
    "",
  ].join("\n");
}
