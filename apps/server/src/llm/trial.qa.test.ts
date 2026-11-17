// QA for the Talking bots trial runner and the cost split (#354; design §19.4), on the fake client.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../db";
import { testDb } from "../testkit";
import { addCost, costReport } from "./cost";
import { fakeAdapter, fakeReply } from "./fake";
import { runTrial } from "./trial";

const model = { provider: "anthropic", model: "claude-haiku-5-5", apiKey: "k" } as const;
const llm = { off: false, decision: model, talk: model };
const fake = () => fakeAdapter(() => ({ ...fakeReply(""), json: { say: "", lie: false, opinion: "p? fine" } }));

let db: Db;
beforeEach(async () => {
  db = await testDb();
});
afterEach(() => db.close());

describe("trial runner edges (design §19.4)", () => {
  it("refuses before touching the database: no game, user or cost row", async () => {
    await expect(runTrial({ db, llm: { ...llm, off: true }, games: 1, players: 6, capDollars: 1 })).rejects.toThrow();
    expect(await db.query("select 1 from games")).toHaveLength(0);
    expect(await db.query("select 1 from llm_costs")).toHaveLength(0);
  });

  it("plays the smallest crew (3 bots) to the end", async () => {
    await runTrial({ db, llm, games: 1, players: 3, capDollars: 100, timeScale: 0.002, adapterFor: () => fake() });
    const [g] = await db.query<{ status: string }>("select status from games");
    expect(g?.status).toBe("ended");
    expect(await db.query("select 1 from seats")).toHaveLength(3);
  }, 60_000);

  it("plays every game when the cap is never reached, each with its own cost row", async () => {
    await runTrial({ db, llm, games: 2, players: 4, capDollars: 100, timeScale: 0.002, adapterFor: () => fake() });
    expect(await db.query("select 1 from games where status = 'ended'")).toHaveLength(2);
    const [r] = await db.query<{ n: string; parts: string; total: string }>(
      "select count(*)::text as n, sum(decision_dollars + talk_dollars)::text as parts, sum(dollars)::text as total from llm_costs",
    );
    expect(r!.n).toBe("2");
    // decision + talk is the whole total: every call lands in exactly one of them.
    expect(Number(r!.parts)).toBeCloseTo(Number(r!.total), 9);
  }, 60_000);
});

describe("cost report edges", () => {
  it("prints none everywhere on an empty table", async () => {
    const text = await costReport(db);
    expect(text).toContain("Average per game:\n  none");
  });

  it("talk woken by a person counts in talk but not in bot-to-bot talk", async () => {
    const [u] = await db.query<{ id: string }>("insert into users (display_name) values ('H') returning id");
    const [g] = await db.query<{ id: string }>("insert into games (host_user_id, invite_code, settings) values ($1, 'qa1', '{}') returning id", [u!.id]);
    await addCost(db, g!.id, model.model, { inputTokens: 10, outputTokens: 2 }, "talk");
    const [r] = await db.query<Record<string, string | number>>("select * from llm_costs");
    expect(r).toMatchObject({ talk_in: 10, talk_out: 2, bot_talk_in: 0, bot_talk_out: 0, decision_in: 0 });
  });
});
