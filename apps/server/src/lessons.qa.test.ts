// QA for #257 (design §20.6): seen teaching pop-ups kept on the user so they
// follow an account across devices. Tries to break the 014 migration, the
// ownership and payload checks of POST /me/lessons, concurrent saves, expiry,
// Tips toggling, sign-out and guest-to-account sign-in.
import { readFile } from "node:fs/promises";
import { LESSONS } from "@skimjob/content";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { devAuthProvider, SESSION_COOKIE } from "./auth";
import { fakeClock, type FakeClock } from "./clock";
import type { Db } from "./db";
import { migrate, MIGRATIONS_DIR } from "./migrate";
import { buildServer } from "./server";
import { SESSION_TTL_MS } from "./settings";
import { insertUser, testDb } from "./testkit";

let db: Db;
let clock: FakeClock;
let app: FastifyInstance;
beforeAll(async () => {
  db = await testDb();
  clock = fakeClock(Date.UTC(2026, 10, 15));
  app = buildServer({ db, clock, auth: [devAuthProvider()] });
}, 30_000);
afterAll(async () => {
  await app.close();
  await db.close();
});

const cookie = (session: string | null) => (session ? { [SESSION_COOKIE]: session } : {});
const sessionOf = (res: { cookies: { name: string; value: string }[] }) => res.cookies.find((c) => c.name === SESSION_COOKIE && c.value)?.value ?? null;
const me = async (session: string) => (await app.inject({ method: "GET", url: "/me", cookies: cookie(session) })).json().user as { id: string; guest: boolean; tips: boolean; lessons: string[] };
const guest = async (nickname: string) => sessionOf(await app.inject({ method: "POST", url: "/auth/guest", payload: { nickname } }))!;
const save = (session: string | null, payload: unknown, headers: Record<string, string> = { "content-type": "application/json" }) =>
  app.inject({ method: "POST", url: "/me/lessons", cookies: cookie(session), headers, payload: typeof payload === "string" ? payload : JSON.stringify(payload) });
const lessonsIn = async (id: string) => (await db.query<{ lessons: string[] }>("select lessons from users where id = $1", [id]))[0]!.lessons;
/** A dev-provider account sign-in (optionally from a guest session): the new session. */
async function account(name: string, from?: string) {
  const s = await app.inject({ method: "GET", url: `/auth/dev/start?hint=${name}`, cookies: cookie(from ?? null) });
  const u = new URL(s.headers.location as string);
  const signin = s.cookies.find((c) => c.name === "sj_signin")!.value;
  const cb = await app.inject({ method: "GET", url: `${u.pathname}${u.search}`, cookies: { sj_signin: signin, ...cookie(from ?? null) } });
  return sessionOf(cb)!;
}

describe("QA: 014_lessons migration (#257; STATUS: migrations are add-only)", () => {
  it("gives users that existed before it an empty list, and re-running it keeps saved lessons", async () => {
    await db.exec("alter table users drop column lessons");
    await db.query("delete from schema_migrations where version = '014_lessons.sql'");
    const old = [await insertUser(db, "Oldlesson"), await insertUser(db, "Veterans")];
    expect(await migrate(db)).toEqual(["014_lessons.sql"]);
    for (const id of old) expect(await lessonsIn(id)).toEqual([]);
    await db.query("update users set lessons = '{raid}' where id = $1", [old[0]]);
    await db.exec(await readFile(new URL("014_lessons.sql", MIGRATIONS_DIR), "utf8"));
    expect(await migrate(db)).toEqual([]);
    expect([await lessonsIn(old[0]!), await lessonsIn(old[1]!)]).toEqual([["raid"], []]);
    const [col] = await db.query<{ is_nullable: string }>(
      "select is_nullable from information_schema.columns where table_schema = current_schema() and table_name = 'users' and column_name = 'lessons'",
    );
    expect(col).toEqual({ is_nullable: "NO" });
  });

  it("is add-only: no drop, rename, update or delete", async () => {
    const sql = (await readFile(new URL("014_lessons.sql", MIGRATIONS_DIR), "utf8")).replace(/--.*$/gm, "").toLowerCase();
    expect(sql).not.toMatch(/\b(drop|rename|update|delete|truncate)\b/);
  });
});

describe("QA: POST /me/lessons ownership and payloads (design §20.6)", () => {
  it("ignores a user id in the query string: only the session's row changes", async () => {
    const a = await account("Querya");
    const b = await account("Queryb");
    const bob = await me(b);
    const res = await app.inject({ method: "POST", url: `/me/lessons?id=${bob.id}&userId=${bob.id}`, cookies: cookie(a), headers: { "content-type": "application/json" }, payload: JSON.stringify({ lesson: "raid" }) });
    expect(res.statusCode).toBe(200);
    expect(await lessonsIn(bob.id)).toEqual([]);
    expect((await me(a)).lessons).toEqual(["raid"]);
  });

  it("refuses an expired session (401) and writes nothing", async () => {
    const a = await account("Expiring");
    const id = (await me(a)).id;
    clock.advance(SESSION_TTL_MS + 1);
    expect((await save(a, { lesson: "raid" })).statusCode).toBe(401);
    expect(await lessonsIn(id)).toEqual([]);
  });

  it("refuses broken JSON, a form body, a huge body and look-alike ids without a write", async () => {
    const a = await account("Payloads");
    const id = (await me(a)).id;
    expect((await save(a, "{lesson:")).statusCode).toBe(400);
    expect((await save(a, "lesson=raid", { "content-type": "application/x-www-form-urlencoded" })).statusCode).toBe(415);
    expect((await save(a, { lesson: "x".repeat(2_000_000) })).statusCode).toBe(413);
    for (const bad of ["RAID", " raid", "raid ", "", "hasOwnProperty", "constructor", "prototype", "valueOf"]) expect((await save(a, { lesson: bad })).statusCode, bad).toBe(400);
    for (const bad of [{ lesson: null }, { lesson: true }, { lesson: { raid: 1 } }, ["raid"], "raid"]) expect((await save(a, JSON.stringify(bad))).statusCode, JSON.stringify(bad)).toBe(400);
    expect(await lessonsIn(id)).toEqual([]);
  });

  it("accepts every lesson in content, each kept once in the order seen", async () => {
    const a = await account("Allofthem");
    const ids = Object.keys(LESSONS);
    for (const l of ids) expect((await save(a, { lesson: l })).statusCode).toBe(200);
    for (const l of ids) await save(a, { lesson: l });
    expect((await me(a)).lessons).toEqual(ids);
  });
});

describe("QA: saved lessons follow the account (#257)", () => {
  it("two devices saving different lessons at the same moment keep both, and repeats stay single", async () => {
    const phone = await account("Racer");
    const laptop = await account("Racer");
    const ids = Object.keys(LESSONS);
    const res = await Promise.all([...ids, ...ids].map((l, i) => save(i % 2 ? phone : laptop, { lesson: l })));
    for (const r of res) expect(r.statusCode).toBe(200);
    expect([...(await me(phone)).lessons].sort()).toEqual([...ids].sort());
  });

  it("toggling Tips keeps the lessons, and PATCH /me answers them", async () => {
    const a = await account("Tipsntoe");
    await save(a, { lesson: "bell" });
    const off = await app.inject({ method: "PATCH", url: "/me", cookies: cookie(a), payload: { tips: false } });
    expect(off.json().user).toMatchObject({ tips: false, lessons: ["bell"] });
    const b = await account("Tipsntoe");
    expect(await me(b)).toMatchObject({ tips: false, lessons: ["bell"] });
  });

  it("survive sign-out and a later sign-in", async () => {
    const a = await account("Comeback");
    await save(a, { lesson: "raid" });
    expect((await app.inject({ method: "POST", url: "/auth/logout", cookies: cookie(a) })).statusCode).toBeLessThan(300);
    expect((await me(await account("Comeback"))).lessons).toEqual(["raid"]);
  });

  it("a guest signing in to an existing account takes the account's lessons; to a new account keeps its own", async () => {
    const acct = await account("Haslesson");
    await save(acct, { lesson: "raid" });
    const g = await guest("Wanderer");
    await save(g, { lesson: "bell" });
    expect((await me(await account("Haslesson", g))).lessons).toEqual(["raid"]);
    const g2 = await guest("Newcomer");
    await save(g2, { lesson: "bell" });
    const fresh = await me(await account("Freshacct", g2));
    expect(fresh).toMatchObject({ guest: false, lessons: ["bell"] });
  });
});
