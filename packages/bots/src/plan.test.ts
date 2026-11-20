// Planning together: the plan order, a room's budget shared by everyone heading
// there, lies by personality, split offers and the story the bot keeps. design §19.3, §15.2
import { replay, setupEvents, viewFor, type GameState, type PlayerId } from "@skimjob/engine";
import { describe, expect, it } from "vitest";
import { botRandom, chooseAlibi, createBot, decide } from "./bot";
import { PERSONALITIES, type Personality, type PersonalityId } from "./personalities";
import { heardBefore, offerFits, planFor, planOrder, shareIn, toldPlan } from "./plan";
import { createBots, runBotGame } from "./run";
import { lineFor, offerAnswer, planLine } from "./talk";
import { config, run } from "./testkit";
import type { Heard } from "./whisper";
import { jobThisRound } from "./alarm";

/** A game on the real job's numbers (5 bulbs, the Vault's 3 coins; 4 players, so 5 rooms), `ana` to plan round 1. */
function real(n = 4, seed = "plan-0"): GameState {
  const cfg = { ...config(n, seed), contentOverrides: null };
  return replay(cfg, setupEvents(cfg));
}
const withBells = (s: GameState, bells: Record<string, number>): GameState => ({ ...s, bells: { ...s.bells, ...bells } });
const plan = (from: PlayerId, room: string, coins: number | null, round = 1): Heard => ({ from, whisper: { kind: "plan", round, room, coins } });
const split = (from: PlayerId, room: string, coins: number, round = 1): Heard => ({ from, whisper: { kind: "split", round, room, coins } });
const exact = (base: Personality, change: Partial<Personality> = {}): Personality => ({ ...base, noise: 0, watch: 0, ...change });
const ALL = Object.keys(PERSONALITIES) as PersonalityId[];
/** `ana`'s plans for 40 seeds. */
const plans = (s: GameState, p: Personality, heard: readonly Heard[] = [], who = "ana") => Array.from({ length: 40 }, (_, i) => planFor(viewFor(s, who), p, botRandom(`p${i}`), heard)!);

describe("the plan order — design §19.3", () => {
  it("is every bot once, the same for the same seed and round, and reshuffled every round so no bot always goes last", () => {
    const ids = ["a", "b", "c", "d", "e"];
    expect([...planOrder("crew", 1, ids)].sort()).toEqual(ids);
    expect(planOrder("crew", 1, ids)).toEqual(planOrder("crew", 1, [...ids].reverse()));
    const last = new Set(Array.from({ length: 30 }, (_, r) => planOrder("crew", r + 1, ids).at(-1)));
    expect(last.size).toBeGreaterThan(1);
    expect(planOrder("crew", 1, ids)).not.toEqual(planOrder("other-crew", 1, ids));
  });

  it("a bot plans hearing only the bots before it in the order (its own plan and other rounds' kept)", () => {
    const heard = [plan("a", "vault", 2), plan("c", "office", 2), plan("b", "lobby", 1), plan("c", "vault", 1, 0)];
    expect(heardBefore(heard, ["a", "b", "c"], "b", 1)).toEqual([plan("a", "vault", 2), plan("b", "lobby", 1), plan("c", "vault", 1, 0)]);
  });
});

describe("a room's rings are shared by everyone heading there — design §19.3, §5.2, §5.3", () => {
  const s = withBells(real(), { vault: 1 });
  const share = (st: GameState, heard: readonly Heard[], room = "vault") => {
    const view = viewFor(st, "ana");
    const others = heard.map((h) => ({ id: h.from, room: (h.whisper as { room: string }).room, coins: (h.whisper as { coins: number | null }).coins, weight: 1, told: true }));
    return shareIn(view, jobThisRound(view), room, others);
  };

  it("a told number comes off first; the bot takes what is left, up to its limit", () => {
    expect(share(s, [])).toBe(3); // 4 rings left, the Vault's limit is 3
    expect(share(s, [plan("ben", "vault", 3)])).toBe(1);
    expect(share(s, [plan("ben", "vault", 2), plan("carl", "vault", 2)])).toBe(0);
  });

  it("a person who named the room with no number is taken to grab an even share", () => {
    expect(share(s, [plan("ben", "vault", null)])).toBe(2); // 4 rings, two visitors
    expect(share(s, [plan("ben", "vault", null), plan("carl", "vault", null)])).toBe(1);
  });

  it("the Locksmith's grab rings one fewer, through the engine's ringsOf, so it fits one more coin", () => {
    const locksmith = { ...s, players: { ...s.players, ana: { ...s.players.ana!, role: "locksmith" } } } satisfies GameState;
    expect(share(locksmith, [plan("ben", "vault", 3)])).toBe(2);
  });

  it("a room whose bell is spoken for is never picked; the Rooftop if nothing else fits", () => {
    const full = withBells(real(), { vault: 2, office: 3, lobby: 4 });
    const heard = [plan("ben", "vault", 3), plan("carl", "office", 2), plan("dee", "lobby", 1)];
    for (const p of plans(full, exact(PERSONALITIES.greedy), heard)) expect(["rooftop", "security"]).toContain(p.move.room);
    // With the Office free again, it goes there rather than up.
    expect(plans(full, exact(PERSONALITIES.greedy), heard.slice(0, 1).concat(heard.slice(2))).some((p) => p.move.room === "office")).toBe(true);
  });

  it("rooms with more spare budget are likelier", () => {
    const heard = [plan("ben", "vault", 3)];
    const inVault = (h: readonly Heard[]) => plans(real(), exact(PERSONALITIES.greedy), h).filter((p) => p.move.room === "vault").length;
    expect(inVault(heard)).toBeLessThan(inVault([]));
  });

  it("a silent person is guessed back in last round's room after it went well there, and counts against it", () => {
    let st = real(3);
    st = run(
      st,
      { type: "submitMove", player: "ana", move: { room: "office", duffel: 2, pocket: 0 } },
      { type: "submitMove", player: "ben", move: { room: "vault", duffel: 3, pocket: 0 } },
      { type: "submitMove", player: "carl", move: { room: "lobby", duffel: 1, pocket: 0 } },
      { type: "advance", deadline: { kind: "round", round: 1 } },
      { type: "postAlibi", player: "ben", round: 1, room: "vault" },
      { type: "advance", deadline: { kind: "alibi", round: 1 } },
    );
    if (st.phase.kind === "result") st = run(st, { type: "advance", deadline: { kind: "result", round: 1 } });
    expect(st.phase.kind).toBe("planning");
    const person = { ...st, config: { ...st.config, players: st.config.players.map((p) => (p.id === "ben" ? { ...p, isBot: false } : p)) } } satisfies GameState;
    const view = viewFor(person, "ana");
    const left = shareIn(view, jobThisRound(view), "vault", []);
    const vault = (s2: GameState, heard: readonly Heard[] = []) => plans(s2, exact(PERSONALITIES.honest), heard).filter((p) => p.move.room === "vault").map((p) => p.move.coins);
    // Ben said nothing: guessed in the Vault again, he takes an even share.
    for (const c of vault(person)) expect(c).toBeLessThan(Math.min(3, left));
    // His stated plan outweighs the guess.
    expect(Math.max(...vault(person, [plan("ben", "office", 2, 2)]))).toBe(Math.min(3, left));
  });
});

describe("lying by personality, decided by the engine — design §19.3", () => {
  it("an Honest bot always locks in exactly the room and grab it told, over many seeds and views", () => {
    const views: [GameState, Heard[]][] = [
      [real(), []],
      [withBells(real(), { vault: 3, office: 2 }), [plan("ben", "vault", 1)]],
      [withBells(real(), { lobby: 4 }), [plan("ben", "office", 2), plan("carl", "vault", null), split("dee", "office", 1)]],
      [{ ...real(), wanted: 2 }, [plan("ben", "vault", 3)]],
    ];
    for (const [s, heard] of views) {
      for (let i = 0; i < 60; i++) {
        const bot = createBot({ player: "ana", personality: PERSONALITIES.honest, seed: `h${i}`, crewSeed: `crew-${i}` });
        const told = bot.plan!(viewFor(s, "ana"), heard)!;
        const move = decide(viewFor(s, "ana"), PERSONALITIES.honest, botRandom(`m${i}`), `crew-${i}`, heard).find((c) => c.type === "submitMove");
        expect(move?.type === "submitMove" && { room: move.move.room, coins: move.move.duffel + move.move.pocket }).toEqual(told);
      }
    }
  });

  it("by default a liar names its true room and understates its grab", () => {
    const liar = exact(PERSONALITIES.greedy, { lie: 1, teamSpirit: 0, lieOnlyWhenAlone: false });
    const s = withBells(real(), { vault: 2 });
    // Every no-coin room is someone's: no witness-free room lie.
    const heard = [plan("ben", "vault", 2), plan("carl", "rooftop", 0), plan("dee", "security", 0)];
    const lies = plans(s, liar, heard).filter((p) => p.told.coins !== p.move.coins);
    expect(lies.length).toBeGreaterThan(0);
    for (const p of lies) {
      expect(p.told.room).toBe(p.move.room);
      expect(p.told.coins).toBeLessThan(p.move.coins);
    }
  });

  it("it lies about its room only with no witness either way, and then claims a room with no coins", () => {
    const liar = exact(PERSONALITIES.greedy, { lie: 1, teamSpirit: 0, lieOnlyWhenAlone: false });
    const roomLies = (heard: readonly Heard[]) => plans(real(), liar, heard).filter((p) => p.told.room !== p.move.room);
    const lies = roomLies([]);
    expect(lies.length).toBeGreaterThan(0);
    for (const p of lies) expect(["rooftop", "security"]).toContain(p.told.room);
    // Someone plans every room it could claim, or the room it goes to: no room lie.
    expect(roomLies([plan("ben", "rooftop", 0), plan("carl", "security", 0)])).toEqual([]);
    for (const p of plans(real(), liar, [plan("ben", "vault", 1), plan("carl", "office", 1), plan("dee", "lobby", 1)])) if (p.move.room !== "rooftop" && p.move.room !== "security") expect(p.told.room).toBe(p.move.room);
  });

  it("a bot that lies only when alone never lies in a room someone else plans", () => {
    const opportunist = exact(PERSONALITIES.opportunist, { lie: 1, teamSpirit: 0 });
    for (const p of plans(real(), opportunist, [plan("ben", "vault", 1), plan("carl", "office", 1), plan("dee", "lobby", 1)])) expect(p.told).toEqual(p.move);
  });

  it("its alibi and its going line keep to the story it told", () => {
    const s = real();
    const told = [plan("ana", "rooftop", 0)];
    expect(toldPlan(viewFor(s, "ana"), told)).toEqual({ room: "rooftop", coins: 0 });
    for (let i = 0; i < 10; i++) {
      const line = lineFor(viewFor(s, "ana"), PERSONALITIES.greedy, botRandom(`g${i}`), { kind: "asked", ask: "where" }, told);
      expect(line).toEqual({ kind: "going", room: "rooftop" });
    }
    let st = run(s, ...["ana", "ben", "carl", "dee"].map((player) => ({ type: "submitMove", player, move: { room: "office", duffel: 2, pocket: 0 } })), { type: "advance", deadline: { kind: "round", round: 1 } });
    expect(st.phase.kind).toBe("alibi");
    expect(chooseAlibi(viewFor(st, "ana"), PERSONALITIES.greedy, botRandom("a"), told)).toBe("rooftop");
    expect(chooseAlibi(viewFor(st, "ana"), PERSONALITIES.honest, botRandom("a"))).toBe("office");
  });

  it("a plan line names the room and its coins, or just the room for one with none (design §15.2)", () => {
    expect(planLine({ room: "vault", coins: 2 })).toEqual({ kind: "plan", room: "vault", n: 2 });
    expect(planLine({ room: "rooftop", coins: 0 })).toEqual({ kind: "going", room: "rooftop" });
  });
});

describe("a person's split offer — design §19.3", () => {
  const s = withBells(real(), { office: 1 }); // 4 rings left, the Office's limit is 2

  it("a bot planning the room takes an offer that fits, says so and keeps to it when honest", () => {
    const heard = [plan("ana", "office", 2), split("ben", "office", 2)];
    expect(offerFits(viewFor(s, "ana"), { from: "ben", room: "office", coins: 2 }, heard)).toEqual({ fits: true, each: 2 });
    expect(offerAnswer(viewFor(s, "ana"), { from: "ben", room: "office", coins: 2 }, heard)).toEqual({ kind: "deal", room: "office", n: 2 });
    for (const p of plans(s, exact(PERSONALITIES.honest), [split("ben", "office", 1)])) if (p.move.room === "office") expect(p.move.coins).toBe(1);
    // Once it took the deal (it told the Office, 1), it keeps to it.
    for (const p of plans(s, exact(PERSONALITIES.honest), [split("ben", "office", 1), plan("ana", "office", 1)])) expect(p.move).toEqual({ room: "office", coins: 1 });
  });

  it("one that doesn't fit is declined with what fits; a bot planning another room says nothing", () => {
    const heard = [plan("ana", "office", 1), plan("carl", "office", 1), split("ben", "office", 2)];
    expect(offerAnswer(viewFor(s, "ana"), { from: "ben", room: "office", coins: 2 }, heard)).toEqual({ kind: "nodeal", room: "office", n: 1 });
    expect(offerAnswer(viewFor(s, "ana"), { from: "ben", room: "office", coins: 2 }, [plan("ana", "vault", 2)])).toBeNull();
  });
});

describe("the simulator's plan step — design §19.3", () => {
  it("every bot tells its plan before anyone locks in, and the Honest locks in what it told", () => {
    const cfg = { ...config(5, "sim-plan"), contentOverrides: null };
    const bots = createBots(cfg.players, (_, i) => PERSONALITIES[ALL[i % ALL.length]!], cfg.seed);
    const told: { round: number; player: string; plan: unknown }[] = [];
    const agents = bots.map((b) => ({ ...b, plan: (v: Parameters<NonNullable<typeof b.plan>>[0], h: readonly Heard[]) => {
      const p = b.plan!(v, h);
      told.push({ round: v.round, player: b.player, plan: p });
      return p;
    } }));
    const { state, rejections } = runBotGame(cfg, agents);
    expect(rejections).toEqual([]);
    const honest = cfg.players[ALL.indexOf("honest")]!.id;
    const moves = state.log.flatMap((e) => (e.type === "moveSubmitted" && e.player === honest ? [e] : []));
    expect(moves.length).toBeGreaterThan(0);
    for (const m of moves) {
      const t = told.find((x) => x.round === m.round && x.player === honest);
      expect(t?.plan).toEqual({ room: m.move.room, coins: m.move.duffel + m.move.pocket });
    }
  });
});

