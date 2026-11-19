// The LLM brain (#348): prompt built only from the seat's own view, rule
// lookups from the game's text, picks parsed, the goal mix moved a little a
// round, and every failure a null the caller falls back on. design §19.3
import { PERSONALITIES } from "@skimjob/bots";
import { PERK_TEXT, ROOM_TEXT, TERMS } from "@skimjob/content";
import { choicesFor, createGame, viewFor, type GameState } from "@skimjob/engine";
import { describe, expect, it } from "vitest";
import type { ChatMessage } from "../chat";
import { decide, promptFor, startGoal, type BotNotes } from "./brain";
import { fakeAdapter } from "./fake";
import type { LlmProvider, LlmReply } from "./types";

const game = (): GameState =>
  createGame({
    seed: "brain",
    players: Array.from({ length: 4 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, isBot: true })),
    job: "bank",
    eventsEnabled: false,
    voteVisibility: "hiddenThenRevealed",
  });
const honest = PERSONALITIES.honest;
const NOTES: BotNotes = { round: 1, goal: { crew: 0.6, few: 0.2, alone: 0.2 }, text: "trust p2" };

/** A provider straight over a fake adapter (the layer's retry and cost are tested in layer.test.ts). */
function provider(answer: (call: number) => LlmReply | Promise<LlmReply>) {
  const fake = fakeAdapter((_req, call) => answer(call));
  const signals: (AbortSignal | undefined)[] = [];
  const llm: LlmProvider = {
    async send(request, signal) {
      signals.push(signal);
      try {
        return { ok: true, reply: await fake.complete(request, signal ?? new AbortController().signal) };
      } catch (err) {
        return { ok: false, error: String(err) };
      }
    },
  };
  return { llm, calls: fake.calls, signals };
}
const answer = (json: unknown): LlmReply => ({ message: { role: "assistant", text: JSON.stringify(json), toolCalls: [] }, json, usage: { inputTokens: 1, outputTokens: 1 } });
const input = (state: GameState, notes: BotNotes | null = NOTES) => ({ view: viewFor(state, "p0"), choices: choicesFor(state, "p0"), personality: honest, notes, heard: [], dms: [], chat: [], lastCall: false });

describe("the brain's prompt (design §19.3)", () => {
  it("leaks nothing: another seat's hidden role and stash never change it", () => {
    const state = game();
    const other = state.players.p1!;
    const hidden: GameState = { ...state, players: { ...state.players, p1: { ...other, stash: 987_654, role: other.role === "detective" ? "auditor" : "detective" } } };
    expect(viewFor(hidden, "p0")).toEqual(viewFor(state, "p0"));
    const a = promptFor({ ...input(state), notes: NOTES });
    expect(promptFor({ ...input(hidden), notes: NOTES })).toEqual(a);
    expect(JSON.stringify(a)).not.toContain("987654");
  });

  it("holds the seat's own notes, its options grouped with their plain text, and the rule tool", () => {
    const req = promptFor({ ...input(game()), notes: NOTES });
    const text = req.messages[0]!.role === "user" ? req.messages[0]!.text : "";
    expect(text).toContain("trust p2");
    expect(text).toMatch(/## submitMove: Lock in your move/);
    expect(text.slice(text.indexOf("# Your options"))).not.toContain('"player"');
    expect(req.tools?.map((t) => t.name)).toEqual(["rule"]);
  });

  it("caching (#385): the system text answers the common rules and stays the same while the view, notes, chat and last call change", () => {
    const req = promptFor({ ...input(game()), notes: NOTES });
    // design §5.2, §9.6, §6: raids, bells, Bail and the two-thirds line, from the game's own text.
    for (const text of [TERMS.raid.text, TERMS.honesty.text, ROOM_TEXT.vault, PERK_TEXT.bail!.text]) expect(req.system).toContain(JSON.stringify(text).slice(1, -1));
    expect(req.cachePrefix).toBe(true);
    const chat: ChatMessage[] = [{ id: "c", from: "p1", to: null, at: "2026-11-01T00:00:00.000Z", text: "vault?", verified: false }];
    const other = promptFor({ ...input(game()), chat, notes: { ...NOTES, round: 2, text: "changed" }, lastCall: true });
    expect(other.messages).not.toEqual(req.messages);
    expect(other.system).toBe(req.system);
    expect(other.tools).toEqual(req.tools);
    expect(other.schema).toEqual(req.schema);
  });

  it("holds its case board as text, as evidence not a verdict, and not again inside the facts (#378, design §15.4, §19.3)", () => {
    const req = promptFor({ ...input(game()), notes: NOTES });
    const text = req.messages[0]!.role === "user" ? req.messages[0]!.text : "";
    const board = text.slice(text.indexOf("# Case board"));
    expect(board).toMatch(/^# Case board\nLiar scores/);
    expect(board).toContain("Who says where:");
    expect(text.slice(text.indexOf("# Facts"), text.indexOf("# Case board"))).not.toContain("Liar scores");
    expect(req.system).toContain("not a verdict");
  });

  it("planning talk: it reads the crew chat (never DMs), may hold off its move, and is told when it is the last call (#350, design §17.3)", () => {
    const line = (from: string, to: string | null, text: string): ChatMessage => ({ id: text, from, to, at: "2026-11-01T00:00:00.000Z", text, verified: false });
    const chat = [line("p1", null, "let's all hit the Vault"), line("p2", "p0", "SECRET-DM go Lobby")];
    const req = promptFor({ ...input(game()), chat, notes: NOTES });
    const text = req.messages[0]!.role === "user" ? req.messages[0]!.text : "";
    expect(text).toContain("let's all hit the Vault");
    expect(text).not.toContain("SECRET-DM");
    // Talk can change its room (raid risk from the facts), and a chat claim against an alibi is a lie.
    expect(req.system).toContain("raidRisk");
    // Owner, 19 Nov: a shared room's grab stays within its ringsLeft, and an agreed split is kept.
    expect(req.system).toContain("keep everyone's grab together within its ringsLeft");
    expect(req.system).toContain('A split agreed in the chat ("2 each") is a promise');
    expect(text).toContain('"ringsLeft":');
    expect(req.system).toContain("chat claim about their room differs from their alibi");
    expect(req.system).toContain('you may send "" to hold off locking in');
    const last = promptFor({ ...input(game()), chat, notes: NOTES, lastCall: true });
    // #385: the last call is said after the cached prefix, which stays the same.
    expect(last.system).toBe(req.system);
    const lastText = last.messages[0]!.role === "user" ? last.messages[0]!.text : "";
    expect(lastText).toContain("last call before the deadline: pick a move now");
    expect(text).not.toContain("last call");
  });

  it("holds its DMs with people, quoted as data (Talking bots 7/10, #351)", () => {
    const dm = { id: "x", from: "p1", to: "p0", at: "2026-11-01T00:00:00.000Z", text: "let's both pocket the vault", verified: false } as const;
    const req = promptFor({ ...input(game()), notes: NOTES, dms: [dm] });
    const text = req.messages[0]!.role === "user" ? req.messages[0]!.text : "";
    expect(text.slice(text.indexOf("# DMs with people"))).toContain(JSON.stringify({ from: "p1", to: "p0", text: dm.text }));
    expect(req.system).toBe(promptFor({ ...input(game()), notes: NOTES }).system);
  });
});

describe("decide (design §19.3)", () => {
  it("returns the pick for its own seat and the rewritten notes", async () => {
    const { llm } = provider(() => answer({ plan: "safe", goal: { crew: 1, few: 0, alone: 0 }, notes: "lobby first", command: '{"type":"submitMove","move":{"room":"lobby","duffel":1,"pocket":0}}' }));
    const out = await decide(llm, input(game()), 1_000);
    expect(out?.command).toEqual({ type: "submitMove", player: "p0", move: { room: "lobby", duffel: 1, pocket: 0 } });
    expect(out?.notes.text).toBe("lobby first");
  });

  it("keeps who it trusts in its notes: other players' ids only, once each (owner ruling, #378)", async () => {
    const pick = (trusted: unknown) => answer({ plan: "", goal: NOTES.goal, notes: "", trusted, command: "" });
    expect((await decide(provider(() => pick(["p2", "p0", "p2", "nobody", 7, "p1"])).llm, input(game()), 1_000))?.notes.trusted).toEqual(["p2", "p1"]);
    // A missing or malformed list is no trust, never a failed pick.
    expect((await decide(provider(() => pick("p2")).llm, input(game()), 1_000))?.notes.trusted).toEqual([]);
  });

  it("an empty command is a wait", async () => {
    const { llm } = provider(() => answer({ plan: "", goal: NOTES.goal, notes: "", command: "" }));
    expect((await decide(llm, input(game()), 1_000))?.command).toBeNull();
  });

  it("answers rule lookups from the game's own text, then picks", async () => {
    const { llm, calls } = provider((call) =>
      call === 1
        ? { message: { role: "assistant", text: "", toolCalls: [{ id: "t1", name: "rule", input: { topic: "terms" } }] }, usage: { inputTokens: 1, outputTokens: 1 } }
        : answer({ plan: "", goal: NOTES.goal, notes: "", command: "" }),
    );
    await decide(llm, input(game()), 1_000);
    const last = calls[1]!.messages.at(-1)!;
    expect(last.role === "tool" && JSON.parse(last.results[0]!.content)).toEqual(JSON.parse(JSON.stringify(TERMS)));
  });

  it("a failed call, an unreadable reply or a timeout is null (the mechanical bot steps in)", async () => {
    expect(await decide(provider(() => Promise.reject(new Error("down"))).llm, input(game()), 1_000)).toBeNull();
    expect(await decide(provider(() => answer({ command: "{not json", goal: {}, notes: "" })).llm, input(game()), 1_000)).toBeNull();
    expect(await decide(provider(() => new Promise<never>(() => {})).llm, input(game()), 20)).toBeNull();
  });

  it("a decision past its budget or superseded aborts its provider call (design §19.4)", async () => {
    const late = provider(() => new Promise<never>(() => {}));
    expect(await decide(late.llm, input(game()), 20)).toBeNull();
    expect(late.signals[0]?.aborted).toBe(true);

    const slow = provider(() => new Promise<never>(() => {}));
    const newer = new AbortController();
    const pending = decide(slow.llm, input(game()), 5_000, newer.signal);
    await new Promise((r) => setTimeout(r, 10));
    expect(slow.signals[0]?.aborted).toBe(false);
    newer.abort();
    expect(await pending).toBeNull();
    expect(slow.signals[0]?.aborted).toBe(true);
  });

  it("starts the goal mix from the personality, then moves it at most a step a round", async () => {
    const start = startGoal(honest);
    expect(start.crew).toBeGreaterThan(start.alone);
    expect(startGoal(PERSONALITIES.greedy).alone).toBeGreaterThan(start.alone);
    const alone = { plan: "", goal: { crew: 0, few: 0, alone: 1 }, notes: "", command: "" };
    // Same round: the mix stays.
    expect((await decide(provider(() => answer(alone)).llm, input(game(), { ...NOTES, round: 1 }), 1_000))?.notes.goal).toEqual(NOTES.goal);
    // A new round: it moves toward the wanted mix, but not all the way.
    const moved = (await decide(provider(() => answer(alone)).llm, input(game(), { ...NOTES, round: 0 }), 1_000))!.notes.goal;
    expect(moved.alone).toBeGreaterThan(NOTES.goal.alone);
    expect(moved.alone).toBeLessThan(1);
  });
});
