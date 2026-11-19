// The top bar's money drawings (#240): one coin per coin up to the content cap, the safe as a share of the starting bank.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BAG_COINS_MAX } from "@skimjob/content";
import { bagCoins, bagSlots, MoneyArt, MoneyBag, safeCoins, type MoneyKind } from "./MoneyBag";

const art = (kind: MoneyKind, value: number, coins: number) => renderToStaticMarkup(createElement(MoneyArt, { kind, value, coins, label: `${kind} ${value}` }));
const coinsIn = (html: string) => html.match(/class="money-bag__coin"/g)?.length ?? 0;

describe("stash and share bags (design §7, §7.3)", () => {
  it("draw one coin per coin up to the cap from content, then stay full", () => {
    expect(bagCoins(0)).toBe(0);
    expect(bagCoins(3)).toBe(3);
    expect(bagCoins(BAG_COINS_MAX)).toBe(BAG_COINS_MAX);
    expect(bagCoins(BAG_COINS_MAX + 15)).toBe(BAG_COINS_MAX);
    expect(bagCoins(-2)).toBe(0);
  });

  it("have a place for every coin up to the cap", () => {
    for (const kind of ["pouch", "duffel"] as const) expect(bagSlots(kind), kind).toBeGreaterThanOrEqual(BAG_COINS_MAX);
  });

  it("draw the coins and write the number inside, with no total", () => {
    const out = art("pouch", 27, bagCoins(27));
    expect(coinsIn(out)).toBe(BAG_COINS_MAX);
    expect(out).toContain(">27</text>");
    expect(out).toContain('role="img"');
    expect(out).toContain('aria-label="pouch 27"');
    expect(coinsIn(art("duffel", 4, bagCoins(4)))).toBe(4);
    expect(coinsIn(art("pouch", 0, bagCoins(0)))).toBe(0);
  });
});

describe("the bank's safe (design §6.1)", () => {
  it("starts full and empties as a share of the starting bank", () => {
    const full = bagSlots("safe");
    expect(safeCoins(96, 96)).toBe(full);
    expect(safeCoins(48, 96)).toBe(full / 2);
    expect(safeCoins(30, 96)).toBe(6);
    expect(safeCoins(0, 96)).toBe(0);
  });

  it("keeps a coin while any is left", () => {
    expect(safeCoins(1, 96)).toBe(1);
  });

  it("writes only the coins left", () => {
    const out = art("safe", 60, safeCoins(60, 96));
    expect(out).toContain(">60</text>");
    expect(out).not.toContain("/96");
  });

  it("writes a three-digit bank smaller, so it stays inside the door", () => {
    expect(art("safe", 192, safeCoins(192, 192))).toContain('class="money-bag__num money-bag__num--long"');
    expect(art("safe", 99, safeCoins(99, 192))).toContain('class="money-bag__num"');
  });
});

describe("a top-bar stat", () => {
  it("puts the name and its i under the drawing", () => {
    const out = renderToStaticMarkup(createElement(MoneyBag, { kind: "pouch", name: "Pocket", info: { kind: "term", id: "pocket" }, value: 5, coins: 5, label: "Your pocket: 5 coins", className: "hud__pocket" }));
    expect(out).toContain('class="hud__stat money-bag hud__pocket"');
    expect(out).toContain('aria-label="Your pocket: 5 coins"');
    expect(out.indexOf("</svg>")).toBeLessThan(out.indexOf("Pocket"));
    expect(out).toContain("infotip");
  });

  it("gives every drawing its own clip, so two bags never share one", () => {
    const two = renderToStaticMarkup(createElement("div", null, createElement(MoneyArt, { kind: "pouch", value: 1, coins: 1, label: "a" }), createElement(MoneyArt, { kind: "pouch", value: 2, coins: 2, label: "b" })));
    const ids = [...two.matchAll(/clipPath id="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(2);
  });
});
