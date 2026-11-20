// Render checks for "This round"'s recap (design §15.6): a list with one sticker per line, public
// lines on the paper and yours in the "Only you" band (design §11.1), and one quiet line when empty.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BANK_JOB } from "@skimjob/content";
import { describe, expect, it } from "vitest";
import type { SeatLook } from "../game/board";
import { QUIET_ROUND, type RecapLine } from "../game/recap";
import { RoundRecap } from "./RoundRecap";

const CREW: ReadonlyMap<string, SeatLook> = new Map([["p2", { name: "Ben", look: 1, bot: false, tag: "Be" }]]);
const html = (lines: readonly RecapLine[]) => renderToStaticMarkup(createElement(RoundRecap, { round: 3, lines, crew: CREW, bulbs: 5, bustStars: 3 }));

describe("the round recap", () => {
  it("is a labelled list: public lines plain, yours in the Only you band with whose line it is", () => {
    const out = html([
      { id: "raid", art: "raid", room: "vault", info: { kind: "recap", id: "raid", alarm: BANK_JOB.alarm }, text: "Vault raided: 5 coins seized" },
      { id: "cams", art: "camera", room: "vault", only: "cameras", players: ["p2"], taken: 5, info: { kind: "recap", id: "security", alarm: BANK_JOB.alarm }, text: "Cameras: Ben in the Vault, 5 taken" },
      { id: "tip", art: "tip", only: "you", info: { kind: "recap", id: "insideTip", alarm: BANK_JOB.alarm }, text: "Inside tip: Ben is the Mole" },
    ]);
    expect(out).toMatch(/^<ul class="recap" aria-label="What round 3 did">/);
    expect(out.match(/<li /g)).toHaveLength(3);
    expect(out.match(/class="recap-scene recap-scene--/g)).toHaveLength(3);
    expect(out.match(/class="power-note"/g)).toHaveLength(2);
    expect(out).toContain("Only you · your cameras");
    expect(out).toContain("Only you</span>"); // something said only to you: no "· your …"
    expect(out).not.toContain("Vault raided: 5 coins seized</span></span></div>");
    // The scenes are decorative (the text names it all): the raid draws the Vault, the cameras put Ben in frame with the coins taken.
    expect(out).toMatch(/class="recap-scene recap-scene--raid" aria-hidden="true"/);
    expect(out).toContain('fill="var(--art-wall-vault)"');
    expect(out).toMatch(/recap-scene__coins.*<b class="num">5<\/b>/);
    expect(out).toMatch(/recap-scene__crooks.*aria-label="Ben/);
    // Avatars sit beside the text only for lines without a camera frame.
    expect(out).not.toContain("recap__who");
  });

  it("a camera frame holds at most three crooks, else two and \"+N\", so it fits a phone's 92 px scene", () => {
    const crew = new Map(Array.from({ length: 12 }, (_, i) => [`p${i + 1}`, { name: `P${i + 1}`, look: i, bot: false, tag: `P${i + 1}` }] as const));
    const frame = (n: number) => {
      const players = Array.from({ length: n }, (_, i) => `p${i + 2}`);
      const out = renderToStaticMarkup(createElement(RoundRecap, { round: 3, lines: [{ id: "c", art: "camera", room: "vault", only: "cameras", players, taken: 9, info: { kind: "recap", id: "security", alarm: BANK_JOB.alarm }, text: "Cameras" }], crew, bulbs: 5, bustStars: 3 }));
      const crooks = /<span class="recap-scene__crooks">(.*?)<\/span>/.exec(out)![1]!;
      return { avatars: (crooks.match(/class="crook-avatar"/g) ?? []).length, more: /recap-scene__more">\+(\d+)</.exec(crooks)?.[1] ?? null };
    };
    expect(frame(3)).toEqual({ avatars: 3, more: null });
    expect(frame(4)).toEqual({ avatars: 2, more: "2" });
    // The most a 12-seat game can see: 11.
    expect(frame(11)).toEqual({ avatars: 2, more: "9" });
  });

  it("ends every line with an \"i\" named for it, that says why it happened (design §15.6)", () => {
    const out = html([
      { id: "raid", art: "raid", room: "vault", info: { kind: "recap", id: "raid", alarm: BANK_JOB.alarm }, text: "Vault raided: 5 coins seized" },
      { id: "sold", art: "perk", perk: "softShoes", info: { kind: "perk", id: "softShoes" }, text: "Someone bought Soft shoes" },
      { id: "look", art: "camera", room: "office", role: "lookout", only: "power", info: { kind: "role", id: "lookout" }, text: "Lookout: Ben in the Office" },
    ]);
    expect(out.match(/class="infotip__btn"/g)).toHaveLength(3);
    expect(out).toContain('aria-label="About: Vault raided: 5 coins seized"');
    expect(out).toContain('aria-label="About: Someone bought Soft shoes"');
    expect(out).toContain('aria-label="About: Lookout: Ben in the Office"');
  });

  it("shows one quiet line for a round with nothing to list", () => {
    const out = html([]);
    expect(out.match(/<li /g)).toHaveLength(1);
    expect(out).toContain(QUIET_ROUND);
    expect(out).toContain("recap-scene--quiet");
  });

  it("uses theme tokens only and never injects HTML (UI rules)", () => {
    for (const f of ["./RoundRecap.tsx", "./round-recap.css", "../art/RecapArt.tsx", "../art/recap-art.css", "../game/recap.ts"]) {
      const src = readFileSync(new URL(f, import.meta.url), "utf8");
      expect(src, f).not.toMatch(/dangerouslySetInnerHTML|innerHTML|#[0-9a-f]{3,6}\b|rgba?\(/i);
    }
  });
});
