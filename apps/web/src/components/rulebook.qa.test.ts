// QA (PR #207, S4.5): the "This game" rulebook follows the game's content
// overrides (design §17.4, §20), Possible and Hidden role lists reveal nothing
// about who holds what (design §11.3, §18), the Bail chip's tip is a real
// focusable button (§15.6), and the §20.5 lines read their numbers from content.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BANK_JOB, PERKS, TERMS, TIPS, ordinal, type RoleId } from "@skimjob/content";
import { replay, setupEvents, viewFor, type GameConfig, type PlayerView } from "@skimjob/engine";
import { describe, expect, it } from "vitest";
import { RoleCard } from "../screens/Meetings";
import { RolesInPlay } from "./RoleCard";
import { Rulebook } from "./Rulebook";

const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);
const config = (extra: Partial<GameConfig> = {}): GameConfig => ({
  seed: "qa207",
  players: Array.from({ length: 5 }, (_, i) => ({ id: `p${i + 1}`, name: `P${i + 1}`, isBot: i > 0 })),
  job: "bank",
  eventsEnabled: false,
  voteVisibility: "hiddenThenRevealed",
  ...extra,
});
/** p1's view of a new game with these roles dealt in seat order. */
function view(cfg: GameConfig, roles?: readonly RoleId[]): PlayerView {
  let seat = 0;
  const log = setupEvents(cfg).map((e) => (e.type === "roleDealt" && roles ? { ...e, role: roles[seat++]! } : e));
  return viewFor(replay(cfg, log), "p1");
}
const text = (v: PlayerView) => html(createElement(Rulebook, { view: v })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("QA: the rulebook follows content overrides — design §17.4, §20", () => {
  it("shows overridden bank, rounds, bulbs, raid, Wanted and perk prices, not the defaults", () => {
    const shop = viewFor(replay(config(), setupEvents(config())), "p1").shop.map((s) => s.perk);
    const perks = Object.fromEntries(shop.map((p, i) => [p, { cost: 7 + i }]));
    const v = view(config({ contentOverrides: { bank: { coinsPerPlayer: 20 }, alarm: { bulbs: 6, tapedRounds: 3, bustStars: 4 }, roundCap: 9, perks } }));
    const t = text(v);
    expect(t).toContain("100 coins (20 a player)");
    expect(t).toContain("up to 9");
    expect(t).toContain("6 bulbs; a ring past the 6th is a raid");
    expect(t).toContain("closed 3 rounds");
    expect(t).toContain("4 stars is a bust");
    for (const [i, p] of shop.entries()) {
      expect(v.shop.find((s) => s.perk === p)!.cost).toBe(7 + i);
      expect(t).toContain(`${7 + i} coins`);
    }
    expect(t).not.toContain(`${BANK_JOB.alarm.bulbs} bulbs`);
    expect(t).not.toContain(`up to ${BANK_JOB.roundCap}`);
  });

  it("a 1-coin perk says coin, not coins, and the 1st/2nd/3rd/11th–13th ordinals read right", () => {
    const shop = viewFor(replay(config(), setupEvents(config())), "p1").shop.map((s) => s.perk);
    const t = text(view(config({ contentOverrides: { perks: { [shop[0]!]: { cost: 1 } } } })));
    expect(t).toMatch(/\b1 coin\b(?!s)/);
    for (const [bulbs, line] of [[1, "1st"], [2, "2nd"], [3, "3rd"], [11, "11th"], [12, "12th"], [13, "13th"], [21, "21st"], [22, "22nd"]] as const)
      expect(text(view(config({ contentOverrides: { alarm: { bulbs } } })))).toContain(`${bulbs} bulbs; a ring past the ${line} is a raid`);
    // design §5: the shop's prices are the content prices without overrides.
    const plain = viewFor(replay(config(), setupEvents(config())), "p1");
    for (const s of plain.shop) expect(s.cost).toBe(PERKS[s.perk]!.cost);
  });
});

describe("QA: role lists reveal nothing about who holds what — design §11.3, §18", () => {
  const A: RoleId[] = ["lookout", "mole", "hacker", "detective", "priest"];
  const B: RoleId[] = ["lookout", "priest", "detective", "mole", "hacker"]; // the same roles, other seats
  const C: RoleId[] = ["lookout", "locksmith", "smoothTalker", "auditor", "fixer"]; // other roles altogether

  it("an exact list renders the same whoever holds which role", () => {
    const cfg = config({ roleList: "exact" });
    expect(html(createElement(RolesInPlay, { view: view(cfg, A) }))).toBe(html(createElement(RolesInPlay, { view: view(cfg, B) })));
    expect(html(createElement(Rulebook, { view: view(cfg, A) }))).toBe(html(createElement(Rulebook, { view: view(cfg, B) })));
  });

  for (const list of ["possible", "hidden"] as const)
    it(`a ${list} list renders the same whatever was dealt (DOM and ARIA)`, () => {
      const cfg = config({ roleList: list });
      for (const el of [RolesInPlay, Rulebook]) {
        const a = html(createElement(el, { view: view(cfg, A) }));
        expect(html(createElement(el, { view: view(cfg, B) }))).toBe(a);
        expect(html(createElement(el, { view: view(cfg, C) }))).toBe(a);
        // No counts and no seat names (P2…P5) anywhere in the markup.
        expect(a).not.toMatch(/×\d|P[2-5]\b|dealt/);
      }
      // The engine view itself carries no other seat's role.
      const v = view(cfg, A);
      expect(JSON.stringify(v)).not.toMatch(/"role":"(mole|hacker|detective|priest)"/);
    });

  it("a hidden list shows no role chips and says so", () => {
    const h = html(createElement(RolesInPlay, { view: view(config({ roleList: "hidden" }), A) }));
    expect(h).not.toContain("<button");
    expect(h).toContain("hidden in this game");
  });
});

describe("QA: the Bail chip's InfoTip — design §12, §15.6", () => {
  it("is a native button with an accessible name, reachable by Tab (no tabindex=-1)", () => {
    const v = view(config(), ["lookout", "mole", "hacker", "detective", "priest"]);
    const withBail = { ...v, me: { ...v.me, roleState: { ...v.me.roleState, bail: true } } } as PlayerView;
    const h = html(createElement(RoleCard, { view: withBail, send: async () => ({ ok: true }) as never, toMove: () => {} }));
    const perks = h.slice(h.indexOf('aria-label="Your perks"'));
    expect(perks).toMatch(/<button[^>]*aria-label="About Bail"/);
    expect(perks.match(/<button[^>]*aria-label="About Bail"[^>]*>/)![0]).not.toContain('tabindex="-1"');
  });
});

describe("QA: no plain-string numbers in the §20.5 lines — design §20.5", () => {
  const { bulbs, bustStars } = BANK_JOB.alarm;
  it("the bell, raid, Wanted, bust and honesty lines carry content's numbers", () => {
    expect(TIPS.bell.text).toContain(`All ${["zero","one","two","three","four","five","six"][bulbs]} lit is still safe`);
    expect(TERMS.raid.text).toContain(`past the ${bulbs}th bulb`);
    expect(TERMS.bust.text).toContain(`Wanted ${bustStars}`);
    expect(TERMS.honesty.text).toContain(BANK_JOB.honestyLine === 2 / 3 ? "⅔" : "%");
  });
  it("text.ts writes those numbers only through BANK_JOB, ordinal() and lineText()", () => {
    const src = readFileSync(new URL("../../../../packages/content/src/text.ts", import.meta.url), "utf8");
    const lines = src.split("\n").filter((l) => /(wanted|raid|bust|honesty|bell):\s*\{/.test(l));
    expect(lines.length).toBeGreaterThanOrEqual(5);
    for (const l of lines) expect(l, l).not.toMatch(/\b\d+(st|nd|rd|th)\b|Wanted \d|\b(Three|Four)\b|⅔|2\/3/);
  });
});

describe("QA round 3: the Terms read the game's own alarm numbers — design §20.5", () => {
  it("raid, Wanted and Bust follow an alarm override, with no default left in the Terms", () => {
    for (const [bulbs, bustStars, ord, word] of [[6, 4, "6th", "Four"], [1, 1, "1st", "One"], [12, 2, "12th", "Two"]] as const) {
      const t = text(view(config({ contentOverrides: { alarm: { bulbs, bustStars } } })));
      const terms = t.slice(t.indexOf("Terms"));
      expect(terms).toContain(`A ring past the ${ord} bulb`);
      expect(terms).toContain(`One star per raid. ${word} is a bust.`);
      expect(terms).toContain(`Wanted ${bustStars}. Only the Rooftop`);
      expect(terms).not.toContain(`past the ${ordinal(BANK_JOB.alarm.bulbs)} bulb`);
      expect(terms).not.toContain(`Wanted ${BANK_JOB.alarm.bustStars}.`);
    }
  });

  it("with no override the Terms are content's TERMS, word for word", () => {
    const t = text(view(config())).replace(/&#x27;/g, "'").replace(/&amp;/g, "&");
    for (const term of Object.values(TERMS)) expect(t).toContain(term.text);
  });

  it("the sunk-by-theft lines say two-thirds through lineWords, and no literal is left in describeEvent or reveal", () => {
    for (const f of ["../../../../packages/engine/src/describe.ts", "../game/reveal.ts"]) expect(readFileSync(new URL(f, import.meta.url), "utf8")).not.toMatch(/two-thirds|⅔/);
  });
});

// QA (PR #314, #255): the Endings term in the rendered rulebook reads the game's own
// round cap, bust stars and honesty line, and names every ending in design §6.2.
describe("QA: the rulebook's Endings term — design §6.2, §20.5", () => {
  const endings = (v: PlayerView) => /The bank empties[^.]*\.[^.]*\./.exec(text(v))?.[0];

  it("at content's numbers it lists the bank, the round cap, the bust and the ⅔ line", () => {
    const t = endings(view(config()))!;
    expect(t).toBe(TERMS.endings.text);
    for (const part of ["bank empties", `round ${BANK_JOB.roundCap} ends`, `Wanted ${BANK_JOB.alarm.bustStars}`, "⅔", "nobody wins", "tied for the biggest stash", "Rooftop"]) expect(t).toContain(part);
  });

  it("follows overrides and the learn ruleset's round cap, never the defaults", () => {
    const odd = endings(view(config({ contentOverrides: { roundCap: 9, alarm: { bustStars: 4 } } })))!;
    expect(odd).toContain("round 9 ends");
    expect(odd).toContain("Wanted 4");
    expect(odd).not.toContain(`round ${BANK_JOB.roundCap} ends`);
    expect(endings(view(config({ ruleset: "learn" })))).toContain("round 6 ends");
  });
});

describe("the rulebook opens with The game — design §1, §6, §8, §15.6", () => {
  it("puts the about-and-objective section before Roles, with the job's honesty line", () => {
    const h = html(createElement(Rulebook, { view: view(config()) }));
    expect(h.indexOf('id="rb-about"')).toBeGreaterThan(-1);
    expect(h.indexOf('id="rb-about"')).toBeLessThan(h.indexOf('id="rb-roles"'));
    expect(h).toContain("two-thirds");
  });
});

describe("QA #325: The game section — design §1, §6, §8, §15.6", () => {
  const about = (v: PlayerView) => {
    const t = text(v);
    return t.slice(t.indexOf("The game"), t.indexOf("Roles in play"));
  };

  it("is the rulebook's very first heading, on every ruleset and role list", () => {
    for (const cfg of [config(), config({ ruleset: "learn" }), config({ eventsEnabled: true })]) {
      const h = html(createElement(Rulebook, { view: view(cfg) }));
      expect(h.match(/<h3[^>]*id="([^"]+)"/)?.[1]).toBe("rb-about");
    }
  });

  it("says about, win and lose, and points to an Endings entry the Terms really have", () => {
    const t = text(view(config()));
    const a = about(view(config()));
    expect(a).toContain("Steal from your crew — just don");
    expect(a).toContain("How you win: If at least two-thirds");
    expect(a).toContain("How the crew loses:");
    expect(a).toContain("only the Rooftop gets away");
    expect(a).toContain("see Endings in Terms");
    // The Endings entry it points to sits after it, under Terms (#255): not repeated here.
    expect(t.indexOf(TERMS.endings.name, t.indexOf("Terms"))).toBeGreaterThan(t.indexOf("see Endings in Terms"));
    expect(a).not.toContain(`round ${BANK_JOB.roundCap}`);
  });

  it("uses the same honesty line as the Honesty term", () => {
    const t = text(view(config()));
    expect(BANK_JOB.honestyLine).toBeCloseTo(2 / 3);
    expect(TERMS.honesty.text).toContain("⅔");
    expect(about(view(config()))).toContain("two-thirds");
    expect(t).toContain(TERMS.honesty.text);
  });
});
