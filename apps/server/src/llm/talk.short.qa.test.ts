// QA edge cases for short bot lines, who a line is for, and no repeats (#386;
// design §16): the 80-character boundary after trimming, the canned voice lines
// under the cap, `for` answers the model may get wrong, and repeats in a DM call.
import { PERSONALITIES } from "@skimjob/bots";
import { BOT_LINE_MAX_CHARS, BOT_REPEAT_LINES, VOICES } from "@skimjob/content";
import { createGame, viewFor, type GameState } from "@skimjob/engine";
import { describe, expect, it } from "vitest";
import type { ChatMessage } from "../chat";
import { cleanSay, talk, talkPromptFor, type TalkMode } from "./talk";
import type { LlmProvider } from "./types";

const game = (): GameState =>
  createGame({
    seed: "talk-short-qa",
    players: Array.from({ length: 4 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, isBot: i > 0 })),
    job: "bank",
    eventsEnabled: false,
    voteVisibility: "hiddenThenRevealed",
  });
const crew: TalkMode = { dm: null, canDm: true };
const msg = (from: string, text: string, to: string | null = null): ChatMessage => ({ id: `${from}${to}${text}`, from, to, at: "2026-11-01T00:00:00.000Z", text, verified: false });
const input = (chat: readonly ChatMessage[] = [], mode: TalkMode = crew) => ({ view: viewFor(game(), "p1"), personality: PERSONALITIES.honest, voice: VOICES[0]!, notes: null, chat, mode });
const answer = (json: unknown): LlmProvider => ({
  async send() {
    return { ok: true, reply: { message: { role: "assistant", text: JSON.stringify(json), toolCalls: [] }, json, usage: { inputTokens: 1, outputTokens: 1 } } };
  },
});
const say = (text: string, forWho: unknown = []) => answer({ say: text, lie: false, opinion: "o", for: forWho });

describe("the 80-character cap at its edge (design §16)", () => {
  it("counts the line after trimming: 80 characters with spaces around is kept, 81 is dropped", () => {
    const view = input().view;
    expect(cleanSay(`  ${"1".repeat(BOT_LINE_MAX_CHARS)}  \n`, view, false)).toBe("1".repeat(BOT_LINE_MAX_CHARS));
    expect(cleanSay(`${"a".repeat(BOT_LINE_MAX_CHARS - 1)} b`, view, false)).toBeNull();
  });

  it("every voice's canned lines fit the cap: samples, phrases and the off-topic line a bot posts without a model call", () => {
    for (const v of VOICES) for (const t of [...v.examples, ...v.phrases, v.offTopic]) expect([...t].length, t).toBeLessThanOrEqual(BOT_LINE_MAX_CHARS);
  });

  it("an over-long line from the model never posts and its notes don't claim it was said", async () => {
    const out = await talk(say("x ".repeat(BOT_LINE_MAX_CHARS)), input());
    expect(out?.say).toBeNull();
    expect(out?.line).not.toContain("I said");
  });
});

describe("`for` answers the model may get wrong (design §16)", () => {
  const wakes = async (forWho: unknown) => (await talk(say("Vault?", forWho), input()))?.wakes;

  it('"Everyone" in any case, even next to names, is everyone', async () => {
    expect(await wakes(["EveryOne"])).toBe("everyone");
    expect(await wakes(["p2", "everyone"])).toBe("everyone");
  });

  it("only itself, a bare string, non-strings or duplicates wake nobody new", async () => {
    expect(await wakes(["p1"])).toEqual([]);
    expect(await wakes("everyone")).toEqual([]);
    expect(await wakes([2, null, { id: "p2" }])).toEqual([]);
    expect(await wakes(["p2", "p2"])).toEqual(["p2"]);
  });

  it("a DM call is not asked who its line is for (a bot's DM wakes nobody in live.ts)", () => {
    const req = talkPromptFor(input([], { dm: "p0" }));
    expect(Object.keys((req.schema!.schema as { properties: object; required: string[] }).properties)).not.toContain("for");
    expect((req.schema!.schema as { required: string[] }).required).not.toContain("for");
  });
});

describe("no repeats at the edges (design §16)", () => {
  it("ignores spacing, case and punctuation, but not different words", async () => {
    const chat = [msg("p1", "Vault... AGAIN?!  Really.")];
    expect((await talk(say("vault again really"), input(chat)))?.say).toBeNull();
    expect((await talk(say("  Vault, again — really?? "), input(chat)))?.say).toBeNull();
    expect((await talk(say("Vault again, really not"), input(chat)))?.say).toBe("Vault again, really not");
  });

  it("the 5th newest own line still blocks; the 6th no longer does", async () => {
    const own = Array.from({ length: BOT_REPEAT_LINES + 1 }, (_, i) => msg("p1", `Line ${i}`));
    expect((await talk(say("line 1"), input(own)))?.say).toBeNull();
    expect((await talk(say("line 0"), input(own)))?.say).toBe("line 0");
  });

  it("a dropped repeat's notes don't claim it was said", async () => {
    const out = await talk(say("Same again: 2 short"), input([msg("p1", "same again, 2 short")]));
    expect(out?.say).toBeNull();
    expect(out?.line).not.toContain("I said");
  });

  it("in a DM call: its crew lines and that thread block, its DMs to someone else don't", async () => {
    const chat = [msg("p1", "Crew line 1"), msg("p1", "Thread line 2", "p0"), msg("p1", "Other thread 3", "p3")];
    const dm: TalkMode = { dm: "p0" };
    expect((await talk(say("crew line 1"), input(chat, dm)))?.say).toBeNull();
    expect((await talk(say("thread line 2"), input(chat, dm)))?.say).toBeNull();
    expect((await talk(say("other thread 3"), input(chat, dm)))?.say).toBe("other thread 3");
    expect(JSON.stringify(talkPromptFor(input(chat, dm)).messages)).not.toContain("Other thread");
  });
});
