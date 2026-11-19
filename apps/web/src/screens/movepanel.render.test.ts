// The move panel on real views. design §3.2, §11.1
import { type RoleId } from "@skimjob/content";
import { viewFor, type GameConfig, type PlayerView } from "@skimjob/engine";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createGame } from "../game/deal.testkit";
import { MovePanel, type MoveDraft } from "./MovePanel";

const NO_DRAFT: MoveDraft = { wanted: 0, pocket: 0, watch: null, powerRooms: [], powerPlayer: null };

const config = (n = 5): GameConfig => ({
  seed: "move-panel",
  players: Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `P${i + 1}`, isBot: i > 0 })),
  job: "bank",
  eventsEnabled: false,
  voteVisibility: "hiddenThenRevealed",
});
const viewAs = (role: RoleId): PlayerView => viewFor(createGame(config(), [role]), "p1");
const html = (view: PlayerView, room: string | null = null) =>
  renderToStaticMarkup(createElement(MovePanel, { view, round: 1, timers: [], offset: 0, send: async () => ({ ok: true as const }), pick: { room, draft: NO_DRAFT, setDraft: () => {} } }));

describe("the move panel", () => {
  it("with no room picked: no room buttons, \"Tap a room on the bank.\" and no coins yet (design §15.6)", () => {
    const out = html(viewAs("detective"));
    expect(out).not.toContain('aria-label="Rooms"');
    expect(out).toContain("Tap a room on the bank.");
    expect(out).toContain("Round 1 · Pick your room");
    expect(out).not.toContain("data-pile");
    expect(out).toContain("Pick a room");
  });

  it("names the room tapped on the bank, with no room row or Change, the bags and the previews (design §3.2, §5.2)", () => {
    const out = html(viewAs("detective"), "office");
    expect(out).toContain("Round 1 · Office");
    expect(out).toContain("Grab from Office");
    expect(out).not.toContain(">Change<");
    expect(out).toContain('data-pile="duffel"');
    // A fresh move holds nothing yet: the bags and the bell show with 0 coins grabbed.
    expect(out).toContain("Bell: 0 of 5 lit");
    expect(out).toContain("Nothing from you goes to the share.");
    expect(out).toContain('move__lock" disabled=""'); // design §3.2: Lock it in waits for 1 coin in a bag
  });

  it("says what a missed deadline does; in Learn the game there is no deadline to miss (design §3.3, §14; owner, 19 Nov)", () => {
    expect(html(viewAs("detective"), "office")).toContain("Miss the deadline and you lie low on the Rooftop, grabbing nothing.");
    const learn = viewFor(createGame({ ...config(4), ruleset: "learn" }, ["detective"]), "p1");
    const out = html(learn, "office");
    expect(out).toContain("No clock: take your time.");
    expect(out).not.toContain("Miss the deadline");
  });

  it("has no coins to grab in Security or on the Rooftop (design §3.1)", () => {
    const out = html(viewAs("detective"), "rooftop");
    expect(out).toContain("No coins to grab here.");
    expect(out).not.toContain("data-pile");
  });

  it("warns that the bank may run short (design §3.2) only when it may", () => {
    const v = viewAs("detective");
    expect(html(v)).not.toContain("may run short");
    expect(html({ ...v, bank: 14 })).toContain("The bank may run short this round: grabs can be cut (14 coins left).");
  });

  it("shows the role's power with its targets, and none for a role without one (design §11.1)", () => {
    const hacker = html(viewAs("hacker"));
    expect(hacker).toContain("Your power · Hacker");
    expect(hacker).toContain('data-power-room="vault"');
    const priest = html(viewAs("priest"));
    expect(priest).toContain("Your power · Priest");
    expect(priest).toContain("P2");
    expect(html(viewAs("detective"))).not.toContain("Your power");
  });

  it("gives the Fixer nothing to pick until a room is taped off (design §5.3)", () => {
    expect(html(viewAs("fixer"))).toContain("No room to use it on right now.");
    expect(html({ ...viewAs("fixer"), taped: { vault: 3 } })).toContain('data-power-room="vault"');
  });

  it("says which rooms are closed and why (design §5.3)", () => {
    expect(html({ ...viewAs("detective"), taped: { vault: 3 } })).toContain("Vault: Taped off through round 3");
  });

  it("once locked in, the move is final: what you grabbed and the round's countdown, no lock button (design §3.2, §15.6)", () => {
    const v = viewAs("detective");
    const out = html({ ...v, me: { ...v.me, move: { room: "vault", duffel: 2, pocket: 1 } } });
    expect(out).toContain("Round 1 · Vault");
    expect(out).toContain("Grabbed from Vault: 2 to the duffel, 1 in your pocket.");
    expect(out).not.toContain("move__lock");
    expect(out).not.toContain("data-pile");
    expect(out).not.toMatch(/change|update/i);
    const timed = renderToStaticMarkup(
      createElement(MovePanel, { view: { ...v, me: { ...v.me, move: { room: "rooftop", duffel: 0, pocket: 0 } } }, round: 1, timers: [{ key: "round:1", dueAt: Date.now() + 134_000, lengthMs: 200_000, pausedAt: null }], offset: 0, send: async () => ({ ok: true as const }), pick: { room: null, draft: NO_DRAFT, setDraft: () => {} } }),
    );
    expect(timed).toContain("Grabbed from Rooftop: no coins here.");
    expect(timed).toContain("countdown__bar");
    expect(timed).toContain("round ends in");
  });
});
