// Bots read the game's rules and its revealed rounds from their own view. core §4, §6.2
import { describe, expect, it } from "vitest";
import { viewFor } from "@skimjob/engine";
import { coinsOf, jobOf, missingIn } from "./read";
import { game, reveal, round } from "./testkit";

describe("reading a view", () => {
  it("uses the content overrides of the public gameCreated", () => {
    const view = viewFor(game(4, "read", { rooms: { office: { coins: 1 } }, wrongVoteCosts: [4] }), "ana");
    expect(coinsOf(view)("office")).toBe(1);
    expect(jobOf(view).wrongVoteCosts).toEqual([4]);
  });

  it("finds the coins pocketed in each round from its count, before the vote — core §3.3", () => {
    const skim = { ana: { room: "vault", pocket: 2, alibi: "lobby" }, ben: { room: "office" }, carl: { room: "lobby" }, dee: { room: "office" } };
    const view = viewFor(reveal(round(game(4), skim), { ...skim, ana: { room: "vault" } }), "ben");
    expect([missingIn(view, 1), missingIn(view, 2)]).toEqual([2, 0]);
  });
});
