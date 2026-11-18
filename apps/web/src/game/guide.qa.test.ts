// QA edge cases for Learn the game's scripted bot chat lines (design §14):
// content sanity, missing bot seats, a meeting before round 3, unread/read
// over the merged feed, and determinism. No LLM call: pure over the view.
import { CHAT_MAX_CHARS, EMPTY_CHAT, markRead, totalUnread, type ChatState } from "./chat";
import { LEARN_SEATS, RULESETS } from "@skimjob/content";
import type { PlayerView } from "@skimjob/engine";
import { describe, expect, it } from "vitest";
import { dueBotLines, scriptedMessage, stampDueLines } from "./guide";

type Ev = Record<string, unknown> & { type: string };
type Seat = { id: string; name: string; isBot: boolean };
const BOTS: Seat[] = [
  { id: "b1", name: "RiyaB", isBot: true },
  { id: "b2", name: "Sam", isBot: true },
  { id: "b3", name: "Kit", isBot: true },
];
const view = (o: { ruleset?: string; round?: number; events?: Ev[]; players?: Seat[] } = {}): PlayerView =>
  ({
    me: { id: "p1" },
    round: o.round ?? 1,
    phase: { kind: "planning", round: o.round ?? 1 },
    lockedIn: [],
    alibisIn: [],
    voted: [],
    players: o.players ?? BOTS,
    ledger: [{ type: "gameCreated", ruleset: o.ruleset ?? "learn" }, ...(o.events ?? [])].map((event, seq) => ({ seq, event })),
  }) as unknown as PlayerView;

const lines = RULESETS.learn!.botLines;

describe("Learn bot lines content — design §14", () => {
  it("has unique ids, a bot seat that exists, a reachable moment and chat-sized text", () => {
    expect(new Set(lines.map((l) => l.id)).size).toBe(lines.length);
    for (const l of lines) {
      expect(l.bot).toBeGreaterThanOrEqual(0);
      expect(l.bot).toBeLessThan(LEARN_SEATS - 1);
      expect(l.round === undefined || l.round <= RULESETS.learn!.roundCap!).toBe(true);
      expect(l.text.trim().length).toBeGreaterThan(0);
      expect(l.text.length).toBeLessThanOrEqual(CHAT_MAX_CHARS);
      expect(l.text).not.toMatch(/plan board|pledge|stamp/i);
    }
  });

  it("an ordinary game has no bot lines", () => {
    expect(RULESETS.simplified!.botLines).toEqual([]);
  });
});

describe("dueBotLines edge cases — design §14", () => {
  it("skips a line whose bot seat is missing instead of crashing", () => {
    expect(dueBotLines(view({ round: 3, players: BOTS.slice(0, 1) })).map((l) => l.id)).toEqual(["hello"]);
    expect(dueBotLines(view({ round: 6, players: [] }))).toEqual([]);
  });

  it("never posts from a human seat: the bot index counts bots only", () => {
    const mixed = [{ id: "h1", name: "Ana", isBot: false }, ...BOTS];
    expect(dueBotLines(view({ round: 3, players: mixed })).map((l) => l.from)).toEqual(["b1", "b2"]);
  });

  it("a meeting closed in round 2 brings the vote line before the DM line's round", () => {
    expect(dueBotLines(view({ round: 2, events: [{ type: "meetingClosed" }] })).map((l) => l.id)).toEqual(["hello", "vote"]);
  });

  it("the moment is exact: round 2 line not in round 1, round 3 line not in round 2", () => {
    expect(dueBotLines(view({ round: 1 }))).toEqual([]);
    expect(dueBotLines(view({ round: 2 })).map((l) => l.id)).not.toContain("dm");
  });

  it("is deterministic: the same view gives the same lines", () => {
    const v = view({ round: 4, events: [{ type: "meetingClosed" }] });
    expect(dueBotLines(v)).toEqual(dueBotLines(v));
  });
});

describe("scripted lines in the crew feed — design §14", () => {
  it("count as unread in the crew thread until read, and stay read once stamped", () => {
    const v = view({ round: 3 });
    const stamps = stampDueLines(v, {}, "2026-01-01T00:00:01.000Z");
    const msgs = dueBotLines(v).map((l) => scriptedMessage(l, stamps[l.id]!));
    const state: ChatState = { ...EMPTY_CHAT, messages: msgs, loaded: true };
    expect(totalUnread(state, "p1", {})).toBe(2);
    const read = markRead({}, "crew", "2026-01-01T00:00:01.000Z");
    expect(totalUnread(state, "p1", read)).toBe(0);
    // A reload restamps nothing already shown, so the read state still holds.
    expect(stampDueLines(v, stamps, "2026-01-01T09:00:00.000Z")).toEqual(stamps);
  });

  it("are crew messages, not DMs, with ids that can't collide with each other", () => {
    const msgs = dueBotLines(view({ round: 6, events: [{ type: "meetingClosed" }] })).map((l) => scriptedMessage(l, "t"));
    expect(msgs.every((m) => m.to === null)).toBe(true);
    expect(new Set(msgs.map((m) => m.id)).size).toBe(msgs.length);
  });
});
