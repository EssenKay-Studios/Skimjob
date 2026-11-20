// Identity, invites and lobby API. docs/m2-plan.md M2-2; design §15 setup, §16
import { isSafePlayerId } from "@skimjob/engine";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { devAuthProvider, SESSION_COOKIE } from "./auth";
import { fakeClock, type FakeClock } from "./clock";
import type { Db } from "./db";
import { playerIdOf, type LobbyView } from "./lobby";
import { buildServer } from "./server";
import { DEFAULT_SETTINGS, SESSION_TTL_MS } from "./settings";
import { createGameStore, type GameStore } from "./store";
import { testDb } from "./testkit";

let db: Db;
let app: FastifyInstance;
let clock: FakeClock;
let store: GameStore;
beforeAll(async () => {
  db = await testDb();
  clock = fakeClock(Date.UTC(2026, 10, 1));
  store = createGameStore(db);
  app = buildServer({ db, clock, store, auth: [devAuthProvider()] });
}, 30_000);
afterAll(async () => {
  await app.close();
  await db.close();
});

type Who = string | null; // a session token
const call = async (method: "GET" | "POST" | "DELETE" | "PATCH", url: string, who: Who = null, payload?: Record<string, unknown>) => {
  const cookies: Record<string, string> = who ? { [SESSION_COOKIE]: who } : {};
  const res = await app.inject(payload ? { method, url, payload, cookies } : { method, url, cookies });
  const set = res.cookies.find((c) => c.name === SESSION_COOKIE)?.value;
  return { status: res.statusCode, body: res.json() as Record<string, unknown> & Partial<LobbyView>, session: set ?? null, res };
};
const guest = async (nickname: string) => (await call("POST", "/auth/guest", null, { nickname })).session!;
const host = async (settings?: object) => {
  const who = await guest("Karthik");
  const res = await call("POST", "/games", who, settings ? { settings } : {});
  expect(res.status).toBe(201);
  return { who, game: res.body as unknown as LobbyView };
};
const join = async (code: string, nickname: string, who: Who = null) => call("POST", `/invites/${code}/join`, who, { nickname });

describe("guest sign-in (invite link + nickname)", () => {
  it("makes a guest user and an httpOnly SameSite=Lax session cookie; the DB keeps only a hash", async () => {
    const res = await call("POST", "/auth/guest", null, { nickname: "  Zoë   the 🦝 " });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ name: "Zoë the 🦝", guest: true });
    const cookie = res.res.cookies.find((c) => c.name === SESSION_COOKIE)!;
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Lax", path: "/" });
    const count = async (sql: string) => (await db.query<{ n: number }>(`select count(*)::int as n from sessions where ${sql}`, [cookie.value]))[0]!.n;
    expect(await count("token_hash = sha256(convert_to($1, 'UTF8'))")).toBe(1);
    expect(await count("token_hash = convert_to($1, 'UTF8')")).toBe(0);
    expect((await call("GET", "/me", cookie.value)).body.user).toMatchObject({ name: "Zoë the 🦝", guest: true });
  });

  it.each([
    [""],
    ["   "],
    ["x".repeat(25)],
    ["bad\u0000name"],
    [42],
    [null],
    ["\u200b"], // zero-width space only
    ["a\u202eb"], // bidi override
    ["a\u2066b\u2069"], // bidi isolates
    ["\u3164"], // Hangul filler (blank letter)
    ["a\u00adb"], // soft hyphen (invisible)
    ["\u200d"], // lone zero-width joiner
    ["\ufe0f"], // lone variation selector 16
    ["\u0301"], // bare combining mark
    ["\u034f \u200d \ufe0f"], // only invisible characters and spaces
    ["Ri\u200dyaB"], // a bot name with a ZWJ hidden in it
    ["RiyaB"],
    ["riyab"],
    [" MAXB "],
    ["ｎｉｃｏｂ"], // fullwidth
    ["Ju noB"],
    ["7B"], // the fallback style, past the list
  ])("refuses nickname %j", async (nickname) => {
    expect((await call("POST", "/auth/guest", null, { nickname })).status).toBe(400);
  });

  it("allows Bot, a bot name without its B, names starting with b-o-t, and emoji joined with ZWJ", async () => {
    for (const nickname of ["Bot", "Bot Riya", "Riya", "Botswana Bob", "Bottle", "👨\u200d👩\u200d👧"]) {
      expect((await call("POST", "/auth/guest", null, { nickname })).status).toBe(200);
    }
  });

  it("401s /me without a session, with a bogus one, after logout and after expiry", async () => {
    expect((await call("GET", "/me")).status).toBe(401);
    expect((await call("GET", "/me", "nonsense")).status).toBe(401);
    const a = await guest("A");
    await call("POST", "/auth/logout", a);
    expect((await call("GET", "/me", a)).status).toBe(401);
    const b = await guest("B");
    clock.advance(SESSION_TTL_MS + 1);
    expect((await call("GET", "/me", b)).status).toBe(401);
  });
});

describe("dev sign-in stub (stands in for Google until M2-12)", () => {
  const signIn = async (hint: string, returnTo = "/games") => {
    const start = await app.inject({ method: "GET", url: `/auth/dev/start?hint=${encodeURIComponent(hint)}&returnTo=${encodeURIComponent(returnTo)}` });
    expect(start.statusCode).toBe(302);
    const pending = start.cookies.find((c) => c.name === "sj_signin")!;
    const back = new URL(start.headers.location as string);
    expect(back.pathname).toBe("/auth/dev/callback");
    const cb = await app.inject({ method: "GET", url: back.pathname + back.search, cookies: { sj_signin: pending.value } });
    return { cb, back, pending };
  };

  it("lists only the configured providers", async () => {
    expect((await call("GET", "/auth/providers")).body).toEqual({ providers: ["dev"] });
    const bare = buildServer({ db, clock });
    expect((await bare.inject({ method: "GET", url: "/auth/providers" })).json()).toEqual({ providers: [] });
    expect((await bare.inject({ method: "GET", url: "/auth/dev/start" })).statusCode).toBe(404);
    await bare.close();
  });

  it("round-trips to a session for a non-guest user, the same user every time", async () => {
    const one = await signIn("Riya");
    expect(one.cb.statusCode).toBe(302);
    expect(one.cb.headers.location).toBe("/games");
    const t1 = one.cb.cookies.find((c) => c.name === SESSION_COOKIE)!.value;
    const me1 = (await call("GET", "/me", t1)).body.user as { id: string; guest: boolean };
    expect(me1.guest).toBe(false);
    const two = await signIn("Riya");
    const t2 = two.cb.cookies.find((c) => c.name === SESSION_COOKIE)!.value;
    expect(((await call("GET", "/me", t2)).body.user as { id: string }).id).toBe(me1.id);
  });

  it("refuses a callback whose state doesn't match the sign-in cookie, or with no cookie", async () => {
    const { back, pending } = await signIn("Max");
    const forged = new URLSearchParams(back.search);
    forged.set("state", "forged");
    const bad = await app.inject({ method: "GET", url: `${back.pathname}?${forged}`, cookies: { sj_signin: pending.value } });
    expect(bad.statusCode).toBe(400);
    const none = await app.inject({ method: "GET", url: back.pathname + back.search });
    expect(none.statusCode).toBe(400);
    expect(none.cookies.some((c) => c.name === SESSION_COOKIE)).toBe(false);
  });

  it.each([
    "https://evil.example/",
    "//evil.example/",
    "/\\evil.example",
    "javascript:alert(1)",
    "/\t/evil.example",
    "/\n/evil.example",
    "/x\r\nSet-Cookie: a=b",
    "/ /evil.example",
    "/x\u0000",
    "/é",
    "/" + "a".repeat(600),
  ])("never redirects off-site or breaks the redirect (returnTo %j): falls back to /", async (returnTo) => {
    const { cb } = await signIn("Nico", returnTo);
    expect(cb.statusCode).toBe(302);
    expect(cb.headers.location).toBe("/");
  });

  it.each(["/", "/games/abc?tab=chat#top", "/invite/abc-def_~.%20"])("keeps a same-site path (returnTo %j)", async (returnTo) => {
    expect((await signIn("Nico", returnTo)).cb.headers.location).toBe(returnTo);
  });
});

describe("create a game (design §15 setup)", () => {
  it("needs a session", async () => {
    expect((await call("POST", "/games", null, {})).status).toBe(401);
  });

  it("seats the host (guests may host) with the default settings and an invite code", async () => {
    const { game } = await host();
    expect(game.status).toBe("lobby");
    expect(game.settings).toEqual(DEFAULT_SETTINGS);
    expect(game.inviteCode).toMatch(/^[a-z2-9]{10}$/);
    expect(game.youAreHost).toBe(true);
    expect(game.seats).toEqual([{ seat: 0, nickname: "Karthik", bot: false, host: true, you: true, playerId: null, standIn: false }]);
  });

  it("takes the host's settings: session length, vote visibility, role list, events, DM notices (design §16)", async () => {
    const settings = {
      sessionLength: "15m",
      voteVisibility: "secret",
      roleList: "hidden",
      eventsEnabled: false,
      dmNotices: false,
    };
    expect((await host(settings)).game.settings).toEqual(settings);
  });

  // design §16: there is no Talking bots setting; a game stored with one opens without it.
  it("Talking bots is not a setting: a host can't send it, and a stored one is dropped", async () => {
    const { storedSettings } = await import("./settings");
    const { who, game } = await host();
    expect(game.settings).not.toHaveProperty("talkingBots");
    expect(storedSettings({ sessionLength: "3h", talkingBots: false })).toEqual({ ...game.settings, sessionLength: "3h" });
    await db.query("update games set settings = settings || '{\"talkingBots\": false}'::jsonb where id = $1", [game.id]);
    expect((await call("GET", `/games/${game.id}`, who)).body.settings).toEqual(game.settings);
    expect((await call("PATCH", `/games/${game.id}/settings`, who, { settings: { dmNotices: false } })).body.settings).toEqual({ ...game.settings, dmNotices: false });
    expect((await call("POST", "/games", who, { settings: { talkingBots: true } })).status).toBe(400);
  });

  it.each([
    [{ sessionLength: "2h" }],
    [{ voteVisibility: "loud" }],
    [{ roleList: "some" }],
    // design §11.3: every player gets a role by the standard deal; the host picks no deck, roles or deal style.
    [{ deck: "everything" }],
    [{ roles: ["lookout"] }],
    [{ deal: "random" }],
    [{ uniqueRoles: false }],
    [{ dmNotices: "no" }],
    [{ talkingBots: true }],
    [{ seed: "mine" }],
    ["settings"],
  ])("refuses settings %j", async (settings) => {
    const who = await guest("H");
    expect((await call("POST", "/games", who, { settings })).status).toBe(400);
  });
});

describe("invites", () => {
  it("previews a lobby without sign-in; unknown codes are 404", async () => {
    const { game } = await host();
    expect((await call("GET", `/invites/${game.inviteCode}`)).body).toEqual({ host: "Karthik", seats: 1, maxSeats: 12 });
    expect((await call("GET", "/invites/nope")).status).toBe(404);
    expect((await join("nope", "Ana")).status).toBe(404);
  });

  it("joining without a session signs a guest in with the nickname; codes are case-insensitive", async () => {
    const { who, game } = await host();
    const ana = await join(game.inviteCode.toUpperCase(), "Ana");
    expect(ana.status).toBe(200);
    expect(ana.session).toBeTruthy();
    expect(ana.body.seats!.map((s) => [s.nickname, s.you, s.host])).toEqual([
      ["Karthik", false, true],
      ["Ana", true, false],
    ]);
    expect(ana.body.youAreHost).toBe(false);
    expect((await call("GET", `/games/${game.id}`, who)).body.seats!.length).toBe(2);
    expect((await call("GET", "/me", ana.session)).body.user).toMatchObject({ name: "Ana", guest: true });
  });

  it("needs a nickname without a session; a signed-in user may join without one; a second join is a no-op", async () => {
    const { game } = await host();
    expect((await call("POST", `/invites/${game.inviteCode}/join`, null, {})).status).toBe(400);
    expect((await join(game.inviteCode, "")).status).toBe(400);
    const ben = await guest("Ben");
    const first = await call("POST", `/invites/${game.inviteCode}/join`, ben, {});
    expect(first.status).toBe(200);
    expect(first.session).toBeNull(); // kept the existing session
    const again = await join(game.inviteCode, "Benny", ben);
    expect(again.status).toBe(200);
    expect(again.body.seats!.map((s) => s.nickname)).toEqual(["Karthik", "Ben"]);
  });

  it("enforces 12 seats, including under concurrent joins (design §16)", async () => {
    const { game } = await host();
    const joins = await Promise.all(Array.from({ length: 14 }, (_, i) => join(game.inviteCode, `P${i}`)));
    expect(joins.filter((r) => r.status === 200)).toHaveLength(11);
    expect(joins.filter((r) => r.status === 409)).toHaveLength(3);
    expect(joins.find((r) => r.status === 409)!.body.error).toMatch(/full/);
  });

  it("nicknames are unique in a game, ignoring case, width and whitespace (409; no guest is made)", async () => {
    const { game } = await host();
    await join(game.inviteCode, "Ana Lee");
    for (const dup of ["ana lee", "  ANA   LEE ", "AnaLee", "Ａｎａ Ｌｅｅ", "karthik", "Karthik\u200d", "Kar\ufe0fthik", "K\u034farthik"]) {
      const res = await join(game.inviteCode, dup);
      expect(res.status).toBe(409);
      expect(res.session).toBeNull();
    }
    const kim = await guest("karthik"); // a signed-in user whose name clashes, joining without a nickname
    expect((await call("POST", `/invites/${game.inviteCode}/join`, kim, {})).status).toBe(409);
    expect((await join(game.inviteCode, "Kim", kim)).status).toBe(200);
  });

  it.each(["%00", "abc%00defgh", "%E2%80%AE", "abcdefghij%0A", "o0o0o0o0o0", "abcdefghijk"])("a malformed invite code (%s) is a clean 404", async (code) => {
    expect((await call("GET", `/invites/${code}`)).status).toBe(404);
    expect((await join(code, "Sam")).status).toBe(404);
  });

  it("a code is used once its game has started: 410 for newcomers, the game for those seated", async () => {
    const { who, game } = await host();
    const ana = (await join(game.inviteCode, "Ana")).session;
    await call("POST", `/games/${game.id}/bots`, who, {});
    expect((await call("POST", `/games/${game.id}/start`, who)).status).toBe(200);
    expect((await call("GET", `/invites/${game.inviteCode}`)).status).toBe(410);
    expect((await join(game.inviteCode, "Late")).status).toBe(410);
    expect((await join(game.inviteCode, "Ana", ana)).body.status).toBe("running");
  });

  it("a game is not found for anyone not seated in it", async () => {
    const { game } = await host();
    expect((await call("GET", `/games/${game.id}`, await guest("Stranger"))).status).toBe(404);
    expect((await call("GET", `/games/${game.id}`)).status).toBe(401);
    expect((await call("GET", "/games/not-a-uuid", await guest("S"))).status).toBe(404);
  });
});

// m2-plan M2-12: "My games" lists every game you hold a seat in.
describe("my games", () => {
  it("lists the games you're seated in: live ones first, newest first, with your name and role", async () => {
    const { who, game: lobby } = await host({ sessionLength: "1h" });
    const { who: other, game: theirs } = await host();
    await join(theirs.inviteCode, "Kay", who);
    const ana = (await join(lobby.inviteCode, "Ana")).session;
    await call("POST", `/games/${lobby.id}/bots`, who, {});
    await call("POST", `/games/${lobby.id}/start`, who);
    const listed = await call("GET", "/me/games", who);
    expect(listed.status).toBe(200);
    expect(listed.body.games).toEqual([
      { id: lobby.id, status: "running", nickname: "Karthik", youAreHost: true, host: "Karthik", seats: 3, sessionLength: "1h" },
      { id: theirs.id, status: "lobby", nickname: "Kay", youAreHost: false, host: "Karthik", seats: 2, sessionLength: DEFAULT_SETTINGS.sessionLength },
    ]);
    expect((await call("GET", "/me/games", ana)).body.games).toEqual([expect.objectContaining({ id: lobby.id, youAreHost: false, nickname: "Ana" })]);
    expect((await call("GET", "/me/games", other)).body.games).toEqual([expect.objectContaining({ id: theirs.id, youAreHost: true })]);
    expect((await call("GET", "/me/games", await guest("Nobody"))).body).toEqual({ games: [] });
    expect((await call("GET", "/me/games")).status).toBe(401);
  });
});

describe("leave", () => {
  it("a player may leave the lobby; the host may not until they hand over", async () => {
    const { who, game } = await host();
    const ana = (await join(game.inviteCode, "Ana")).session;
    const refused = await call("POST", `/games/${game.id}/leave`, who);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toMatch(/hand the host role/);
    expect((await call("POST", `/games/${game.id}/leave`, ana)).status).toBe(200);
    expect((await call("GET", `/games/${game.id}`, who)).body.seats!.map((s) => s.nickname)).toEqual(["Karthik"]);
    expect((await call("GET", `/games/${game.id}`, ana)).status).toBe(404);
  });
});

// design §15: a seat number fixes a player's avatar colour, so a leaver's number is freed and nobody else's moves.
describe("seat numbers", () => {
  it("a leaver's seat is reused by the next joiner; the others keep theirs", async () => {
    const { who, game } = await host();
    const ana = (await join(game.inviteCode, "Ana")).session;
    await join(game.inviteCode, "Bo");
    await call("POST", `/games/${game.id}/leave`, ana);
    const after = (await join(game.inviteCode, "Cy")).body.seats!;
    expect(after.map((s) => [s.nickname, s.seat])).toEqual([["Karthik", 0], ["Cy", 1], ["Bo", 2]]);
    const started = await call("POST", `/games/${game.id}/start`, who);
    expect(started.body.seats!.map((s) => [s.nickname, s.playerId])).toEqual([["Karthik", "p1"], ["Cy", "p2"], ["Bo", "p3"]]);
  });

  it("a game started with a gap in the seats plays p1, p3, p4", async () => {
    const { who, game } = await host();
    const ana = (await join(game.inviteCode, "Ana")).session;
    await join(game.inviteCode, "Bo");
    await join(game.inviteCode, "Cy");
    await call("POST", `/games/${game.id}/leave`, ana);
    const started = await call("POST", `/games/${game.id}/start`, who);
    expect(started.body.seats!.map((s) => [s.nickname, s.seat, s.playerId])).toEqual([["Karthik", 0, "p1"], ["Bo", 2, "p3"], ["Cy", 3, "p4"]]);
  });
});

// Owner request (decisions.md M2-5b): before the start the host can hand the host role to another person, then leave.
// PR #27 review: hosting under another name must not swap the session (a guest would lose their other games).
describe("host nickname per game", () => {
  it("POST /games { nickname } seats the host under that name and keeps the session", async () => {
    const who = await guest("Karthik");
    const first = await call("POST", "/games", who, {});
    const res = await call("POST", "/games", who, { nickname: "  Kay  " });
    expect(res.status).toBe(201);
    expect(res.session).toBeNull(); // no new cookie
    expect(res.body.seats!.map((s) => [s.nickname, s.you, s.host])).toEqual([["Kay", true, true]]);
    expect((await call("GET", "/me", who)).body.user).toMatchObject({ name: "Karthik" });
    expect((await call("GET", `/games/${first.body.id}`, who)).status).toBe(200); // the other game is still yours
    for (const nickname of ["", "riyab", "7B", 7]) expect((await call("POST", "/games", who, { nickname })).status).toBe(400);
  });
});

describe("host hand-over", () => {
  it("moves the host role to another person, who can then run the lobby; the old host can leave", async () => {
    const { who, game } = await host();
    const ana = (await join(game.inviteCode, "Ana")).session!;
    const handed = await call("POST", `/games/${game.id}/host`, who, { seat: 1 });
    expect(handed.status).toBe(200);
    expect(handed.body.youAreHost).toBe(false);
    expect(handed.body.seats!.map((s) => [s.nickname, s.host])).toEqual([["Karthik", false], ["Ana", true]]);
    expect((await call("GET", `/games/${game.id}`, ana)).body.youAreHost).toBe(true);
    // The old host is now a player: no host actions, but may leave.
    expect((await call("POST", `/games/${game.id}/bots`, who, {})).status).toBe(403);
    expect((await call("POST", `/games/${game.id}/host`, who, { seat: 0 })).status).toBe(403);
    expect((await call("POST", `/games/${game.id}/leave`, who)).status).toBe(200);
    // The new host adds bots and starts.
    expect((await call("POST", `/games/${game.id}/bots`, ana, {})).status).toBe(201);
    expect((await call("POST", `/games/${game.id}/bots`, ana, {})).status).toBe(201);
    const started = await call("POST", `/games/${game.id}/start`, ana);
    expect(started.status).toBe(200);
    expect(started.body.seats!.map((s) => [s.nickname, s.playerId])).toEqual([["RiyaB", "p1"], ["Ana", "p2"], ["MaxB", "p3"]]);
  });

  it("refuses a bot, yourself, an empty seat, a non-host, and after the start", async () => {
    const { who, game } = await host();
    const ana = (await join(game.inviteCode, "Ana")).session!;
    await call("POST", `/games/${game.id}/bots`, who, {});
    expect((await call("POST", `/games/${game.id}/host`, who, { seat: 2 })).status).toBe(409); // bot
    expect((await call("POST", `/games/${game.id}/host`, who, { seat: 0 })).status).toBe(409); // yourself
    for (const seat of [7, "1", null, undefined]) expect((await call("POST", `/games/${game.id}/host`, who, { seat })).status).toBe(404);
    expect((await call("POST", `/games/${game.id}/host`, ana, { seat: 1 })).status).toBe(403);
    expect((await call("POST", `/games/${game.id}/start`, who)).status).toBe(200);
    expect((await call("POST", `/games/${game.id}/host`, who, { seat: 1 })).status).toBe(409);
  });
});

describe("host settings in the lobby", () => {
  it("the host changes settings before the start; fields not sent are kept; others can't", async () => {
    const { who, game } = await host({ sessionLength: "15m" });
    const ana = (await join(game.inviteCode, "Ana")).session!;
    const res = await call("PATCH", `/games/${game.id}/settings`, who, { settings: { roleList: "possible", eventsEnabled: false } });
    expect(res.status).toBe(200);
    expect(res.body.settings).toEqual({ ...DEFAULT_SETTINGS, sessionLength: "15m", roleList: "possible", eventsEnabled: false });
    expect((await call("GET", `/games/${game.id}`, ana)).body.settings).toMatchObject({ roleList: "possible", eventsEnabled: false });
    expect((await call("PATCH", `/games/${game.id}/settings`, ana, { settings: { roleList: "hidden" } })).status).toBe(403);
  });

  it.each([[{ roleList: "yes" }], [{ seed: "x" }], ["x"], [[]], [null]])("refuses %j", async (settings) => {
    const { who, game } = await host();
    expect((await call("PATCH", `/games/${game.id}/settings`, who, { settings })).status).toBe(400);
    expect((await call("GET", `/games/${game.id}`, who)).body.settings).toEqual(DEFAULT_SETTINGS);
  });

  // design §16: every session length plays the host's role list, events and vote setting.
  it("every length takes the role list, events and votes", async () => {
    const { gameConfig } = await import("./lobby");
    const seats = [{ seat_no: 0, nickname: "A", is_bot: false }, { seat_no: 1, nickname: "B", is_bot: false }];
    const host = { ...DEFAULT_SETTINGS, roleList: "hidden", voteVisibility: "open" } as const;
    for (const sessionLength of ["1h", "15m"] as const) {
      expect(gameConfig({ ...host, sessionLength }, seats, "s")).toEqual({
        seed: "s",
        players: [
          { id: "p1", name: "A", isBot: false },
          { id: "p2", name: "B", isBot: false },
        ],
        job: "bank",
        roleList: "hidden",
        eventsEnabled: true,
        voteVisibility: "open",
      });
    }
  });

  it("lists the seat limits", async () => {
    const { game } = await host();
    expect([game.minSeats, game.maxSeats]).toEqual([3, 12]);
  });

  // design §11.1, M2-7: the game screen offers slot proposals only when the group schedules meetings.
  it("says whether meetings open by themselves (short presets) or at a slot the crew picks", async () => {
    expect((await host({ sessionLength: "15m" })).game.autoMeetings).toBe(true);
    expect((await host({ sessionLength: "3h" })).game.autoMeetings).toBe(true);
    expect((await host({ sessionLength: "1d" })).game.autoMeetings).toBe(false);
    expect((await host({ sessionLength: "1w" })).game.autoMeetings).toBe(false);
  });
});

describe("bots fill seats", () => {
  it("only the host adds or removes bots; bots are marked as bots, with a Bot name", async () => {
    const { who, game } = await host();
    const ana = (await join(game.inviteCode, "Ana")).session;
    expect((await call("POST", `/games/${game.id}/bots`, ana)).status).toBe(403);
    const one = await call("POST", `/games/${game.id}/bots`, who);
    expect(one.status).toBe(201);
    const two = await call("POST", `/games/${game.id}/bots`, who, {});
    expect(two.body.seats!.slice(2).map((s) => [s.seat, s.nickname, s.bot])).toEqual([
      [2, "RiyaB", true],
      [3, "MaxB", true],
    ]);
    expect((await call("DELETE", `/games/${game.id}/bots/2`, ana)).status).toBe(403);
    expect((await call("DELETE", `/games/${game.id}/bots/1`, who)).status).toBe(404); // Ana is no bot
    const left = await call("DELETE", `/games/${game.id}/bots/2`, who);
    expect(left.body.seats!.map((s) => s.nickname)).toEqual(["Karthik", "Ana", "MaxB"]);
    expect((await call("POST", `/games/${game.id}/bots`, who, {})).body.seats!.at(2)).toMatchObject({ seat: 2, nickname: "RiyaB" }); // the freed seat is reused
  });

  // design §15.1: a bot's personality and voice are hidden, in the lobby and in a started game.
  it("no lobby or game response names a bot's personality or voice", async () => {
    const { PERSONALITIES } = await import("@skimjob/bots");
    const { VOICES } = await import("@skimjob/content");
    const { who, game } = await host();
    const ana = (await join(game.inviteCode, "Ana")).session;
    const bots = [(await call("POST", `/games/${game.id}/bots`, who, { personality: "greedy" })).body];
    await call("POST", `/games/${game.id}/bots`, who);
    const names = [...Object.keys(PERSONALITIES), ...Object.values(PERSONALITIES).map((p) => p.name), ...VOICES.flatMap((v) => [v.id, v.name])];
    const clean = (body: unknown) => {
      const text = JSON.stringify(body).toLowerCase();
      for (const n of names) expect(text, n).not.toContain(`"${n.toLowerCase()}"`);
      expect(text).not.toContain("personalit");
      expect(text).not.toContain("voice");
    };
    clean(bots[0]);
    clean((await call("GET", `/games/${game.id}`, ana)).body);
    expect((await call("POST", `/games/${game.id}/start`, who)).status).toBe(200);
    clean((await call("GET", `/games/${game.id}`, ana)).body);
  });

  it("starting draws every bot's personality from the seed and seat; Learn keeps its fixed bots", async () => {
    const { who, game } = await host();
    await join(game.inviteCode, "Ana");
    await call("POST", `/games/${game.id}/bots`, who);
    await call("POST", `/games/${game.id}/bots`, who);
    expect((await db.query("select bot_personality from seats where game_id = $1 order by seat_no", [game.id])).map((r) => r.bot_personality)).toEqual([null, null, null, null]);
    expect((await call("POST", `/games/${game.id}/start`, who)).status).toBe(200);
    const { drawBotIdentity } = await import("@skimjob/bots");
    const [row] = await db.query<{ config: { seed: string } }>("select config from games where id = $1", [game.id]);
    const drawn = await db.query<{ seat_no: number; bot_personality: string | null }>("select seat_no, bot_personality from seats where game_id = $1 order by seat_no", [game.id]);
    expect(drawn.map((r) => r.bot_personality)).toEqual([null, null, drawBotIdentity(row!.config.seed, 2).personality, drawBotIdentity(row!.config.seed, 3).personality]);
  });

  it("bots count towards the 12 seats", async () => {
    const { who, game } = await host();
    for (let i = 0; i < 11; i++) expect((await call("POST", `/games/${game.id}/bots`, who, {})).status).toBe(201);
    expect((await call("POST", `/games/${game.id}/bots`, who, {})).status).toBe(409);
    expect((await join(game.inviteCode, "Ana")).status).toBe(409);
  });
});

describe("start", () => {
  it("needs the host and at least 3 seats (design §16)", async () => {
    const { who, game } = await host();
    expect((await call("POST", `/games/${game.id}/start`, who)).status).toBe(409);
    const ana = (await join(game.inviteCode, "Ana")).session;
    expect((await call("POST", `/games/${game.id}/start`, who)).status).toBe(409);
    await call("POST", `/games/${game.id}/bots`, who, {});
    expect((await call("POST", `/games/${game.id}/start`, ana)).status).toBe(403);
    expect((await call("POST", `/games/${game.id}/start`, who)).status).toBe(200);
  });

  it("makes safe player ids, a fresh seed and the config; stores the setup; never sends the config", async () => {
    const { who, game } = await host({ voteVisibility: "open", roleList: "possible" });
    await join(game.inviteCode, "__proto__"); // a nickname, never an id
    await call("POST", `/games/${game.id}/bots`, who, { personality: "cautious" });
    const started = await call("POST", `/games/${game.id}/start`, who);
    expect(started.status).toBe(200);
    expect(started.body.status).toBe("running");
    expect(started.body.seats!.map((s) => s.playerId)).toEqual(["p1", "p2", "p3"]);
    expect(started.body.seats!.every((s) => isSafePlayerId(s.playerId))).toBe(true);
    expect(JSON.stringify(started.body)).not.toMatch(/seed|config/);

    const state = (await store.load(game.id))!;
    expect(state.phase.kind).toBe("planning");
    expect(state.config.players).toEqual([
      { id: "p1", name: "Karthik", isBot: false },
      { id: "p2", name: "__proto__", isBot: false },
      { id: "p3", name: "RiyaB", isBot: true },
    ]);
    expect(state.config).toMatchObject({ job: "bank", voteVisibility: "open", roleList: "possible", eventsEnabled: true });
    expect(state.config.seed).toMatch(/^[0-9a-f]{32}$/);

    expect((await call("POST", `/games/${game.id}/start`, who)).status).toBe(409);
    expect((await call("POST", `/games/${game.id}/bots`, who, {})).status).toBe(409);
  });

  // design §14: Learn the game is a single-player game, you plus 3 bots, started at once under the Learn ruleset.
  it("Learn the game starts a game at once: you plus 3 bots, the Learn ruleset, the 15 min timings", async () => {
    const who = await guest("Karthik");
    const res = await call("POST", "/games/learn", who, { nickname: "Mara" });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe("running");
    expect(res.body.youAreHost).toBe(true);
    expect(res.body.settings).toMatchObject({ sessionLength: "15m" });
    expect(res.body.seats!.map((s) => [s.nickname, s.bot, s.playerId])).toEqual([
      ["Mara", false, "p1"],
      ["RiyaB", true, "p2"],
      ["MaxB", true, "p3"],
      ["NicoB", true, "p4"],
    ]);
    // Learn keeps its fixed bots so the scripted lessons stay predictable.
    expect((await db.query("select bot_personality from seats where game_id = $1 and is_bot", [res.body.id])).map((r) => r.bot_personality)).toEqual(["opportunist", "opportunist", "opportunist"]);
    expect(JSON.stringify(res.body)).not.toMatch(/seed|config/);
    const state = (await store.load(res.body.id!))!;
    expect(state.phase.kind).toBe("planning");
    expect(state.config).toMatchObject({ ruleset: "learn", job: "bank" });
    expect(state.playerOrder.map((p) => state.players[p]!.role).sort()).toEqual(["detective", "hacker", "locksmith", "lookout"]);
    expect(state.shop).toEqual([]);
  });

  it("Learn the game needs a session and a valid nickname", async () => {
    expect((await call("POST", "/games/learn", null, {})).status).toBe(401);
    expect((await call("POST", "/games/learn", await guest("Ana"), { nickname: "MaxB" })).status).toBe(400);
  });

  it("maps a session's user to its seat's player id (the only source of command.player)", async () => {
    const { who, game } = await host();
    const ana = (await join(game.inviteCode, "Ana")).session;
    const anaId = ((await call("GET", "/me", ana)).body.user as { id: string }).id;
    const hostId = ((await call("GET", "/me", who)).body.user as { id: string }).id;
    expect(await playerIdOf(db, game.id, anaId)).toBeNull(); // lobby: no ids yet
    await call("POST", `/games/${game.id}/bots`, who, {});
    await call("POST", `/games/${game.id}/start`, who);
    expect([await playerIdOf(db, game.id, hostId), await playerIdOf(db, game.id, anaId)]).toEqual(["p1", "p2"]);
    expect(await playerIdOf(db, game.id, ((await call("GET", "/me", await guest("X"))).body.user as { id: string }).id)).toBeNull();
    expect(await playerIdOf(db, "nope", anaId)).toBeNull();
  });

  it("seeds differ between games", async () => {
    const seeds = [];
    for (let i = 0; i < 2; i++) {
      const { who, game } = await host();
      await call("POST", `/games/${game.id}/bots`, who, {});
      await call("POST", `/games/${game.id}/bots`, who, {});
      await call("POST", `/games/${game.id}/start`, who);
      seeds.push((await store.load(game.id))!.config.seed);
    }
    expect(seeds[0]).not.toBe(seeds[1]);
  });
});

describe("the game seed", () => {
  // design §19.1 (deterministic engine): outside production an E2E spec may name its game's seed to replay one game.
  const started = async (server: FastifyInstance) => {
    const who = (await server.inject({ method: "POST", url: "/auth/guest", payload: { nickname: "Seeder" } })).cookies.find((c) => c.name === SESSION_COOKIE)!.value;
    const cookies = { [SESSION_COOKIE]: who };
    const game = (await server.inject({ method: "POST", url: "/games", payload: {}, cookies })).json() as LobbyView;
    for (let i = 0; i < 2; i++) await server.inject({ method: "POST", url: `/games/${game.id}/bots`, payload: {}, cookies });
    expect((await server.inject({ method: "POST", url: `/games/${game.id}/start`, payload: { seed: "e2e-seed" }, cookies })).statusCode).toBe(200);
    return (await store.load(game.id))!.config.seed;
  };
  it("the start request's seed is used only where the server allows it (never in production)", async () => {
    const seeded = buildServer({ db, clock, store, seedFromRequest: true });
    expect(await started(seeded)).toBe("e2e-seed");
    expect(await started(app)).not.toBe("e2e-seed");
    await seeded.close();
  });
});
