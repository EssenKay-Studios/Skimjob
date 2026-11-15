// QA (PR #335, #240): the coin counts at their edges. design §6.1 (the bank), §7 (the stash), §7.3 (the share)
import { describe, expect, it } from "vitest";
import { BAG_COINS_MAX } from "@skimjob/content";
import { bagCoins, bagSlots, safeCoins } from "./MoneyBag";

describe("bag coins at the cap", () => {
  it("one under, at and one past the cap", () => {
    expect(bagCoins(BAG_COINS_MAX - 1)).toBe(BAG_COINS_MAX - 1);
    expect(bagCoins(BAG_COINS_MAX)).toBe(BAG_COINS_MAX);
    expect(bagCoins(BAG_COINS_MAX + 1)).toBe(BAG_COINS_MAX);
  });

  it("a stash that goes down loses coins again (a shakedown, the Priest, a perk)", () => {
    expect(bagCoins(30)).toBe(BAG_COINS_MAX);
    expect(bagCoins(5)).toBe(5);
  });
});

describe("the safe at its edges", () => {
  const full = bagSlots("safe");
  it("a tiny share of a big bank still shows one coin, and one coin short of full rounds to full", () => {
    expect(safeCoins(1, 192)).toBe(1);
    expect(safeCoins(4, 192)).toBe(1);
    expect(safeCoins(191, 192)).toBe(full);
  });

  it("never draws more than a full safe, and nothing when there is no bank", () => {
    expect(safeCoins(200, 96)).toBe(full);
    expect(safeCoins(5, 0)).toBe(0);
    expect(safeCoins(-3, 96)).toBe(0);
  });

  it("only empties as the bank does: fewer coins left never draws more coins", () => {
    for (let left = 1; left <= 96; left++) expect(safeCoins(left - 1, 96), `${left - 1} vs ${left}`).toBeLessThanOrEqual(safeCoins(left, 96));
  });
});
