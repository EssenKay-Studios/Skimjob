// Planning together: the plan order, a room's budget shared by everyone heading
// there, lies by personality, split offers and the story the bot keeps. design §19.3, §15.2
import { replay, setupEvents, viewFor, type GameState, type PlayerId } from "@skimjob/engine";
import { describe, expect, it } from "vitest";
import { botRandom, chooseAlibi, createBot, decide } from "./bot";
import { PERSONALITIES, type Personality, type PersonalityId } from "./personalities";
import { offerFits, planFor, planOrder, settlePlans, shareIn, toldHeard, toldPlan } from "./plan";
import { createBots, runBotGame } from "./run";
import { lineFor, offerAnswer, planLine } from "./talk";
import { config, run } from "./testkit";
import type { Heard } from "./whisper";
import { jobThisRound, myRings } from "./alarm";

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
/** The game with `ids` as people's seats (the testkit's are all bots). */
const people = (s: GameState, ...ids: PlayerId[]): GameState => ({ ...s, config: { ...s.config, players: s.config.players.map((p) => (ids.includes(p.id) ? { ...p, isBot: false } : p)) } });
/** `ana`'s plans for `n` seeds, planning in `order`. */
const plans = (s: GameState, p: Personality, heard: readonly Heard[] = [], order: readonly PlayerId[] = ["ana"], n = 40) => Array.from({ length: n }, (_, i) => planFor(viewFor(s, "ana"), p, botRandom(`p${i}`), heard, order)!);

describe("the plan order — design §19.3", () => {
  it("is every bot once, the same for the same seed and round, and reshuffled every round so no bot always goes last", () => {
    const ids = ["a", "b", "c", "d", "e"];
    expect([...planOrder("crew", 1, ids)].sort()).toEqual(ids);
    expect(planOrder("crew", 1, ids)).toEqual(planOrder("crew", 1, [...ids].reverse()));
    const last = new Set(Array.from({ length: 30 }, (_, r) => planOrder("crew", r + 1, ids).at(-1)));
    expect(last.size).toBeGreaterThan(1);
    expect(planOrder("crew", 1, ids)).not.toEqual(planOrder("other-crew", 1, ids));
  });

  it("the bots settle their plans in the order: each hearing the plans told so far, then all again until nothing changes", () => {
    const calls: string[] = [];
    const told = settlePlans(["b", "a"], (id, so) => {
      calls.push(`${id}:${[...so.keys()].join("")}`);
      return { room: "vault", coins: Math.min(2, so.size + 1) };
    });
    expect(calls).toEqual(["b:", "a:b", "b:ba", "a:ba", "b:ba", "a:ba"]);
    expect(told).toEqual(new Map([["b", { room: "vault", coins: 2 }], ["a", { room: "vault", coins: 2 }]]));
  });
});

describe("a room's rings are shared by everyone heading there — design §19.3, §5.2, §5.3", () => {
  /** What `ana` grabs in the Vault with these others told there, planning in `order`. */
  const share = (st: GameState, others: readonly { id: string; coins: number | null; bot: boolean; weight?: number }[], order: readonly PlayerId[] = ["ana", "ben", "carl"]) => {
    const view = viewFor(st, "ana");
    return shareIn(view, jobThisRound(view), "vault", others.map((o) => ({ room: "vault", weight: 1, told: true, ...o })), order);
  };
  const bot = (id: string) => ({ id, coins: 3, bot: true });
  /** `ana`'s share first and second in the order, with Ben the other bot there. */
  const both = (st: GameState) => [share(st, [bot("ben")]), share(st, [bot("ben")], ["ben", "ana"])];

  it("the bots in a room split what is left as evenly as it goes, any remainder to the earlier in the order; with not 1 each, the latest get nothing", () => {
    // The owner's cases: 4 rings left and 2 bots, 2 each; 5 rings, 3 and 2; 1 ring, 1 and none.
    expect(both(withBells(real(), { vault: 1 }))).toEqual([2, 2]);
    expect(both(real())).toEqual([3, 2]);
    expect(both(withBells(real(), { vault: 4 }))).toEqual([1, 0]);
    // 3 bots and 5 rings: 2, 2 and 1.
    const three = (order: readonly PlayerId[]) => share(real(), [bot("ben"), bot("carl")], order);
    expect([three(["ana", "ben", "carl"]), three(["ben", "ana", "carl"]), three(["ben", "carl", "ana"])]).toEqual([2, 2, 1]);
    // The number a bot told doesn't change the split; alone, a bot takes its limit.
    expect(share(real(), [{ id: "ben", coins: 1, bot: true }], ["ben", "ana"])).toBe(2);
    expect(share(real(), [])).toBe(3);
  });

  it("a person's number comes off first; a person who named the room with no number counts as one more even share", () => {
    const s = withBells(people(real(), "ben", "carl"), { vault: 1 }); // 4 rings left
    expect(share(s, [{ id: "ben", coins: 3, bot: false }])).toBe(1);
    expect(share(s, [{ id: "ben", coins: null, bot: false }])).toBe(2);
    expect(share(s, [{ id: "ben", coins: null, bot: false }, { id: "carl", coins: null, bot: false }])).toBe(1);
    // However far a bot trusts the person, the split is the same: trust only steers its room choice.
    expect(share(s, [{ id: "ben", coins: 1, bot: false, weight: 0.2 }])).toBe(share(s, [{ id: "ben", coins: 1, bot: false, weight: 1 }]));
    expect(share(s, [{ id: "ben", coins: null, bot: false, weight: 0.2 }])).toBe(2);
  });

  it("the Locksmith's grab rings one fewer, through the engine's ringsOf, so its share buys one more coin", () => {
    const s = withBells(real(), { vault: 3 }); // 2 rings left: 1 each
    const locksmith = { ...s, players: { ...s.players, ana: { ...s.players.ana!, role: "locksmith" } } } satisfies GameState;
    expect([share(s, [bot("ben")]), share(locksmith, [bot("ben")])]).toEqual([1, 2]);
  });

  it("two bots heading to one room settle on an even split, the earlier taking the remainder; with too little, the later goes elsewhere", () => {
    const settle = (st: GameState) => {
      const order = planOrder("crew-v", 1, ["ana", "ben"]);
      const greedy = exact(PERSONALITIES.greedy);
      const told = settlePlans(order, (id, so) => planFor(viewFor(st, id), greedy, botRandom(`v/${id}`), toldHeard(1, so), order)!.told);
      return order.map((id) => told.get(id)!);
    };
    // Only the Vault has room: the Office's and the Lobby's bells are full.
    const only = (vault: number) => withBells(people(real(), "carl", "dee"), { vault, office: 5, lobby: 5 });
    expect(settle(only(1))).toEqual([{ room: "vault", coins: 2 }, { room: "vault", coins: 2 }]);
    expect(settle(only(0))).toEqual([{ room: "vault", coins: 3 }, { room: "vault", coins: 2 }]);
    const tight = settle(only(4));
    expect(tight[0]).toEqual({ room: "vault", coins: 1 });
    expect(["rooftop", "security"]).toContain(tight[1]!.room);
  });

  it("a room whose bell is spoken for is never picked; the Rooftop if nothing else fits", () => {
    const full = people(withBells(real(), { vault: 2, office: 3, lobby: 4 }), "ben", "carl", "dee");
    const heard = [plan("ben", "vault", 3), plan("carl", "office", 2), plan("dee", "lobby", 1)];
    for (const p of plans(full, exact(PERSONALITIES.greedy), heard)) expect(["rooftop", "security"]).toContain(p.move.room);
    // With the Office free again, it goes there rather than up.
    expect(plans(full, exact(PERSONALITIES.greedy), heard.slice(0, 1).concat(heard.slice(2))).some((p) => p.move.room === "office")).toBe(true);
  });

  it("a bot picks its room around the bots before it in the order, not those after", () => {
    const vault = (order: readonly PlayerId[]) => plans(real(), exact(PERSONALITIES.greedy), [plan("ben", "vault", 3)], order).filter((p) => p.move.room === "vault").length;
    expect(vault(["ben", "ana"])).toBeLessThan(vault(["ana", "ben"]));
  });

  it("rooms with more spare budget are likelier", () => {
    const heard = [plan("ben", "vault", 3)];
    const inVault = (h: readonly Heard[]) => plans(real(), exact(PERSONALITIES.greedy), h, ["ben", "ana"]).filter((p) => p.move.room === "vault").length;
    expect(inVault(heard)).toBeLessThan(inVault([]));
  });

  it("a silent person is guessed back in last round's room after it went well there, which puts the bot off it (not the split: only what all the bots hold counts there)", () => {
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
    const vault = (s2: GameState, heard: readonly Heard[] = []) => plans(s2, exact(PERSONALITIES.greedy), heard, ["ana"], 200).filter((p) => p.move.room === "vault").length;
    // Ben said nothing: guessed in the Vault again, it is less likely; his stated plan elsewhere outweighs the guess.
    expect(vault(person)).toBeLessThan(vault(person, [plan("ben", "office", 2, 2)]));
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
    const lies = plans(s, liar, heard, ["ben", "carl", "dee", "ana"]).filter((p) => p.told.coins !== p.move.coins);
    expect(lies.length).toBeGreaterThan(0);
    for (const p of lies) {
      expect(p.told.room).toBe(p.move.room);
      expect(p.told.coins).toBeLessThan(p.move.coins);
    }
  });

  it("only rarely does it lie about its room, only with no witness either way, and then it claims a room with no coins", () => {
    const liar = exact(PERSONALITIES.greedy, { lie: 1, teamSpirit: 0, lieOnlyWhenAlone: false });
    const all = plans(real(), liar, [], [], 400);
    const roomLies = (heard: readonly Heard[]) => plans(real(), liar, heard, ["ben", "carl", "dee", "ana"], 400).filter((p) => p.told.room !== p.move.room);
    const lies = roomLies([]);
    expect(lies.length).toBeGreaterThan(0);
    // Even lying every round with nobody to see it (where its share is its whole limit, so no coin lie is left), a room lie is rare.
    expect(lies.length).toBeLessThan(all.length / 5);
    for (const p of lies) expect(["rooftop", "security"]).toContain(p.told.room);
    // Someone plans every room it could claim, or the room it goes to: no room lie.
    expect(roomLies([plan("ben", "rooftop", 0), plan("carl", "security", 0)])).toEqual([]);
    for (const p of plans(real(), liar, [plan("ben", "vault", 1), plan("carl", "office", 1), plan("dee", "lobby", 1)], ["ben", "carl", "dee", "ana"], 400)) if (p.move.room !== "rooftop" && p.move.room !== "security") expect(p.told.room).toBe(p.move.room);
  });

  it("a bot that lies only when alone never lies in a room someone else plans", () => {
    const opportunist = exact(PERSONALITIES.opportunist, { lie: 1, teamSpirit: 0 });
    for (const p of plans(real(), opportunist, [plan("ben", "vault", 1), plan("carl", "office", 1), plan("dee", "lobby", 1)], ["ben", "carl", "dee", "ana"])) expect(p.told).toEqual(p.move);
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

describe("one split for every bot in a room — design §19.3", () => {
  it("over many seeds and personalities (noise 0), however each bot trusts the people, honest bots and the people's stated numbers stay within every room's bell, and every bot there gets the same split", () => {
    const ids = ["ana", "ben", "carl", "dee", "eve"];
    const rooms = ["vault", "office", "lobby"] as const;
    let checked = 0;
    for (let k = 0; k < 300; k++) {
      const r = botRandom(`split-${k}`);
      const pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]!;
      let st = people(real(5, `split-${k}`), "dee", "eve");
      st = withBells(st, Object.fromEntries(rooms.map((x) => [x, Math.floor(r() * 4)])));
      // The people's stated plans, a number or none; each bot trusts them differently (its own suspicion).
      const said = ["dee", "eve"].map((id) => plan(id, pick(rooms), r() < 0.4 ? null : 1));
      const weights = new Map(["ana", "ben", "carl"].map((b) => [b, r()]));
      const bots = ["ana", "ben", "carl"];
      const order = planOrder(`split-${k}`, 1, bots);
      const ps = new Map(bots.map((b) => [b, exact(PERSONALITIES[pick(["honest", "cautious"] as const)])]));
      const told = settlePlans(order, (id, so) => planFor(viewFor(st, id), ps.get(id)!, botRandom(`s/${k}/${id}`), [...said, ...toldHeard(1, so)], order)!.told);
      for (const room of rooms) {
        const here = bots.filter((b) => told.get(b)?.room === room);
        if (here.length === 0) continue;
        checked++;
        const view = viewFor(st, here[0]!);
        const job = jobThisRound(view);
        const stated = said.filter((h) => (h.whisper as { room: string }).room === room);
        const left = view.bells[room] === undefined ? 0 : 5 - view.bells[room]!;
        // The bots' rings are the engine's (a Locksmith's one fewer).
        const rings = here.reduce((n, b) => n + myRings(viewFor(st, b), job, room, told.get(b)!.coins), 0) + stated.reduce((n, h) => n + ((h.whisper as { coins: number | null }).coins ?? 0), 0);
        expect(rings, `${k} ${room}`).toBeLessThanOrEqual(left);
        // Every bot there works out the same split, whatever its trust in the people.
        for (const b of here) {
          const others = [...stated.map((h) => ({ id: h.from, room, coins: (h.whisper as { coins: number | null }).coins, weight: weights.get(b)!, told: true, bot: false })), ...here.filter((x) => x !== b).map((x) => ({ id: x, room, coins: 0, weight: 1, told: true, bot: true }))];
          expect(shareIn(viewFor(st, b), job, room, others, order)).toBe(told.get(b)!.coins);
        }
      }
    }
    expect(checked).toBeGreaterThan(300);
  });
});

describe("lies in plans, over whole games — design §19.3", () => {
  /** Every told plan against the move locked in, over whole all-bot games of the default mix. */
  function lies(n: number, games: number) {
    const count = { coin: 0, room: 0, witnessed: 0 };
    for (let g = 0; g < games; g++) {
      const cfg = { ...config(n, `lies-${n}-${g}`), contentOverrides: null };
      const bots = createBots(cfg.players, (_, i) => PERSONALITIES[(["honest", "opportunist", "greedy", "cautious"] as const)[i % 4]!], cfg.seed);
      const agents = bots.map((b) => ({
        ...b,
        act: (v: Parameters<typeof b.act>[0], h?: readonly Heard[]) => {
          const out = b.act(v, h);
          for (const c of out) {
            if (c.type !== "submitMove") continue;
            const plans = (h ?? []).filter((x) => x.whisper.round === v.round && x.whisper.kind === "plan");
            const t = plans.filter((x) => x.from === b.player).at(-1)!.whisper as { room: string; coins: number };
            if (t.room !== c.move.room) {
              count.room++;
              // design §19.3: nobody else, before or after it in the order, told a plan for the room it went to or the room it claimed.
              if (plans.some((x) => x.from !== b.player && [c.move.room, t.room].includes((x.whisper as { room: string }).room))) count.witnessed++;
            } else if (t.coins < c.move.duffel + c.move.pocket) count.coin++;
          }
          return out;
        },
      }));
      expect(runBotGame(cfg, agents).rejections).toEqual([]);
    }
    return count;
  }

  it.each([[3, 60], [6, 30], [12, 10]])("at %i players, coin lies clearly outnumber room lies, and no room lie has a witness", (n, games) => {
    const count = lies(n, games);
    expect(count.witnessed).toBe(0);
    expect(count.coin).toBeGreaterThan(0);
    expect(count.room * 3).toBeLessThan(count.coin);
  }, 60_000);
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
      // Its plan as the plan round settled it (the last one it told).
      const t = told.filter((x) => x.round === m.round && x.player === honest).at(-1);
      expect(t?.plan).toEqual({ room: m.move.room, coins: m.move.duffel + m.move.pocket });
    }
  });
});

