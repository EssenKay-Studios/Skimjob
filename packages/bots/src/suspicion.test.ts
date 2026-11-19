// The bots' suspicion is the case board's liar score plus what the bot learned
// itself, over real (scripted) engine games read through viewFor only. design §15.4, §19.3
import { describe, expect, it } from "vitest";
import { applyEvent, caseData, liarOf, PUBLIC, privateTo, viewFor, type GameState, type PlayerId } from "@skimjob/engine";
import { learned, mostSuspicious, suspicion } from "./suspicion";
import { closeAlibi, closeResult, emergencyMeeting, game, round, run } from "./testkit";

const scoresOf = (s: GameState, viewer: PlayerId) => suspicion(viewFor(s, viewer));

describe("suspicion is the board's liar score — design §15.4, §19.3", () => {
  it("starts at zero for everyone else", () => {
    expect([...scoresOf(game(3), "ana")].sort()).toEqual([
      ["ben", 0],
      ["carl", 0],
    ]);
  });

  it("an alibi that contradicts my own sighting is one ⚠, one point — design §15.4 Seen elsewhere", () => {
    // Ana and Ben were both in the Vault; Ben claims the Rooftop (a Lobby claim would show to all now: its bell stayed dark).
    const s = round(game(3), { ana: { room: "vault" }, ben: { room: "vault", pocket: 4, alibi: "rooftop" }, carl: { room: "office" } });
    const scores = scoresOf(s, "ana");
    expect(scores.get("ben")).toBeGreaterThanOrEqual(1);
    expect(scores.get("carl")).toBe(0);
    expect(mostSuspicious(scores)?.player).toBe("ben");
    // Carl saw nothing, so the same lie fools him.
    expect(scoresOf(s, "carl").get("ben")).toBe(0);
  });

  it("with nothing learned beyond the board, it is the board exactly: same points, same most likely liar", () => {
    const s = round(game(4), {
      ana: { room: "security", watch: "vault" },
      ben: { room: "vault", alibi: "office" },
      carl: { room: "lobby", alibi: "vault" },
      dee: { room: "office" },
    });
    const view = viewFor(s, "ana");
    const board = caseData(view);
    expect(Object.fromEntries(suspicion(view))).toEqual(Object.fromEntries(board.scores.map((x) => [x.player, x.points])));
    expect(mostSuspicious(suspicion(view))?.player).toBe(liarOf(board)?.player);
  });

  it("its own trust marks count: Liar +1, Trusted −1 — design §10.3, §15.4", () => {
    const s = closeAlibi(round(game(3), { ana: { room: "office" }, ben: { room: "vault" }, carl: { room: "lobby" } }));
    const marked = run(s, { type: "markAlibi", player: "ana", round: 1, target: "ben", mark: "liar" }, { type: "markAlibi", player: "ana", round: 1, target: "carl", mark: "trusted" });
    const scores = scoresOf(marked, "ana");
    expect([scores.get("ben"), scores.get("carl")]).toEqual([1, -1]);
    // Secret to the marker: nobody else's suspicion moves.
    expect(scoresOf(marked, "ben").get("carl")).toBe(0);
  });
});

// The testkit's rooms: Vault 6 coins, Office 4, Lobby 2; `pocket` of a full grab is pocketed.
describe("what the bot learned itself moves its suspicion — design §15.4, §19.3", () => {
  const learnedBy = (s: GameState, viewer: PlayerId) => Object.fromEntries(learned(viewFor(s, viewer)));
  const lobby = { room: "lobby" };

  it("Detective: a grab the room they said can't give is a point; a grab it can give is none — design §11.1", () => {
    // Ben grabs 6 in the Vault and says the Lobby (2 coins); Carl says the Vault from the Rooftop (0 grabbed); Dee tells the truth.
    const s = closeResult(round(game(4, { ana: "detective" }), { ana: lobby, ben: { room: "vault", alibi: "lobby" }, carl: { room: "rooftop", alibi: "vault" }, dee: { room: "office" } }));
    const detect = (target: PlayerId) => learnedBy(run(s, { type: "useAbility", player: "ana", ability: { kind: "detect", target } }), "ana");
    expect(detect("ben")).toEqual({ ben: 1 });
    expect(detect("carl")).toEqual({ carl: 1 });
    expect(detect("dee")).toEqual({});
    // It adds to the board's score, and nobody else learns it.
    const after = run(s, { type: "useAbility", player: "ana", ability: { kind: "detect", target: "carl" } });
    expect(suspicion(viewFor(after, "ana")).get("carl")).toBe((caseData(viewFor(after, "ana")).scores.find((x) => x.player === "carl")?.points ?? 0) + 1);
    expect(learnedBy(after, "dee")).toEqual({});
  });

  it("Auditor: fewer coins in the duffel than one from each player placed in the room is shared between them — design §11.1", () => {
    const audit = (plan: Parameters<typeof round>[1]) =>
      learnedBy(run(closeResult(round(game(4, { ana: "auditor" }), plan)), { type: "useAbility", player: "ana", ability: { kind: "audit", room: "office" } }), "ana");
    // Ben alone in the Office pockets all 4: nothing reached the duffel from it.
    expect(audit({ ana: lobby, ben: { room: "office", pocket: 4 }, carl: lobby, dee: lobby })).toEqual({ ben: 1 });
    // Ben pockets all, Carl (no alibi: a fact) hands in: one hand-in missing between the two.
    expect(audit({ ana: lobby, ben: { room: "office", pocket: 4 }, carl: { room: "office", alibi: null }, dee: lobby })).toEqual({});
    expect(audit({ ana: lobby, ben: { room: "office", pocket: 4 }, carl: { room: "office", pocket: 4, alibi: null }, dee: lobby })).toEqual({ ben: 1, carl: 1 });
    // A skim that still hands coins in is not shown by the count: coins per room are not public (§15.4).
    expect(audit({ ana: lobby, ben: { room: "office", pocket: 2 }, carl: lobby, dee: lobby })).toEqual({});
    // Its own hand-in there is not theirs.
    expect(audit({ ana: { room: "office" }, ben: { room: "office", pocket: 4 }, carl: lobby, dee: lobby })).toEqual({ ben: 1 });
  });

  it("the Audit card's counts are read the same way, by everyone; a raided room tells nothing — design §13, §5.3", () => {
    const s = round(game(4), { ana: lobby, ben: { room: "office", pocket: 4 }, carl: lobby, dee: { room: "vault" } });
    const card = applyEvent(s, { type: "auditReport", visibility: PUBLIC, round: 1, duffel: { vault: 6, office: 0, lobby: 4, security: 0, rooftop: 0 } });
    expect(learnedBy(card, "ana")).toEqual({ ben: 1 });
    expect(learnedBy(card, "dee")).toEqual({ ben: 1 });
    const raided = applyEvent(card, { type: "roomRaided", visibility: PUBLIC, round: 1, room: "office", seized: 4, closedThrough: 3, wanted: 1 });
    expect(learnedBy(raided, "ana")).toEqual({});
  });

  it("Security's coin count: coins that went missing in the watched room are on the players seen there — design §3.4, §7.4", () => {
    const watch = { room: "security", watch: "vault" };
    // 3 went missing and only 2 coins were taken outside the Vault, so at least 1 was pocketed in it.
    expect(learnedBy(round(game(4), { ana: watch, ben: { room: "vault", pocket: 3 }, carl: lobby, dee: { room: "rooftop" } }), "ana")).toEqual({ ben: 1 });
    // The missing coins can all be the Lobby's: the count shows nothing against Ben.
    expect(learnedBy(round(game(4), { ana: watch, ben: { room: "vault" }, carl: { room: "lobby", pocket: 2 }, dee: { room: "rooftop" } }), "ana")).toEqual({});
    // With the room's duffel count (the Audit card) the missing coins are exact: 6 taken, 5 handed in.
    const skim = round(game(4), { ana: watch, ben: { room: "vault", pocket: 1 }, carl: { room: "office", pocket: 3 }, dee: { room: "rooftop" } });
    expect(learnedBy(skim, "ana")).toEqual({});
    expect(learnedBy(applyEvent(skim, { type: "auditReport", visibility: PUBLIC, round: 1, duffel: { vault: 5, office: 1, lobby: 0, security: 0, rooftop: 0 } }), "ana")).toEqual({ ben: 1 });
  });

  it("a shakedown: dirty is a point against them, clean a point for them — design §9.6", () => {
    const shake = (pocket: number) => {
      let s = emergencyMeeting(round(game(4), { ana: lobby, ben: { room: "vault", pocket }, carl: lobby, dee: lobby }), "ana");
      for (const id of ["ana", "carl", "dee"]) s = run(s, { type: "castVote", player: id, vote: { kind: "shakedown", target: "ben" } });
      s = run(s, { type: "advance", deadline: { kind: "closeMeeting", meetingId: s.meeting?.id } });
      return s.phase.kind === "shakedownPending" ? run(s, { type: "advance", deadline: { kind: "resolveShakedown", meetingId: s.phase.meetingId } }) : s;
    };
    expect(learnedBy(shake(4), "carl").ben).toBe(1);
    expect(learnedBy(shake(0), "carl").ben).toBe(-1);
  });

  it("Priest: an absolve that found nothing clears them; what it took is already back, so it adds nothing — design §11.1", () => {
    const absolve = (pocket: number) =>
      learnedBy(round(run(game(4, { ana: "priest" }), { type: "submitMove", player: "ana", move: { room: "lobby", duffel: 2, pocket: 0, ability: { kind: "absolve", target: "ben" } } }), { ben: { room: "vault", pocket }, carl: lobby, dee: lobby }), "ana");
    expect(absolve(0)).toEqual({ ben: -1 });
    expect(absolve(4)).toEqual({});
  });

  it("Inside tip: a role claim that isn't the role the card showed is a point — design §13", () => {
    const tipped = applyEvent(game(4, { ben: "mole" }), { type: "insideTip", visibility: privateTo("ana"), player: "ana", round: 2, subject: "ben", role: "mole" });
    expect(learnedBy(tipped, "ana")).toEqual({});
    expect(learnedBy(run(tipped, { type: "claimRole", player: "ben", role: "locksmith" }), "ana")).toEqual({ ben: 1 });
    expect(learnedBy(run(tipped, { type: "claimRole", player: "ben", role: "mole" }), "ana")).toEqual({});
  });
});
