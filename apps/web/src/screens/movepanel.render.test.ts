// The move panel on real views. core §3.1; design §3.2
import { createGame, viewFor, type GameConfig, type PlayerView } from "@skimjob/engine";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HiredHands, MovePanel, type MoveDraft } from "./MovePanel";

const NO_DRAFT: MoveDraft = { pocket: 0, watch: null };

const config = (n = 5): GameConfig => ({
  seed: "move-panel",
  players: Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `P${i + 1}`, isBot: i > 0 })),
  job: "bank",
  eventsEnabled: false,
});
const viewOf = (): PlayerView => viewFor(createGame(config()), "p1");
const html = (view: PlayerView, room: string | null = null) =>
  renderToStaticMarkup(createElement(MovePanel, { view, round: 1, timers: [], offset: 0, send: async () => ({ ok: true as const }), pick: { room, draft: NO_DRAFT, setDraft: () => {} } }));

describe("the move panel", () => {
  it("with no room picked: no room buttons, \"Tap a room on the bank.\" and no coins yet (design §15.6)", () => {
    const out = html(viewOf());
    expect(out).not.toContain('aria-label="Rooms"');
    expect(out).toContain("Tap a room on the bank.");
    expect(out).toContain("Round 1 · Pick your room");
    expect(out).not.toContain("data-pile");
    expect(out).toContain("Pick a room");
  });

  it("names the room tapped on the bank, with no room row or Change, every coin of the room in the duffel and the previews (core §3.1; design §5.2)", () => {
    const out = html(viewOf(), "office");
    expect(out).toContain("Round 1 · Office");
    expect(out).toContain("Lock it in");
    expect(out).toContain("2 coins here");
    expect(out).not.toContain(">Change<");
    expect(out).toContain('data-pile="duffel"');
    expect(out).toContain('aria-label="2 in the duffel"');
    expect(out).toContain('aria-label="0 in your pocket"');
    expect(out).toContain("Bell: 0 of 5 lit, your move adds 2");
    expect(out).toContain("Your 2 duffel coins add about 0.4 to each share.");
    expect(out).not.toContain('move__lock" disabled=""');
  });

  it("says what a missed deadline does; in Learn the game there is no deadline to miss (design §3.3, §14; owner, 19 Nov)", () => {
    expect(html(viewOf(), "office")).toContain("Miss the deadline and you lie low on the Rooftop, taking nothing.");
    const learn = viewFor(createGame({ ...config(4), ruleset: "learn" }), "p1");
    const out = html(learn, "office");
    expect(out).toContain("No clock: take your time.");
    expect(out).not.toContain("Miss the deadline");
  });

  it("has no coins in Security or on the Rooftop (core §2)", () => {
    const out = html(viewOf(), "rooftop");
    expect(out).toContain("No coins here");
    expect(out).not.toContain("data-pile");
  });

  it("warns that the bank may run short (design §3.2) only when it may", () => {
    const v = viewOf();
    expect(html(v)).not.toContain("may run short");
    expect(html({ ...v, bank: 14 })).toContain("The bank may run short this round: grabs can be cut (14 coins left).");
  });

  it("says which rooms are closed and why (design §5.3)", () => {
    expect(html({ ...viewOf(), taped: { vault: 3 } })).toContain("Vault: Taped off through round 3");
  });

  it("gives each hired hand its own row of rooms (core §8)", () => {
    const rooms = [{ id: "office", name: "Office" }, { id: "rooftop", name: "Rooftop" }];
    const out = renderToStaticMarkup(createElement(HiredHands, { rooms, hands: ["office", null], onPlace: () => {} }));
    expect(out.match(/role="group"/g)).toHaveLength(2);
    expect(out.match(/aria-pressed="true"/g)).toHaveLength(1);
  });

  it("once locked in, the move is final: what you grabbed and the round's countdown, no lock button (design §3.2, §15.6)", () => {
    const v = viewOf();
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
