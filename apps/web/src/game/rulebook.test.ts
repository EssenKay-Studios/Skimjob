// The "This game" rulebook (§13, §20) and endings, from real engine views.
import { BANK_JOB, ROOM_TEXT, EVENTS, EVENT_CHANCE, TERMS } from "@skimjob/content";
import { createGame, viewFor, type GameConfig } from "@skimjob/engine";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EndingNote } from "../components/Reveal";
import { Rulebook } from "../components/Rulebook";
import { endingText } from "./reveal";
import { eventsNote, numberRows } from "./rulebook";

const config = (extra: Partial<GameConfig> = {}): GameConfig => ({
  seed: "rulebook-test",
  players: Array.from({ length: 4 }, (_, i) => ({ id: `p${i + 1}`, name: i === 0 ? "Ana" : `${i}B`, isBot: i > 0 })),
  job: "bank",
  eventsEnabled: false,
  ...extra,
});
const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);
/** The text as React escapes it in markup. */
const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/'/g, "&#x27;").replace(/"/g, "&quot;");

describe("the This game rulebook — design §13, §15.6, §20", () => {
  const game = (extra: Partial<GameConfig> = {}) => viewFor(createGame(config(extra)), "p1");

  it("lists the events only when the game has them, with the §13 chance", () => {
    expect(html(createElement(Rulebook, { view: game() }))).not.toContain("Lockdown");
    const ui = html(createElement(Rulebook, { view: game({ eventsEnabled: true }) }));
    for (const e of Object.values(EVENTS)) expect(ui).toContain(`${e.name}</b>`);
    expect(ui).toContain(eventsNote);
    expect(eventsNote).toBe(`from round 2 · ${EVENT_CHANCE.in} in ${EVENT_CHANCE.of}`);
  });

  it("reads every number from content and the game's overrides (5th bulb, Wanted 3, honesty ⅔)", () => {
    const rows = Object.fromEntries(numberRows(game()).map((r) => [r.label, r.value]));
    expect(rows).toEqual({
      Bank: `${4 * BANK_JOB.bank.coinsPerPlayer} coins (${BANK_JOB.bank.coinsPerPlayer} a player)`,
      Rounds: `up to ${BANK_JOB.roundCap}`,
      Bell: "5 bulbs; a ring past the 5th is a raid",
      Raid: `seized grab, closed ${BANK_JOB.alarm.tapedRounds} rounds, Wanted +1`,
      Wanted: "3 stars is a bust",
      "Honesty line": "⅔ of what's taken",
    });
    // A game with other numbers shows them: the tips and the rulebook never say "4th" or "3" by hand.
    const odd = numberRows(game({ contentOverrides: { alarm: { bulbs: 6 } } }));
    expect(odd.find((r) => r.label === "Bell")!.value).toBe("6 bulbs; a ring past the 6th is a raid");
    expect(odd.find((r) => r.label === "Wanted")!.value).toBe("3 stars is a bust");
  });

  it("lists only the rooms in play, with their §20.1 lines (design §15.6)", () => {
    const v = game();
    const ui = html(createElement(Rulebook, { view: v }));
    expect(v.rooms.length).toBeGreaterThan(0);
    for (const id of v.rooms) {
      expect(ui, id).toContain(`${BANK_JOB.rooms[id]!.name}</b>`);
      expect(ui, id).toContain(esc(ROOM_TEXT[id]!));
    }
    for (const [id, room] of Object.entries(BANK_JOB.rooms)) if (!v.rooms.includes(id)) expect(ui, id).not.toContain(`${room.name}</b>`);
  });

  it("each room shows its bell icon between its name and its info icon: a bell, the Rooftop's cooling bulb, Security's crossed-out bulb (owner, 19 Nov)", () => {
    const ui = html(createElement(Rulebook, { view: game() }));
    const row = (name: string) => ui.slice(ui.indexOf(`${name}</b>`), ui.indexOf("</div>", ui.indexOf(`${name}</b>`)));
    const kind = (name: string) => row(name).match(/class="bell-kind" role="img" aria-label="([^"]+)"/)?.[1];
    expect(kind("Rooftop")).toBe("No bell: it cools the hottest bell");
    expect(kind("Security")).toBe("No bell: it never rings");
    for (const name of ["Lobby", "Office", "Vault"]) expect(kind(name), name).toBe("Its bell rings with every coin");
    for (const name of ["Rooftop", "Security", "Lobby"]) expect(row(name).indexOf("bell-kind"), name).toBeLessThan(row(name).indexOf('aria-label="About'));
  });

  it("reads the Terms from the game's own numbers, not content's defaults", () => {
    const ui = html(createElement(Rulebook, { view: game({ contentOverrides: { alarm: { bulbs: 6, bustStars: 4 } } }) }));
    expect(ui).toContain("A ring past the 6th bulb");
    expect(ui).toContain("Four is a bust.");
    expect(ui).not.toContain("Three is a bust");
    expect(ui).not.toContain("past the 5th bulb");
  });

  it("has the Terms glossary", () => {
    const ui = html(createElement(Rulebook, { view: game() }));
    for (const t of Object.values(TERMS)) expect(ui).toContain(esc(t.text));
  });

  it("never shows 'More in This game' inside itself", () => {
    expect(html(createElement(Rulebook, { view: game() }))).not.toContain("More in This game");
  });
});

describe("endings — design §8", () => {
  it("says how it ended and marks a failure with no winner as a loss", () => {
    expect(endingText({ result: "success", winners: ["p1"] })).toEqual({ title: "Job done: honest enough, and no bust", badge: "Biggest stash", loss: false });
    expect(endingText({ result: "failed", reason: "bust", winners: [] })).toMatchObject({ badge: "Wins over the Rooftop", loss: true });
    expect(endingText({ result: "failed", reason: "theft", winners: [] })).toMatchObject({ title: "Sunk by theft: too many coins went missing", loss: true });
  });

  it("doesn't call a bust with a Rooftop winner a loss", () => {
    expect(endingText({ result: "failed", reason: "bust", winners: ["p2"] })).toMatchObject({ title: "Busted. Only the Rooftop gets away", badge: "Wins over the Rooftop", loss: false });
    const note = (winners: string[]) => renderToStaticMarkup(createElement(EndingNote, { outcome: { result: "failed", reason: "bust", winners }, name: (id: string) => (id === "p1" ? "You" : id === "p2" ? "Ben" : "Cy") }));
    expect(note(["p2"])).toContain("Ben wins over the Rooftop.");
    expect(note(["p2"])).not.toContain("loss");
    expect(note(["p1", "p3"])).toContain("You and Cy win over the Rooftop.");
    expect(note([])).toContain("The ranking is marked as a loss.");
  });
});
