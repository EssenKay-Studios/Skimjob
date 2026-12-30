// Migration runner and the v1 schema. docs/m2-plan.md M2-1
// Two databases only (each fresh PGlite costs seconds): one migrated with the
// real files, one driven by throwaway migration directories.
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "./db";
import { migrate, MIGRATIONS_DIR } from "./migrate";
import { freshDb, insertUser } from "./testkit";

const dirs: URL[] = [];
async function tempMigrations(files: Record<string, string>): Promise<URL> {
  const dir = await mkdtemp(join(tmpdir(), "skimjob-migrations-"));
  for (const [name, sql] of Object.entries(files)) await writeFile(join(dir, name), sql);
  const url = pathToFileURL(dir + "/");
  dirs.push(url);
  return url;
}

const tables = async (db: Db) =>
  (await db.query<{ t: string }>("select table_name as t from information_schema.tables where table_schema = current_schema() order by 1")).map((r) => r.t);
const versions = async (db: Db) => (await db.query<{ version: string }>("select version from schema_migrations order by 1")).map((r) => r.version);

const ALL = ["001_init.sql", "002_identity.sql", "003_chat.sql", "004_deadline_pause.sql", "005_bot_seen.sql", "006_seat_last_seen.sql", "007_suspicion_board.sql", "008_host_controls.sql", "009_tips.sql", "010_plan_board.sql", "011_case_pins.sql", "012_drop_plan_board.sql", "013_drop_seat_tags.sql", "014_lessons.sql", "015_llm_costs.sql", "016_bot_seats.sql", "017_deadline_length.sql", "018_bot_notes.sql", "019_stand_in_round.sql", "020_bot_whispers.sql", "021_llm_cost_split.sql", "022_drop_seat_notes.sql", "023_bots_engine_decides.sql", "024_bot_plan.sql", "025_drop_seat_pins.sql"];
let real: Db;
let scratch: Db;
beforeAll(async () => {
  [real, scratch] = await Promise.all([freshDb(), freshDb()]);
}, 60_000);
afterAll(async () => {
  await Promise.all([real.close(), scratch.close(), ...dirs.map((d) => rm(d, { recursive: true }))]);
});

describe("migrate (the real migrations)", () => {
  it("creates every table", async () => {
    expect(await migrate(real)).toEqual(ALL);
    expect(await tables(real)).toEqual(["chat_messages", "deadlines", "game_events", "games", "llm_costs", "schema_migrations", "seats", "sessions", "users"]);
  });

  it("is idempotent: a second run applies nothing and changes nothing", async () => {
    await insertUser(real, "kept");
    expect(await migrate(real)).toEqual([]);
    expect(await migrate(real)).toEqual([]);
    expect(await versions(real)).toEqual(ALL);
    expect(await real.query("select display_name from users")).toEqual([{ display_name: "kept" }]);
  });
});

describe("migrate (renumbered migrations)", () => {
  it("a database that applied the scheduler's migrations as 003/004 (before chat took 003) migrates cleanly", { timeout: 60_000 }, async () => {
    const old = await freshDb();
    try {
      const sql = (f: string) => readFile(new URL(f, MIGRATIONS_DIR), "utf8");
      const before = await tempMigrations({
        "001_init.sql": await sql("001_init.sql"),
        "002_identity.sql": await sql("002_identity.sql"),
        "003_deadline_pause.sql": await sql("004_deadline_pause.sql"),
        "004_bot_seen.sql": await sql("005_bot_seen.sql"),
      });
      await migrate(old, before);
      expect(await migrate(old)).toEqual(["003_chat.sql", "006_seat_last_seen.sql", "007_suspicion_board.sql", "008_host_controls.sql", "009_tips.sql", "010_plan_board.sql", "011_case_pins.sql", "012_drop_plan_board.sql", "013_drop_seat_tags.sql", "014_lessons.sql", "015_llm_costs.sql", "016_bot_seats.sql", "017_deadline_length.sql", "018_bot_notes.sql", "019_stand_in_round.sql", "020_bot_whispers.sql", "021_llm_cost_split.sql", "022_drop_seat_notes.sql", "023_bots_engine_decides.sql", "024_bot_plan.sql", "025_drop_seat_pins.sql"]);
      expect(await versions(old)).toEqual(ALL);
    } finally {
      await old.close();
    }
  });
});

describe("migrate (013: seat tags go; 022 and 025: notes and pins go)", () => {
  it("keeps every note, drops a tag-only mark and the tag column, and refuses an empty note", { timeout: 60_000 }, async () => {
    const db = await freshDb();
    try {
      const upTo = async (n: number) => tempMigrations(Object.fromEntries(await Promise.all(ALL.slice(0, n).map(async (f) => [f, await readFile(new URL(f, MIGRATIONS_DIR), "utf8")] as const))));
      await migrate(db, await upTo(12));
      const host = await insertUser(db);
      const [game] = await db.query<{ id: string }>("insert into games (host_user_id, invite_code) values ($1, 'CODE13') returning id", [host]);
      const id = game!.id;
      await db.query("insert into suspicion_marks (game_id, player_id, subject, tag, note) values ($1, 'p1', 'p2', 'suspicious', 'said Vault'), ($1, 'p1', 'p3', 'trusted', '')", [id]);
      expect(await migrate(db, await upTo(13))).toEqual(["013_drop_seat_tags.sql"]);
      expect(await db.query("select * from suspicion_marks where game_id = $1", [id])).toEqual([expect.objectContaining({ subject: "p2", note: "said Vault" })]);
      expect(Object.keys((await db.query("select * from suspicion_marks"))[0]!)).not.toContain("tag");
      await expect(db.query("insert into suspicion_marks (game_id, player_id, subject, note) values ($1, 'p1', 'p3', '')", [id])).rejects.toThrow();
      // 022 (#378): the notes go for good.
      expect(await migrate(db)).toEqual(ALL.slice(13));
      expect(await tables(db)).not.toContain("suspicion_marks");
      // 025 (owner, 30 Dec): the case board's pins and the away recap's last-seen mark go.
      const cols = (await db.query<{ column_name: string }>("select column_name from information_schema.columns where table_name = 'seats'")).map((r) => r.column_name);
      expect(cols).not.toContain("pins");
      expect(cols).not.toContain("last_seen_seq");
      expect(cols).toContain("player_id");
    } finally {
      await db.close();
    }
  });
});

describe("017_deadline_length (#361)", () => {
  it("gives an existing deadline the time it has left as its length, at least 1 ms", { timeout: 60_000 }, async () => {
    const db = await freshDb();
    try {
      const upTo16 = await tempMigrations(Object.fromEntries(await Promise.all(ALL.slice(0, 16).map(async (f) => [f, await readFile(new URL(f, MIGRATIONS_DIR), "utf8")] as const))));
      await migrate(db, upTo16);
      const host = await insertUser(db);
      const [game] = await db.query<{ id: string }>("insert into games (host_user_id, invite_code) values ($1, 'CODE17') returning id", [host]);
      const id = game!.id;
      await db.query("insert into deadlines (game_id, key, due_at, command) values ($1, 'round:1', now() + interval '1 hour', '{}'), ($1, 'round:2', now() - interval '1 hour', '{}')", [id]);
      expect(await migrate(db)).toEqual(["017_deadline_length.sql", "018_bot_notes.sql", "019_stand_in_round.sql", "020_bot_whispers.sql", "021_llm_cost_split.sql", "022_drop_seat_notes.sql", "023_bots_engine_decides.sql", "024_bot_plan.sql", "025_drop_seat_pins.sql"]);
      const [soon, late] = await db.query<{ ms: string }>("select length_ms as ms from deadlines where game_id = $1 order by key", [id]);
      expect(Number(soon!.ms)).toBeGreaterThan(3_590_000);
      expect(Number(soon!.ms)).toBeLessThanOrEqual(3_600_000);
      expect(Number(late!.ms)).toBe(1);
    } finally {
      await db.close();
    }
  });
});

describe("migrate (023: the bots' LLM notes and cost sub-totals go, design §19.3, §19.4)", () => {
  it("leaves seats without bot_notes and llm_costs with only its total", async () => {
    await migrate(real);
    const columns = async (table: string) =>
      (await real.query<{ c: string }>("select column_name as c from information_schema.columns where table_schema = current_schema() and table_name = $1 order by 1", [table])).map((r) => r.c);
    expect(await columns("seats")).not.toContain("bot_notes");
    expect(await columns("llm_costs")).toEqual(["created_at", "dollars", "game_id", "tokens_in", "tokens_out", "updated_at"]);
  });

  it("drops the old Talking bots key from a game's stored settings, keeping the rest (design §16)", { timeout: 60_000 }, async () => {
    const old = await freshDb();
    try {
      const files = ALL.filter((f) => f !== "023_bots_engine_decides.sql");
      await migrate(old, await tempMigrations(Object.fromEntries(await Promise.all(files.map(async (f) => [f, await readFile(new URL(f, MIGRATIONS_DIR), "utf8")] as const)))));
      const host = await insertUser(old, "Host");
      await old.query(`insert into games (host_user_id, invite_code, settings) values ($1, 'CODE23', '{"talkingBots": false, "dmNotices": false}'::jsonb)`, [host]);
      expect(await migrate(old)).toEqual(["023_bots_engine_decides.sql"]);
      expect(await old.query("select settings from games where invite_code = 'CODE23'")).toEqual([{ settings: { dmNotices: false } }]);
    } finally {
      await old.close();
    }
  });
});

describe("migrate (runner rules)", () => {
  it("refuses two migrations with the same number, before touching the database", async () => {
    const dir = await tempMigrations({ "001_a.sql": "create table a (x int);", "001_b.sql": "select 1;" });
    await expect(migrate(scratch, dir)).rejects.toThrow(/two migrations numbered 001/);
    expect(await tables(scratch)).toEqual([]);
  });

  it("applies only the new files, in number order, ignoring other files", async () => {
    expect(await migrate(scratch, await tempMigrations({ "001_a.sql": "create table a (x int);" }))).toEqual(["001_a.sql"]);
    const more = await tempMigrations({
      "001_a.sql": "create table a (x int);",
      "003_c.sql": "insert into b (y) values (1);",
      "002_b.sql": "create table b (y int); create table b2 (z int);",
      "notes.txt": "ignored",
      "4_bad_name.sql": "ignored",
    });
    expect(await migrate(scratch, more)).toEqual(["002_b.sql", "003_c.sql"]);
    expect(await scratch.query("select y from b")).toEqual([{ y: 1 }]);
    expect(await migrate(scratch, more)).toEqual([]);
  });

  it("applies nothing if one migration of the run fails", async () => {
    const before = await tables(scratch);
    const dir = await tempMigrations({
      "001_a.sql": "create table a (x int);",
      "004_ok.sql": "create table ok (x int);",
      "005_bad.sql": "create table nope (;",
    });
    await expect(migrate(scratch, dir)).rejects.toThrow();
    expect(await tables(scratch)).toEqual(before);
    expect(await versions(scratch)).toEqual(["001_a.sql", "002_b.sql", "003_c.sql"]);
  });
});

describe("schema v1", () => {
  it("keeps the rules the server relies on", async () => {
    const host = await insertUser(real);
    const [game] = await real.query<{ id: string; status: string; settings: unknown; config: unknown }>(
      "insert into games (host_user_id, invite_code) values ($1, 'CODE1') returning id, status, settings, config",
      [host],
    );
    expect(game).toMatchObject({ status: "lobby", settings: {}, config: null });
    const id = game!.id;
    // invite codes are unique
    await expect(real.query("insert into games (host_user_id, invite_code) values ($1, 'CODE1')", [host])).rejects.toThrow();
    // a running game has a config, a lobby game doesn't; no other statuses
    await expect(real.query("update games set status = 'running' where id = $1", [id])).rejects.toThrow();
    await expect(real.query("update games set status = 'paused' where id = $1", [id])).rejects.toThrow();
    // a seat is a human (user) or a bot (is_bot), never both or neither
    await real.query("insert into seats (game_id, seat_no, user_id, nickname) values ($1, 0, $2, 'Host')", [id, host]);
    await real.query("insert into seats (game_id, seat_no, nickname, is_bot) values ($1, 1, 'RiyaB', true)", [id]);
    await expect(real.query("insert into seats (game_id, seat_no, nickname) values ($1, 2, 'nobody')", [id])).rejects.toThrow();
    const other = await insertUser(real, "u2");
    await expect(
      real.query("insert into seats (game_id, seat_no, user_id, nickname, is_bot) values ($1, 3, $2, 'both', true)", [id, other]),
    ).rejects.toThrow();
    // one seat per user per game
    await expect(real.query("insert into seats (game_id, seat_no, user_id, nickname) values ($1, 4, $2, 'again')", [id, host])).rejects.toThrow();
    // one deadline per key
    await real.query("insert into deadlines (game_id, key, due_at, command, length_ms) values ($1, 'round:1', now(), '{}', 1000)", [id]);
    await expect(real.query("insert into deadlines (game_id, key, due_at, command, length_ms) values ($1, 'round:1', now(), '{}', 1000)", [id])).rejects.toThrow();
    // a session is keyed by the token's hash
    const hash = Buffer.alloc(32, 7);
    await real.query("insert into sessions (token_hash, user_id, expires_at) values ($1, $2, now() + interval '1 day')", [hash, host]);
    expect(await real.query("select count(*)::int as n from sessions where token_hash = $1", [hash])).toEqual([{ n: 1 }]);
    // deleting a game takes its seats and deadlines with it
    await real.query("delete from games where id = $1", [id]);
    expect(await real.query("select (select count(*) from seats)::int + (select count(*) from deadlines)::int as n")).toEqual([{ n: 0 }]);
  });
});
