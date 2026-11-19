// The case board adapter over real engine views (design §15.4, §18): leads, ⚠,
// the liar score, the alibi grid, coins by round and stable pin ids, all from viewFor() alone.
import { handleCommand, viewFor, type GameConfig, type GameState, type Move, type PlayerCommand, type PlayerView, type SystemCommand } from "./index";
import { describe, expect, it } from "vitest";
import { caseData, caseText, liarOf, liarScores } from "./caseBoard";
import { createGame } from "./deal.testkit";

const config: GameConfig = {
  seed: "case-leads",
  players: ["Sam", "Ava", "Ben", "Cleo", "Dev"].map((name, i) => ({ id: `p${i + 1}`, name, isBot: false })),
  job: "bank",
  eventsEnabled: false,
  voteVisibility: "hiddenThenRevealed",
  contentOverrides: null,
};

function run(state: GameState, ...commands: (PlayerCommand | SystemCommand)[]): GameState {
  for (const c of commands) {
    const r = handleCommand(state, c);
    if (!r.ok) throw new Error(`${c.type}: ${r.reason}`);
    state = r.state;
  }
  return state;
}
const move = (player: string, m: Move): PlayerCommand => ({ type: "submitMove", player, move: m });

/**
 * Round 1: you (p1, Lookout) sit in Security watching the Vault; Ava and Dev
 * grab in the Vault, Ben in the Office, Cleo `cleo`. In the alibi window Ben
 * says the Vault and Dev says Security; the rest post none, so as it closes
 * they are shown in their real rooms.
 */
function game(roles: string[], cleo: Move): GameState {
  let s = createGame(config, roles);
  s = run(
    s,
    move("p1", { room: "security", duffel: 0, pocket: 0, watch: "vault" }),
    move("p2", { room: "vault", duffel: 1, pocket: 0 }),
    move("p3", { room: "office", duffel: 1, pocket: 0 }),
    move("p4", cleo),
    move("p5", { room: "vault", duffel: 1, pocket: 0 }),
    { type: "advance", deadline: { kind: "round", round: 1 } },
  );
  return run(
    s,
    { type: "postAlibi", player: "p3", round: 1, room: "vault" },
    { type: "postAlibi", player: "p5", round: 1, room: "security" },
    { type: "advance", deadline: { kind: "alibi", round: 1 } },
  );
}
const ROLES = ["lookout", "detective", "hacker", "mole", "fixer"];
const view = (s: GameState) => viewFor(s, "p1");

describe("the case board adapter — design §15.4", () => {
  const data = caseData(view(game(ROLES, { room: "lobby", duffel: 1, pocket: 0 })));
  const lead = (id: string) => data.leads.find((l) => l.id === id)!;

  it("gathers a room's facts into one lead with each trust level", () => {
    const vault = lead("r1.room.vault");
    expect(vault.title).toBe("Vault");
    expect(vault.bell).toBe(true);
    expect(vault.facts.map((f) => f.trust)).toEqual(expect.arrayContaining(["fact", "seen", "said"]));
    expect(vault.facts.map((f) => f.text)).toEqual(expect.arrayContaining(["The bell rang 2 times (2 lit).", "Round 1, on the cameras: Ava and Dev in the Vault, 2 coins taken."]));
    expect(vault.summary).toBe("rang 2 · seen Ava, Dev · claimed Ben");
    expect(vault.names).toEqual(expect.arrayContaining(["p2", "p3", "p5"]));
  });

  it("gives each lead its kind from what it is about (#245)", () => {
    const kindOf = (id: string) =>
      id === "end" ? "end" : id.startsWith("m.") ? "meeting" : /^r\d+\.room\./.test(id) ? "room" : { crew: "crew", event: "round", haul: "missing", wanted: "wanted", market: "market" }[id.split(".")[1]!];
    expect(data.leads.map((l) => [l.id, l.kind])).toEqual(data.leads.map((l) => [l.id, kindOf(l.id)]));
    expect(lead("r1.room.vault").kind).toBe("room");
    expect(lead("r1.haul").kind).toBe("missing");
  });

  it("fires Seen elsewhere and Not seen from the alibis (owner, 13 Nov)", () => {
    const warnings = data.leads.flatMap((l) => l.warnings.map((w) => [l.id, w.kind, w.names.join()]));
    expect(warnings).toEqual([
      ["r1.room.vault", "seenElsewhere", "p5"],
      ["r1.room.vault", "notSeen", "p3"],
      // Ava's "no alibi" fact and Ben's alibi count them in the Vault, with Dev seen there: three ring at least 3, it rang 2.
      ["r1.room.vault", "tooQuiet", "p2,p5,p3"],
      // You sat in Security yourself, where Dev says he was.
      ["r1.room.security", "notSeen", "p5"],
    ]);
  });

  it("shows each \"no alibi\" as a fact in that player's real room — design §10", () => {
    const facts = (id: string) => lead(id).facts.filter((f) => f.text.includes("no alibi")).map((f) => [f.text, f.trust]);
    expect(facts("r1.room.vault")).toEqual([["Ava had no alibi: in the Vault, round 1", "fact"]]);
    expect(facts("r1.room.lobby")).toEqual([["Cleo had no alibi: in the Lobby, round 1", "fact"]]);
    expect(facts("r1.room.security")).toEqual([["You had no alibi: in Security, round 1", "fact"]]);
  });

  it("shows your own marks, the latest of each, on the room the alibi named — design §10", () => {
    const s = run(
      game(ROLES, { room: "lobby", duffel: 1, pocket: 0 }),
      { type: "markAlibi", player: "p1", round: 1, target: "p5", mark: "trusted" },
      { type: "markAlibi", player: "p1", round: 1, target: "p5", mark: "liar" },
      { type: "markAlibi", player: "p1", round: 1, target: "p3", mark: "trusted" },
      { type: "markAlibi", player: "p1", round: 1, target: "p4", mark: "liar" },
      { type: "markAlibi", player: "p1", round: 1, target: "p4", mark: null },
    );
    const marks = caseData(view(s)).leads.flatMap((l) => l.facts.filter((f) => f.trust === "mark").map((f) => [l.id, f.text]));
    expect(marks).toEqual([
      ["r1.room.vault", "You trust Ben's alibi: the Vault, round 1"],
      ["r1.room.security", "Dev lied about Security, round 1"],
    ]);
    // Secret to you: nobody else's board shows them.
    const ava = caseData(viewFor(s, "p2")).leads.flatMap((l) => l.facts.filter((f) => f.trust === "mark"));
    expect(ava).toEqual([]);
  });

  it("scores the most likely liar from the ⚠, with every reason, newest first — design §15.4", () => {
    const [top, next] = data.scores;
    expect(top).toEqual({
      player: "p5",
      points: 3,
      reasons: [
        { round: 1, points: 1, text: "Said Security in R1; you watched Security and didn't see Dev." },
        { round: 1, points: 1, text: "The Vault rang 2 times in R1; Ava, Dev and Ben there should ring at least 3." },
        { round: 1, points: 1, text: "Said Security in R1; you saw Dev in the Vault." },
      ],
    });
    expect(liarOf(data)?.player).toBe("p5");
    // The runner-up: Ben, with his Not seen and Too quiet.
    expect(next).toMatchObject({ player: "p3", points: 2 });
    // Never you, and everyone else is listed.
    expect(data.scores.map((x) => x.player).sort()).toEqual(["p2", "p3", "p4", "p5"]);
  });

  it("counts your marks: Liar +1 like a ⚠, Trusted −1 — design §10.3, §15.4", () => {
    const s = run(
      game(ROLES, { room: "lobby", duffel: 1, pocket: 0 }),
      { type: "markAlibi", player: "p1", round: 1, target: "p5", mark: "trusted" },
      { type: "markAlibi", player: "p1", round: 1, target: "p3", mark: "liar" },
      { type: "markAlibi", player: "p1", round: 1, target: "p4", mark: "trusted" },
    );
    const d = caseData(view(s));
    const score = (p: string) => d.scores.find((x) => x.player === p)!;
    expect(score("p5").points).toBe(2);
    expect(score("p3").points).toBe(3);
    expect(score("p3").reasons[0]).toEqual({ round: 1, points: 1, text: "R1: you marked Ben Liar." });
    expect(score("p4")).toEqual({ player: "p4", points: -1, reasons: [{ round: 1, points: -1, text: "R1: you trust Cleo's alibi." }] });
    expect(liarOf(d)?.player).toBe("p3");
    // Nobody above 0: no liar.
    expect(liarScores([], new Map([["1/p3", "trusted"]]), "p1", ["p1", "p2", "p3"], (p) => p)[0]).toMatchObject({ player: "p2", points: 0 });
    expect(liarOf({ scores: liarScores([], new Map([["1/p3", "trusted"]]), "p1", ["p1", "p2", "p3"], (p) => p) })).toBeNull();
  });

  it("builds Who says where: every seat, every round, as the card shows them — design §15.4", () => {
    const s = run(game(ROLES, { room: "lobby", duffel: 1, pocket: 0 }), { type: "markAlibi", player: "p1", round: 1, target: "p5", mark: "liar" });
    const grid = caseData(view(s)).grid;
    expect(grid.map((r) => r.player)).toEqual(["p1", "p2", "p3", "p4", "p5"]);
    const cell = (p: string) => grid.find((r) => r.player === p)!.cells[0]!;
    // Your own row: the "no alibi" fact, and what you took (private to you).
    expect(cell("p1")).toEqual({ round: 1, room: "security", kind: "fact", withYou: false, warned: false, mark: null, take: { room: "security", took: 0, duffel: 0, pocket: 0, seized: 0 } });
    expect(cell("p2")).toEqual({ round: 1, room: "vault", kind: "fact", withYou: false, warned: true, mark: null });
    expect(cell("p3")).toEqual({ round: 1, room: "vault", kind: "says", withYou: false, warned: true, mark: null });
    expect(cell("p5")).toEqual({ round: 1, room: "security", kind: "says", withYou: false, warned: true, mark: "liar" });
    // Others' rows never carry a take.
    expect(grid.filter((r) => r.player !== "p1").every((r) => r.cells.every((c) => c.take === undefined))).toBe(true);
    // Another seat's grid shows its own take, never yours.
    const ava = caseData(viewFor(s, "p2")).grid;
    expect(ava.find((r) => r.player === "p2")!.cells[0]!.take).toEqual({ room: "vault", took: 1, duffel: 1, pocket: 0, seized: 0 });
    expect(ava.find((r) => r.player === "p1")!.cells[0]!.take).toBeUndefined();
    expect(ava.find((r) => r.player === "p5")!.cells[0]!.mark).toBeNull();
  });

  it("rings who was with you in your own room — design §10.2", () => {
    const d = caseData(viewFor(game(ROLES, { room: "lobby", duffel: 1, pocket: 0 }), "p2"));
    // Ava was in the Vault with Dev; Dev says Security.
    const withAva = d.grid.filter((r) => r.cells[0]!.withYou).map((r) => r.player);
    expect(withAva).toEqual(["p5"]);
  });

  it("gives coins by round and the bank — design §7.4, §15.4", () => {
    const s = game(ROLES, { room: "lobby", duffel: 1, pocket: 0 });
    const d = caseData(view(s));
    const resolved = view(s).ledger.flatMap(({ event: e }) => (e.type === "roundResolved" ? [e] : []));
    expect(d.coins).toEqual(resolved.map((e) => ({ round: e.round, taken: e.taken, reached: e.taken - e.missing })));
    expect(d.bank.now).toBe(view(s).bank);
    expect(d.bank.start).toBe(view(s).bank + resolved.reduce((n, e) => n + e.taken, 0));
  });

  it("writes the board as text for an LLM bot, from its own view only — design §19.3", () => {
    const v = view(game(ROLES, { room: "lobby", duffel: 1, pocket: 0 }));
    const text = caseText(caseData(v), v);
    expect(text).toContain("- Dev: +3 (Said Security in R1; you watched Security and didn't see Dev.;");
    expect(text).toContain("- You: R1 Security (took 0: 0 duffel, 0 pocket) [no alibi]");
    expect(text).toContain("- Ben: R1 Vault [⚠]");
    expect(text).toMatch(/- R1: \d+ taken, \d+ reached the duffel, \d+ missing/);
  });

  it("keeps lead and fact ids stable as the game goes on, and unique", () => {
    let s = game(ROLES, { room: "lobby", duffel: 1, pocket: 0 });
    const before = caseData(view(s));
    s = run(s, { type: "advance", deadline: { kind: "result", round: 1 } });
    for (const p of ["p1", "p2", "p3", "p4", "p5"]) s = run(s, move(p, { room: "lobby", duffel: 1, pocket: 0 }));
    s = run(s, { type: "advance", deadline: { kind: "round", round: 2 } }, { type: "claimRole", player: "p2", role: "lookout" });
    const after = caseData(view(s));
    const ids = (d: typeof after) => d.leads.flatMap((l) => [l.id, ...l.facts.map((f) => `${f.id}=${f.text}`)]);
    expect(ids(after)).toEqual(expect.arrayContaining(ids(before)));
    const all = after.leads.flatMap((l) => [l.id, ...l.facts.map((f) => f.id)]);
    expect(new Set(all).size).toBe(all.length);
    // Ava claims your role, the only Lookout dealt: over-claimed, on the crew lead.
    expect(after.leads.find((l) => l.id === "r2.crew")?.warnings.map((w) => w.kind)).toEqual(["overClaimed"]);
  });

});

describe("power cuts — design §11.1, §18", () => {
  it("a lead's summary says \"Power cut in the Vault\", never a bare \"power cut\"", () => {
    const v = view(game(ROLES, { room: "lobby", duffel: 1, pocket: 0 }));
    const cut = { ...v, ledger: [...v.ledger, { seq: 9000, event: { type: "powerCut", visibility: { kind: "public" }, round: 1, room: "vault" } }] } as PlayerView;
    const leads = caseData(cut).leads;
    expect(leads.find((l) => l.id === "r1.room.vault")?.summary).toContain("Power cut in the Vault");
    for (const l of leads) expect(`${l.title} ${l.summary ?? ""}`).not.toMatch(/(?<!a )power cut(?! in the )/i);
  });
});

describe("your own power's line replaces the public one (owner, 19 Nov) — design §11.1, §15.4", () => {
  const withLedger = (v: PlayerView, extra: { seq: number; event: object }[], file: { seq: number; event: object }[]) =>
    ({ ...v, ledger: [...v.ledger, ...extra], caseFile: [...v.caseFile, ...file] }) as PlayerView;
  it("your blackout sits with the round it darkens, once; the crew's public line is the only one others get", () => {
    const v = view(game(ROLES, { room: "lobby", duffel: 1, pocket: 0 }));
    const pub = { seq: 9001, event: { type: "powerCut", visibility: { kind: "public" }, round: 2, room: "vault" } };
    const own = { seq: 9000, event: { type: "abilityResolved", visibility: { kind: "private", player: "p1" }, player: "p1", round: 1, ability: { kind: "blackout", room: "vault" } } };
    const lead = (d: PlayerView) => caseData(d).leads.find((l) => l.id === "r2.room.vault");
    expect(lead(withLedger(v, [pub], [own]))?.facts.map((f) => f.text)).toEqual(["Round 1: you cut the power in the Vault for round 2: nobody there is seen, its cameras are offline."]);
    expect(lead(withLedger(v, [pub], []))?.facts.map((f) => f.text)).toEqual(["Power cut in the Vault this round."]);
  });

  it("a blackout whose round never came (the game ended first) stays with the round it was used", () => {
    const v = view(game(ROLES, { room: "lobby", duffel: 1, pocket: 0 }));
    const own = { seq: 9000, event: { type: "abilityResolved", visibility: { kind: "private", player: "p1" }, player: "p1", round: 1, ability: { kind: "blackout", room: "vault" } } };
    const leads = caseData(withLedger(v, [], [own])).leads;
    expect(leads.find((l) => l.id === "r2.room.vault")).toBeUndefined();
    expect(leads.find((l) => l.id === "r1.room.vault")?.facts.map((f) => f.text)).toContain("Round 1: you cut the power in the Vault for round 2: nobody there is seen, its cameras are offline.");
  });

  it("the same for your hidden bell and your reopened room", () => {
    const v = view(game(ROLES, { room: "lobby", duffel: 1, pocket: 0 }));
    const reopenPub = { seq: 9101, event: { type: "roomReopened", visibility: { kind: "public" }, round: 1, room: "office" } };
    const reopenOwn = { seq: 9100, event: { type: "abilityResolved", visibility: { kind: "private", player: "p1" }, player: "p1", round: 1, ability: { kind: "reopen", room: "office" } } };
    const facts = caseData(withLedger(v, [reopenPub], [reopenOwn])).leads.find((l) => l.id === "r1.room.office")?.facts.map((f) => f.text) ?? [];
    expect(facts.filter((t) => /office/i.test(t))).toEqual(["Round 1: you tore the tape off the Office."]);
  });
});

describe("your own Plant evidence — design §12, §15.4", () => {
  it("isn't evidence: the feed sighting you planted gives no Seen elsewhere, and doesn't count in Too quiet", () => {
    const v = view(game(ROLES, { room: "lobby", duffel: 1, pocket: 0 }));
    // You put Dev on the Vault's cameras; the feed you watched shows him there.
    const planted: PlayerView = {
      ...v,
      ledger: [...v.ledger, { seq: 9001, event: { type: "perkSold", visibility: { kind: "public" }, round: 1, perk: "plantEvidence", cost: 3 } }],
      caseFile: [...v.caseFile, { seq: 9000, event: { type: "perkBought", visibility: { kind: "private", player: "p1" }, player: "p1", round: 1, perk: { kind: "plantEvidence", target: "p5", room: "vault" }, cost: 3 } }],
    } as PlayerView;
    const vault = caseData(planted).leads.find((l) => l.id === "r1.room.vault")!;
    expect(vault.warnings.filter((w) => w.names.includes("p5"))).toEqual([]);
    // Without Dev, Ava and Ben ring at least 2 and the Vault rang 2: only Ben's Not seen is left.
    expect(vault.warnings.map((w) => [w.kind, w.names.join()])).toEqual([["notSeen", "p3"]]);
  });
});

describe("leaks — design §18: the board uses only viewFor", () => {
  it("doesn't change when only hidden facts change (other players' roles and private feeds)", () => {
    // Ben and Cleo swap roles (the Exact list stays the same), and Cleo watches a different room from Security.
    const a = game(ROLES, { room: "security", duffel: 0, pocket: 0, watch: "office" });
    const b = game(["lookout", "detective", "mole", "hacker", "fixer"], { room: "security", duffel: 0, pocket: 0, watch: "lobby" });
    expect(a.log).not.toEqual(b.log);
    expect(caseData(view(a))).toEqual(caseData(view(b)));
  });

  it("never reads the end-of-game reveal", () => {
    const v = view(game(ROLES, { room: "lobby", duffel: 1, pocket: 0 }));
    const leaky = { ...v, reveal: { log: game(ROLES, { room: "lobby", duffel: 1, pocket: 0 }).log.map((event, seq) => ({ seq, event })) } } as unknown as PlayerView;
    expect(caseData(leaky)).toEqual(caseData(v));
  });
});
