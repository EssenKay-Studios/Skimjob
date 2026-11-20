// "This round"'s recap, from real engine views (design §15.6). Every line comes from the seat's own
// view: public lines are the same for everyone and never name who; "Only you" lines never reach
// another seat (design §11.1 "Where a power shows", §12, §18).
import type { PerkId, RoleId } from "@skimjob/content";
import { BANK_JOB, infoText, recapTipsFor } from "@skimjob/content";
import { handleCommand, viewFor, type GameConfig, type GameState, type Move, type PlayerCommand, type PlayerId, type PlayerState, type SystemCommand } from "@skimjob/engine";
import { describe, expect, it } from "vitest";
import { createGame } from "./deal.testkit";
import { recapOf, recapRound, type RecapLine } from "./recap";

const NAMES = ["Ana", "Ben", "Cy", "Dee", "Eve", "Fin"];
const config = (players: number, seed = "recap-test"): GameConfig => ({
  seed,
  players: NAMES.slice(0, players).map((name, i) => ({ id: `p${i + 1}`, name, isBot: false })),
  job: "bank",
  eventsEnabled: false,
  voteVisibility: "hiddenThenRevealed",
});

function run(state: GameState, ...commands: (PlayerCommand | SystemCommand)[]): GameState {
  for (const c of commands) {
    const r = handleCommand(state, c);
    if (!r.ok) throw new Error(`${c.type}: ${r.reason}`);
    state = r.state;
  }
  return state;
}

/** A game with these roles; with `shop`, that black market and 9 coins in every stash to spend. */
function game(players: number, roles: readonly RoleId[] = [], shop?: readonly PerkId[], seed?: string): GameState {
  const s = createGame(config(players, seed), roles);
  if (!shop) return s;
  return { ...s, shop, players: Object.fromEntries(Object.entries(s.players).map(([id, p]) => [id, { ...(p as PlayerState), stash: 9 }])) };
}

const grab = (room: string, duffel: number, extra: Partial<Move> = {}): Move => ({ room, duffel, pocket: 0, ...extra });
const ROOF = grab("rooftop", 0);

/** Every seat's move (missing seats lie low on the Rooftop), then the round's deadline. */
function play(state: GameState, moves: Record<PlayerId, Move>): GameState {
  for (const id of state.playerOrder) state = run(state, { type: "submitMove", player: id, move: moves[id] ?? ROOF });
  return run(state, { type: "advance", deadline: { kind: "round", round: state.round } });
}

/** Past the alibi window, any meeting and the result window, to the next planning. */
function next(state: GameState): GameState {
  for (;;) {
    const p = state.phase;
    if (p.kind === "planning") return state;
    if (p.kind === "alibi") state = run(state, { type: "advance", deadline: { kind: "alibi", round: p.round } });
    else if (p.kind === "result") state = run(state, { type: "advance", deadline: { kind: "result", round: p.round } });
    else if (p.kind === "awaitingMeeting")
      state = run(
        state,
        { type: "scheduleMeeting", meetingId: p.meetingId, slot: "now" },
        { type: "advance", deadline: { kind: "openMeeting", meetingId: p.meetingId } },
        { type: "advance", deadline: { kind: "closeMeeting", meetingId: p.meetingId } },
      );
    else throw new Error(`unexpected phase ${p.kind}`);
  }
}

/** Every line any test reads; each must have a "why" its InfoTip can show (design §15.6 "Info on everything"). */
const kinds = new Set<string>();
const lines = (s: GameState, player: PlayerId, round?: number): RecapLine[] => {
  const v = viewFor(s, player);
  const out = recapOf(v, round ?? recapRound(v)!);
  for (const l of out) {
    // Owner: one short sentence, the cause only.
    expect(infoText(l.info)?.text.split(/\s+/).length ?? 99, `${l.text}: its "i"`).toBeLessThanOrEqual(20);
    kinds.add(`${l.art}/${l.only ?? "public"}/${l.info.kind}`);
  }
  return out;
};
const texts = (ls: readonly RecapLine[]) => ls.map((l) => l.text);
const mine = (ls: readonly RecapLine[]) => texts(ls.filter((l) => l.only));
const shared = (ls: readonly RecapLine[]) => texts(ls.filter((l) => !l.only));

/** design §18: none of `player`'s private lines shows for anyone else, and every seat shares the public lines. */
function privateTo(s: GameState, player: PlayerId, round?: number) {
  const own = lines(s, player, round);
  for (const other of s.playerOrder.filter((p) => p !== player)) {
    const theirs = lines(s, other, round);
    for (const t of mine(own)) expect(texts(theirs), `${other} sees "${t}"`).not.toContain(t);
  }
  return own;
}

/** design §18: every seat but `player` has no line of this kind at all (not only not the same words). */
function othersLack(s: GameState, player: PlayerId, kind: (l: RecapLine) => boolean) {
  for (const other of s.playerOrder.filter((p) => p !== player)) expect(lines(s, other).filter(kind), `${other}'s recap`).toEqual([]);
}

describe("the round recap (design §15.6)", () => {
  it("is the latest resolved round, or nothing before the first", () => {
    const s = game(4);
    expect(recapRound(viewFor(s, "p1"))).toBeNull();
    expect(recapRound(viewFor(play(s, {}), "p1"))).toBe(1);
  });

  it("a round with nothing to say has no lines (the panel shows one quiet line)", () => {
    // Everyone lay low: no rings, so nothing to cool; no raid, power or purchase.
    const s = play(game(4), {});
    for (const p of s.playerOrder) expect(lines(s, p)).toEqual([]);
  });

  it("a raid names its room and the coins seized, then Wanted's new level, for everyone (design §5.3, §5.4)", () => {
    const s = play(game(4), { p1: grab("vault", 3), p2: grab("vault", 3) });
    for (const p of s.playerOrder) expect(shared(lines(s, p))).toEqual(["Vault raided: 6 coins seized", "Wanted up to 1"]);
    expect(lines(s, "p3").find((l) => l.art === "wanted")).toMatchObject({ from: 0, to: 1 });
  });

  it("several raids in a round: one line each, then one Wanted line at the level after them (design §5.3)", () => {
    const s = play(game(6), { p1: grab("vault", 3), p2: grab("vault", 3), p3: grab("office", 2), p4: grab("office", 2), p5: grab("office", 2) });
    expect(shared(lines(s, "p6"))).toEqual(["Vault raided: 6 coins seized", "Office raided: 6 coins seized", "Wanted up to 2"]);
  });

  describe("Rooftop cooling, from the public bells only (design §5.6)", () => {
    it("names the room that dropped more than the 1 bulb every room drops", () => {
      // Office rang 2 → every room drops 1 → the Rooftop cools the hottest (the Office) to 0. The Lobby's 1 → 0 is the usual drop.
      const s = play(game(4), { p1: grab("office", 2), p3: grab("lobby", 1) });
      for (const p of s.playerOrder) expect(shared(lines(s, p))).toEqual(["Rooftop cooled the Office"]);
    });

    it("says how often when several Rooftop players cool the same room", () => {
      // The Vault rang 3 → 2; two Rooftop players cool it to 1, then 0.
      const s = play(game(4), { p1: grab("vault", 3), p2: grab("security", 0, { watch: "office" }) });
      expect(shared(lines(s, "p2"))).toEqual(["Rooftop cooled the Vault twice"]);
    });

    it("three Rooftop players on one room: three times", () => {
      // The Vault rang 4 → 3, then three Rooftop players cool it to 0.
      const s = play(game(5), { p1: grab("vault", 3), p2: grab("vault", 1) });
      expect(shared(lines(s, "p1"))).toEqual(["Rooftop cooled the Vault three times"]);
      expect(lines(s, "p1")[0]).toMatchObject({ art: "cool", room: "vault", from: 4, to: 0 });
    });

    it("names each room when Rooftop players cool different rooms", () => {
      // Office 2 + Lobby 1 + Vault 3 → 1, 0, 2: the first Rooftop player cools the Vault to 1, the second ties Office and Vault.
      // With this seed the tie goes to the Office.
      const s = play(game(6, [], undefined, "cool-0"), { p1: grab("vault", 3), p2: grab("office", 2), p3: grab("lobby", 1), p4: grab("security", 0, { watch: "lobby" }) });
      expect(shared(lines(s, "p4")).sort()).toEqual(["Rooftop cooled the Office", "Rooftop cooled the Vault"]);
    });

    it("says nothing when every bell was already at its last bulb or dark", () => {
      const s = play(game(4), { p1: grab("lobby", 1) });
      expect(lines(s, "p1")).toEqual([]);
    });

    it("leaves out a raided room (its bell resets) and a hidden bell", () => {
      // The Vault is raided; the Hacker hides the Office (rang 2), which the Rooftop then cools: nobody else can tell.
      const s = play(game(4, ["hacker"]), { p1: grab("lobby", 1, { ability: { kind: "hide", room: "office" } }), p2: grab("vault", 3), p3: grab("vault", 3), p4: grab("office", 2) });
      expect(shared(lines(s, "p4"))).toEqual(["Vault raided: 6 coins seized", "Wanted up to 1", "Bell hidden in the Office"]);
    });

    it("says nothing after a bust: no cooling ran (design §4.2 step 4)", () => {
      const s = play(game(6), { p1: grab("vault", 3), p2: grab("vault", 3), p3: grab("office", 2), p4: grab("office", 2), p5: grab("office", 2), p6: grab("lobby", 1) });
      // Two raids from 1 star make 3: a bust.
      const third = play(next(play(next(s), { p1: grab("lobby", 1) })), {});
      expect(third.phase.kind).not.toBe("ended");
      const bust = play(next(third), { p1: grab("vault", 3), p2: grab("vault", 3), p3: grab("lobby", 1) });
      expect(bust.phase.kind).toBe("ended");
      expect(shared(lines(bust, "p6")).filter((t) => t.startsWith("Rooftop"))).toEqual([]);
    });
  });

  describe("only you: your cameras (design §3.4)", () => {
    it("who was in the watched room and the coins taken there; nobody else sees it", () => {
      const s = play(game(4), { p1: grab("security", 0, { watch: "vault" }), p2: grab("vault", 3) });
      const own = privateTo(s, "p1");
      expect(mine(own)).toEqual(["Cameras: Ben in the Vault, 3 taken"]);
      expect(own.find((l) => l.only)).toMatchObject({ only: "cameras", art: "camera", room: "vault", players: ["p2"], taken: 3 });
      othersLack(s, "p1", (l) => l.only === "cameras" || l.art === "camera");
    });

    it("nobody there", () => {
      const s = play(game(4), { p1: grab("security", 0, { watch: "vault" }) });
      expect(mine(lines(s, "p1"))).toEqual(["Cameras: nobody in the Vault, 0 taken"]);
    });

    it("cameras offline when the watched room is blacked out; the Electrician's own line replaces the public power cut (design §11.1)", () => {
      let s = play(game(4, ["lookout", "lookout", "electrician"]), { p3: grab("lobby", 1, { ability: { kind: "blackout", room: "vault" } }) });
      expect(mine(privateTo(s, "p3"))).toEqual(["Cutting the power in the Vault next round"]);
      s = play(next(s), { p1: grab("security", 0, { watch: "vault" }), p2: grab("vault", 3) });
      expect(mine(privateTo(s, "p1"))).toEqual(["Cameras offline in the Vault"]);
      expect(lines(s, "p1").find((l) => l.only)?.art).toBe("offline");
      for (const p of ["p1", "p2", "p4"]) expect(shared(lines(s, p))).toContain("Power cut in the Vault");
      expect(shared(lines(s, "p3"))).not.toContain("Power cut in the Vault");
      expect(mine(lines(s, "p3"))).toEqual(["Your power cut in the Vault"]);
    });
  });

  describe("only you: your role's power (design §11.1)", () => {
    it("Lookout: who was in the extra room", () => {
      const s = play(game(4, ["lookout"]), { p1: grab("lobby", 1, { ability: { kind: "lookout", rooms: ["office"] } }), p3: grab("office", 2) });
      const own = privateTo(s, "p1");
      expect(mine(own)).toEqual(["Lookout: Cy in the Office"]);
      expect(own.find((l) => l.only)).toMatchObject({ art: "camera", room: "office", role: "lookout", players: ["p3"] });
    });

    it("Locksmith: the grab rang fewer; nothing when it grabbed nothing", () => {
      const s = play(game(4, ["locksmith"]), { p1: grab("office", 2) });
      expect(mine(privateTo(s, "p1"))).toEqual(["Your grab rang 1 fewer"]);
      expect(mine(lines(play(game(4, ["locksmith"]), {}), "p1"))).toEqual([]);
    });

    it("Detective: how many a player grabbed last round, in the round it was used", () => {
      let s = next(play(game(4, ["detective"]), { p2: grab("vault", 3) }));
      s = play(run(s, { type: "useAbility", player: "p1", ability: { kind: "detect", target: "p2" } }), {});
      expect(mine(privateTo(s, "p1"))).toEqual(["Ben grabbed 3 coins in round 1"]);
      othersLack(s, "p1", (l) => l.only !== undefined);
    });

    it("Auditor: the coins that reached the duffel from a room", () => {
      let s = next(play(game(4, ["auditor"]), { p2: grab("office", 2) }));
      s = play(run(s, { type: "useAbility", player: "p1", ability: { kind: "audit", room: "office" } }), {});
      expect(mine(privateTo(s, "p1"))).toEqual(["Audit: 2 coins to the duffel from the Office, round 1"]);
    });

    it("Hacker: the hidden bell's real count replaces the public '?' line; everyone else sees only the hidden bell", () => {
      const s = play(game(4, ["hacker"]), { p1: grab("lobby", 1, { ability: { kind: "hide", room: "vault" } }), p2: grab("vault", 3) });
      // Rang 3, then the usual drop and two Rooftop players: the real count after cooling (design §5.6).
      expect(mine(privateTo(s, "p1"))).toEqual(["You hid the Vault's bell: really 0 lit"]);
      othersLack(s, "p1", (l) => l.only !== undefined || l.role === "hacker");
      expect(shared(lines(s, "p1"))).toEqual([]);
      for (const p of ["p2", "p3", "p4"]) expect(shared(lines(s, p))).toEqual(["Bell hidden in the Vault"]);
    });

    it("a second copy on the same target: already done, not spent (design §11.4)", () => {
      const s = play(game(4, ["hacker", "hacker"]), { p1: grab("lobby", 1, { ability: { kind: "hide", room: "vault" } }), p2: grab("lobby", 1, { ability: { kind: "hide", room: "vault" } }) });
      const both = [...mine(lines(s, "p1")), ...mine(lines(s, "p2"))];
      expect(both).toContain("Already done by another copy: not spent");
      expect(both.filter((t) => t.startsWith("You hid"))).toHaveLength(1);
    });

    it("Priest: what the absolve set aside; its target is told, privately (design §11.1)", () => {
      let s = next(play(game(4, ["priest"]), { p2: { room: "vault", duffel: 0, pocket: 3 } }));
      s = play(s, { p1: grab("lobby", 1, { ability: { kind: "absolve", target: "p2" } }) });
      const own = privateTo(s, "p1");
      expect(mine(own)[0]).toMatch(/^You absolved Ben: \d+ coins? set aside$/);
      const target = privateTo(s, "p2");
      expect(mine(target)).toEqual([expect.stringMatching(/^Your sins were absolved: \d+ coins? taken$/)]);
      // Only the Priest sees the absolve, only its target the sins line; p3 and p4 see neither.
      for (const other of ["p3", "p4"]) expect(lines(s, other).filter((l) => l.only)).toEqual([]);
      othersLack(s, "p2", (l) => l.id === "absolved");
      othersLack(s, "p1", (l) => l.id.startsWith("absolve."));
    });

    it("Mole: the tip-off's ring is only the Mole's line; it leaves no public mark", () => {
      const s = play(game(4, ["mole"]), { p1: grab("lobby", 1, { ability: { kind: "ring", room: "office" } }) });
      expect(mine(privateTo(s, "p1"))).toEqual(["Your tip-off rang the Office"]);
      expect(lines(s, "p1")[0]).toMatchObject({ art: "role", role: "mole", room: "office" });
      othersLack(s, "p1", (l) => l.only !== undefined);
      for (const p of ["p2", "p3", "p4"]) expect(lines(s, p)).toEqual([]);
    });

    it("Fixer: the Fixer's line replaces the public reopened line", () => {
      let s = next(play(game(4, ["fixer"]), { p2: grab("vault", 3), p3: grab("vault", 3) }));
      s = play(s, { p1: grab("lobby", 1, { ability: { kind: "reopen", room: "vault" } }) });
      expect(mine(privateTo(s, "p1"))).toEqual(["You tore the tape off the Vault"]);
      expect(shared(lines(s, "p1"))).not.toContain("Vault reopens next round");
      for (const p of ["p2", "p3", "p4"]) expect(shared(lines(s, p))).toContain("Vault reopens next round");
    });

    it("Smooth Talker: nothing to report in a round", () => {
      expect(mine(lines(play(game(4, ["smoothTalker"]), { p1: grab("office", 2) }), "p1"))).toEqual([]);
    });
  });

  describe("perks: bought without a name; your own line instead of the public one (design §12)", () => {
    const buy = (s: GameState, perk: Record<string, unknown>) => run(s, { type: "buyPerk", player: "p1", perk } as PlayerCommand);

    it("Tail: set this round, the extra room's feed the next", () => {
      let s = play(buy(game(4, [], ["tail", "softShoes", "plantEvidence"]), { kind: "tail", room: "office" }), {});
      expect(mine(privateTo(s, "p1"))).toEqual(["Tail on the Office next round"]);
      expect(shared(lines(s, "p1"))).toEqual([]);
      for (const p of ["p2", "p3", "p4"]) expect(shared(lines(s, p))).toEqual(["Someone bought Tail"]);
      s = play(next(s), { p2: grab("office", 2) });
      expect(mine(privateTo(s, "p1"))).toEqual(["Tail: Ben in the Office"]);
    });

    it("Soft shoes: set this round, the next round's grab rang nothing", () => {
      let s = play(buy(game(4, [], ["tail", "softShoes", "plantEvidence"]), { kind: "softShoes" }), {});
      expect(mine(privateTo(s, "p1"))).toEqual(["Soft shoes on for next round"]);
      s = play(next(s), { p1: grab("office", 2) });
      expect(mine(privateTo(s, "p1"))).toEqual(["Soft shoes: your grab rang nothing"]);
      expect(shared(lines(s, "p2"))).toEqual([]); // nothing rang, nothing to cool
    });

    it("Blackout: the next round's power cut is your line, the public one for everyone else", () => {
      let s = play(buy(game(4, [], ["ballot", "blackout", "bail"]), { kind: "blackout", room: "vault" }), {});
      expect(mine(privateTo(s, "p1"))).toEqual(["Blackout: the Vault dark next round"]);
      s = play(next(s), {});
      expect(mine(privateTo(s, "p1"))).toEqual(["Your blackout in the Vault"]);
      expect(shared(lines(s, "p2"))).toEqual(["Power cut in the Vault"]);
    });

    it("Check ballot and Bail", () => {
      const ballot = play(buy(game(4, [], ["ballot", "blackout", "bail"]), { kind: "ballot", target: "p2" }), {});
      expect(mine(privateTo(ballot, "p1"))).toEqual(["You'll see Ben's next vote"]);
      expect(shared(lines(ballot, "p2"))).toEqual(["Someone bought Check ballot"]);
      const bail = play(buy(game(4, [], ["ballot", "blackout", "bail"]), { kind: "bail" }), {});
      expect(mine(privateTo(bail, "p1"))).toEqual(["Bail held for a shakedown"]);
      expect(shared(lines(bail, "p3"))).toEqual(["Someone bought Bail"]);
    });

    it("Plant evidence: who you put on the feeds", () => {
      const s = play(buy(game(4, [], ["tail", "softShoes", "plantEvidence"]), { kind: "plantEvidence", target: "p2", room: "vault" }), {});
      expect(mine(privateTo(s, "p1"))).toEqual(["Planted Ben on the Vault's feeds"]);
      expect(shared(lines(s, "p4"))).toEqual(["Someone bought Plant evidence"]);
    });

    it("two buyers of the same perk: each sees one public line (the other's) and their own", () => {
      let s = game(4, [], ["tail", "softShoes", "plantEvidence"]);
      s = run(s, { type: "buyPerk", player: "p1", perk: { kind: "softShoes" } }, { type: "buyPerk", player: "p2", perk: { kind: "softShoes" } });
      s = play(s, {});
      expect(lines(s, "p1").map((l) => [l.text, !!l.only])).toEqual([["Someone bought Soft shoes", false], ["Soft shoes on for next round", true]]);
      expect(shared(lines(s, "p3"))).toEqual(["Someone bought Soft shoes", "Someone bought Soft shoes"]);
    });
  });

  it("an Inside tip is yours alone (design §13)", () => {
    // With this seed round 2's card is an Inside tip: Ana learns Ben's role.
    let s = createGame({ ...config(4, "tip-0"), eventsEnabled: true });
    s = play(next(play(s, {})), {});
    expect(mine(privateTo(s, "p1"))).toEqual(["Inside tip: Ben is the Lookout"]);
    expect(lines(s, "p1").find((l) => l.only)).toMatchObject({ art: "tip", only: "you", players: ["p2"] });
    // Ben (the subject) and everyone else get no tip line.
    othersLack(s, "p1", (l) => l.art === "tip" || l.only !== undefined);
  });

  it("each line's \"i\" states the rule at this game's own numbers, never who (design §15.6, §18)", () => {
    // A game with its own alarm: 4 bulbs, taped off 3 rounds, busted at 2 stars.
    const s = play(createGame({ ...config(4), contentOverrides: { alarm: { bulbs: 4, tapedRounds: 3, bustStars: 2 } } }), { p1: grab("vault", 3), p2: grab("vault", 3) });
    const [raid, wanted] = lines(s, "p3").map((l) => infoText(l.info)!.text);
    expect(raid).toBe("The bell rang past its 4th bulb: grabs there were seized and it's taped off 3 rounds.");
    expect(wanted).toBe("Every raid adds a Wanted star; two stars bust the crew.");
    // The tips name no player.
    for (const p of s.playerOrder) for (const l of lines(s, p)) for (const n of NAMES.slice(0, 4)) expect(infoText(l.info)!.text).not.toMatch(new RegExp(`\\b${n}\\b`));
  });

  it("public lines come first, then yours", () => {
    const s = play(game(4), { p1: grab("security", 0, { watch: "vault" }), p2: grab("vault", 3), p3: grab("vault", 3) });
    expect(lines(s, "p1").map((l) => !!l.only)).toEqual([false, false, true]);
  });
});

// design §15.6: no line kind without its "why". Runs after the tests above have read every kind.
describe("the recap's InfoTips", () => {
  it("are one short sentence each, at most 20 words (owner)", () => {
    for (const t of Object.values(recapTipsFor(BANK_JOB))) expect(t.text.split(/\s+/).length, t.name).toBeLessThanOrEqual(20);
  });

  it("cover every line kind the tests produced", () => {
    expect([...kinds].sort()).toEqual(
      expect.arrayContaining(["camera/cameras/recap", "camera/perk/perk", "camera/power/role", "cool/public/recap", "cut/perk/perk", "cut/power/role", "cut/public/recap", "hidden/public/recap", "offline/cameras/recap", "perk/perk/perk", "perk/public/perk", "raid/public/recap", "reopen/public/recap", "role/power/recap", "role/power/role", "role/you/recap", "tip/you/recap", "wanted/public/recap"]),
    );
  });
});
