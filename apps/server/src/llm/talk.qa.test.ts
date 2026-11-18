// QA edge cases for bots in crew chat (#349; design §15.2, §19.3): the reply
// guards at their limits, the keyword gate's word boundaries, and the notes
// merge when the 2,000-character cap cut the front. DMs (#351): where a
// bot's message goes, and when a `dm` field is offered at all.
import { createGame, handleCommand, viewFor, type GameState } from "@skimjob/engine";
import { describe, expect, it } from "vitest";
import { CHAT_MAX_CHARS } from "../settings";
import { NOTES_MAX, type BotNotes } from "./brain";
import { PERSONALITIES } from "@skimjob/bots";
import { BOT_LINE_MAX_CHARS, VOICES } from "@skimjob/content";
import { fakeReply } from "./fake";
import { cleanSay, keepTalkLines, onTopicByWords, talk, talkPromptFor, type TalkMode } from "./talk";
import type { LlmProvider } from "./types";

const game = (players = 4): GameState =>
  createGame({
    seed: "talk-qa",
    players: Array.from({ length: players }, (_, i) => ({ id: `p${i}`, name: `P${i}`, isBot: i > 0 })),
    job: "bank",
    eventsEnabled: false,
    voteVisibility: "hiddenThenRevealed",
  });
/** p1 locked into `room`, in a 5-player game (so the Server room is open, design §3.1). */
const inRoom = (room: "lobby" | "serverRoom") => {
  const r = handleCommand(game(5), { type: "submitMove", player: "p1", move: { room, duffel: 1, pocket: 0 } });
  if (!r.ok) throw new Error(r.reason);
  return viewFor(r.state, "p1");
};
const notes = (text: string): BotNotes => ({ round: 1, goal: { crew: 1, few: 0, alone: 0 }, text });

describe("reply guards at their limits (design §15.2)", () => {
  it("drops a reply over the bot line limit, counting characters not UTF-16 units; people's limit is unchanged", () => {
    expect(cleanSay(`3${"🙂".repeat(BOT_LINE_MAX_CHARS - 1)}`, inRoom("lobby"), false)).toHaveLength(BOT_LINE_MAX_CHARS * 2 - 1);
    expect(cleanSay(`3${"🙂".repeat(BOT_LINE_MAX_CHARS)}`, inRoom("lobby"), false)).toBeNull();
    expect(CHAT_MAX_CHARS).toBe(500);
  });

  it("a whitespace-only or control-character reply is never posted", () => {
    expect(cleanSay("   \n ", inRoom("lobby"), false)).toBeNull();
    expect(cleanSay("vault\u0007", inRoom("lobby"), false)).toBeNull();
  });

  it("refuses bare-domain and www links, keeps ordinary dotted text", () => {
    expect(cleanSay("see www.example.org", inRoom("lobby"), false)).toBeNull();
    expect(cleanSay("go to heist.gg now", inRoom("lobby"), false)).toBeNull();
    expect(cleanSay("Vault. Then the office.", inRoom("lobby"), false)).toBe("Vault. Then the office.");
  });

  it("a two-word room name is matched whole, by name or id, in any case", () => {
    expect(cleanSay("I'm in the server room", inRoom("serverRoom"), false)).toBe("I'm in the server room");
    expect(cleanSay("i am going to the SERVER ROOM", inRoom("lobby"), false)).toBeNull();
    expect(cleanSay("I'm at serverRoom", inRoom("lobby"), true)).toBe("I'm at serverRoom");
  });

  it("before it locks a move, a room claim is not checked; a claim about someone else never is", () => {
    expect(cleanSay("I'm in the vault", viewFor(game(), "p1"), false)).toBe("I'm in the vault");
    expect(cleanSay("P2 said they were in the vault", inRoom("lobby"), false)).toBe("P2 said they were in the vault");
  });
});

describe("the keyword gate's boundaries (design §15.2)", () => {
  it("matches whole words only: a game word inside another word is not enough", () => {
    expect(onTopicByWords("jobless weekend plans", [])).toBe(false);
    expect(onTopicByWords("the JOB, people", [])).toBe(true);
  });

  it("one-letter names never put a message on topic; a player's name in any case does", () => {
    expect(onTopicByWords("a b c", ["a", "b"])).toBe(false);
    expect(onTopicByWords("hey p0, you there?", ["p0", "P0"])).toBe(true);
    expect(onTopicByWords("MAYA what do you think", ["Maya Lee"])).toBe(true);
  });
});

describe("talk lines survive a decision's rewrite (design §19.3)", () => {
  it("keeps the talk line when the cap cut the front of what the decision read", () => {
    const read = `${"a".repeat(NOTES_MAX - 10)}\nold`;
    const line = "Round 2 chat: I said \"lobby\".";
    const now = `${read}\n${line}`.slice(-NOTES_MAX);
    const out = keepTalkLines(notes("rewritten"), read, now);
    expect(out.text).toBe(`rewritten\n${line}`);
  });

  it("adds nothing when no talk line came in, and stays within the cap", () => {
    expect(keepTalkLines(notes("rewritten"), "same", "same").text).toBe("rewritten");
    expect(keepTalkLines(notes("r".repeat(NOTES_MAX)), "", "talk").text).toHaveLength(NOTES_MAX);
  });
});

describe("typographic apostrophe in the guards (design §15.2, QA re-check)", () => {
  it("every self-bot and room-claim form with ’ is caught; a lie still goes through", () => {
    const v = inRoom("lobby");
    expect(cleanSay("I’m just a bot", v, false)).toBeNull();
    expect(cleanSay("i’m an AI, obviously", v, false)).toBeNull();
    expect(cleanSay("I’m going to the vault", v, false)).toBeNull();
    expect(cleanSay("I’ll be at the Server room", inRoom("lobby"), false)).toBeNull();
    expect(cleanSay("I’m in the lobby, promise", v, false)).toBe("I’m in the lobby, promise");
    expect(cleanSay("I’m in the vault", v, true)).toBe("I’m in the vault");
    expect(cleanSay("Don’t trust P2", v, false)).toBe("Don’t trust P2");
  });
});

describe("QA: where a bot's message goes (Talking bots 7/10, #351; design §15.2)", () => {
  /** A provider that answers every talk call with `json`. */
  const reply = (json: unknown): LlmProvider => ({ send: async () => ({ ok: true, reply: { ...fakeReply(""), json } }) }) as unknown as LlmProvider;
  const input = (state: GameState, mode: TalkMode) => ({ view: viewFor(state, "p1"), personality: PERSONALITIES.honest, voice: VOICES[0]!, notes: null, chat: [], mode });
  const crewMode: TalkMode = { dm: null, canDm: true };
  const props = (state: GameState, mode: TalkMode) => Object.keys((talkPromptFor(input(state, mode)).schema!.schema as { properties: object }).properties);

  it("a DM call always answers in its thread, whatever `dm` the model sets", async () => {
    expect(await talk(reply({ say: "deal: vault", lie: false, opinion: "o", dm: "p2" }), input(game(), { dm: "p0" }))).toMatchObject({ say: "deal: vault", to: "p0" });
  });

  it("a crew call can't DM itself; a blank `dm` means the crew chat", async () => {
    expect(await talk(reply({ say: "psst, vault", lie: false, opinion: "o", dm: "p1" }), input(game(), crewMode))).toMatchObject({ say: null });
    expect(await talk(reply({ say: "psst, vault", lie: false, opinion: "o", dm: "  " }), input(game(), crewMode))).toMatchObject({ say: "psst, vault", to: null });
    expect(await talk(reply({ say: "psst, vault", lie: false, opinion: "o", dm: " p0 " }), input(game(), crewMode))).toMatchObject({ say: "psst, vault", to: "p0" });
  });

  it("with no person at the table there is nobody to DM: no `dm` field is offered", () => {
    const allBots = createGame({ seed: "talk-qa", players: Array.from({ length: 4 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, isBot: true })), job: "bank", eventsEnabled: false, voteVisibility: "hiddenThenRevealed" });
    expect(props(allBots, crewMode)).not.toContain("dm");
    expect(props(game(), crewMode)).toContain("dm");
    expect(talkPromptFor(input(game(), crewMode)).system).toMatch(/set `dm` to one of p0\./);
  });
});
