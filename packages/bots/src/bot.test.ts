// Bot decisions from a view: moves, alibis, meeting scheduling, votes, role
// powers, and determinism. design §19.3 (and §5.1, §9, §10, §11.1, §11.2, §11.3)
import { describe, expect, it } from "vitest";
import { applyEvent, jobFor, PUBLIC, ringsOf, roomDef, viewFor, jobById, type GameEvent, type GameState, type PlayerCommand } from "@skimjob/engine";
import { PERSONALITIES, type Personality } from "./personalities";
import { botRandom, chooseAlibi, chooseMove, chooseVote, createBot, crewHunch, decide, misjudged, type Random } from "./bot";
import { runBotGame } from "./run";
import { suspicion } from "./suspicion";
import { alibiWindow, closeAlibi, closeResult, config, emergencyMeeting, game, round, run } from "./testkit";

/** A personality with no noise or misreading at votes, so a test can pin its behaviour. */
const exact = (base: Personality, change: Partial<Personality> = {}): Personality => ({ ...base, noise: 0, misread: 0, hunch: 0, ...change });
/** Random numbers from a list (then 0.5 forever). */
const rolls = (...values: number[]): Random => () => values.shift() ?? 0.5;
const seeded = botRandom;

const bank = jobById("bank");

describe("Agent — design §19.3", () => {
  it("same seed and same view give the same commands, every time", () => {
    const s = game(5);
    for (const personality of Object.values(PERSONALITIES)) {
      const a = createBot({ player: "ana", personality, seed: "x", crewSeed: "test-crew" });
      const b = createBot({ player: "ana", personality, seed: "x", crewSeed: "test-crew" });
      for (let i = 0; i < 5; i++) expect(a.act(viewFor(s, "ana"))).toEqual(b.act(viewFor(s, "ana")));
    }
  });

  it("refuses another player's view", () => {
    const bot = createBot({ player: "ana", personality: PERSONALITIES.honest, seed: "x", crewSeed: "test-crew" });
    expect(() => bot.act(viewFor(game(3), "ben"))).toThrow();
  });

  it("in round 1 planning: submits a valid move and leaves the meeting time to people; no alibi yet — design §5.1, §11.1", () => {
    const s = game(4);
    const cmds = decide(viewFor(s, "ana"), PERSONALITIES.honest, seeded("a"), "test-crew");
    expect(cmds.map((c) => c.type)).toEqual(["submitMove"]);
    expect(run(s, ...cmds).moves.ana).toBeDefined();
  });

  it("never proposes a meeting slot, round after round; only backs existing ones (STATUS bot scheduling, #35 review) — design §9.4", () => {
    const lobby = { room: "lobby" };
    const all = (s: GameState) => Object.fromEntries(s.playerOrder.map((id) => [id, lobby]));
    let s = game(4);
    const proposes = (st: GameState) => decide(viewFor(st, "ana"), exact(PERSONALITIES.honest), seeded("a"), "test-crew").some((c) => c.type === "proposeMeeting");
    expect(proposes(s)).toBe(false);
    s = closeResult(round(s, all(s)));
    expect(proposes(s)).toBe(false);
    s = closeResult(round(s, all(s))); // round 3
    expect(proposes(s)).toBe(false);
  });

  it("backs a person's proposal before a bot's — design §11.1", () => {
    const people = (st: GameState): GameState => ({ ...st, config: { ...st.config, players: st.config.players.map((x) => (x.id === "dee" || x.id === "carl" ? { ...x, isBot: false } : x)) } });
    let s = run(people(game(5)), { type: "proposeMeeting", player: "ben", slot: "tue-19:00" }, { type: "proposeMeeting", player: "dee", slot: "2026-11-02T19:00Z" });
    const view = viewFor(s, "ana");
    (view.players as unknown as { id: string; isBot: boolean }[]).forEach((o) => (o.isBot = o.id !== "dee"));
    expect(decide(view, PERSONALITIES.honest, seeded("a"), "test-crew")[0]).toEqual({ type: "acceptMeeting", player: "ana", proposalId: "proposal-2" });
    s = run(s, { type: "acceptMeeting", player: "ana", proposalId: "proposal-2" });
    expect(s.proposals.find((p) => p.id === "proposal-2")?.acceptedBy).toEqual(["dee", "ana"]);
  });

  it("accepts an open proposal instead of proposing another, and does nothing once the slot is locked — design §11.1", () => {
    let s = run(game(4), { type: "proposeMeeting", player: "ben", slot: "tue-19:00" });
    expect(decide(viewFor(s, "ana"), PERSONALITIES.honest, seeded("a"), "test-crew")[0]).toEqual({ type: "acceptMeeting", player: "ana", proposalId: "proposal-1" });
    s = run(s, { type: "acceptMeeting", player: "carl", proposalId: "proposal-1" }, { type: "acceptMeeting", player: "dee", proposalId: "proposal-1" });
    expect(decide(viewFor(s, "ana"), PERSONALITIES.honest, seeded("a"), "test-crew").map((c) => c.type)).toEqual(["submitMove"]);
  });

  it("does nothing more once its move is in and the meeting proposed", () => {
    const s = run(game(3), { type: "submitMove", player: "ana", move: { room: "lobby", duffel: 1, pocket: 0 } }, { type: "proposeMeeting", player: "ana", slot: "s" });
    expect(decide(viewFor(s, "ana"), PERSONALITIES.greedy, seeded("a"), "test-crew")).toEqual([]);
  });
});

describe("moves — design §5.1, §6, §7, §8", () => {
  it("every personality's moves are accepted by the engine, at every crew size", () => {
    for (const n of [3, 5, 9, 12]) {
      const s = game(n);
      for (const personality of Object.values(PERSONALITIES)) {
        for (const id of s.playerOrder) {
          const random = seeded(`${n}-${personality.name}-${id}`);
          for (let i = 0; i < 10; i++) run(s, { type: "submitMove", player: id, move: chooseMove(viewFor(s, id), personality, random) });
        }
      }
    }
  });

  it("Security always names a room to watch — design §3.1", () => {
    const s = game(4);
    const move = chooseMove(viewFor(s, "ana"), exact(PERSONALITIES.cautious, { watch: 1 }), seeded("w"));
    expect(move.room).toBe("security");
    expect(move.watch && roomDef(bank, move.watch).coins).toBeGreaterThan(0);
  });

  it("one raid short of a bust, the cautious lie low on the Rooftop, the only escape — design §5.5", () => {
    const s = { ...game(4), wanted: 2 } satisfies GameState;
    const rooms = (st: GameState) => Array.from({ length: 20 }, (_, i) => chooseMove(viewFor(st, "ana"), exact(PERSONALITIES.cautious), seeded(`h${i}`)).room);
    expect(rooms(s).filter((r) => r === "rooftop").length).toBeGreaterThan(10);
    expect(rooms(game(4)).filter((r) => r === "rooftop")).toEqual([]);
  });

  it("never picks a taped-off room, and keeps clear of a bell close to a raid — design §5.3", () => {
    const g = game(4);
    const { vault: _v, ...bells } = g.bells;
    const taped = { ...g, bells, taped: { vault: 3 } } satisfies GameState;
    for (let i = 0; i < 20; i++) expect(chooseMove(viewFor(taped, "ana"), PERSONALITIES.random, seeded(`t${i}`)).room).not.toBe("vault");
    const loud = { ...g, bells: { ...g.bells, vault: 999 } } satisfies GameState; // R6 pins: 1000 bulbs
    const inVault = (p: typeof PERSONALITIES.honest) => Array.from({ length: 40 }, (_, i) => chooseMove(viewFor(loud, "ana"), exact({ ...p, watch: 0 }), seeded(`v${i}`)).room).filter((r) => r === "vault").length;
    expect(inVault(PERSONALITIES.cautious)).toBeLessThan(inVault(PERSONALITIES.greedy));
  });

  it("a cautious grab stops short of the last bulb — design §5.2, §5.3", () => {
    const g = game(4);
    const loud = { ...g, bells: { ...g.bells, office: 999 } } satisfies GameState; // R6 pins: 1000 bulbs, so the Office's 2nd ring would raid
    const office = { ...exact(PERSONALITIES.cautious), caution: 1, watch: 0, pocketChance: 0 };
    const moves = Array.from({ length: 10 }, (_, i) => chooseMove(viewFor(loud, "ana"), office, seeded(`o${i}`))).filter((m) => m.room === "office");
    for (const m of moves) expect(m.duffel + m.pocket).toBe(1);
  });

  // The testkit's bells have 1000 bulbs: a bell at 998 takes 2 more rings, one at 1000 none.
  const withBells = (s: GameState, bells: Record<string, number>): GameState => ({ ...s, bells: { ...s.bells, ...bells } });
  const grabs = (s: GameState, p: Personality, n = 40) => Array.from({ length: n }, (_, i) => chooseMove(viewFor(s, "ana"), p, seeded(`g${i}`)));

  it("no personality grabs past the last bulb on its own when a smaller grab avoids the raid — design §5.2, §5.3", () => {
    const s = withBells(game(4), { vault: 998, office: 999 });
    for (const p of Object.values(PERSONALITIES)) {
      const inVault = grabs(s, p).filter((m) => m.room === "vault");
      for (const m of inVault) expect(m.duffel + m.pocket, p.name).toBe(2);
      for (const m of grabs(s, p).filter((m) => m.room === "office")) expect(m.duffel + m.pocket, p.name).toBe(1);
    }
    expect(grabs(s, exact(PERSONALITIES.greedy, { watch: 0 })).some((m) => m.room === "vault")).toBe(true);
  });

  it("never picks a room its own first coin would raid; with every coin room that loud it takes no coins — design §5.3", () => {
    const full = withBells(game(4), { vault: 1000 });
    const all = withBells(game(4), { vault: 1000, office: 1000, lobby: 1000 });
    for (const base of [PERSONALITIES.honest, PERSONALITIES.opportunist, PERSONALITIES.greedy, PERSONALITIES.cautious]) {
      expect(grabs(full, exact(base)).filter((m) => m.room === "vault"), base.name).toEqual([]);
      for (const m of grabs(all, exact(base))) expect(roomDef(bank, m.room).coins, base.name).toBe(0);
    }
  });

  it("counts its own rings as the engine does: the Locksmith's one fewer and none in Soft shoes — design §5.2, §12", () => {
    const greedy = exact(PERSONALITIES.greedy, { watch: 0 });
    const vaultGrabs = (s: GameState) => grabs(s, greedy).filter((m) => m.room === "vault").map((m) => m.duffel + m.pocket);
    const loud = withBells(game(4), { vault: 999 });
    expect(new Set(vaultGrabs(loud))).toEqual(new Set([1]));
    expect(new Set(vaultGrabs(withBells(game(4, { ana: "locksmith" }), { vault: 999 })))).toEqual(new Set([2]));
    // Soft shoes bought in round 1 are worn in round 2: nothing rings, so even a full bell takes the whole grab.
    const lobby = { room: "lobby" };
    const round2 = closeResult(round(game(4), { ana: lobby, ben: lobby, carl: lobby, dee: lobby }));
    const shod = applyEvent(round2, { type: "perkBought", visibility: { kind: "private", player: "ana" }, player: "ana", round: 1, perk: { kind: "softShoes" }, cost: 0 });
    expect(vaultGrabs(withBells(round2, { vault: 1000 }))).toEqual([]);
    expect(new Set(vaultGrabs(withBells(shod, { vault: 1000 })))).toEqual(new Set([6]));
  });

  it("a Mole or Fixer leaning toward theft takes the room it can grab most from, never one its own rings raid — design §5.3, §19.3", () => {
    const s = withBells(game(4, { ana: "mole" }), { vault: 1000, office: 997 });
    const base = viewFor(s, "ana");
    const leaning = { ...base, honesty: { reached: 0, taken: 20 }, me: { ...base.me, stash: 10 } };
    const skimmer = exact(PERSONALITIES.greedy, { watch: 0, caution: 0 });
    // The Office (4 coins) takes 3 more rings; the Lobby gives 2.
    for (let i = 0; i < 20; i++) {
      const m = chooseMove(leaning, skimmer, seeded(`m${i}`));
      expect([m.room, m.duffel + m.pocket]).toEqual(["office", 3]);
    }
  });

  it("a Mole or Fixer leaning toward theft pockets its whole grab, whatever its pocket chance — design §8.4, §19.3", () => {
    const base = viewFor(game(4, { ana: "fixer" }), "ana");
    const leaning = { ...base, honesty: { reached: 0, taken: 20 }, me: { ...base.me, stash: 10 } };
    const rarely = exact(PERSONALITIES.honest, { pocketChance: 0, watch: 0, caution: 0 });
    for (let i = 0; i < 20; i++) {
      const m = chooseMove(leaning, rarely, seeded(`k${i}`));
      expect([m.duffel, m.pocket]).toEqual([0, roomDef(jobFor(config(4, "x")), m.room).coins]);
    }
    expect(chooseMove(base, rarely, seeded("k")).pocket).toBe(0);
  });

  it("when the bank is short it plans no more than the bank holds — design §3.2", () => {
    const s = { ...game(4), bank: 2 } satisfies GameState;
    for (const m of grabs(s, exact(PERSONALITIES.greedy))) expect(m.duffel + m.pocket).toBeLessThanOrEqual(2);
  });

  it("keeps honesty above the line when it's close, and pockets when there is room — design §7.5, §8.1", () => {
    // Round 3 after everyone pocketed 1 of the Lobby's 2 twice: honesty ½, below the ⅔ line, so nothing is pocketed.
    let s = game(4);
    const half = { room: "lobby", pocket: 1 };
    for (let r = 1; r <= 2; r++) s = round(s, { ana: half, ben: half, carl: half, dee: half });
    s = closeResult(s); // round 3 is being planned
    const greedyCrewMinded = exact(PERSONALITIES.greedy, { pocketChance: 1, teamSpirit: 1, watch: 0, caution: 0 });
    for (let i = 0; i < 20; i++) expect(chooseMove(viewFor(s, "ana"), greedyCrewMinded, seeded(`p${i}`)).pocket).toBe(0);
    // One coin missing of 16: there is room for a pocketed coin.
    let roomy = game(4);
    const all = { room: "lobby" };
    roomy = round(roomy, { ana: all, ben: { room: "lobby", pocket: 1 }, carl: all, dee: all });
    roomy = closeResult(round(roomy, { ana: all, ben: all, carl: all, dee: all }));
    const pockets = Array.from({ length: 20 }, (_, i) => chooseMove(viewFor(roomy, "ana"), greedyCrewMinded, seeded(`p${i}`)).pocket);
    expect(pockets.some((p) => p > 0)).toBe(true);
  });

  it("while nothing is missing the whole crew is on course to win together, and the team-minded don't break it — design §8.2", () => {
    let s = game(4);
    const all = { room: "lobby" };
    for (let r = 1; r <= 2; r++) s = round(s, { ana: all, ben: all, carl: all, dee: all });
    s = closeResult(s);
    const keen = { pocketChance: 1, watch: 0, caution: 0 };
    for (const m of grabs(s, exact(PERSONALITIES.greedy, { ...keen, teamSpirit: 1 }))) expect(m.pocket).toBe(0);
    expect(grabs(s, exact(PERSONALITIES.greedy, { ...keen, teamSpirit: 0 })).every((m) => m.pocket > 0)).toBe(true);
    // Once it holds more than the share itself, the joint win is gone and it plays its own game.
    const view = viewFor(s, "ana");
    const ahead = { ...view, me: { ...view.me, stash: view.share + 1 } };
    expect(Array.from({ length: 20 }, (_, i) => chooseMove(ahead, exact(PERSONALITIES.greedy, { ...keen, teamSpirit: 1 }), seeded(`a${i}`))).some((m) => m.pocket > 0)).toBe(true);
  });

  it("in the last round no meeting follows, so the greedy skim more; the team-minded still keep the two-thirds line — design §6.2, §7.5, §8.1", () => {
    let s = game(4);
    const half = { room: "lobby", pocket: 1 };
    for (let r = 1; r <= 2; r++) s = round(s, { ana: half, ben: half, carl: half, dee: half });
    const view = viewFor(closeResult(s), "ana");
    const cap = jobFor(s.config).roundCap;
    // The round cap, or a bank no bigger than what left it last round.
    const lasts = [{ ...view, round: cap }, { ...view, bank: 8 }];
    const shy = exact(PERSONALITIES.greedy, { pocketChance: 0, greed: 1, teamSpirit: 0, watch: 0, caution: 0 });
    const pockets = (v: typeof view, p: Personality) => Array.from({ length: 20 }, (_, i) => chooseMove(v, p, seeded(`l${i}`)).pocket);
    expect(pockets(view, shy).every((n) => n === 0)).toBe(true);
    for (const last of lasts) expect(pockets(last, shy).every((n) => n > 0)).toBe(true);
    // A bot with no greed skims no more than before.
    for (const last of lasts) expect(pockets(last, { ...shy, greed: 0 }).every((n) => n === 0)).toBe(true);
    // Honesty is ½, under the line: a heist sunk by theft is won by nobody, so the team-minded pocket nothing even now.
    for (const last of lasts) expect(pockets(last, { ...shy, teamSpirit: 1 }).every((n) => n === 0)).toBe(true);
  });

  it("one raid from a bust, a bot that rates itself ahead lies low on the Rooftop more readily — design §5.5, §8.3", () => {
    const view = viewFor({ ...game(4), wanted: 2 } satisfies GameState, "ana");
    const bold = exact(PERSONALITIES.greedy, { watch: 0 });
    const onRoof = (v: typeof view) => Array.from({ length: 200 }, (_, i) => chooseMove(v, bold, seeded(`u${i}`)).room).filter((r) => r === "rooftop").length;
    // A stash above the share with nothing missing elsewhere: nobody can hold more.
    const ahead = onRoof({ ...view, me: { ...view.me, stash: view.share + 5 } });
    expect(ahead).toBeGreaterThan(onRoof(view));
    // Further from the bust line, being ahead changes nothing.
    expect(onRoof({ ...view, wanted: 1, me: { ...view.me, stash: view.share + 5 } })).toBe(onRoof({ ...view, wanted: 1 }));
  });
});

describe("alibis — design §11.3", () => {
  // Ana pockets 4 of the Vault's 6, handing in 2; whether anyone saw her decides the cover-up.
  const pocketed = (withWitness: boolean): GameState =>
    alibiWindow(game(3), {
      ana: { room: "vault", pocket: 4, alibi: null },
      ben: { room: withWitness ? "vault" : "office" },
      carl: { room: "lobby" },
    });

  it("Honest always tells the truth", () => {
    expect(chooseAlibi(viewFor(pocketed(false), "ana"), PERSONALITIES.honest, rolls(0))).toBe("vault");
  });

  it("covers a skim with the richest room it really handed in (Lobby for 2), when it lies — design §5.3", () => {
    expect(chooseAlibi(viewFor(pocketed(false), "ana"), exact(PERSONALITIES.opportunist, { lie: 1 }), rolls(0))).toBe("lobby");
  });

  it("a lie claims only a room the round's bells back: one that rang, or one with no coins; never one closed that round — design §3.2, §5.1, §15.4", () => {
    const liar = exact(PERSONALITIES.opportunist, { lie: 1 });
    // Nobody was in the Lobby, so its bell stayed dark: a Lobby claim would show as "too quiet" to everyone. Security never rings.
    const quiet = alibiWindow(game(3), { ana: { room: "vault", pocket: 4, alibi: null }, ben: { room: "office" }, carl: { room: "office" } });
    expect(chooseAlibi(viewFor(quiet, "ana"), liar, rolls(0))).toBe("security");
    // Security was locked down that round: nobody could be there.
    const locked = applyEvent(quiet, { type: "eventFlipped", visibility: PUBLIC, round: 1, card: "lockdown", room: "security" });
    expect(chooseAlibi(viewFor(locked, "ana"), liar, rolls(0))).toBe("rooftop");
    // Carl's coins rang the Lobby, so the Lobby (2 coins, what she handed in) backs her story.
    expect(chooseAlibi(viewFor(pocketed(false), "ana"), liar, rolls(0))).toBe("lobby");
  });

  it("the Opportunist lies only when nobody saw it; the Greedy bot lies anyway", () => {
    const opportunist = exact(PERSONALITIES.opportunist, { lie: 1 });
    const greedy = exact(PERSONALITIES.greedy, { lie: 1 });
    expect(chooseAlibi(viewFor(pocketed(true), "ana"), opportunist, rolls(0))).toBe("vault");
    expect(chooseAlibi(viewFor(pocketed(true), "ana"), greedy, rolls(0))).toBe("lobby");
  });

  it("tells the truth when it handed everything in, and posts only once per round", () => {
    const s = alibiWindow(game(3), { ana: { room: "vault", alibi: null }, ben: { room: "office" }, carl: { room: "lobby" } });
    expect(chooseAlibi(viewFor(s, "ana"), exact(PERSONALITIES.greedy, { lie: 1 }), rolls(0))).toBe("vault");
    expect(chooseAlibi(viewFor(s, "ben"), PERSONALITIES.honest, rolls(0))).toBeNull(); // the script posted it
  });

  // design §10, §19.3
  it("posts its alibi in the alibi window from its own view: for the window's round, once; none in planning or after the window", () => {
    const alibis = (st: GameState) => decide(viewFor(st, "ana"), exact(PERSONALITIES.honest), seeded("a"), "test-crew").filter((c) => c.type === "postAlibi");
    const s0 = game(3);
    expect(alibis(s0)).toEqual([]); // planning round 1: nothing resolved yet
    const s = alibiWindow(s0, { ana: { room: "vault", alibi: null }, ben: { room: "office" }, carl: { room: "lobby" } });
    expect(s.phase).toEqual({ kind: "alibi", round: 1 });
    const posted = alibis(s);
    expect(posted).toEqual([{ type: "postAlibi", player: "ana", round: 1, room: "vault" }]);
    const after = run(s, ...posted);
    expect(alibis(after)).toEqual([]); // never a second one
    const result = closeAlibi(after);
    expect(result.phase.kind).toBe("result");
    expect(alibis(result)).toEqual([]);
    const planning = closeResult(result);
    expect(planning.phase).toEqual({ kind: "planning", round: 2 });
    expect(alibis(planning)).toEqual([]);
  });

  it("never sends markAlibi (trust marks are for people) — design §10, §19.3", () => {
    for (const personality of Object.values(PERSONALITIES)) {
      const c = config(5, `marks-${personality.name}`);
      const sent: PlayerCommand[] = [];
      const agents = c.players.map((p) => {
        const bot = createBot({ player: p.id, personality, seed: p.id, crewSeed: "crew" });
        return { ...bot, act: (...args: Parameters<typeof bot.act>) => { const out = bot.act(...args); sent.push(...out); return out; } };
      });
      const { state } = runBotGame(c, agents);
      expect(sent.some((x) => x.type === "postAlibi")).toBe(true);
      expect(sent.filter((x) => x.type === "markAlibi")).toEqual([]);
      expect(state.log.some((e) => e.type === "alibiMarked")).toBe(false);
    }
  });
});

describe("votes — design §9.5, §19.3", () => {
  // Ben pockets in the Vault in front of Ana and claims the Rooftop, twice: two caught lies. (A Lobby claim
  // would now be caught by everyone: the Lobby rings, and its bell stayed dark.)
  function liar(): GameState {
    let s = game(3);
    for (let r = 1; r <= 2; r++) s = round(s, { ana: { room: "vault" }, ben: { room: "vault", pocket: 3, alibi: "rooftop" }, carl: { room: "office" } });
    return s;
  }

  it("shakes down the most suspicious player once their score passes the bot's threshold", () => {
    expect(chooseVote(viewFor(liar(), "ana"), exact(PERSONALITIES.honest), rolls(0.5), "test-crew")).toEqual({ kind: "shakedown", target: "ben" });
  });

  it("skips below the threshold (the Greedy bot is slow to suspect; Carl saw nothing)", () => {
    expect(chooseVote(viewFor(liar(), "ana"), exact(PERSONALITIES.greedy, { voteAt: 100 }), rolls(0.5), "test-crew")).toEqual({ kind: "skip" });
    expect(chooseVote(viewFor(liar(), "carl"), exact(PERSONALITIES.honest), rolls(0.5), "test-crew")).toEqual({ kind: "skip" });
  });

  it("votes in an open meeting, once", () => {
    let s = emergencyMeeting(liar(), "carl");
    const cmds = decide(viewFor(s, "ana"), exact(PERSONALITIES.honest), rolls(0.5), "test-crew");
    expect(cmds[0]).toEqual({ type: "castVote", player: "ana", vote: { kind: "shakedown", target: "ben" } });
    s = run(s, ...cmds);
    expect(decide(viewFor(s, "ana"), exact(PERSONALITIES.honest), rolls(0.5), "test-crew").filter((c) => c.type === "castVote")).toEqual([]);
  });

  it("misjudges at votes: a crew-wide hunch (the same for every bot at a meeting) plus its own misreading — design §19.3", () => {
    const s = emergencyMeeting(liar(), "carl");
    const [a, c] = [viewFor(s, "ana"), viewFor(s, "carl")];
    expect(crewHunch(a, "ben", "test-crew")).toBe(crewHunch(c, "ben", "test-crew"));
    expect(Math.abs(crewHunch(a, "ben", "test-crew"))).toBeLessThanOrEqual(1);
    // Another meeting, another hunch.
    expect(crewHunch({ ...a, phase: { kind: "meeting", meetingId: "meeting-1" } }, "ben", "test-crew")).not.toBe(crewHunch(a, "ben", "test-crew"));
    const evidence = suspicion(a);
    const p = exact(PERSONALITIES.honest, { hunch: 7, misread: 1 });
    const read = misjudged(a, evidence, p, rolls(0.5), "test-crew"); // own misreading 0 at a roll of 0.5
    for (const [id, score] of evidence) expect(read.get(id)).toBeCloseTo(score + 7 * crewHunch(a, id, "test-crew"));
    // With no hunch or misreading, a bot reads the evidence as it is.
    expect(misjudged(a, evidence, exact(PERSONALITIES.honest), rolls(0.9), "test-crew")).toEqual(evidence);
  });

  it("with no evidence nobody is shaken down: hunch and misreading together stay under every bot's threshold — design §9.5, §15.4, §19.3", () => {
    const lobby = { room: "lobby" };
    const quiet = emergencyMeeting(round(game(4), { ana: lobby, ben: lobby, carl: lobby, dee: lobby }), "carl");
    for (const base of [PERSONALITIES.honest, PERSONALITIES.opportunist, PERSONALITIES.greedy, PERSONALITIES.cautious]) {
      expect(base.hunch + base.misread, base.name).toBeLessThan(base.voteAt);
      const p = { ...base, noise: 0 };
      for (let i = 0; i < 30; i++) expect(chooseVote(viewFor(quiet, "ana"), p, seeded(`q${i}`), `crew-${i}`), base.name).toEqual({ kind: "skip" });
    }
  });

  it("the evidence decides the target: the shared hunch never outweighs a ⚠ — design §15.4, §19.3", () => {
    const s = emergencyMeeting(liar(), "carl");
    const honest = { ...PERSONALITIES.honest, noise: 0 };
    expect(honest.hunch).toBeLessThanOrEqual(0.25);
    for (let i = 0; i < 30; i++) expect(chooseVote(viewFor(s, "ana"), honest, seeded(`e${i}`), `crew-${i}`)).toEqual({ kind: "shakedown", target: "ben" });
  });

  it("spends the crew's emergency in the result window when suspicion is high enough, never while planning — design §9.3", () => {
    const cautious = exact(PERSONALITIES.cautious, { emergencyAt: 1 });
    const cmds = decide(viewFor(liar(), "ana"), cautious, rolls(0.5), "test-crew");
    expect(cmds.map((c) => c.type)).toContain("callEmergency");
    run(liar(), ...cmds);
    expect(decide(viewFor(closeResult(liar()), "ana"), cautious, rolls(0.5), "test-crew").map((c) => c.type)).not.toContain("callEmergency");
  });
});

// ---------------------------------------------------------------- role habits

describe("role habits — design §11.1, §19.3", () => {
  /** `player` holds `role` (swapped in by hand), with these role-state uses. */
  const withRole = (s: GameState, player: string, role: string, roleState: Partial<GameState["players"][string]["roleState"]> = {}): GameState => {
    const me = s.players[player] as GameState["players"][string];
    return { ...s, players: { ...s.players, [player]: { ...me, role, roleState: { ...me.roleState, ...roleState } } } };
  };
  const lobby = { room: "lobby" };
  // Round 1: ben pockets 4 in the Vault and claims the Office: the top suspect.
  const suspectBen = () => closeResult(round(game(5), { ana: lobby, ben: { room: "vault", pocket: 4, alibi: "office" }, carl: lobby, dee: lobby, eve: lobby }));
  const uses = (st: GameState, role: string, used = 0) =>
    decide(viewFor(withRole(st, "ana", role, { usedThisStretch: used }), "ana"), exact(PERSONALITIES.honest), seeded("c"), "test-crew").filter((c) => c.type === "useAbility");
  const skimmer = exact(PERSONALITIES.greedy, { pocketChance: 1, teamSpirit: 0, watch: 0, caution: 0 });
  const moves = (st: GameState, p: Personality = skimmer) => Array.from({ length: 30 }, (_, i) => chooseMove(viewFor(st, "ana"), p, seeded(`m${i}`)));

  it("the Auditor audits the room its top suspect claimed, once between meetings", () => {
    const s = suspectBen();
    expect(uses(s, "auditor")).toEqual([{ type: "useAbility", player: "ana", ability: { kind: "audit", room: "office" } }]);
    expect(uses(s, "auditor", 1)).toEqual([]);
  });

  it("the Detective looks into its top suspect's grab, once per resolved round (every round)", () => {
    const s = withRole(suspectBen(), "ana", "detective");
    const detect = { type: "useAbility", player: "ana", ability: { kind: "detect", target: "ben" } };
    expect(uses(s, "detective")).toEqual([detect]);
    expect(uses(run(s, detect), "detective")).toEqual([]);
  });

  it("the Detective is never idle: with no suspect it looks at whoever said the poorest room — design §11.1", () => {
    // Nobody is suspected; Dee said the Rooftop, the story any grab at all contradicts.
    const s = closeResult(round(game(5, { ana: "detective" }), { ana: lobby, ben: { room: "vault" }, carl: { room: "office" }, dee: { room: "rooftop" }, eve: lobby }));
    expect([...suspicion(viewFor(s, "ana")).values()].every((n) => n === 0)).toBe(true);
    expect(uses(s, "detective")).toEqual([{ type: "useAbility", player: "ana", ability: { kind: "detect", target: "dee" } }]);
  });

  it("the Priest with no suspect absolves someone once coins have gone missing, and nobody while none have — design §7.4, §11.1", () => {
    // Ben pockets in the Vault and tells the truth: coins are missing, but nothing points at anyone.
    const missing = withRole(closeResult(round(game(5), { ana: lobby, ben: { room: "vault", pocket: 4 }, carl: lobby, dee: lobby, eve: lobby })), "ana", "priest");
    expect([...suspicion(viewFor(missing, "ana")).values()].every((n) => n === 0)).toBe(true);
    const targets = new Set(moves(missing, exact(PERSONALITIES.honest)).map((m) => (m.ability?.kind === "absolve" ? m.ability.target : null)));
    expect(targets.has(null)).toBe(false);
    expect(targets.size).toBeGreaterThan(1);
    const clean = withRole(closeResult(round(game(5), { ana: lobby, ben: { room: "vault" }, carl: lobby, dee: lobby, eve: lobby })), "ana", "priest");
    expect(moves(clean, exact(PERSONALITIES.honest)).every((m) => m.ability === undefined)).toBe(true);
  });

  it("the Hacker hides its own room's bell when it skims there and its coins ring", () => {
    const s = game(4, { ana: "hacker" });
    for (const m of moves(s)) {
      const rings = m.pocket > 0 && ringsOf(roomDef(jobFor(s.config), m.room), m.duffel + m.pocket) > 0;
      expect(m.ability, JSON.stringify(m)).toEqual(rings ? { kind: "hide", room: m.room } : undefined);
    }
    expect(moves(game(4, { ana: "hacker" })).some((m) => m.ability)).toBe(true);
    const spent = withRole(s, "ana", "hacker", { usedThisStretch: 1 });
    expect(moves(spent).every((m) => m.ability === undefined)).toBe(true);
  });

  it("the Electrician cuts the power in the richest open room next round when it skims, never a taped-off one — design §5.3, §11.1", () => {
    const s = game(4, { ana: "electrician" });
    expect(moves(s).some((m) => m.pocket > 0)).toBe(true);
    for (const m of moves(s)) expect(m.ability).toEqual(m.pocket > 0 ? { kind: "blackout", room: "vault" } : undefined);
    const honest = exact(PERSONALITIES.honest, { pocketChance: 0 });
    expect(moves(s, honest).every((m) => m.ability === undefined)).toBe(true);
    const { vault: _v, ...bells } = s.bells;
    for (const m of moves({ ...s, bells, taped: { vault: 3 } })) expect(m.ability).toEqual(m.pocket > 0 ? { kind: "blackout", room: "office" } : undefined);
  });

  it("after its own power cut (the Electrician's, or a Blackout perk) it skims in the darkened room next round — design §11.1, §12", () => {
    const cut = { room: "lobby", duffel: 2, pocket: 0, ability: { kind: "blackout", room: "office" } };
    const electrician = closeResult(round(run(game(4, { ana: "electrician" }), { type: "submitMove", player: "ana", move: cut }), { ben: lobby, carl: lobby, dee: lobby }));
    const stocked = { ...game(4), shop: ["tail", "blackout", "bail"] } satisfies GameState;
    const rich = { ...stocked, players: { ...stocked.players, ana: { ...stocked.players.ana!, stash: 5 } } } satisfies GameState;
    const perk = closeResult(round(run(rich, { type: "buyPerk", player: "ana", perk: { kind: "blackout", room: "office" } }), { ana: lobby, ben: lobby, carl: lobby, dee: lobby }));
    for (const s of [electrician, perk]) {
      expect(s.dark).toEqual(["office"]);
      for (const m of moves(s)) {
        expect(m.room).toBe("office");
        expect(m.pocket).toBeGreaterThan(0);
      }
      // Someone else's power cut draws nobody.
      expect(moves(s).map((m) => m.room)).not.toEqual(Array.from({ length: 30 }, (_, i) => chooseMove(viewFor(s, "ben"), skimmer, seeded(`m${i}`)).room));
    }
  });

  it("Security never watches a room whose cameras are off or that nobody can be in: dark, taped off or locked down — design §3.2, §3.4", () => {
    const g = game(5);
    const { vault: _v, ...bells } = g.bells;
    const s = { ...g, bells, taped: { vault: 3 }, dark: ["office"], card: { round: 1, id: "lockdown", room: "depositBoxes" } } satisfies GameState;
    const watcher = exact(PERSONALITIES.cautious, { watch: 1 });
    const watched = new Set(Array.from({ length: 40 }, (_, i) => chooseMove(viewFor(s, "ana"), watcher, seeded(`w${i}`)).watch));
    expect(watched).toEqual(new Set(["lobby", "serverRoom"]));
    // A blacked-out Security shows its watcher nothing (§11.1), so it doesn't go.
    for (let i = 0; i < 20; i++) expect(chooseMove(viewFor({ ...g, dark: ["security"] }, "ana"), watcher, seeded(`w${i}`)).room).not.toBe("security");
  });

  it("the Priest absolves its top suspect, never the same player twice in a row", () => {
    const s = withRole(suspectBen(), "ana", "priest");
    const first = chooseMove(viewFor(s, "ana"), exact(PERSONALITIES.honest), seeded("p"));
    expect(first.ability).toEqual({ kind: "absolve", target: "ben" });
    // The absolve resolves; ben stays the top suspect, but the Priest turns elsewhere (or nowhere).
    const after = closeResult(round(run(s, { type: "submitMove", player: "ana", move: first }), { ben: lobby, carl: lobby, dee: lobby, eve: lobby }));
    const next = chooseMove(viewFor(after, "ana"), exact(PERSONALITIES.honest), seeded("p"));
    expect(next.ability === undefined || (next.ability.kind === "absolve" && next.ability.target !== "ben")).toBe(true);
  });

  it("the Mole rings the loudest other bell only while it leans toward theft, and not one raid from a bust", () => {
    const s = game(4, { ana: "mole" });
    const base = viewFor({ ...s, bells: { ...s.bells, office: 3 } }, "ana");
    // Leaning toward theft: honesty far below the line, and a stash above the share.
    const leaning = { ...base, honesty: { reached: 0, taken: 20 }, me: { ...base.me, stash: 10 } };
    const rang = (v: typeof base) => Array.from({ length: 20 }, (_, i) => chooseMove(v, skimmer, seeded(`r${i}`))).filter((m) => m.room !== "office" && !roomDef(bank, m.room).lieLow);
    expect(rang(leaning).length).toBeGreaterThan(0);
    for (const m of rang(leaning)) expect(m.ability).toEqual({ kind: "ring", room: "office" });
    expect(rang(base).every((m) => m.ability === undefined)).toBe(true);
    expect(rang({ ...leaning, wanted: 2 }).every((m) => m.ability === undefined)).toBe(true);
  });

  it("the Fixer reopens the richest taped-off room, once per game", () => {
    const s = game(4, { ana: "fixer" });
    const { vault: _v, ...bells } = s.bells;
    const taped = { ...s, bells, taped: { vault: 3 } } satisfies GameState;
    for (const m of moves(taped)) expect(m.ability).toEqual({ kind: "reopen", room: "vault" });
    expect(moves(withRole(taped, "ana", "fixer", { usedThisGame: 1 })).every((m) => m.ability === undefined)).toBe(true);
  });
});
