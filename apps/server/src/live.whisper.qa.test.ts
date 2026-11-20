// QA for bot-to-bot whispers in a live game (design §15.2, §19.3): a stand-in
// (a person's seat) never whispers or is whispered to, a lone bot has nobody
// to whisper to, a person's DM is never a whisper (chat.post refuses a DM to a
// bot), what a bot heard comes back oldest first, and a stored whisper of the
// removed "room" kind is ignored.
import { isOver } from "@skimjob/engine";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SESSION_COOKIE } from "./auth";
import { createChat } from "./chat";
import { fakeClock } from "./clock";
import type { Db } from "./db";
import type { LobbyView } from "./lobby";
import { buildServer } from "./server";
import { createGameStore, type GameStore } from "./store";
import { testDb } from "./testkit";

const clock = fakeClock(Date.UTC(2026, 10, 2));
let db: Db;
let store: GameStore;
let app: FastifyInstance;
beforeAll(async () => {
  db = await testDb();
  store = createGameStore(db);
  app = buildServer({ db, clock, store });
  await app.ready();
}, 30_000);
afterAll(async () => {
  await app.close();
  await db.close();
});

const call = async (url: string, who: string | null, payload: Record<string, unknown> = {}) => {
  const res = await app.inject({ method: "POST", url, payload, cookies: who ? { [SESSION_COOKIE]: who } : {} });
  return { status: res.statusCode, body: res.json() as LobbyView, session: res.cookies.find((c) => c.name === SESSION_COOKIE)?.value ?? null };
};

/** A started game: the host (p1), `people` - 1 invited people, then `bots` bots. */
async function startGame(bots: number, people = 1) {
  const host = (await call("/auth/guest", null, { nickname: "Host" })).session!;
  const game = (await call("/games", host)).body;
  for (let i = 1; i < people; i++) await call(`/invites/${game.inviteCode}/join`, null, { nickname: `Guest${i}` });
  for (let i = 0; i < bots; i++) await call(`/games/${game.id}/bots`, host, {});
  const started = (await call(`/games/${game.id}/start`, host)).body;
  await app.live.botsIdle();
  return { id: game.id, host, seats: started.seats, bots: started.seats.filter((s) => s.bot).map((s) => s.playerId!) };
}

/** Runs the deadlines until round `round` is being planned, or the game ends first (a random seed can end it early). */
async function toRound(gameId: string, round: number) {
  for (let i = 0; i < 40; i++) {
    const { phase } = (await store.load(gameId))!;
    if ((phase.kind === "planning" && phase.round === round) || isOver(phase)) return;
    const [next] = await app.scheduler.timers(gameId);
    clock.advance(next!.dueAt - clock.now());
    await app.scheduler.tick();
    await app.live.botsIdle();
  }
  throw new Error(`round ${round} never came`);
}

const whispers = (gameId: string) =>
  db.query<{ from_player: string; to_player: string; round: number }>(
    "select from_player, to_player, (whisper->>'round')::int as round from chat_messages where game_id = $1 and whisper is not null order by n",
    [gameId],
  );

describe("bot-to-bot whispers: QA edges (design §15.2, §19.3)", () => {
  it("a stand-in plays a person's seat: it never whispers or is whispered to; a lone real bot then whispers to nobody", async () => {
    // Two people and two bots; the guest misses two rounds and a stand-in takes the seat.
    const { id, host, seats, bots } = await startGame(2, 2);
    const guest = seats.find((s) => !s.bot && s.playerId !== "p1")!;
    await toRound(id, 3);
    expect((await call(`/games/${id}/seats/${guest.seat}/stand-in`, host)).status).toBe(200);
    await app.live.settle(id);
    await app.live.botsIdle();
    await toRound(id, 6);
    const all = await whispers(id);
    for (const r of all) {
      expect(bots).toContain(r.from_player);
      expect(bots).toContain(r.to_player);
    }

    // Two people, one bot, a stand-in: the stand-in doesn't count as a second bot.
    const lone = await startGame(1, 3);
    await toRound(lone.id, 3);
    const other = lone.seats.find((s) => !s.bot && s.playerId !== "p1")!;
    expect((await call(`/games/${lone.id}/seats/${other.seat}/stand-in`, lone.host)).status).toBe(200);
    await app.live.settle(lone.id);
    await app.live.botsIdle();
    await toRound(lone.id, 6);
    expect(await whispers(lone.id)).toEqual([]);
  });

  it("a person can't DM a bot; what a bot heard comes back oldest first, each bot whispering at most once a round; an old room whisper is ignored", async () => {
    const { id, bots } = await startGame(3);
    const chat = createChat(db, clock);
    const state = (await store.load(id))!;
    const posted = await chat.post(id, state, "p1", { to: bots[0]!, text: "Don't trust p3." });
    expect(posted).toEqual({ ok: false, reason: "DMs are not for bots" });
    // A whisper stored before the "room" kind was removed.
    await db.query("insert into chat_messages (game_id, from_player, to_player, sent_at, text, whisper) values ($1, $2, $3, now(), 'Try the Vault this round.', $4)", [id, bots[1], bots[0], JSON.stringify({ kind: "room", round: 1, room: "vault" })]);
    await toRound(id, 6);
    const heard = await chat.heard(id, bots[0]!);
    expect(heard.every((h) => h.whisper.kind === "seen" || h.whisper.kind === "distrust" || h.whisper.kind === "plan")).toBe(true);
    expect(heard.map((h) => h.whisper.round)).toEqual([...heard.map((h) => h.whisper.round)].sort((a, b) => a - b));
    const rows = await db.query<{ from_player: string }>(
      "select from_player from chat_messages where game_id = $1 and to_player = $2 and whisper is not null and whisper->>'kind' <> 'room' order by n",
      [id, bots[0]!],
    );
    expect(heard.map((h) => h.from)).toEqual(rows.map((r) => r.from_player));
    // A sighting or a warning at most once a round (a plan goes to every other bot, design §19.3).
    const perRound = await db.query<{ n: number }>(
      "select count(*)::int as n from chat_messages where game_id = $1 and whisper->>'kind' in ('seen', 'distrust') group by (whisper->>'round')::int, from_player",
      [id],
    );
    expect(perRound.every((r) => r.n === 1)).toBe(true);
    // The game played on with the old whisper stored: no bot command was refused over it.
    expect(app.live.botRefusals.filter((r) => r.gameId === id)).toEqual([]);
  });
});
