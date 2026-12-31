// The end-of-game reveal's lines and render (M2-11): the timeline, the lies, who
// won and why. design §8, §15.5
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { RevealEnding, RevealSummary } from "@skimjob/engine";
import type { Snapshot } from "./snapshot";
import { Reveal } from "../components/Reveal";
import { sampleEvents } from "../../../../packages/engine/src/types/samples";
import { itemText, lieText, roundLies, whyText } from "./reveal";

const NAMES: Record<string, string> = { p1: "Ana", p2: "Ben", p3: "Cy" };
const ctx = { me: "p1", name: (p: string) => NAMES[p] ?? p };
const RAID = "Raid! The police hit the Vault in round 1 and seized 3 coins. It is taped off through round 3. Wanted 1.";

describe("reveal lines", () => {
  it("tell a timeline event as the case file would", () => {
    expect(itemText({ kind: "event", event: sampleEvents.roomRaided }, ctx)).toBe(RAID);
  });

  it("say who won and why (design §8)", () => {
    const base: RevealEnding = { result: "success", reason: null, topGroup: ["p1", "p2"], winners: ["p1", "p2"], why: "success" };
    expect(whyText(base, ctx)).toBe("Job done, so the top of the ranking wins: you and Ben.");
    // design §5.5: on a bust only the Rooftop gets away.
    expect(whyText({ ...base, result: "failed", reason: "bust", winners: ["p2"], why: "failedTopWins" }, ctx)).toBe("Busted. Only the Rooftop gets away. The biggest stash up there wins: Ben.");
    expect(whyText({ ...base, result: "failed", reason: "bust", winners: [], why: "failedNobody" }, ctx)).toContain("Nobody was on the Rooftop, so nobody wins");
    // design §8.4: a heist sunk by theft is won by nobody.
    expect(whyText({ ...base, result: "failed", reason: "theft", winners: [], why: "failedNobody" }, ctx)).toContain("so nobody wins: the ranking is a loss");
  });
});

describe("each round's lies — design §15.5, §18 board 5", () => {
  const move = (player: string, room: string, alibi: string | null) => ({ player, room, duffel: 1, pocket: 0, missed: false, alibi });
  const round = (moves: ReturnType<typeof move>[]) => ({ round: 3, card: null, moves, resolved: null, split: null, items: [], stashes: {} });

  it("lists the round's lies; a true alibi or none is no lie", () => {
    const r = round([move("p1", "vault", "vault"), move("p2", "office", "vault"), move("p3", "lobby", null)]);
    expect(roundLies(r).map((l) => lieText(l, ctx))).toEqual(["Ben said the Vault; really the Office."]);
    expect(lieText({ player: "p1", said: "security", real: "vault" }, ctx)).toBe("You said Security; really the Vault.");
    expect(roundLies(round([move("p2", "vault", "vault")]))).toEqual([]);
  });
});

describe("<Reveal>", () => {
  const seat = (player: string, place: number, winner: boolean) => ({ player, place, stash: 10 - place, topGroup: place === 1, winner });
  const summary: RevealSummary = {
    ending: { result: "failed", reason: "bust", topGroup: ["p2"], winners: ["p2"], why: "failedTopWins" },
    seats: [seat("p2", 1, true), seat("p1", 2, false), seat("p3", 3, false)],
    rounds: [
      {
        round: 1,
        card: null,
        moves: [{ player: "p2", room: "vault", duffel: 2, pocket: 4, missed: false, alibi: "lobby" }],
        resolved: { taken: 6, missing: 4 },
        split: { cut: 0, share: 0 },
        items: [{ kind: "event", event: sampleEvents.roomRaided }],
        stashes: { p1: 0, p2: 4, p3: 0 },
      },
      { round: 2, card: { id: "audit", room: null }, moves: [], resolved: null, split: null, items: [], stashes: { p1: 0, p2: 9, p3: 0 } },
    ],
  };
  // Round 1's card: Ben says the Lobby (he was in the Vault). Round 2, the last, had no alibi window.
  const card1: Snapshot = {
    round: 1,
    floors: [[{ id: "lobby", name: "Lobby", bell: 0, kind: "rings", raided: null, quiet: false, crooks: [{ player: "p2", kind: "says" }] }], [{ id: "vault", name: "Vault", bell: 3, kind: "rings", raided: null, quiet: false, crooks: [] }]],
    card: null,
    taken: 11,
    missing: 4,
    mine: null,
  };
  const html = renderToStaticMarkup(createElement(Reveal, { summary, ctx, looks: new Map(), cards: new Map([[1, card1]]), bulbs: 5, kept: new Map([["p2", 3]]), honesty: { reached: 7, taken: 11, line: 0.5 } }));

  it("opens every seat, marks the winner and voids the rest on a failure", () => {
    for (const name of ["Ben", "You", "Cy"]) expect(html).toContain(`<b>${name}</b>`);
    expect(html).toContain(">Winner<");
    expect(html.match(/reveal__void/g)).toHaveLength(2);
    expect(html).toContain("total over time: 4, 9");
    // core §6.2: the kept coins come out, beside the public rest of the total.
    expect(html).toMatch(/Public total<\/dt><dd class="num">6<.*?Kept, hidden until now<\/dt><dd class="num">3</);
    expect(html).toContain("line 50%");
  });

  it("shows the first round with the real room, the lie and the raid", () => {
    expect(html).toContain('aria-label="Round 1"');
    expect(html).toContain("Lies in round 1");
    expect(html).toContain("Ben said the Lobby; really the Vault.");
    expect(html).toContain(RAID);
  });

  // design §15.5, §18 board 5: the round's snapshot card told true replaces the plan replay.
  it("draws the round's card told true: the alibi stamped LIE, the liar ringed under \"really:\"", () => {
    expect(html).toContain("Round 1, the truth");
    expect(html).toMatch(/class="snap__stamp snap__stamp--lie">LIE</);
    expect(html).toMatch(/data-room="vault".*?really:<\/span><span class="snap__liar">/);
    expect(html).toContain("Went: Vault");
  });

  it("says the last round had no alibi window (design §10.1)", () => {
    const last = renderToStaticMarkup(createElement(Reveal, { summary: { ...summary, rounds: summary.rounds.slice(1) }, ctx, looks: new Map(), cards: new Map(), bulbs: 5, kept: new Map(), honesty: { reached: 0, taken: 0, line: 0.5 } }));
    expect(last).toContain("No alibi window: the game ended.");
    expect(html).not.toContain("No alibi window");
  });

  it("never injects HTML (UI rules)", () => {
    for (const f of ["../components/Reveal.tsx", "../components/reveal.css", "./reveal.ts", "../screens/GalleryReveal.tsx"]) {
      const src = readFileSync(new URL(f, import.meta.url), "utf8");
      expect(src, f).not.toMatch(/dangerouslySetInnerHTML|innerHTML/);
    }
  });
});
