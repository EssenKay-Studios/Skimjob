// The per-game LLM cost total (migrations 015, 021) and the report the cost script prints.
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

/** botTalk: talk woken by another bot's line (crew chat or a DM). */
type CostRole = "decision" | "talk" | "botTalk";

/**
 * Adds one call to the game's running total (one row per game) and to its
 * sub-totals: decision, talk, and for botTalk also the bot-to-bot sub-total,
 * which is part of talk (migration 021).
 */
export async function addCost(db: Queryable, gameId: string, model: string, usage: LlmUsage, role: CostRole = "decision"): Promise<void> {
  const dollars = dollarsFor(model, usage);
  // Tokens in counts every prompt token, cached or not; the dollars price each kind.
  const tokensIn = usage.inputTokens + (usage.cacheReadTokens ?? 0) + (usage.cacheWriteTokens ?? 0);
  const part = (on: boolean) => (on ? [tokensIn, usage.outputTokens, dollars] : [0, 0, 0]);
  await db.query(
    `insert into llm_costs (game_id, tokens_in, tokens_out, dollars,
       decision_in, decision_out, decision_dollars, talk_in, talk_out, talk_dollars, bot_talk_in, bot_talk_out, bot_talk_dollars)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     on conflict (game_id) do update set
       tokens_in = llm_costs.tokens_in + excluded.tokens_in,
       tokens_out = llm_costs.tokens_out + excluded.tokens_out,
       dollars = llm_costs.dollars + excluded.dollars,
       decision_in = llm_costs.decision_in + excluded.decision_in,
       decision_out = llm_costs.decision_out + excluded.decision_out,
       decision_dollars = llm_costs.decision_dollars + excluded.decision_dollars,
       talk_in = llm_costs.talk_in + excluded.talk_in,
       talk_out = llm_costs.talk_out + excluded.talk_out,
       talk_dollars = llm_costs.talk_dollars + excluded.talk_dollars,
       bot_talk_in = llm_costs.bot_talk_in + excluded.bot_talk_in,
       bot_talk_out = llm_costs.bot_talk_out + excluded.bot_talk_out,
       bot_talk_dollars = llm_costs.bot_talk_dollars + excluded.bot_talk_dollars,
       updated_at = now()`,
    [gameId, tokensIn, usage.outputTokens, dollars, ...part(role === "decision"), ...part(role !== "decision"), ...part(role === "botTalk")],
  );
}

const PARTS = [
  ["total", ""],
  ["decisions", "decision_"],
  ["talk", "talk_"],
  ["bot-to-bot talk", "bot_talk_"],
] as const;
const col = (prefix: string, what: "in" | "out" | "dollars") => (prefix === "" ? { in: "tokens_in", out: "tokens_out", dollars: "dollars" }[what] : `${prefix}${what}`);
/** `agg(col)::text as col` for every part, so one query reads a game row or a sum of them. */
const select = (agg: string) => PARTS.flatMap(([, p]) => (["in", "out", "dollars"] as const).map((w) => `${agg}(${col(p, w)})::text as ${col(p, w)}`)).join(", ");
/** One row as "total … | decisions … | …"; `n` divides every number (the average per game). */
const parts = (r: Record<string, string>, n = 1) =>
  PARTS.map(([name, p]) => `${name} ${Math.round(Number(r[col(p, "in")]) / n)} in / ${Math.round(Number(r[col(p, "out")]) / n)} out, $${(Number(r[col(p, "dollars")]) / n).toFixed(4)}`).join(" | ");

/**
 * Per-game totals with the decision, talk and bot-to-bot talk sub-totals
 * (newest first), games and dollars per day (UTC), then the average per game,
 * as plain text. Bot-to-bot talk is part of talk. Older rows show 0 for the parts.
 */
export async function costReport(db: Queryable): Promise<string> {
  const games = await db.query<Record<string, string>>(
    `select game_id, to_char(created_at at time zone 'UTC', 'YYYY-MM-DD') as day, ${select("")} from llm_costs order by created_at desc, game_id`,
  );
  const days = await db.query<{ day: string; games: string; dollars: string }>(
    `select to_char(created_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::text as games, sum(dollars)::text as dollars
     from llm_costs group by 1 order by 1 desc`,
  );
  const [sum] = await db.query<Record<string, string>>(`select ${select("sum")} from llm_costs`);
  return [
    "Per game (game, first call UTC, then tokens in / out and dollars for the total, decisions, talk, and the bot-to-bot part of talk):",
    ...(games.length ? games.map((g) => `  ${g.game_id}  ${g.day}  ${parts(g)}`) : ["  none"]),
    "",
    "Per day (UTC day, games, dollars):",
    ...(days.length ? days.map((d) => `  ${d.day}  ${d.games}  $${Number(d.dollars).toFixed(4)}`) : ["  none"]),
    "",
    "Average per game:",
    `  ${games.length && sum ? parts(sum, games.length) : "none"}`,
    "",
  ].join("\n");
}
