// LLM bots in a live game (Talking bots 4/10, #348; design §19.3): every
// decision goes through the LLM (the fake client here) when Talking bots is
// on, any failure falls back to the mechanical bot, notes stay private, and the
// game still replays from its log.
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SESSION_COOKIE } from "./auth";
import { fakeClock, type FakeClock } from "./clock";
import type { Db } from "./db";
import { fakeAdapter, fakeReply } from "./llm/fake";
import { llmLayer } from "./llm/layer";
import type { LlmReply, LlmRequest } from "./llm/types";
import type { LobbyView } from "./lobby";
import { choicesFor } from "@skimjob/engine";
import { buildServer } from "./server";
import { createGameStore, type GameStore } from "./store";
import { testDb } from "./testkit";

const LOBBY = '{"type":"submitMove","move":{"room":"lobby","duffel":1,"pocket":0}}';
const userText = (r: LlmRequest) => r.messages.flatMap((m) => (m.role === "user" ? [m.text] : [])).join("\n");
const pick = (command: string): LlmReply => ({ ...fakeReply(""), json: { plan: "p", goal: { crew: 1, few: 0, alone: 0 }, notes: "SECRET-NOTE", command } });

let db: Db;
let app: FastifyInstance;
let store: GameStore;
let clock: FakeClock;
let answer: (request: LlmRequest, signal: AbortSignal) => LlmReply | Promise<LlmReply>;
const fake = fakeAdapter((request, _call, signal) => answer(request, signal));
beforeAll(async () => {
  db = await testDb();
  store = createGameStore(db);
  const config = { off: false, decision: { provider: "anthropic", model: "claude-haiku-5-5", apiKey: "k" }, talk: null } as const;
  clock = fakeClock(Date.UTC(2026, 10, 1));
  app = buildServer({ db, clock, store, seedFromRequest: true, llm: llmLayer({ config, db, adapterFor: () => fake, retryDelayMs: 0 }) });
  await app.ready();
}, 30_000);
afterAll(async () => {
  await app.close();
  await db.close();
});
beforeEach(() => {
  fake.calls.length = 0;
});

const call = async (url: string, who: string | null, payload: Record<string, unknown> = {}) => {
  const res = await app.inject({ method: "POST", url, payload, cookies: who ? { [SESSION_COOKIE]: who } : {} });
  return { body: res.json() as LobbyView, session: res.cookies.find((c) => c.name === SESSION_COOKIE)?.value ?? null };
};

/** One signed-in host and three bots, started, with every LLM decision in. */
async function startGame(talkingBots: boolean) {
  const host = (await call("/auth/guest", null, { nickname: "Host" })).session!;
  const game = (await call("/games", host, { settings: { talkingBots } })).body;
  for (let i = 0; i < 3; i++) await call(`/games/${game.id}/bots`, host, { personality: "honest" });
  await call(`/games/${game.id}/start`, host);
  await app.live.botsIdle();
  const state = (await store.load(game.id))!;
  const bots = state.playerOrder.filter((p) => state.players[p]!.isBot);
  return { id: game.id, host, state, bots };
}

describe("LLM bots (design §19.3, #348)", () => {
  it("with Talking bots on, each bot's move is the LLM's pick, its notes kept private", async () => {
    answer = () => pick(LOBBY);
    const { id, host, state, bots } = await startGame(true);
    expect(fake.calls.length).toBeGreaterThanOrEqual(3);
    for (const p of bots) expect(state.moves[p]).toEqual({ room: "lobby", duffel: 1, pocket: 0 });
    const notes = await db.query<{ bot_notes: { text: string } | null }>("select bot_notes from seats where game_id = $1 and player_id = any($2)", [id, bots]);
    expect(notes.map((r) => r.bot_notes?.text)).toEqual(["SECRET-NOTE", "SECRET-NOTE", "SECRET-NOTE"]);
    // Private: not in the lobby reply nor in any prompt (each prompt holds only its own seat's notes, never another's).
    const lobby = await app.inject({ method: "GET", url: `/games/${id}`, cookies: { [SESSION_COOKIE]: host } });
    expect(lobby.body).not.toContain("SECRET-NOTE");
    // Replays are deterministic: the state folds from the log alone.
    expect(await createGameStore(db).load(id)).toEqual(await store.load(id));
  });

  it("after a deadline ends a window, the next round's moves are still the LLM's picks", async () => {
    answer = () => pick(LOBBY);
    const { id, bots } = await startGame(true);
    // The host never moves: each window closes on its deadline (scheduler tick on the fake clock).
    for (let i = 0; i < 10; i++) {
      const s = (await store.load(id))!;
      if (s.phase.kind === "planning" && s.phase.round === 2 && bots.every((p) => s.moves[p])) break;
      const [next] = await app.scheduler.timers(id);
      clock.advance(next!.dueAt - clock.now());
      await app.scheduler.tick();
      await app.live.botsIdle();
    }
    const state = (await store.load(id))!;
    expect(state.phase).toEqual({ kind: "planning", round: 2 });
    for (const p of bots) expect(state.moves[p]).toEqual({ room: "lobby", duffel: 1, pocket: 0 });
    expect(app.live.botRefusals).toEqual([]);
  });

  it("trust marks and perk buys are the mechanical bot's: never in a prompt, never an LLM pick; perks still go in with the LLM's move (#385, design §19.3)", async () => {
    // A silent skim each round fills the stash, so a perk is affordable.
    answer = () => pick('{"type":"submitMove","move":{"room":"lobby","duffel":0,"pocket":1}}');
    // Earlier tests' games end first, so only this game's windows move with the clock.
    for (const g of await db.query<{ id: string }>("select id from games where status = 'running'")) await app.live.abort(g.id);
    await app.live.botsIdle();
    const host = (await call("/auth/guest", null, { nickname: "Host" })).session!;
    const game = (await call("/games", host, { settings: { talkingBots: true } })).body;
    for (let i = 0; i < 3; i++) await call(`/games/${game.id}/bots`, host);
    // The Random personality shops half the time (packages/bots personalities).
    await db.query("update seats set bot_personality = 'random' where game_id = $1 and is_bot", [game.id]);
    await call(`/games/${game.id}/start`, host, { seed: "perks-385" });
    await app.live.botsIdle();
    let marksOffered = false;
    for (let i = 0; i < 40; i++) {
      const s = (await store.load(game.id))!;
      if (s.phase.kind !== "planning" || s.phase.round <= 6) marksOffered ||= s.playerOrder.some((p) => choicesFor(s, p).some((c) => c.type === "markAlibi"));
      if (s.phase.kind === "planning" && s.phase.round === 6) break;
      const [next] = await app.scheduler.timers(game.id);
      clock.advance(next!.dueAt - clock.now());
      await app.scheduler.tick();
      await app.live.botsIdle();
    }
    const state = (await store.load(game.id))!;
    expect(state.phase).toEqual({ kind: "planning", round: 6 });
    expect(marksOffered).toBe(true);
    for (const r of fake.calls.filter((c) => c.schema?.name === "decision")) {
      const options = userText(r).slice(userText(r).indexOf("# Your options"));
      expect(options).not.toContain("markAlibi");
      expect(options).not.toContain("buyPerk");
    }
    const bots = state.playerOrder.filter((p) => state.players[p]!.isBot);
    // Every bot move was the LLM's; some bot still bought a perk with it, by its mechanical pick.
    expect(state.log.some((e) => e.type === "perkBought" && bots.includes(e.player))).toBe(true);
    expect(state.log.some((e) => e.type === "alibiMarked")).toBe(false);
    expect(app.live.botRefusals).toEqual([]);
    await app.live.abort(game.id);
    await app.live.botsIdle();
  });

  it("an LLM pick of a trust mark or a perk is not listed: never sent (#385)", async () => {
    answer = (r) =>
      userText(r).includes('"kind":"planning"')
        ? pick('{"type":"buyPerk","perk":{"kind":"softShoes"}}')
        : pick('{"type":"markAlibi","round":1,"target":"p1","mark":"liar"}');
    const { id, bots } = await startGame(true);
    const state = (await store.load(id))!;
    // The unlisted pick fell back to the mechanical move.
    for (const p of bots) expect(state.moves[p]).toBeDefined();
    expect(state.log.some((e) => e.type === "perkBought" && e.perk.kind === "softShoes")).toBe(false);
    await app.live.abort(id);
    await app.live.botsIdle();
  });

  it("a thought still in flight when a new window opens is superseded: the bot answers the new window", async () => {
    // Every decision before round 2's move is held; round 2's move answers at once.
    const held: (() => void)[] = [];
    const heldSignals: AbortSignal[] = [];
    const STALE = pick('{"type":"submitMove","move":{"room":"lobby","duffel":0,"pocket":1}}');
    answer = (request, signal) =>
      request.messages.some((m) => m.role === "user" && m.text.includes('"phase":{"kind":"planning","round":2}'))
        ? pick(LOBBY)
        : new Promise((resolve) => {
            held.push(() => resolve(STALE));
            heldSignals.push(signal);
          });
    const host = (await call("/auth/guest", null, { nickname: "Host" })).session!;
    const game = (await call("/games", host, { settings: { talkingBots: true } })).body;
    for (let i = 0; i < 3; i++) await call(`/games/${game.id}/bots`, host, { personality: "honest" });
    await call(`/games/${game.id}/start`, host);
    for (let i = 0; i < 10; i++) {
      const { phase } = (await store.load(game.id))!;
      if (phase.kind === "planning" && phase.round === 2) break;
      const [next] = await app.scheduler.timers(game.id);
      clock.advance(next!.dueAt - clock.now());
      await app.scheduler.tick();
    }
    expect(held.length).toBeGreaterThan(0);
    // Design §19.4: each dropped thought's provider call was aborted, at the drop itself
    // (also the ones whose newer view gave the seat no options: the phase moved on).
    expect(heldSignals.map((s) => s.aborted)).toEqual(heldSignals.map(() => true));
    // The old thoughts land late, with a pick that is listed again in round 2: dropped, not sent.
    // (Earlier tests' games tick too; anything they ask from here on answers at once.)
    answer = () => pick(LOBBY);
    for (const release of held) release();
    await app.live.botsIdle();
    const state = (await store.load(game.id))!;
    expect(state.phase).toEqual({ kind: "planning", round: 2 });
    for (const p of state.playerOrder.filter((p) => state.players[p]!.isBot)) expect(state.moves[p]).toEqual({ room: "lobby", duffel: 1, pocket: 0 });
  });

  it("a failure or an unlisted pick falls back: no bot misses its move", async () => {
    for (const reply of [() => Promise.reject(new Error("down")), () => pick('{"type":"submitMove","move":{"room":"vault","duffel":99,"pocket":0}}')]) {
      answer = reply;
      const { state, bots } = await startGame(true);
      for (const p of bots) expect(state.moves[p]).toBeDefined();
    }
    expect(app.live.botRefusals).toEqual([]);
  });

  // live.ts BRAIN_MS and BRAIN_MARGIN_MS: the last call comes when the time left fits only one decision.
  const LAST_CALL_MS = 20_000 + 5_000;
  /** The planning deadline: the soonest running timer. */
  const dueOf = async (id: string) => Math.min(...(await app.scheduler.timers(id)).map((t) => t.dueAt));
  /** Every bot's move this round (undefined while it holds off). */
  const movesOf = async (id: string, bots: readonly string[]) => {
    const s = (await store.load(id))!;
    return bots.map((p) => s.moves[p]);
  };

  it("while planning a wait holds off the move; crew chat makes bots decide again, and the last call locks in (#350, design §17.3)", async () => {
    answer = () => pick("");
    const { id, host, bots } = await startGame(true);
    expect(await movesOf(id, bots)).toEqual([undefined, undefined, undefined]);
    // A crew line: every holding bot decides again, reading it, and may hold on.
    fake.calls.length = 0;
    const ws = await app.injectWS(`/games/${id}/ws`, { headers: { cookie: `${SESSION_COOKIE}=${host}` } });
    const replied = new Promise<void>((resolve) => ws.on("message", (d) => String(d).includes('"id":"c1"') && resolve()));
    ws.send(JSON.stringify({ chat: { text: "let's all hit the Vault" }, id: "c1" }));
    await replied;
    await app.live.botsIdle();
    ws.terminate();
    expect(fake.calls.length).toBe(3);
    for (const r of fake.calls) expect(userText(r)).toContain("let's all hit the Vault");
    expect(await movesOf(id, bots)).toEqual([undefined, undefined, undefined]);
    // No later decision fits before the deadline: the last call says so, and the pick goes in.
    fake.calls.length = 0;
    answer = (r) => (userText(r).includes("last call") ? pick(LOBBY) : pick(""));
    clock.advance((await dueOf(id)) - LAST_CALL_MS + 1_000 - clock.now());
    await app.scheduler.tick();
    await app.live.botsIdle();
    expect(fake.calls.length).toBeGreaterThanOrEqual(3);
    expect(await movesOf(id, bots)).toEqual(bots.map(() => ({ room: "lobby", duffel: 1, pocket: 0 })));
    expect((await store.load(id))!.phase).toEqual({ kind: "planning", round: 1 });
  });

  /** Sends one crew line as the host and waits until every bot is idle. */
  const say = async (id: string, host: string, text: string) => {
    const ws = await app.injectWS(`/games/${id}/ws`, { headers: { cookie: `${SESSION_COOKIE}=${host}` } });
    const replied = new Promise<void>((resolve) => ws.on("message", (d) => String(d).includes('"id":"c1"') && resolve()));
    ws.send(JSON.stringify({ chat: { text }, id: "c1" }));
    await replied;
    await app.live.botsIdle();
    ws.terminate();
  };
  const seatOf = (r: LlmRequest) => /You play as (\S+?),/.exec(r.system ?? "")![1]!;

  it("a holding bot decides again only on a line naming a room or itself, at most twice a window; the last call still locks in (#385, design §19.3)", async () => {
    let n = 0;
    // Fresh notes every call, so no decision repeats the last one's input.
    answer = (r) => (userText(r).includes("last call") ? pick(LOBBY) : { ...fakeReply(""), json: { plan: "p", goal: { crew: 1, few: 0, alone: 0 }, notes: `n${++n}`, command: "" } });
    const { id, host, state, bots } = await startGame(true);
    const [a, b] = bots.map((p) => state.config.players.find((q) => q.id === p)!);
    fake.calls.length = 0;
    await say(id, host, "anyone got a plan?");
    expect(fake.calls).toEqual([]);
    // By name: only that bot.
    await say(id, host, `${a!.name} what are you doing`);
    expect(fake.calls.map(seatOf)).toEqual([a!.id]);
    // By seat (its player id): only that bot.
    fake.calls.length = 0;
    await say(id, host, `and you ${b!.id}?`);
    expect(fake.calls.map(seatOf)).toEqual([b!.id]);
    // A room: every holding bot, but a and b only had one of their two left.
    fake.calls.length = 0;
    await say(id, host, "let's all hit the Server room");
    expect(fake.calls.map(seatOf).sort()).toEqual([...bots].sort());
    fake.calls.length = 0;
    await say(id, host, "or the vault");
    expect(fake.calls.map(seatOf)).toEqual([bots[2]]);
    fake.calls.length = 0;
    await say(id, host, "vault vault vault");
    expect(fake.calls).toEqual([]);
    expect(await movesOf(id, bots)).toEqual([undefined, undefined, undefined]);
    // The last call is apart from the cap: every move goes in before the deadline.
    clock.advance((await dueOf(id)) - LAST_CALL_MS + 1_000 - clock.now());
    await app.scheduler.tick();
    await app.live.botsIdle();
    expect(await movesOf(id, bots)).toEqual(bots.map(() => ({ room: "lobby", duffel: 1, pocket: 0 })));
    expect((await store.load(id))!.phase).toEqual({ kind: "planning", round: 1 });
    await app.live.abort(id);
  });

  it("a line with a count (\"only 2 each\") makes every holding bot decide again (owner, 19 Nov; design §19.3)", async () => {
    let n = 0;
    answer = (r) => (userText(r).includes("last call") ? pick(LOBBY) : { ...fakeReply(""), json: { plan: "p", goal: { crew: 1, few: 0, alone: 0 }, notes: `n${++n}`, command: "" } });
    const { id, host, bots } = await startGame(true);
    fake.calls.length = 0;
    await say(id, host, "ok guys");
    expect(fake.calls).toEqual([]);
    await say(id, host, "only 2 each");
    expect(fake.calls.map(seatOf).sort()).toEqual([...bots].sort());
    for (const r of fake.calls) expect(userText(r)).toContain("only 2 each");
    fake.calls.length = 0;
    await say(id, host, "take two, not three");
    expect(fake.calls.map(seatOf).sort()).toEqual([...bots].sort());
    await app.live.abort(id);
  });

  it("a decision whose view, options, notes and chat are the same as the bot's last one makes no call (#385)", async () => {
    // The model keeps its notes as they are.
    answer = (r) => (userText(r).includes("last call") ? pick(LOBBY) : pick(""));
    const { id, host, bots } = await startGame(true);
    fake.calls.length = 0;
    await say(id, host, "the vault?");
    expect(fake.calls.length).toBe(3); // the notes and chat changed since the first decision
    // A host control re-reads the seats: every holding bot decides again on the same view, notes and chat, with no call.
    fake.calls.length = 0;
    await app.live.hostAction(id, async () => {});
    await app.live.botsIdle();
    expect(fake.calls).toEqual([]);
    // A new naming line with the same notes is new input: it is read.
    await say(id, host, "the vault!");
    expect(fake.calls.length).toBe(3);
    for (const r of fake.calls) expect(userText(r)).toContain("the vault!");
    // Still holding, and the last call asks anyway.
    expect(await movesOf(id, bots)).toEqual([undefined, undefined, undefined]);
    fake.calls.length = 0;
    clock.advance((await dueOf(id)) - LAST_CALL_MS + 1_000 - clock.now());
    await app.scheduler.tick();
    await app.live.botsIdle();
    expect(fake.calls.length).toBeGreaterThanOrEqual(3);
    expect(await movesOf(id, bots)).toEqual(bots.map(() => ({ room: "lobby", duffel: 1, pocket: 0 })));
    await app.live.abort(id);
  });

  it("a bot holding off its move with under 2 s of decision time left gets the mechanical pick at once, no LLM call (#350)", async () => {
    answer = () => pick("");
    const { id, bots } = await startGame(true);
    // Earlier tests' games end, so no deadline of theirs makes a call on this tick.
    for (const g of await db.query<{ id: string }>("select id from games where status = 'running' and id <> $1", [id])) await app.live.abort(g.id);
    await app.live.botsIdle();
    fake.calls.length = 0;
    // A moving clock: 1 s of decision time left (under BRAIN_MIN_MS), the deadline itself not yet due.
    clock.advance((await dueOf(id)) - 5_000 - 1_000 - clock.now());
    await app.scheduler.tick();
    await app.live.botsIdle();
    expect(fake.calls).toEqual([]);
    for (const m of await movesOf(id, bots)) expect(m).toBeDefined();
    expect((await store.load(id))!.phase).toEqual({ kind: "planning", round: 1 });
  });

  it("with Talking bots off, the LLM is never called and bots play as before", async () => {
    answer = () => pick(LOBBY);
    const { state, bots } = await startGame(false);
    expect(fake.calls).toEqual([]);
    for (const p of bots) expect(state.moves[p]).toBeDefined();
  });
});
