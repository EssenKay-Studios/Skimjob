// Bots buy a perk only when it is worth its price to them, and choose Bail by their personality. Bot settings,
// not game rules. design §9.6, §12, §19.3
import { describe, expect, it } from "vitest";
import { applyEvent, handleCommand, viewFor, type GameState, type Move, type PlayerCommand } from "@skimjob/engine";
import type { PerkId } from "@skimjob/content";
import { PERSONALITIES, type Personality } from "./personalities";
import { decide } from "./bot";
import { bailChoice, buyPerk } from "./perks";
import { emergencyMeeting, game, round, run } from "./testkit";

/** Always shops (when a perk fits), never at random. */
const keen: Personality = { ...PERSONALITIES.greedy, noise: 0, misread: 0, hunch: 0, shop: 1 };
const always = () => 0;
const withShop = (s: GameState, shop: PerkId[]): GameState => ({ ...s, shop });
const withStash = (s: GameState, id: string, stash: number): GameState => ({ ...s, players: { ...s.players, [id]: { ...s.players[id]!, stash } } });
const bought = (cmds: PlayerCommand[]) => cmds.flatMap((c) => (c.type === "buyPerk" ? [c.perk] : []));
const vault = (pocket: number): Move => ({ room: "vault", duffel: 6 - pocket, pocket });

describe("buying a perk — design §12", () => {
  /** Ana's view with a stash of 9 against a share of 0, and coins already missing (so a Tail has someone to catch). */
  const at = (shop: PerkId[], extra: Partial<GameState> = {}, stash = 9) => {
    const view = viewFor({ ...withStash(withShop(game(5), shop), "ana", stash), ...extra }, "ana");
    return { ...view, honesty: { reached: 4, taken: 6 } };
  };
  const one = (shop: PerkId[], move: Move, extra: Partial<GameState> = {}, stash = 9) => bought(buyPerk(at(shop, extra, stash), keen, always, move));

  it("the dearest perk it wants and its stash covers; at most one a round — design §12", () => {
    const shop: PerkId[] = ["tail", "blackout", "plantEvidence"];
    // A skim wants all three: Plant evidence (3 coins) goes first.
    expect(one(shop, vault(3))[0]).toMatchObject({ kind: "plantEvidence", room: "vault" });
    // A stash of 2 can't pay for it: the Blackout. Of 1: the Tail. Of 0: nothing.
    expect(one(shop, vault(3), {}, 2)).toEqual([{ kind: "blackout", room: "vault" }]);
    expect(one(shop, vault(3), {}, 1)).toEqual([{ kind: "tail", room: "vault" }]);
    expect(one(shop, vault(3), {}, 0)).toEqual([]);
    const s = withStash(withShop(game(5), shop), "ana", 9);
    const after = run(s, { type: "buyPerk", player: "ana", perk: { kind: "tail", room: "depositBoxes" } });
    expect(buyPerk({ ...viewFor(after, "ana"), honesty: { reached: 4, taken: 6 } }, keen, always, vault(3))).toEqual([]);
    // The personality's chance: no draw under it, no purchase.
    expect(buyPerk(at(shop), { ...keen, shop: 0 }, always, vault(3))).toEqual([]);
  });

  it("while the whole crew is on course to win together, the team-minded buy nothing: a buyer ends below the share — design §8.2, §12", () => {
    // Nothing is missing and its stash is the share: a Blackout (wanted on any skim) would cost it the joint win.
    const view = { ...viewFor(withStash(withShop(game(5), ["blackout"]), "ana", 9), "ana"), share: 9 };
    expect(bought(buyPerk(view, { ...keen, teamSpirit: 1 }, always, vault(3)))).toEqual([]);
    expect(bought(buyPerk(view, { ...keen, teamSpirit: 0 }, always, vault(3)))).toEqual([{ kind: "blackout", room: "vault" }]);
    // Coins have gone missing: no joint win to keep.
    expect(bought(buyPerk({ ...view, honesty: { reached: 4, taken: 6 } }, { ...keen, teamSpirit: 1 }, always, vault(3)))).toEqual([{ kind: "blackout", room: "vault" }]);
  });

  it("Tail only once coins have gone missing; never a Check ballot — design §7.4, §12", () => {
    expect(one(["tail"], vault(0))).toEqual([{ kind: "tail", room: "vault" }]);
    const s = withStash(withShop(game(5), ["tail"]), "ana", 9);
    expect(buyPerk(viewFor(s, "ana"), keen, always, vault(0))).toEqual([]);
    expect(one(["ballot"], vault(0))).toEqual([]);
  });

  it("Soft shoes only when silence is worth their price: at least 2 coins its own rings forbid — design §5.2, §12", () => {
    const bells = (b: Record<string, number>) => ({ bells: { ...game(5).bells, ...b } });
    // Wanted alone is no reason: every bell is cold, so its rings forbid nothing.
    expect(one(["softShoes"], vault(0), { wanted: 1 })).toEqual([]);
    // The testkit's bells have 1000 bulbs. 5 rings left in the Vault (6 coins) forbid 1 coin; 2 left forbid 4; a full bell forbids all 6.
    expect(one(["softShoes"], vault(0), bells({ vault: 995 }))).toEqual([]);
    expect(one(["softShoes"], vault(0), bells({ vault: 998 }))).toEqual([{ kind: "softShoes" }]);
    expect(one(["softShoes"], vault(0), bells({ lobby: 1000 }))).toEqual([{ kind: "softShoes" }]);
  });

  it("Blackout on a skim, in the richest room open this round: never a taped-off or locked-down one — design §3.2, §12", () => {
    expect(one(["blackout"], vault(0))).toEqual([]);
    expect(one(["blackout"], vault(3))).toEqual([{ kind: "blackout", room: "vault" }]);
    const { vault: _v, ...bells } = game(5).bells;
    expect(one(["blackout"], { room: "office", duffel: 2, pocket: 2 }, { bells, taped: { vault: 3 } })).toEqual([{ kind: "blackout", room: "depositBoxes" }]);
    expect(one(["blackout"], { room: "office", duffel: 2, pocket: 2 }, { card: { round: 1, id: "lockdown", room: "vault" } })).toEqual([{ kind: "blackout", room: "depositBoxes" }]);
  });

  it("Bail only when it protects more than it costs; one at a time — design §9.6, §12", () => {
    // Bail costs 3: with 9 above the share 6 are left to protect; with 6, only 3.
    expect(one(["bail"], vault(0))).toEqual([{ kind: "bail" }]);
    expect(one(["bail"], vault(0), {}, 6)).toEqual([]);
    const holding = applyEvent(withStash(withShop(game(5), ["bail"]), "ana", 9), { type: "perkBought", visibility: { kind: "private", player: "ana" }, player: "ana", round: 1, perk: { kind: "bail" }, cost: 0 });
    expect(bought(buyPerk(viewFor(holding, "ana"), keen, always, vault(0)))).toEqual([]);
  });

  it("Plant evidence on a skim, unless its room's cameras are dark — design §12", () => {
    expect(one(["plantEvidence"], vault(0))).toEqual([]);
    expect(one(["plantEvidence"], vault(3))[0]).toMatchObject({ kind: "plantEvidence", room: "vault" });
    expect(one(["plantEvidence"], vault(3), { dark: ["vault"] })).toEqual([]);
  });

  it("decide buys with the round's move, and the engine accepts it", () => {
    const base = withStash(withShop(game(5), ["tail", "softShoes", "plantEvidence"]), "ana", 9);
    const s = { ...base, bells: { ...base.bells, vault: 998 } } satisfies GameState;
    const cmds = decide(viewFor(s, "ana"), keen, always, "crew");
    expect(cmds.map((c) => c.type)).toEqual(["submitMove", "buyPerk"]);
    let t: GameState = s;
    for (const c of cmds) {
      const r = handleCommand(t, c);
      expect(r.ok).toBe(true);
      if (r.ok) t = r.state;
    }
    // Once the move is in, it buys nothing more this round.
    expect(decide(viewFor(t, "ana"), keen, always, "crew").some((c) => c.type === "buyPerk")).toBe(false);
  });
});

describe("Bail's choice — design §9.6, §19.3", () => {
  /** ben pockets 4 in the Vault in round 1, holding Bail; the others vote him down in an emergency. */
  const pending = (bail = true): GameState => {
    let s = withShop(game(5), ["tail", "softShoes", "bail"]);
    if (bail) s = applyEvent(s, { type: "perkBought", visibility: { kind: "private", player: "ben" }, player: "ben", round: 1, perk: { kind: "bail" }, cost: 0 });
    s = emergencyMeeting(round(s, { ben: { room: "vault", pocket: 4 } }), "ana");
    for (const id of ["ana", "carl", "dee", "eve"]) s = run(s, { type: "castVote", player: id, vote: { kind: "shakedown", target: "ben" } });
    return run(s, { type: "advance", deadline: { kind: "closeMeeting", meetingId: s.meeting?.id } });
  };
  const choice = (s: GameState, p: Personality) => bailChoice(viewFor(s, "ben"), { ...p, noise: 0 }, always);

  it("uses Bail when the shakedown would take at least its `bailAt`; answers once; only the target holding one", () => {
    const s = pending();
    expect(s.phase.kind).toBe("shakedownPending");
    expect(choice(s, { ...keen, bailAt: 1 })).toEqual([{ type: "chooseBail", player: "ben", use: true }]);
    expect(choice(s, { ...keen, bailAt: 5 })).toEqual([{ type: "chooseBail", player: "ben", use: false }]);
    const chosen = run(s, ...choice(s, { ...keen, bailAt: 1 }));
    expect(choice(chosen, keen)).toEqual([]);
    expect(bailChoice(viewFor(s, "ana"), keen, always)).toEqual([]);
    expect(choice(pending(false), keen)).toEqual([]);
    // Used: the shakedown falls through.
    const end = run(chosen, { type: "advance", deadline: { kind: "resolveShakedown", meetingId: "emergency-1" } });
    expect(end.log.some((e) => e.type === "shakedownCancelled")).toBe(true);
  });

  it("every personality has a shop chance and a Bail policy (design §19.3)", () => {
    for (const p of Object.values(PERSONALITIES)) {
      expect(p.shop, p.name).toBeGreaterThanOrEqual(0);
      expect(p.shop, p.name).toBeLessThanOrEqual(1);
      expect(p.bailAt, p.name).toBeGreaterThanOrEqual(1);
    }
  });
});
