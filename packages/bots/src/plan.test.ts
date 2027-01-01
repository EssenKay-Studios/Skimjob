// A bot's move and alibi from the public numbers. core §3.1, §3.2, §5, §8
import { describe, expect, it } from "vitest";
import { viewFor, type Move, type PlayerView } from "@skimjob/engine";
import { chooseAlibi, chooseMove } from "./plan";
import { PERSONALITIES } from "./personalities";
import { botRandom } from "./bot";
import { coinsOf } from "./read";
import { game } from "./testkit";

const ALWAYS = { name: "Always", skim: 1 };
const DICE = 400;
const moves = (view: PlayerView, p = PERSONALITIES.careful): Move[] => Array.from({ length: DICE }, (_, i) => chooseMove(view, p, botRandom(`m${i}`)));
const count = (ms: readonly Move[], room: string) => ms.filter((m) => m.room === room).length;

describe("the room — core §3.1, §5", () => {
  const view = viewFor(game(7), "ana");

  it("prefers more coins, and sometimes sits in Security watching a coin room", () => {
    const ms = moves(view);
    expect(count(ms, "vault")).toBeGreaterThan(count(ms, "office"));
    expect(count(ms, "office")).toBeGreaterThan(count(ms, "lobby"));
    const watching = ms.filter((m) => m.room === "security");
    expect(watching.length).toBeGreaterThan(0);
    for (const m of watching) expect(coinsOf(view)(m.watch!)).toBeGreaterThan(0);
    for (const m of ms) if (m.room !== "security") expect(m.watch).toBeUndefined();
  });

  it("mostly avoids a room whose bell is nearly full, and never enters one it would raid alone", () => {
    expect(count(moves({ ...view, bells: { ...view.bells, vault: view.bulbs - 1 } }), "vault")).toBeLessThan(count(moves(view), "vault") / 4);
    expect(count(moves({ ...view, bells: { ...view.bells, vault: view.bulbs } }), "vault")).toBe(0);
  });

  it("keeps out of closed rooms until they reopen", () => {
    expect(count(moves({ ...view, closed: { vault: view.round } }), "vault")).toBe(0);
    expect(count(moves({ ...view, closed: { vault: view.round - 1 } }), "vault")).toBeGreaterThan(0);
  });

  it("goes to the Rooftop mainly to escape, one raid from a bust", () => {
    expect(count(moves({ ...view, wanted: 2 }), "rooftop")).toBeGreaterThan(2 * count(moves(view), "rooftop"));
  });
});

describe("skimming and the lie — core §3.2, §8", () => {
  it("greedy skims more than light, light more than careful", () => {
    const view = viewFor(game(6), "ana");
    const skims = (p: keyof typeof PERSONALITIES) => moves(view, PERSONALITIES[p]).filter((m) => m.pocket > 0).length;
    expect(skims("greedy")).toBeGreaterThan(skims("light"));
    expect(skims("light")).toBeGreaterThan(skims("careful"));
  });

  it.each([3, 6, 9])("with %i players, the claimed room's coins equal the hand-in, and an honest bot tells the truth", (n) => {
    const view = viewFor(game(n), "ana");
    const coins = coinsOf(view);
    for (const p of [ALWAYS, { name: "Never", skim: 0 }]) {
      moves(view, p).forEach((move, i) => {
        const room = chooseAlibi(view, move, botRandom(`a${i}`));
        expect(coins(room)).toBe(coins(move.room) - move.pocket);
        if (move.pocket === 0) expect(room).toBe(move.room);
        else expect(room).not.toBe(move.room);
      });
    }
  });

  it("a hired hand stands in the room a lie claims", () => {
    const view = viewFor(game(4), "ana");
    const lies = moves(view, ALWAYS).filter((m) => m.pocket > 0);
    expect(lies.length).toBeGreaterThan(0);
    for (const m of lies) expect(m.hands).toContain(chooseAlibi(view, m, botRandom("x")));
  });

  it("does not skim when no room is left to claim", () => {
    // Only the Vault and the Rooftop are open, and the Rooftop covers a hand-in of 0 alone.
    const view = viewFor(game(6), "ana");
    const shut = { ...view, closed: Object.fromEntries(["office", "lobby", "depositBoxes", "serverRoom", "security"].map((r) => [r, 9])) };
    for (const m of moves(shut, ALWAYS)) expect([0, 3]).toContain(m.pocket);
  });

  it("places every hired hand it has, and none when it has none", () => {
    for (const m of moves(viewFor(game(3), "ana"))) expect(m.hands).toHaveLength(2);
    for (const m of moves(viewFor(game(6), "ana"))) expect(m.hands).toEqual([]);
  });
});
