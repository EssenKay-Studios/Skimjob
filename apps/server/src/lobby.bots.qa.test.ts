// QA for #346: one Add bot button, a hidden personality and voice drawn at the
// start, and the Talking bots setting. design §15.1, §16. Adversarial: a client
// still sending a personality, a full 12-seat table, the setting's round trip,
// and an old database's bot seats through migration 016.
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { drawBotIdentity, PERSONALITIES } from "@skimjob/bots";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SESSION_COOKIE } from "./auth";
import { fakeClock } from "./clock";
import type { Db } from "./db";
import type { LobbyView } from "./lobby";
import { migrate, MIGRATIONS_DIR } from "./migrate";
import { buildServer } from "./server";
import { createGameStore } from "./store";
import { freshDb, insertUser, testDb } from "./testkit";

let db: Db;
let app: FastifyInstance;
beforeAll(async () => {
  db = await testDb();
  app = buildServer({ db, clock: fakeClock(Date.UTC(2026, 10, 16)), store: createGameStore(db) });
}, 30_000);
afterAll(async () => {
  await app.close();
  await db.close();
});

const call = async (method: "GET" | "POST" | "PATCH", url: string, who: string | null, payload?: unknown) => {
  const res = await app.inject({ method, url, ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}), cookies: who ? { [SESSION_COOKIE]: who } : {} });
  return { status: res.statusCode, body: res.json() as LobbyView & { error?: string } };
};
const host = async () => {
  const who = (await app.inject({ method: "POST", url: "/auth/guest", payload: { nickname: "Host" } })).cookies.find((c) => c.name === SESSION_COOKIE)!.value;
  const game = (await call("POST", "/games", who, {})).body;
  return { who, game };
};
const personalities = (id: string) => db.query<{ seat_no: number; bot_personality: string | null }>("select seat_no, bot_personality from seats where game_id = $1 and is_bot order by seat_no", [id]);

describe("Add bot takes no personality (design §15.1)", () => {
  it.each([[{ personality: "greedy" }], [{ personality: "nope" }], [{ personality: 7 }], [{ voice: "deadpan" }]])("ignores %j: the seat stays a plain bot until the start", async (payload) => {
    const { who, game } = await host();
    const res = await call("POST", `/games/${game.id}/bots`, who, payload);
    expect(res.status).toBe(201);
    expect(res.body.seats.at(-1)).toMatchObject({ bot: true, standIn: false });
    expect(JSON.stringify(res.body)).not.toMatch(/greedy|nope|deadpan|personalit|voice/i);
    expect(await personalities(game.id)).toEqual([{ seat_no: 1, bot_personality: null }]);
  });

  it("a host-sent personality never reaches the started game: the start draws from the seed and the seat", async () => {
    const { who, game } = await host();
    for (let i = 0; i < 3; i++) await call("POST", `/games/${game.id}/bots`, who, { personality: "honest" });
    expect((await call("POST", `/games/${game.id}/start`, who)).status).toBe(200);
    const [row] = await db.query<{ config: { seed: string } }>("select config from games where id = $1", [game.id]);
    expect(await personalities(game.id)).toEqual([1, 2, 3].map((seat_no) => ({ seat_no, bot_personality: drawBotIdentity(row!.config.seed, seat_no).personality })));
  });

  it("a full table (host + 11 bots) starts, every bot gets a known personality, and nothing about them is sent", async () => {
    const { who, game } = await host();
    for (let i = 0; i < 11; i++) expect((await call("POST", `/games/${game.id}/bots`, who)).status).toBe(201);
    const started = await call("POST", `/games/${game.id}/start`, who);
    expect(started.status).toBe(200);
    const drawn = await personalities(game.id);
    expect(drawn.map((r) => r.seat_no)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    for (const r of drawn) expect(Object.keys(PERSONALITIES)).toContain(r.bot_personality);
    const text = JSON.stringify(started.body).toLowerCase();
    for (const p of Object.keys(PERSONALITIES)) expect(text).not.toContain(`"${p}"`);
    expect(started.body.seats.every((s) => typeof s.bot === "boolean" && s.standIn === false)).toBe(true);
  });
});

describe("Talking bots setting (design §16)", () => {
  it("the host turns it off and on in the lobby; it is stored and shown to every seat", async () => {
    const { who, game } = await host();
    expect(game.settings.talkingBots).toBe(true);
    expect((await call("PATCH", `/games/${game.id}/settings`, who, { settings: { talkingBots: false } })).body.settings.talkingBots).toBe(false);
    expect((await call("GET", `/games/${game.id}`, who)).body.settings).toMatchObject({ talkingBots: false, dmNotices: true });
    expect((await call("PATCH", `/games/${game.id}/settings`, who, { settings: { talkingBots: null } })).status).toBe(400);
    expect((await call("PATCH", `/games/${game.id}/settings`, who, { settings: { talkingBots: true } })).body.settings.talkingBots).toBe(true);
  });

  it("a game stored before the setting existed shows it on", async () => {
    const { who, game } = await host();
    await db.query("update games set settings = settings - 'talkingBots' where id = $1", [game.id]);
    expect((await call("GET", `/games/${game.id}`, who)).body.settings.talkingBots).toBe(true);
  });
});

describe("migration 016: bot seats (design §15.1)", () => {
  it("an old bot seat becomes is_bot with its personality kept; a person stays a person; the new check holds", { timeout: 60_000 }, async () => {
    const old = await freshDb();
    try {
      const dir = await mkdtemp(join(tmpdir(), "skimjob-016-"));
      for (const f of ["001_init.sql", "002_identity.sql", "003_chat.sql", "004_deadline_pause.sql", "005_bot_seen.sql", "006_seat_last_seen.sql", "007_suspicion_board.sql", "008_host_controls.sql", "009_tips.sql", "010_plan_board.sql", "011_case_pins.sql", "012_drop_plan_board.sql", "013_drop_seat_tags.sql", "014_lessons.sql"]) {
        await writeFile(join(dir, f), await readFile(new URL(f, MIGRATIONS_DIR), "utf8"));
      }
      await migrate(old, pathToFileURL(dir + "/"));
      const user = await insertUser(old, "u1");
      const [g] = await old.query<{ id: string }>("insert into games (host_user_id, invite_code) values ($1, 'CODE16') returning id", [user]);
      await old.query("insert into seats (game_id, seat_no, user_id, nickname) values ($1, 0, $2, 'Host')", [g!.id, user]);
      await old.query("insert into seats (game_id, seat_no, nickname, bot_personality) values ($1, 1, 'RiyaB', 'greedy')", [g!.id]);
      expect(await migrate(old)).toEqual(["015_llm_costs.sql", "016_bot_seats.sql", "017_deadline_length.sql", "018_bot_notes.sql", "019_stand_in_round.sql", "020_bot_whispers.sql", "021_llm_cost_split.sql", "022_drop_seat_notes.sql"]);
      expect(await old.query("select seat_no, is_bot, bot_personality from seats where game_id = $1 order by seat_no", [g!.id])).toEqual([
        { seat_no: 0, is_bot: false, bot_personality: null },
        { seat_no: 1, is_bot: true, bot_personality: "greedy" },
      ]);
      // A bot seat without a personality is fine now; a seat with no user that is not a bot is not.
      await old.query("insert into seats (game_id, seat_no, nickname, is_bot) values ($1, 2, 'MaxB', true)", [g!.id]);
      await expect(old.query("insert into seats (game_id, seat_no, nickname, bot_personality) values ($1, 3, 'NicoB', 'honest')", [g!.id])).rejects.toThrow();
    } finally {
      await old.close();
    }
  });
});
