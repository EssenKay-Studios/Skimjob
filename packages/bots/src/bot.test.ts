// Bot decisions from a view: moves, alibis and determinism. design §19.3 (and §5.1, §10)
import { describe, expect, it } from "vitest";
import { applyEvent, PUBLIC, roomDef, viewFor, jobById, type GameState } from "@skimjob/engine";
import { PERSONALITIES, type Personality } from "./personalities";
import { botRandom, chooseAlibi, chooseMove, createBot, decide, type Random } from "./bot";
import { alibiWindow, closeAlibi, game, round, run } from "./testkit";

/** A personality with no noise, so a test can pin its behaviour. */
const exact = (base: Personality, change: Partial<Personality> = {}): Personality => ({ ...base, noise: 0, ...change });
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

  it("in round 1 planning: submits a valid move; no alibi yet — design §5.1", () => {
    const s = game(4);
    const cmds = decide(viewFor(s, "ana"), PERSONALITIES.honest, seeded("a"), "test-crew");
    expect(cmds.map((c) => c.type)).toEqual(["submitMove"]);
    expect(run(s, ...cmds).moves.ana).toBeDefined();
  });

  it("does nothing more once its move is in", () => {
    const s = run(game(3), { type: "submitMove", player: "ana", move: { room: "lobby", duffel: 1, pocket: 0 } });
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

  it("when the bank is short it plans no more than the bank holds — design §3.2", () => {
    const s = { ...game(4), bank: 2 } satisfies GameState;
    for (const m of grabs(s, exact(PERSONALITIES.greedy))) expect(m.duffel + m.pocket).toBeLessThanOrEqual(2);
  });

  it("keeps honesty above the line when it's close, and pockets when there is room — design §7.5, §8.1", () => {
    // Round 3 after everyone pocketed 1 of the Lobby's 2 twice: honesty ½, below the ⅔ line, so nothing is pocketed.
    let s = game(4);
    const half = { room: "lobby", pocket: 1 };
    for (let r = 1; r <= 2; r++) s = round(s, { ana: half, ben: half, carl: half, dee: half });
    const greedyCrewMinded = exact(PERSONALITIES.greedy, { pocketChance: 1, teamSpirit: 1, watch: 0, caution: 0 });
    for (let i = 0; i < 20; i++) expect(chooseMove(viewFor(s, "ana"), greedyCrewMinded, seeded(`p${i}`)).pocket).toBe(0);
    // One coin missing of 16: there is room for a pocketed coin.
    let roomy = game(4);
    const all = { room: "lobby" };
    roomy = round(roomy, { ana: all, ben: { room: "lobby", pocket: 1 }, carl: all, dee: all });
    roomy = round(roomy, { ana: all, ben: all, carl: all, dee: all });
    const pockets = Array.from({ length: 20 }, (_, i) => chooseMove(viewFor(roomy, "ana"), greedyCrewMinded, seeded(`p${i}`)).pocket);
    expect(pockets.some((p) => p > 0)).toBe(true);
  });

  it("while nothing is missing the whole crew is on course to win together, and the team-minded don't break it — design §8.2", () => {
    let s = game(4);
    const all = { room: "lobby" };
    for (let r = 1; r <= 2; r++) s = round(s, { ana: all, ben: all, carl: all, dee: all });
    const keen = { pocketChance: 1, watch: 0, caution: 0 };
    for (const m of grabs(s, exact(PERSONALITIES.greedy, { ...keen, teamSpirit: 1 }))) expect(m.pocket).toBe(0);
    expect(grabs(s, exact(PERSONALITIES.greedy, { ...keen, teamSpirit: 0 })).every((m) => m.pocket > 0)).toBe(true);
    // Once it holds more than the share itself, the joint win is gone and it plays its own game.
    const view = viewFor(s, "ana");
    const ahead = { ...view, me: { ...view.me, stash: view.share + 1 } };
    expect(Array.from({ length: 20 }, (_, i) => chooseMove(ahead, exact(PERSONALITIES.greedy, { ...keen, teamSpirit: 1 }), seeded(`a${i}`))).some((m) => m.pocket > 0)).toBe(true);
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

describe("alibis — design §10.1", () => {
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

  it("a lie claims only a room the round's bells back: one that rang, or one with no coins; never one closed that round — design §3.2, §5.1, §10.2", () => {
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
    const planning = closeAlibi(after);
    expect(planning.phase).toEqual({ kind: "planning", round: 2 });
    expect(alibis(planning)).toEqual([]);
  });
});
