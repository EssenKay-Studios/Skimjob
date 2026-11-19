// Render checks for the case board (design §15.4, §15.6; #378).
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SeatLook } from "../game/board";
import { LEAD_KIND_NAMES, NO_LEADS } from "../game/caseBoard";
import { FIXTURE } from "../game/caseBoard.fixture";
import type { PinsChannel } from "../game/notes";
import { FLAGS } from "../flags";
import { CaseBoard } from "./CaseBoard";
import { PanelExpanded } from "./GameShell";

const crew: ReadonlyMap<string, SeatLook> = new Map(["Ana", "Ben", "Cy", "Dot", "Ev", "Fin"].map((name, i) => [`p${i + 1}`, { name, look: i, bot: false, tag: name.slice(0, 2) }]));
const pins = (list: string[], ready = true): PinsChannel => ({ pins: list, ready, error: null, set: () => {} });
const honesty = { reached: 30, taken: 36, line: 2 / 3 };
const board = (data = FIXTURE, p = pins([])) => createElement(CaseBoard, { data, me: "p1", crew, pins: p, honesty, shareable: new Set([41]), share: async () => null });
const html = (data = FIXTURE, p = pins([])) => renderToStaticMarkup(board(data, p));
const css = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");

describe("the most likely liar (design §15.4)", () => {
  it("names them with their points, every reason line by line, and the runner-up", () => {
    const out = html();
    expect(out).toContain("Most likely liar · from all leads and your marks");
    expect(out).toContain("Ben · 3 points");
    expect(out).toContain('<span class="cb__pts">+1</span>Said Security in R4; you saw Ben in the Office.');
    expect(out).toContain('<span class="cb__pts">+1</span>R3: you marked Ben Liar.');
    expect(out).toContain("Next: Fin 1 · Cy −1");
  });

  it("names nobody with nothing above 0", () => {
    const none = html(NO_LEADS);
    expect(none).toContain("Nobody yet.");
    expect(none).toContain("Nothing yet.");
  });
});

describe("player chips (design §15.4)", () => {
  it("show the ⚠ count and your ✓ / ✗ tally, never a pin count, and never you", () => {
    const out = html();
    expect(out).toContain('aria-label="Ben, 2 warnings, marked Liar 1, Trusted 0"');
    expect(out).toContain('aria-label="Cy, 0 warnings, marked Liar 0, Trusted 1"');
    expect(out).not.toContain("Ana, ");
    expect(out).not.toContain("cb__pinct");
    expect(out.match(/class="cb__badge cb__liar"/g)).toHaveLength(1);
    expect(out.match(/class="cb__badge cb__trusted"/g)).toHaveLength(1);
  });
});

describe("Who says where and Coins by round (design §15.4)", () => {
  beforeEach(() => void (FLAGS.whoSaysWhere = true));
  afterEach(() => void (FLAGS.whoSaysWhere = false));

  it("is off by its feature flag for now: no grid, the chart still there (owner, 19 Nov)", () => {
    FLAGS.whoSaysWhere = false;
    const out = html();
    expect(out).not.toContain('aria-label="Who says where"');
    expect(out).toContain('aria-label="Coins by round"');
  });

  it("draws the grid: one row per player, your own take in your row, rings, ⚠ and marks", () => {
    const out = html();
    expect(out).toContain('role="group" aria-label="Who says where"');
    expect(out).toContain('aria-label="You, round 3: say the Vault, took 3 · 2+1 pkt"');
    expect(out).toContain('aria-label="Ben, round 4: says Security, was with you, doesn&#x27;t add up"');
    expect(out).toContain('aria-label="Ben, round 3: says Security, doesn&#x27;t add up, you marked Liar"');
    expect(out).toContain("2 · 2 duffel");
  });

  it("puts Who says where right after Coins by round, not at the top (owner, 19 Nov)", () => {
    const out = html();
    const at = (label: string) => out.indexOf(`aria-label="${label}"`);
    expect(at("Coins by round")).toBeGreaterThan(-1);
    expect(at("Who says where")).toBeGreaterThan(at("Coins by round"));
    expect(at("Who says where")).toBeLessThan(at("Leads"));
  });

  it("draws Coins by round with the numbers in their segments, the honesty so far and the bank", () => {
    const out = html();
    expect(out).toContain('aria-label="Round 4: 11 taken, 8 reached the duffel, 3 missing"');
    expect(out).toContain("Honesty so far 30 of 36 (83%)");
    expect(out).toContain("Bank 80 → 44");
  });
});

describe("evidence rows and pins (design §15.3, §15.4)", () => {
  it("is a round chip, the title with its ⚠, a summary, an open arrow and one pin; facts folded until opened", () => {
    const out = html({ ...FIXTURE, played: 0 });
    expect(out).toContain('<span class="cb__round num">R4</span>');
    expect(out).toContain('aria-label="Doesn&#x27;t add up"');
    expect(out).toContain('<span class="cb__summary">11 taken · 8 reached the duffel</span>');
    expect(out).toContain('aria-expanded="false"');
    expect(out).not.toContain("has-warning");
    expect(out).not.toContain("The bell rang 2 times");
  });

  it("groups Pinned by player, then nobody yet, with the same rows", () => {
    expect(html()).not.toContain('aria-label="Pinned"');
    const out = html(FIXTURE, pins(["r4.room.office:p2", "r4.room.vault"]));
    expect(out).toContain('role="group" aria-label="Pinned"');
    expect(out).toContain("On Ben · 1");
    expect(out).toContain("Not on anyone yet · 1");
    expect(out).toContain('aria-label="Pinned on Ben: Office"');
    expect(out).toContain('aria-label="Pinned on nobody yet: Vault"');
    expect(out).toContain("Only you");
  });

  it("holds pins back until they have loaded", () => {
    expect(html(FIXTURE, pins([], false))).toMatch(/class="cb__pin"[^>]*disabled/);
  });

  it("keeps ids unique when two boards are drawn", () => {
    const two = renderToStaticMarkup(createElement("div", null, board(), board()));
    const ids = [...two.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]!);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("the round picker (design §10, §15.4, #245)", () => {
  it("is All, then a button per round up to the cap; the latest picked and tagged, the rest of the cap disabled", () => {
    const out = html();
    const btns = [...out.matchAll(/<button type="button" class="cb__rbtn num"([^>]*)>(\d+)(<span class="cb__latest"> latest<\/span>)?<\/button>/g)];
    expect(btns.map((m) => m[2])).toEqual(Array.from({ length: 12 }, (_, i) => `${i + 1}`));
    expect(btns.map((m) => m[1]!.includes("disabled"))).toEqual(Array.from({ length: 12 }, (_, i) => i >= 4));
    expect(btns.map((m) => !!m[3])).toEqual(Array.from({ length: 12 }, (_, i) => i === 3));
    // Opened on round 4: only its leads.
    expect(out).toContain("3 coins went missing");
    expect(out).not.toContain("Black market");
  });
});

describe("the expanded laptop panel (#378)", () => {
  const wide = () => renderToStaticMarkup(createElement(PanelExpanded.Provider, { value: true }, board()));

  it("flows into two columns: players and leads on the left, the round picker, its card and Coins by round on the right (owner, 19 Nov)", () => {
    const out = wide();
    expect(out).toContain('class="panel cb is-wide"');
    expect(css("./caseboard.css")).toMatch(/\.cb\.is-wide \.cb__cols \{[^}]*grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1fr\);/);
    const [left, right] = out.split('<div class="cb__col">').slice(1);
    for (const label of ["Most likely liar", "Players", "Leads"]) expect(left, label).toContain(`aria-label="${label}`);
    for (const label of ["Round", "Coins by round"]) expect(right, label).toContain(`aria-label="${label}"`);
    expect(right).not.toContain('aria-label="Leads"');
  });

  it("keeps the round buttons on one scrolling row, as on phones and the side panel (owner, 19 Nov)", () => {
    expect(wide()).toContain('<div class="cb__picker" role="group" aria-label="Round">');
    expect(css("./caseboard.css")).not.toContain("is-wrapped");
  });

  it("fits the grid to the panel when the flag turns it on", () => {
    FLAGS.whoSaysWhere = true;
    expect(wide()).toContain('class="ag is-fit"');
    FLAGS.whoSaysWhere = false;
  });
});

describe("the board's place and look (design §15.6, ui-style)", () => {
  it("is the game shell's Case panel; it never injects HTML", () => {
    expect(css("../screens/Game.tsx")).toMatch(/id: "case"[\s\S]{0,200}<CaseBoard/);
    for (const f of ["./CaseBoard.tsx", "./AlibiGrid.tsx", "./CoinsByRound.tsx", "../game/caseBoard.ts"]) expect(css(f), f).not.toMatch(/dangerouslySetInnerHTML|innerHTML/);
  });

  it("sits on manila with no frame at a max width; only the players row and the grid scroll sideways in the narrow column (#344)", () => {
    expect(css("./CaseBoard.tsx")).not.toMatch(/<SketchFrame|holes|\btape\b/);
    const cb = css("./caseboard.css");
    expect(cb).toMatch(/\.cb \{[^}]*max-width: 720px;[^}]*background: var\(--manilla\);/);
    expect(cb).toMatch(/\.cb__players \{[^}]*overflow-x: auto;/);
    expect(css("./alibigrid.css")).toMatch(/\.ag \{[^}]*overflow-x: auto;/);
  });

  it("has a name and colour tokens for every lead kind (#245)", () => {
    const theme = css("../theme.css");
    for (const k of Object.keys(LEAD_KIND_NAMES)) {
      expect(theme).toMatch(new RegExp(`--lead-${k}: #[0-9a-f]{6};`));
      expect(theme).toMatch(new RegExp(`--lead-${k}-l: #[0-9a-f]{6};`));
    }
  });
});
