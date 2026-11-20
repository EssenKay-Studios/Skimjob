// Render checks for "This round"'s recap (design §15.6): a list with one sticker per line, public
// lines on the paper and yours in the "Only you" band (design §11.1), and one quiet line when empty.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { SeatLook } from "../game/board";
import { QUIET_ROUND, type RecapLine } from "../game/recap";
import { RoundRecap } from "./RoundRecap";

const CREW: ReadonlyMap<string, SeatLook> = new Map([["p2", { name: "Ben", look: 1, bot: false, tag: "Be" }]]);
const html = (lines: readonly RecapLine[]) => renderToStaticMarkup(createElement(RoundRecap, { round: 3, lines, crew: CREW }));

describe("the round recap", () => {
  it("is a labelled list: public lines plain, yours in the Only you band with whose line it is", () => {
    const out = html([
      { id: "raid", art: "raid", text: "Vault raided: 5 coins seized" },
      { id: "cams", art: "camera", only: "cameras", players: ["p2"], text: "Cameras: Ben in the Vault, 5 taken" },
      { id: "tip", art: "tip", only: "you", text: "Inside tip: Ben is the Mole" },
    ]);
    expect(out).toMatch(/^<ul class="recap" aria-label="What round 3 did">/);
    expect(out.match(/<li /g)).toHaveLength(3);
    expect(out.match(/class="recap-art recap-art--/g)).toHaveLength(3);
    expect(out.match(/class="power-note"/g)).toHaveLength(2);
    expect(out).toContain("Only you · your cameras");
    expect(out).toContain("Only you</span>"); // something said only to you: no "· your …"
    expect(out).not.toContain("Vault raided: 5 coins seized</span></span></div>");
    // The stickers are decorative; the named player's avatar sits beside the text, which names them.
    expect(out).toMatch(/class="recap-art recap-art--raid" aria-hidden="true"/);
    expect(out).toContain('class="recap__who" aria-hidden="true"');
    expect(out).toContain("Ben");
  });

  it("shows one quiet line for a round with nothing to list", () => {
    const out = html([]);
    expect(out.match(/<li /g)).toHaveLength(1);
    expect(out).toContain(QUIET_ROUND);
    expect(out).toContain("recap-art--quiet");
  });

  it("uses theme tokens only and never injects HTML (UI rules)", () => {
    for (const f of ["./RoundRecap.tsx", "./round-recap.css", "../art/RecapArt.tsx", "../art/recap-art.css", "../game/recap.ts"]) {
      const src = readFileSync(new URL(f, import.meta.url), "utf8");
      expect(src, f).not.toMatch(/dangerouslySetInnerHTML|innerHTML|#[0-9a-f]{3,6}\b|rgba?\(/i);
    }
  });
});
