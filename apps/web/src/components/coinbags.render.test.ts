// Render checks for the move's two bags. core §3.1; docs/ui-style.md
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CoinBags } from "./CoinBags";

const bags = (duffel: number, pocket: number) => renderToStaticMarkup(createElement(CoinBags, { bags: { duffel, pocket }, onBags: () => {} }));

describe("the coins and bags (core §3.1)", () => {
  it("puts each coin in its bag as a button to pick it up (a tap, never only a drag), none picked up yet", () => {
    const out = bags(2, 1);
    expect(out.match(/aria-label="Coin \d in the duffel"/g)).toHaveLength(2);
    expect(out.match(/aria-label="Coin \d in your pocket"/g)).toHaveLength(1);
    expect(out).not.toContain('aria-pressed="true"');
    expect(out).not.toContain("Drop the coin");
    expect(out).toContain("Tap a coin to pick it up, or drag it.");
  });

  it("has only the two bags: the room decides the coins, so none stays behind", () => {
    expect(bags(2, 1).match(/data-pile="\w+"/g)).toEqual(['data-pile="duffel"', 'data-pile="pocket"']);
  });

  it("says so when a bag is empty", () => {
    expect(bags(2, 0)).toContain("Tap or drag a coin here");
  });
});
