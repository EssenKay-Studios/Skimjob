// QA (#348): edge cases of the LLM brain. design §19.3
import { PERSONALITIES } from "@skimjob/bots";
import { ROOM_TEXT } from "@skimjob/content";
import { choicesFor, createGame, isListed, viewFor, type GameState, type PlayerCommand } from "@skimjob/engine";
import { describe, expect, it } from "vitest";
import { decide, promptFor, type BotNotes } from "./brain";
import { fakeAdapter } from "./fake";
import type { LlmProvider, LlmReply } from "./types";

const game = (n = 4): GameState =>
  createGame({
    seed: "brain-qa",
    players: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, isBot: true })),
    job: "bank",
    eventsEnabled: false,
    voteVisibility: "hiddenThenRevealed",
  });
const NOTES: BotNotes = { round: 1, goal: { crew: 0.6, few: 0.2, alone: 0.2 }, text: "" };
const input = (state: GameState, notes: BotNotes | null = NOTES) => ({ view: viewFor(state, "p0"), choices: choicesFor(state, "p0"), personality: PERSONALITIES.honest, notes, heard: [], dms: [], chat: [], lastCall: false });
const usage = { inputTokens: 1, outputTokens: 1 };
const answer = (json: unknown): LlmReply => ({ message: { role: "assistant", text: JSON.stringify(json), toolCalls: [] }, json, usage });
const lookup = (topic: unknown): LlmReply => ({ message: { role: "assistant", text: "", toolCalls: [{ id: "t", name: "rule", input: { topic } }] }, usage });

function provider(reply: (call: number) => LlmReply | Promise<LlmReply>) {
  const fake = fakeAdapter((_req, call) => reply(call));
  const llm: LlmProvider = {
    async send(request) {
      try {
        return { ok: true, reply: await fake.complete(request, new AbortController().signal) };
      } catch (err) {
        return { ok: false, error: String(err) };
      }
    },
  };
  return { llm, calls: fake.calls };
}
const pickOf = async (json: unknown, notes: BotNotes | null = NOTES) => decide(provider(() => answer(json)).llm, input(game(), notes), 1_000);

describe("QA: the brain's prompt leaks nothing at 12 players (design §19.3)", () => {
  it("every other seat's stash and role can change without changing p0's prompt", () => {
    const state = game(12);
    const hidden: GameState = {
      ...state,
      players: Object.fromEntries(
        Object.entries(state.players).map(([id, p], i) => [id, id === "p0" ? p : { ...p!, stash: 900_000 + i, role: p!.role === "detective" ? "auditor" : "detective" }]),
      ),
    };
    const a = promptFor({ ...input(state), notes: NOTES });
    expect(promptFor({ ...input(hidden), notes: NOTES })).toEqual(a);
    expect(JSON.stringify(a)).not.toMatch(/9000\d\d/);
  });
});

describe("QA: rule lookups (design §19.3)", () => {
  it("an unknown topic gets the topic list; a known one its content text", async () => {
    const { llm, calls } = provider((call) => (call === 1 ? lookup("vault-codes") : call === 2 ? lookup("rooms") : answer({ plan: "", goal: NOTES.goal, notes: "", command: "" })));
    expect((await decide(llm, input(game()), 1_000))?.command).toBeNull();
    const results = calls.at(-1)!.messages.flatMap((m) => (m.role === "tool" ? [JSON.parse(m.results[0]!.content) as unknown] : []));
    expect(results).toEqual([{ topics: ["terms", "tips", "rooms", "roles", "perks", "events", "lessons", "commands"] }, JSON.parse(JSON.stringify(ROOM_TEXT))]);
  });

  it("a model that only looks things up is cut off after 3 lookups: the last call has no tool, then null", async () => {
    const { llm, calls } = provider(() => lookup("terms"));
    expect(await decide(llm, input(game()), 1_000)).toBeNull();
    expect(calls).toHaveLength(4);
    expect(calls.map((c) => c.tools?.length ?? 0)).toEqual([1, 1, 1, 0]);
  });
});

/** live.ts's guard: a malformed pick isListed throws on counts as unlisted. */
const listed = (command: PlayerCommand) => {
  try {
    return isListed(choicesFor(game(), "p0"), command);
  } catch {
    return false;
  }
};

describe("QA: odd picks never throw from decide and never pass the listed check (design §19.3)", () => {
  it("a pick naming another seat is sent as its own seat", async () => {
    const out = await pickOf({ plan: "", goal: NOTES.goal, notes: "", command: '{"type":"submitMove","player":"p3","move":{"room":"lobby","duffel":1,"pocket":0}}' });
    expect(out?.command?.player).toBe("p0");
  });

  it.each(["null", "42", "[1,2]", '"lobby"', '{"type":"submitMove"}'])("command %s decodes to something the caller refuses", async (command) => {
    const out = await pickOf({ plan: "", goal: NOTES.goal, notes: "", command });
    expect(out).not.toBeNull();
    expect(listed(out!.command!)).toBe(false);
  });

  it("a reply without a goal or notes is unreadable: null", async () => {
    expect(await pickOf({ plan: "", notes: "", command: "" })).toBeNull();
    expect(await pickOf({ plan: "", goal: NOTES.goal, command: "" })).toBeNull();
    expect(await pickOf(null)).toBeNull();
  });
});

describe("QA: notes and goal (design §19.3, §17.3)", () => {
  it("notes are capped at 2,000 characters, keeping the newest end", async () => {
    const long = "a".repeat(1_500) + "b".repeat(1_500);
    const text = (await pickOf({ plan: "", goal: NOTES.goal, notes: long, command: "" }))!.notes.text;
    expect(text).toHaveLength(2_000);
    expect(text.endsWith("b".repeat(1_500))).toBe(true);
  });

  it("first decision with no notes starts from the personality and keeps the round", async () => {
    const out = (await pickOf({ plan: "", goal: { crew: 0, few: 0, alone: 1 }, notes: "n", command: "" }, null))!;
    expect(out.notes.round).toBe(1);
    expect(out.notes.goal.alone).toBeLessThan(0.5);
  });

  it.each([
    { crew: "x", few: -3, alone: Number.NaN },
    { crew: 0, few: 0, alone: 0 },
    { crew: 1e300, few: 1e300, alone: 1e300 },
  ])("a garbage goal %j on a new round still gives a finite mix summing to 1", async (goal) => {
    const g = (await pickOf({ plan: "", goal, notes: "", command: "" }, { ...NOTES, round: 0 }))!.notes.goal;
    for (const v of Object.values(g)) expect(Number.isFinite(v) && v >= 0).toBe(true);
    expect(g.crew + g.few + g.alone).toBeCloseTo(1);
  });

  it("a full swing to alone moves only part of the way in one round, and further the next", async () => {
    const wanted = { plan: "", goal: { crew: 0, few: 0, alone: 1 }, notes: "", command: "" };
    const once = (await pickOf(wanted, { ...NOTES, round: 0 }))!.notes;
    // The step is applied before renormalising, so a weight can move a little over one step (0.2 → 0.33 here).
    expect(once.goal.alone).toBeGreaterThan(NOTES.goal.alone);
    expect(once.goal.alone).toBeLessThan(0.5);
    const twice = (await pickOf(wanted, { ...once, round: 0 }))!.notes.goal;
    expect(twice.alone).toBeGreaterThan(once.goal.alone);
    expect(twice.alone).toBeLessThan(1);
  });
});
