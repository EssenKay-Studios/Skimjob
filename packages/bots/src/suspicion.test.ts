// The bots' suspicion is what the bot learned itself, over real (scripted) engine
// games read through viewFor only. design §19.3
import { describe, expect, it } from "vitest";
import { applyEvent, PUBLIC, viewFor, type GameState, type PlayerId } from "@skimjob/engine";
import { learned, suspicion } from "./suspicion";
import { game, round } from "./testkit";

const scoresOf = (s: GameState, viewer: PlayerId) => suspicion(viewFor(s, viewer));

describe("suspicion — design §19.3", () => {
  it("starts at zero for everyone else", () => {
    expect([...scoresOf(game(3), "ana")].sort()).toEqual([
      ["ben", 0],
      ["carl", 0],
    ]);
  });
});

// The testkit's rooms: Vault 6 coins, Office 4, Lobby 2; `pocket` of a full grab is pocketed.
describe("what the bot learned itself moves its suspicion — design §19.3", () => {
  const learnedBy = (s: GameState, viewer: PlayerId) => Object.fromEntries(learned(viewFor(s, viewer)));
  const lobby = { room: "lobby" };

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
});
