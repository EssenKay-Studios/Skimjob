// QA (#368): edge cases of aborting a dropped decision's provider call. design §19.4
import { PERSONALITIES } from "@skimjob/bots";
import { choicesFor, createGame, viewFor } from "@skimjob/engine";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { LlmConfig } from "../config";
import type { Db } from "../db";
import { testDb } from "../testkit";
import { decide } from "./brain";
import { fakeAdapter, fakeReply } from "./fake";
import { llmLayer } from "./layer";
import { LlmHttpError, type LlmReply, type LlmRequest } from "./types";

const ASK: LlmRequest = { messages: [{ role: "user", text: "Hi" }], maxTokens: 50 };
const ON: LlmConfig = { off: false, decision: { provider: "anthropic", model: "claude-haiku-5-5", apiKey: "k" }, talk: null };
const state = createGame({
  seed: "abort-qa",
  players: Array.from({ length: 3 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, isBot: true })),
  job: "bank",
  eventsEnabled: false,
  voteVisibility: "hiddenThenRevealed",
});
const INPUT = { view: viewFor(state, "p0"), choices: choicesFor(state, "p0"), personality: PERSONALITIES.honest, notes: null, heard: [], dms: [], chat: [], lastCall: false };
const pick = (): LlmReply => ({ ...fakeReply(""), json: { plan: "p", goal: { crew: 1, few: 0, alone: 0 }, notes: "n", command: '{"type":"submitMove","move":{"room":"lobby","duffel":1,"pocket":0}}' } });

let db: Db;
let host: string;
let n = 0;
async function newGame(): Promise<string> {
  const [game] = await db.query<{ id: string }>("insert into games (host_user_id, invite_code) values ($1, $2) returning id", [host, `ABQ${n++}`]);
  return game!.id;
}
const costs = (gameId: string) => db.query<{ tokens_in: number; tokens_out: number }>("select tokens_in::int as tokens_in, tokens_out::int as tokens_out from llm_costs where game_id = $1", [gameId]);

beforeAll(async () => {
  db = await testDb();
  [{ id: host }] = (await db.query<{ id: string }>("insert into users (display_name) values ('Host') returning id")) as [{ id: string }];
}, 60_000);
afterAll(() => db.close());

describe("QA: aborting an LLM call (design §19.4, #368)", () => {
  it("an abort during the retry delay stops the retry: one call, an error, no cost row", async () => {
    const fake = fakeAdapter(() => {
      throw new LlmHttpError("anthropic", 529);
    });
    const gameId = await newGame();
    const stop = new AbortController();
    const pending = llmLayer({ config: ON, db, adapterFor: () => fake, retryDelayMs: 50 })(gameId, "decision").send(ASK, stop.signal);
    await new Promise((r) => setTimeout(r, 10));
    stop.abort();
    const res = await pending;
    expect(res.ok).toBe(false);
    expect(fake.calls).toHaveLength(1);
    expect(await costs(gameId)).toEqual([]);
  });

  it("an adapter that rejects with a retryable error once aborted is still not retried", async () => {
    const fake = fakeAdapter((_req, _call, signal) => new Promise<LlmReply>((_, reject) => signal.addEventListener("abort", () => reject(new LlmHttpError("anthropic", 503)))));
    const stop = new AbortController();
    const pending = llmLayer({ config: ON, db, adapterFor: () => fake, retryDelayMs: 0 })(await newGame(), "decision").send(ASK, stop.signal);
    stop.abort();
    expect((await pending).ok).toBe(false);
    expect(fake.calls).toHaveLength(1);
  });

  it("the layer's own timeout, with a live caller signal, still retries once", async () => {
    const fake = fakeAdapter(() => new Promise<LlmReply>(() => {}));
    const res = await llmLayer({ config: ON, db, adapterFor: () => fake, timeoutMs: 10, retryDelayMs: 0 })(await newGame(), "decision").send(ASK, new AbortController().signal);
    expect(res).toEqual({ ok: false, error: "decision: timed out" });
    expect(fake.calls).toHaveLength(2);
  });

  it("the per-game total adds up across finished calls with an aborted one between them", async () => {
    const gameId = await newGame();
    let call = 0;
    const fake = fakeAdapter(() => (++call === 2 ? new Promise<LlmReply>(() => {}) : fakeReply("ok", { inputTokens: 10 * call, outputTokens: call })));
    const llm = llmLayer({ config: ON, db, adapterFor: () => fake, retryDelayMs: 0 })(gameId, "decision");
    expect((await llm.send(ASK, new AbortController().signal)).ok).toBe(true);
    const stop = new AbortController();
    const aborted = llm.send(ASK, stop.signal);
    stop.abort();
    expect((await aborted).ok).toBe(false);
    expect((await llm.send(ASK)).ok).toBe(true);
    const rows = await costs(gameId);
    expect(rows.reduce((s, r) => s + r.tokens_in, 0)).toBe(10 + 30);
    expect(rows.reduce((s, r) => s + r.tokens_out, 0)).toBe(1 + 3);
  });

  it("decide with an already-superseded signal returns null at once and sends nothing to the adapter", async () => {
    const fake = fakeAdapter(() => pick());
    const stop = new AbortController();
    stop.abort();
    const started = performance.now();
    expect(await decide(llmLayer({ config: ON, db, adapterFor: () => fake })(await newGame(), "decision"), INPUT, 5_000, stop.signal)).toBeNull();
    expect(performance.now() - started).toBeLessThan(1_000);
    expect(fake.calls).toHaveLength(0);
  });

  it("a decision that answers in budget leaves its call's signal un-aborted and counts its tokens", async () => {
    const seen: AbortSignal[] = [];
    const fake = fakeAdapter((_req, _call, signal) => {
      seen.push(signal);
      return pick();
    });
    const gameId = await newGame();
    const out = await decide(llmLayer({ config: ON, db, adapterFor: () => fake })(gameId, "decision"), INPUT, 50, new AbortController().signal);
    expect(out?.command).toMatchObject({ type: "submitMove", player: "p0" });
    await new Promise((r) => setTimeout(r, 80));
    expect(seen.map((s) => s.aborted)).toEqual([false]);
    expect(await costs(gameId)).toHaveLength(1);
  });

  it("a decision past its budget through the real layer aborts the adapter's signal and adds no cost row", async () => {
    const seen: AbortSignal[] = [];
    const fake = fakeAdapter((_req, _call, signal) => {
      seen.push(signal);
      return new Promise<LlmReply>(() => {});
    });
    const gameId = await newGame();
    expect(await decide(llmLayer({ config: ON, db, adapterFor: () => fake, retryDelayMs: 0 })(gameId, "decision"), INPUT, 20)).toBeNull();
    await new Promise((r) => setTimeout(r, 20));
    expect(seen).toHaveLength(1);
    expect(seen[0]!.aborted).toBe(true);
    expect(await costs(gameId)).toEqual([]);
  });
});
