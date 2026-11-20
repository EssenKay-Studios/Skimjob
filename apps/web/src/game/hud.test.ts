// Game screen helpers, from real engine views. docs/m2-plan.md M2-6
import { BANK_JOB, TERMS } from "@skimjob/content";
import { handleCommand, viewFor, type GameConfig, type GameState, type PlayerCommand, type SystemCommand } from "@skimjob/engine";
import { createGame } from "./deal.testkit";
import { describe, expect, it } from "vitest";
import { presenceOf } from "./useGame";
import {
  barShare,
  agoText,
  alibiDue,
  bankTotal,
  formatCountdown,
  skipInfo,
  jobOf,
  justMissed,
  namesOf,
  outcomeOf,
  phaseInfo,
  pocketOf,
  presenceInfo,
  remainingMs,
  roomOptions,
  seatOf,
  seatsOf,
  timerFor,
} from "./hud";

const config = (n = 4, extra: Partial<GameConfig> = {}): GameConfig => ({
  seed: "hud-test",
  players: Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: i === 0 ? "Ana" : `${i}B`, isBot: i > 0 })),
  job: "bank",
  eventsEnabled: false,
  voteVisibility: "hiddenThenRevealed",
  ...extra,
});

function run(state: GameState, ...commands: (PlayerCommand | SystemCommand)[]): GameState {
  for (const c of commands) {
    const r = handleCommand(state, c);
    if (!r.ok) throw new Error(`${c.type}: ${r.reason}`);
    state = r.state;
  }
  return state;
}
const round = (r: number): SystemCommand => ({ type: "advance", deadline: { kind: "round", round: r } });

describe("HUD", () => {
  it("names the phase and its deadline: planning, the alibi window, then the result window (design §5, §9.3, §10)", () => {
    let s = createGame(config());
    expect(phaseInfo(viewFor(s, "p1"))).toEqual({ title: "Planning: pick a room", timerKey: "round:1", timerLabel: "locks in" });
    s = run(s, round(1));
    expect(phaseInfo(viewFor(s, "p1"))).toEqual({ title: "Alibis", timerKey: "alibi:1", timerLabel: "closes in" });
    s = run(s, { type: "advance", deadline: { kind: "alibi", round: 1 } });
    expect(phaseInfo(viewFor(s, "p1"))).toEqual({ title: "Round 1 result", timerKey: "result:1", timerLabel: "next round in" });
  });

  it("counts down from the server clock, frozen while paused", () => {
    const t = { key: "round:1", dueAt: 10_000, lengthMs: 60_000, pausedAt: null };
    expect(remainingMs(t, 4_000)).toBe(6_000);
    expect(remainingMs(t, 12_000)).toBe(0);
    expect(remainingMs({ ...t, pausedAt: 7_000 }, 99_000)).toBe(3_000);
    expect(timerFor([t], "round:1")).toBe(t);
    expect(timerFor([t], "round:2")).toBeNull();
    expect(timerFor([t], null)).toBeNull();
  });

  it.each([
    [0, "0:00"],
    [400, "0:01"],
    [42_000, "0:42"],
    [12 * 60_000 + 5_000, "12:05"],
    [4 * 3600_000 + 12 * 60_000, "4h 12m"],
    [51 * 3600_000, "2d 3h"],
  ])("formats %d ms as %s", (ms, text) => {
    expect(formatCountdown(ms)).toBe(text);
  });
});

describe("bank count", () => {
  it("is the pile per player times the crew, with any content overrides (design §6.1)", () => {
    expect(bankTotal(viewFor(createGame(config(4)), "p1"))).toBe(BANK_JOB.bank.coinsPerPlayer * 4);
    expect(bankTotal(viewFor(createGame(config(3)), "p1"))).toBe(viewFor(createGame(config(3)), "p1").bank);
    const custom = config(3, { contentOverrides: { bank: { coinsPerPlayer: 5 }, roundCap: 7 } });
    const v = viewFor(createGame(custom), "p1");
    expect(bankTotal(v)).toBe(15);
    expect(jobOf(v).roundCap).toBe(7);
  });
});

describe("the top bar's pocket (design §7, §15.6; owner, 19 Nov)", () => {
  it("is your stash above the share: the coins you skimmed and still hold, never below 0", () => {
    const v = viewFor(createGame(config(3)), "p1");
    const at = (stash: number, share: number) => pocketOf({ ...v, share, me: { ...v.me, stash } });
    expect(at(0, 0)).toBe(0);
    expect(at(9, 6)).toBe(3);
    expect(at(6, 6)).toBe(0);
    // Perks paid from the share leave the stash below it: the pocket shows 0, not a debt.
    expect(at(4, 6)).toBe(0);
  });

  it("the i icons say what each holds (owner, 19 Nov)", () => {
    expect(TERMS.pocket.text).toBe("What you stole from the crew.");
    expect(TERMS.share.text).toBe("Your equal cut of every round so far, the same for everyone.");
  });

  it("matches the coins pocketed in a real round, not share + pocket", () => {
    let s = createGame(config(3));
    for (const [player, room, duffel, pocket] of [["p1", "vault", 1, 2], ["p2", "office", 2, 0], ["p3", "lobby", 1, 0]] as const)
      s = run(s, { type: "submitMove", player, move: { room, duffel, pocket } } as PlayerCommand);
    s = run(s, round(1));
    const v = viewFor(s, "p1");
    expect(v.share).toBeGreaterThan(0);
    expect(pocketOf(v)).toBe(2);
    expect(pocketOf(viewFor(s, "p2"))).toBe(0);
  });
});

describe("seats", () => {
  it("takes each player's seat from the engine id, so a gap in the seats keeps everyone's colour", () => {
    expect(seatOf("p1")).toBe(0);
    expect(seatOf("p12")).toBe(11);
    const gap = config(0, { players: ["p1", "p3", "p4"].map((id) => ({ id, name: id, isBot: false })) });
    expect(seatsOf(viewFor(createGame(gap), "p3")).map((x) => [x.id, x.seat])).toEqual([["p1", 0], ["p3", 2], ["p4", 3]]);
  });

  it("lists everyone in seat order and marks who has locked in, for everyone (owner decision, 2 Nov; design §5.1)", () => {
    let s = createGame(config(3));
    expect(seatsOf(viewFor(s, "p2")).map((x) => [x.id, x.you, x.done])).toEqual([
      ["p1", false, null],
      ["p2", true, null],
      ["p3", false, null],
    ]);
    s = run(s, { type: "submitMove", player: "p1", move: { room: "office", duffel: 2, pocket: 0 } });
    // p1's lock-in is public; its room and split are not.
    for (const viewer of ["p1", "p2", "p3"]) expect(seatsOf(viewFor(s, viewer)).map((x) => x.done)).toEqual(["locked in", null, null]);
    expect(viewFor(s, "p2").me.move).toBeNull();
    expect(namesOf(viewFor(s, "p1"))("p2")).toBe("1B");
  });

  it("marks who has posted an alibi and who has voted, for everyone (owner, 18 Nov; design §9.5, §10.1)", () => {
    let s = run(createGame(config(3)), round(1), { type: "postAlibi", player: "p3", round: 1, room: "lobby" });
    expect(seatsOf(viewFor(s, "p1")).map((x) => x.done)).toEqual([null, null, "alibi in"]);
    s = run(s, { type: "advance", deadline: { kind: "alibi", round: 1 } }, { type: "callEmergency", player: "p1" });
    const meetingId = s.pendingEmergency!.meetingId;
    s = run(s, { type: "advance", deadline: { kind: "openMeeting", meetingId } }, { type: "castVote", player: "p2", vote: { kind: "skip" } });
    expect(seatsOf(viewFor(s, "p3")).map((x) => x.done)).toEqual([null, "voted", null]);
  });

  it("presence: online, last seen, not here yet; bots are bots, never online (owner decision, 2 Nov)", () => {
    const now = 10 * 3600_000;
    const seat = (id: string, isBot = false, you = false) => ({ id, isBot, you });
    const presence = { p1: { online: true, lastSeen: 0 }, p2: { online: false, lastSeen: now - 5 * 60_000 }, p3: { online: false, lastSeen: null } };
    expect(presenceInfo(seat("p1"), presence, now)).toEqual({ kind: "online", text: "online" });
    expect(presenceInfo(seat("p2"), presence, now)).toEqual({ kind: "seen", text: "seen 5 min ago" });
    expect(presenceInfo(seat("p3"), presence, now)).toEqual({ kind: "never", text: "not here yet" });
    expect(presenceInfo(seat("p4", true), { ...presence, p4: { online: true, lastSeen: 1 } }, now)).toEqual({ kind: "bot", text: "bot" });
    expect(presenceInfo(seat("p9"), null, now).kind).toBe("unknown");
    expect(presenceInfo(seat("p3", false, true), presence, now).kind).toBe("online");
    expect([agoText(30_000), agoText(3 * 3600_000), agoText(49 * 3600_000), agoText(24 * 3600_000)]).toEqual(["just now", "3 h ago", "2 days ago", "1 day ago"]);
  });

  it("reads a { presence } frame, dropping bad entries", () => {
    expect(presenceOf({ presence: { p1: { online: true, lastSeen: 5 }, p2: { online: "yes", lastSeen: null }, p3: { online: false, lastSeen: null } } })).toEqual({
      p1: { online: true, lastSeen: 5 },
      p3: { online: false, lastSeen: null },
    });
    expect(presenceOf({ view: {} })).toBeNull();
    expect(presenceOf({ presence: [] })).toBeNull();
  });

  it("the bar is time left over the shown timer's length, refilled by an early end, frozen when paused (design §15.6; owner, 19 Nov)", () => {
    const round = { key: "round:2", dueAt: 50_000, lengthMs: 100_000, pausedAt: null };
    const early = { key: "roundEarly:2", dueAt: 20_000, lengthMs: 10_000, pausedAt: null };
    expect(barShare([round], "round:2", 0)).toBe(0.5);
    expect(barShare([round], "round:3", 0)).toBeNull();
    expect(barShare([round, early], "round:2", 15_000)).toBe(0.5);
    expect(barShare([{ ...round, pausedAt: 25_000 }], "round:2", 99_000)).toBe(0.25);
    expect(barShare([round], "round:2", 99_000)).toBe(0);
  });

  it("a round's countdown is the earlier of its deadline and the early end once everyone has locked in (design §4.1)", () => {
    const round = { key: "round:2", dueAt: 50_000, lengthMs: 60_000, pausedAt: null };
    const early = { key: "roundEarly:2", dueAt: 20_000, lengthMs: 60_000, pausedAt: null };
    expect(timerFor([round], "round:2")).toBe(round);
    expect(timerFor([round, early], "round:2")).toBe(early);
    expect(timerFor([{ ...early, dueAt: 60_000 }, round], "round:2")).toBe(round);
    expect(timerFor([early, { key: "result:2", dueAt: 1, lengthMs: 60_000, pausedAt: null }], "result:2")?.key).toBe("result:2");
  });

  it("the alibi and vote windows show their early end too, once everyone has acted (owner, 18 Nov; design §17.3)", () => {
    const alibi = { key: "alibi:3", dueAt: 20_000, lengthMs: 20_000, pausedAt: null };
    const alibiEarly = { key: "alibiEarly:3", dueAt: 12_000, lengthMs: 10_000, pausedAt: null };
    expect(timerFor([alibi, alibiEarly], "alibi:3")).toBe(alibiEarly);
    expect(timerFor([alibi, { ...alibiEarly, key: "alibiEarly:2" }], "alibi:3")).toBe(alibi);
    const close = { key: "closeMeeting:meeting-1", dueAt: 180_000, lengthMs: 180_000, pausedAt: null };
    const closeEarly = { key: "closeMeetingEarly:meeting-1", dueAt: 40_000, lengthMs: 10_000, pausedAt: null };
    expect(timerFor([close, closeEarly], "closeMeeting:meeting-1")).toBe(closeEarly);
    // The early end refills the bar and drains it over its own 10 s (owner, 19 Nov).
    expect(barShare([close, closeEarly], "closeMeeting:meeting-1", 30_000)).toBe(1);
  });
});

describe("move panel", () => {
  it("offers the rooms in play with their coins and bells (design §3.1, §5.1)", () => {
    const opts = roomOptions(viewFor(createGame(config(5)), "p1"));
    const by = Object.fromEntries(opts.map((o) => [o.id, o]));
    expect(opts.map((o) => o.id)).toEqual(["vault", "office", "lobby", "security", "rooftop", "depositBoxes", "serverRoom"]);
    expect(by.vault).toMatchObject({ coins: 3, bell: "Bell 0 of 5", watcher: false, closed: null });
    expect(by.serverRoom).toMatchObject({ coins: 2, notes: [] });
    expect(by.rooftop).toMatchObject({ coins: 0, bell: "Bell 0 of 5" });
    expect(by.security).toMatchObject({ watcher: true, notes: ["watch one room"] });
    expect(by.depositBoxes).toMatchObject({ coins: 2, notes: [] }); // no visitor limit (design §3.2)
  });

  it("notes a Shift change surge with the right plural, and a short row of coins (design §13)", () => {
    const surge = (extraCoins: number) => {
      const v = viewFor(createGame(config(5, { contentOverrides: { events: { shiftChange: { extraCoins } } } })), "p1");
      return roomOptions({ ...v, card: { round: v.round, id: "shiftChange", room: null } }).find((o) => o.id === "vault");
    };
    expect(surge(1)).toMatchObject({ coins: 4, notes: ["+1 coin this round"] });
    expect(surge(2)).toMatchObject({ coins: 5, notes: ["+2 coins this round"] });
    expect(surge(0)).toMatchObject({ coins: 3, notes: [] });
  });

  it("shows a missed deadline's default move (design §5.1)", () => {
    let s = createGame(config(3));
    s = run(s, { type: "submitMove", player: "p2", move: { room: "office", duffel: 2, pocket: 0 } }, round(1));
    // A missed move lies low on the Rooftop (design §3.3; owner, 19 Nov).
    expect(justMissed(viewFor(s, "p1"))).toEqual({ round: 1, room: "rooftop" });
    expect(justMissed(viewFor(s, "p2"))).toBeNull();
    // design §10, §9.3: the alibi window, then the result window, close with nothing posted or called.
    s = run(s, { type: "advance", deadline: { kind: "alibi", round: 1 } }, { type: "advance", deadline: { kind: "result", round: 1 } });
    s = run(s, { type: "submitMove", player: "p1", move: { room: "office", duffel: 2, pocket: 0 } }, round(2));
    expect(justMissed(viewFor(s, "p1"))).toBeNull();
  });
});

describe("alibis", () => {
  it("are due only in the round's alibi window, until you post one (design §10)", () => {
    let s = createGame(config(3));
    expect(alibiDue(viewFor(s, "p1"))).toBeNull();
    s = run(s, round(1));
    expect(phaseInfo(viewFor(s, "p1"))).toEqual({ title: "Alibis", timerKey: "alibi:1", timerLabel: "closes in" });
    expect(alibiDue(viewFor(s, "p1"))).toBe(1);
    s = run(s, { type: "postAlibi", player: "p1", round: 1, room: "vault" });
    expect(alibiDue(viewFor(s, "p1"))).toBeNull();
    expect(alibiDue(viewFor(s, "p2"))).toBe(1);
    // The window closes, answered or not: nothing is due after it.
    s = run(s, { type: "advance", deadline: { kind: "alibi", round: 1 } });
    expect(alibiDue(viewFor(s, "p2"))).toBeNull();
    expect(handleCommand(s, { type: "postAlibi", player: "p2", round: 1, room: "vault" }).ok).toBe(false);
  });
});

describe("game over", () => {
  it("has no outcome until the game ends", () => {
    expect(outcomeOf(viewFor(createGame(config(3)), "p1"))).toBeNull();
  });
});

describe("skipInfo (design §17.3)", () => {
  const control = { pausedAt: null, standIns: [], idle: [], skip: { window: "result:1", tapped: ["p2"], of: 3 } };
  it("hidden when there is nothing to skip, and for a seat a bot is playing", () => {
    expect(skipInfo({ ...control, skip: null }, "p1")).toBeNull();
    expect(skipInfo({ ...control, standIns: ["p1"] }, "p1")).toBeNull();
  });
  it("says the count and whether you have tapped; disabled while the host has paused", () => {
    // The accessible name starts with the visible label (WCAG 2.5.3).
    expect(skipInfo(control, "p1")).toEqual({ window: "result:1", label: "Skip 1/3", name: "Skip 1/3, skip the rest of the timer: 1 of 3 tapped", mine: false, disabled: false });
    expect(skipInfo(control, "p2")).toEqual({ window: "result:1", label: "Undo skip 1/3", name: "Undo skip 1/3, skip the rest of the timer: 1 of 3 tapped, yours included", mine: true, disabled: false });
    expect(skipInfo({ ...control, pausedAt: 5 }, "p1")).toMatchObject({ disabled: true, name: "Skip 1/3, skip the rest of the timer: 1 of 3 tapped, paused" });
  });
});
