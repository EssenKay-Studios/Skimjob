// The Talking bots trial runner and the cost split (Talking bots 10/10, #354; design §19.4):
// on the fake client, so CI never calls a real LLM.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../db";
import { testDb } from "../testkit";
import { addCost, costReport } from "./cost";
import { fakeAdapter, fakeReply } from "./fake";
import { runTrial } from "./trial";

const model = { provider: "anthropic", model: "claude-haiku-5-5", apiKey: "k" } as const;
const llm = { off: false, decision: model, talk: model };

let db: Db;
beforeEach(async () => {
  db = await testDb();
});
afterEach(() => db.close());

const game = async () => {
  const [u] = await db.query<{ id: string }>("insert into users (display_name) values ('H') returning id");
  const [g] = await db.query<{ id: string }>("insert into games (host_user_id, invite_code, settings) values ($1, $2, '{}') returning id", [u!.id, Math.random().toString(36).slice(2)]);
  return g!.id;
};

describe("cost split (design §19.4)", () => {
  it("keeps one row per game with decision, talk and bot-to-bot sub-totals; bot-to-bot is part of talk", async () => {
    const id = await game();
    const usage = { inputTokens: 1_000_000, outputTokens: 0 }; // Haiku 5.5: $0.10 per million in
    await addCost(db, id, model.model, usage, "decision");
    await addCost(db, id, model.model, usage, "talk");
    await addCost(db, id, model.model, usage, "botTalk");
    const rows = await db.query<Record<string, string>>("select * from llm_costs");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ tokens_in: 3_000_000, decision_in: 1_000_000, talk_in: 2_000_000, bot_talk_in: 1_000_000 });
    expect(Number(rows[0]!.dollars)).toBeCloseTo(0.3);
    expect(Number(rows[0]!.decision_dollars)).toBeCloseTo(0.1);
    expect(Number(rows[0]!.talk_dollars)).toBeCloseTo(0.2);
    expect(Number(rows[0]!.bot_talk_dollars)).toBeCloseTo(0.1);
  });

  it("reads rows from before migration 021 as 0 for the parts", async () => {
    const id = await game();
    await db.query("insert into llm_costs (game_id, tokens_in, tokens_out, dollars) values ($1, 500, 50, 0.25)", [id]);
    const text = await costReport(db);
    expect(text).toContain("total 500 in / 50 out, $0.2500 | decisions 0 in / 0 out, $0.0000 | talk 0 in / 0 out, $0.0000 | bot-to-bot talk 0 in / 0 out, $0.0000");
  });

  it("prints per-game lines, games per day and the average per game", async () => {
    await addCost(db, await game(), model.model, { inputTokens: 1_000_000, outputTokens: 0 }, "decision");
    const g2 = await game();
    await addCost(db, g2, model.model, { inputTokens: 3_000_000, outputTokens: 0 }, "botTalk");
    const text = await costReport(db);
    expect(text).toMatch(/Per day[^\n]*\n {2}\d{4}-\d\d-\d\d {2}2 {2}\$0\.4000/);
    expect(text).toContain("Average per game:\n  total 2000000 in / 0 out, $0.2000 | decisions 500000 in / 0 out, $0.0500 | talk 1500000 in / 0 out, $0.1500 | bot-to-bot talk 1500000 in / 0 out, $0.1500");
  });
});

describe("trial runner (design §19.4)", () => {
  const fake = () => fakeAdapter(() => ({ ...fakeReply(""), json: { say: "", lie: false, opinion: "p? fine" } }));

  it("refuses LLM_OFF=1 and unset models", async () => {
    await expect(runTrial({ db, llm: { ...llm, off: true }, games: 1, players: 6, capDollars: 1 })).rejects.toThrow("LLM_OFF=1");
    await expect(runTrial({ db, llm: { off: false, decision: null, talk: model }, games: 1, players: 6, capDollars: 1 })).rejects.toThrow("needs both models");
    await expect(runTrial({ db, llm: { off: false, decision: model, talk: null }, games: 1, players: 6, capDollars: 1 })).rejects.toThrow("needs both models");
  });

  it("plays a bot-only game with Talking bots on and ends with the cost report", async () => {
    const adapter = fake();
    const report = await runTrial({ db, llm, games: 1, players: 4, capDollars: 100, timeScale: 0.002, adapterFor: () => adapter });
    const games = await db.query<{ status: string; settings: { talkingBots: boolean; sessionLength: string } }>("select status, settings from games");
    expect(games).toHaveLength(1);
    expect(games[0]!.status).toBe("ended");
    expect(games[0]!.settings).toMatchObject({ talkingBots: true, sessionLength: "15m" });
    expect(await db.query("select 1 from seats where user_id is not null")).toHaveLength(0);
    expect(adapter.calls.length).toBeGreaterThan(0);
    expect(report).toContain("Average per game:");
    expect(report).not.toContain("none\n\nPer day");
  }, 60_000);

  it("stops starting games once the dollar cap is reached", async () => {
    const lines: string[] = [];
    // One call at 100 in / 20 out on Haiku 5.5 costs about $0.00002, so a cap this low is hit within game 1.
    await runTrial({ db, llm, games: 3, players: 4, capDollars: 0.00001, timeScale: 0.002, adapterFor: () => fake(), log: (l) => lines.push(l) });
    expect(await db.query("select 1 from games")).toHaveLength(1);
    expect(lines.some((l) => l.includes("cap $0.00001 reached"))).toBe(true);
  }, 60_000);
});
