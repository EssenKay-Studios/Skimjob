// The bots' phrase catalog: every line of every voice fits the bot line limits with the
// worst slot values, states its fact without name-calling, and every kind has variants. design §15.2, §16
import { describe, expect, it } from "vitest";
import { BANK_JOB } from "./jobs";
import { PHRASE_KINDS, PHRASES, type PhraseKind } from "./phrases";
import { BOT_BANNED_WORDS, BOT_LINE_MAX_CHARS, BOT_LINE_MAX_WORDS } from "./setup";
import { VOICES } from "./voices";

/** The slots each kind's lines must carry (the fact), and no others. */
const SLOTS: Readonly<Record<PhraseKind, readonly string[]>> = {
  bell: ["{room}", "{n}"], raid: ["{room}"], missing: ["{n}"], wanted: ["{n}"], going: ["{room}"], was: ["{room}"],
  accuseSeen: ["{name}"], accuseQuiet: ["{name}"], accuseRole: ["{name}"], accuse: ["{name}"],
  defend: [], trust: ["{name}"], vote: ["{name}"], skip: [], deny: [], admit: ["{n}"], deflect: [],
  plan: ["{room}", "{n}"], deal: ["{room}", "{n}"], nodeal: ["{room}", "{n}"],
};
const rooms = Object.values(BANK_JOB.rooms).map((r) => r.name);
/** A nickname at the server's 24-character limit, in two words: the worst case for characters. A name of more words can push a line over the word cap; `lineText` then drops it (bots package). */
const NAME = "Bartholomew Montgomery-X";
const all = VOICES.flatMap((v) => PHRASE_KINDS.flatMap((kind) => PHRASES[v.id][kind].map((line) => ({ voice: v.id, kind, line }))));
const words = (text: string) => text.trim().split(/\s+/).length;

describe("the phrase catalog — design §15.2", () => {
  it("has about 720 lines, at least 2 per kind and voice, more for the kinds said most", () => {
    expect(NAME).toHaveLength(24);
    expect(all.length).toBeGreaterThanOrEqual(700);
    for (const v of VOICES) {
      expect(Object.keys(PHRASES[v.id]).sort()).toEqual([...PHRASE_KINDS].sort());
      for (const kind of PHRASE_KINDS) expect(PHRASES[v.id][kind].length, `${v.id} ${kind}`).toBeGreaterThanOrEqual(2);
      for (const kind of ["bell", "missing", "going", "was", "defend", "vote", "plan"] as const) expect(PHRASES[v.id][kind].length, `${v.id} ${kind}`).toBeGreaterThanOrEqual(8);
      const lines = PHRASE_KINDS.flatMap((kind) => PHRASES[v.id][kind]);
      expect(new Set(lines).size, `${v.id} repeats a line`).toBe(lines.length);
    }
  });

  it("every line carries exactly its kind's slots", () => {
    for (const { voice, kind, line } of all) expect((line.match(/\{[a-z]+\}/g) ?? []).sort(), `${voice} ${kind}: ${line}`).toEqual([...SLOTS[kind]].sort());
  });

  it("every line fits the bot line limits with every room name, a two-digit number and the longest name — design §16", () => {
    expect(rooms).toEqual(expect.arrayContaining(["Manager's office", "Deposit boxes", "Server room"]));
    for (const { voice, kind, line } of all) {
      for (const room of rooms) {
        const text = line.replace("{room}", room).replace("{n}", "12").replace("{name}", NAME);
        expect(words(text), `${voice} ${kind}: ${text}`).toBeLessThanOrEqual(BOT_LINE_MAX_WORDS);
        expect([...text].length, `${voice} ${kind}: ${text}`).toBeLessThanOrEqual(BOT_LINE_MAX_CHARS);
      }
    }
  });

  it("facts only: no line calls anyone names — design §15.2", () => {
    const banned = new RegExp(`\\b(?:${BOT_BANNED_WORDS.join("|")})\\b`, "i");
    for (const { voice, kind, line } of all) expect(banned.test(line), `${voice} ${kind}: ${line}`).toBe(false);
  });
});
