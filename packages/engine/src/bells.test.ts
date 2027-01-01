// Bells, raids, the bust and cooling. core §5
import { BANK_JOB } from "@skimjob/content";
import { describe, expect, it } from "vitest";
import { createGame } from "./setup";
import { crewFor } from "./overrides";
import { all, coinsInGame, config, game, kept, last, move, play, refusal, reveal, run, timeout, totals, vote } from "./play.testkit";

describe("bulbs — core §5.1", () => {
  it("bodies minus 1 at every crew size, hired hands included", () => {
    const bulbs = Object.keys(BANK_JOB.crews).map((n) => crewFor(config(Number(n))).bulbs);
    expect(bulbs).toEqual([8, 7, 9, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
  });

  it("each body lights one, whatever it takes; the Rooftop has no bell", () => {
    const s = reveal(game(5), [["vault", 3], "vault", "security", "rooftop", "lobby"]);
    expect(s.bells).toEqual({ vault: 2, office: 0, lobby: 1, security: 1, depositBoxes: 0, serverRoom: 0 });
  });
});

describe("raids — core §5.2", () => {
  // 4 bodies, 3 bulbs: all 4 in one room raid it.
  const raided = reveal(game(4), [["vault", 3], "vault", "vault", "vault"]);

  it("all bulbs lit is safe; one body more is a raid", () => {
    const safe = reveal(game(4), ["vault", "vault", "vault", "lobby"]);
    expect([safe.bells.vault, safe.wanted]).toEqual([3, 0]);
    expect(all(raided, "roomRaided")).toEqual([
      { type: "roomRaided", visibility: { kind: "public" }, round: 1, room: "vault", players: ["p0", "p1", "p2", "p3"], lost: 12, closedThrough: 3, wanted: 1 },
    ]);
  });

  it("the round's coins leave the game, duffel and pocket, and count for nothing in honesty (core §6.2)", () => {
    expect([raided.bank, raided.lost, totals(raided), kept(raided)]).toEqual([64 - 12, 12, [0, 0, 0, 0], [0, 0, 0, 0]]);
    expect(raided.honesty).toEqual({ handedIn: 0, taken: 0 });
    expect(all(raided, "coinsTaken").map((e) => [e.duffel, e.pocket, e.lost])).toEqual([[0, 0, 3], [0, 0, 3], [0, 0, 3], [0, 0, 3]]);
    expect(coinsInGame(raided)).toBe(64);
  });

  it("with fewer than 2 players left to vote the round settles at once", () => {
    expect(raided.phase).toEqual({ kind: "move", round: 2 });
    expect(all(raided, "votesRevealed")).toEqual([]);
  });

  // Round 1 lights 2 bulbs in the Vault and cools 1; round 2's 3 bodies there raid it.
  const hot = play(game(5, { alarm: { bulbs: 3 } }), ["vault", "vault", "lobby", "lobby", "office"]);
  const partial = reveal(hot, [["vault", 3], "vault", "vault", ["office", 1], "lobby"]);

  it("adds to the bulbs already lit, and resets the bell", () => {
    expect(hot.bells.vault).toBe(1);
    expect(last(partial, "roomRaided").players).toEqual(["p0", "p1", "p2"]);
    // The 9 lost coins are in the raid, not in the round's count. core §3.3
    expect(last(partial, "coinsCounted")).toMatchObject({ taken: 3, handedIn: 2, bank: hot.bank - 9 - 3 });
    expect(partial.bells.vault).toBe(0);
  });

  it("raided players can't vote or be voted for; the others can, and they end the step", () => {
    expect(partial.raided).toEqual(["p0", "p1", "p2"]);
    expect(refusal(partial, { type: "castVote", player: "p0", round: 2, target: "p3" })).toMatch(/you were raided/);
    expect(refusal(partial, { type: "castVote", player: "p4", round: 2, target: "p0" })).toMatch(/was raided/);
    const done = run(partial, { type: "castVote", player: "p4", round: 2, target: "p3" }, { type: "castVote", player: "p3", round: 2, target: null });
    expect([done.phase, done.raided]).toEqual([{ kind: "move", round: 3 }, []]);
    expect(kept(done)).toEqual([0, 0, 0, 0, 0]);
  });

  it("closes the room for the next 2 rounds", () => {
    let s = vote(partial); // round 3
    for (const round of [3, 4]) {
      expect([s.round, s.closed]).toEqual([round, { vault: 4 }]);
      expect(refusal(s, move("p0", "vault"))).toMatch(/Vault is closed/);
      s = play(s, ["office", "lobby", "serverRoom", "rooftop", "rooftop"]);
    }
    expect([s.round, s.closed]).toEqual([5, {}]);
    expect(run(s, move("p0", "vault")).moves.p0?.room).toBe("vault");
  });

  it("each raided room adds a star, in one round too", () => {
    const s = reveal(game(4, { alarm: { bulbs: 1 } }), ["vault", "vault", "office", "office"]);
    expect(all(s, "roomRaided").map((e) => [e.room, e.wanted])).toEqual([["vault", 1], ["office", 2]]);
  });
});

describe("the bust — core §5.3", () => {
  const bust = (last4: Parameters<typeof reveal>[1]) => {
    // p3 leads on the Rooftop's side after a kept 3; then two rooms raid at once.
    const s = play(game(6, { alarm: { bulbs: 1, bustStars: 2, coolPerRound: 9 } }), [["vault", 3], ["office", 2], ["lobby", 1], "rooftop", "rooftop", "rooftop"]);
    return reveal(s, last4);
  };

  it("ends the game at once, and only the Rooftop can win: the highest total there", () => {
    const s = bust(["vault", "rooftop", "rooftop", "vault", "office", "office"]);
    expect(s.phase.kind).toBe("ended");
    expect(last(s, "gameEnded").outcome).toMatchObject({ result: "failed", reason: "bust", endedBy: "bust", escapees: ["p1", "p2"], winners: ["p1"] });
    // p0 has the highest total, but was in the Vault.
    expect(last(s, "gameEnded").outcome.ranking[0]).toMatchObject({ player: "p0", kept: 3 });
    // Nothing of a bust's round is counted or settled: its coins stay in the bank, but for the raids'.
    expect([all(s, "coinsCounted").length, all(s, "roundSettled").length, s.bank]).toEqual([1, 1, 96 - 6 - 10]);
    expect(coinsInGame(s)).toBe(96);
  });

  it("everyone tied at the top of the Rooftop wins", () => {
    const s = bust(["vault", "vault", "office", "rooftop", "rooftop", "office"]);
    expect(last(s, "gameEnded").outcome.winners).toEqual(["p3", "p4"]);
  });

  it("nobody on the Rooftop, nobody wins", () => {
    const s = bust(["vault", "vault", "office", "office", "lobby", "lobby"]);
    expect(last(s, "gameEnded").outcome).toMatchObject({ reason: "bust", escapees: [], winners: [] });
  });

  it("the shipped bust line is 3 stars", () => {
    let s = createGame(config(6, { alarm: { bulbs: 1 } }));
    s = reveal(s, ["vault", "vault", "office", "office", "rooftop", "rooftop"]);
    expect([s.wanted, s.phase.kind]).toEqual([2, "vote"]);
    s = reveal(vote(s), ["lobby", "lobby", "rooftop", "rooftop", "rooftop", "rooftop"]);
    expect([s.wanted, s.phase.kind]).toEqual([3, "ended"]);
  });
});

describe("cooling — core §5.4", () => {
  it("every bell loses 1, plus 1 for every body on the Rooftop, and never goes below 0", () => {
    const full = { alarm: { bulbs: 20 } };
    expect(play(game(6, full), ["vault", "vault", "vault", "vault", "office", "lobby"]).bells).toMatchObject({ vault: 3, office: 0, lobby: 0 });
    expect(play(game(6, full), ["vault", "vault", "vault", "vault", "office", "rooftop"]).bells).toMatchObject({ vault: 2, office: 0 });
    const s = play(game(7, full), ["vault", "vault", "vault", "vault", "rooftop", "rooftop", "rooftop"]);
    expect(s.bells.vault).toBe(0);
  });

  it("a missed move cools too (core §3.1)", () => {
    const s = timeout(run(game(5, { alarm: { bulbs: 20 } }), move("p0", "vault"), move("p1", "vault"), move("p2", "vault"), move("p3", "vault")));
    expect(timeout(timeout(s)).bells.vault).toBe(4 - 2);
  });
});
