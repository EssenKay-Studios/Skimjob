// The move panel's helpers for specs: rooms are picked only by tapping them on the bank (#344), so on phones
// the "This round" sheet is closed for the tap and opened again after it. Specs that play whole games pass a
// short `timeout`, so a room closed by a raid or a Lockdown fails the pick at once instead of waiting.
import { expect, type Locator, type Page } from "@playwright/test";

type Pile = "room" | "duffel" | "pocket";

/** The coins of one pile: those still in the room (the Grab row), the duffel's or the pocket's. */
export const pileCoins = (page: Page, pile: Pile) => page.locator(`[data-pile=${pile}] .coin-btn[aria-pressed]`);

/** Tap to pick: tap the first coin of `from` (it lifts), then tap `to`'s name, off its coins, to drop it there. */
export async function tapMove(page: Page, from: Pile, to: Pile, timeout = 30_000): Promise<void> {
  await pileCoins(page, from).first().click({ timeout });
  await page.locator(`[data-pile=${to}]`).locator(to === "room" ? ".coin-bags__label" : ".bag__name").click({ timeout });
}

/** A fresh move holds nothing: tap every coin left in the Grab row into the duffel (Lock it in needs one in a bag). */
export async function grabAll(page: Page, timeout = 30_000): Promise<void> {
  while ((await pileCoins(page, "room").count()) > 0) await tapMove(page, "room", "duffel", timeout);
}

/** The bank's room buttons while a room can be picked (planning, not yet locked in). */
const bankRooms = (page: Page) => page.getByRole("group", { name: "The bank: pick a room" }).locator('.bank-room[role="button"]');
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Taps a bank room (closing the phone sheet first), then brings "This round" back on phones, at the move panel. */
async function onBank(page: Page, room: Locator, timeout: number): Promise<void> {
  const sheet = page.locator("dialog.bsheet[open]");
  if (await sheet.count()) {
    await sheet.locator(".bsheet__close").click({ timeout });
    await expect(sheet).toHaveCount(0, { timeout });
  }
  // By keyboard (Enter on the focused room): the bank's art moves, so a pointer click can wait for it to be still.
  await room.press("Enter", { timeout });
  const tab = page.getByRole("navigation", { name: "Game panels" }).getByRole("button", { name: /^This round\b/ });
  if (await tab.isVisible()) {
    await tab.click({ timeout });
    await expect(sheet.locator(".bsheet__head h2")).toHaveText("This round", { timeout });
    await sheet.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => undefined))));
  }
}

export async function pickRoom(page: Page, name: string, timeout = 30_000): Promise<void> {
  await onBank(page, bankRooms(page).and(page.locator(`[aria-label="${name}"], [aria-label^="${name}, "]`)), timeout);
  await expect(page.locator("#move-h")).toHaveText(new RegExp(`· ${escape(name)}$`), { timeout });
}

/** A mouse drag from the centre of `from` to the centre of `to`, in steps (a press that travels, as a finger would). */
export async function dragTo(page: Page, from: Locator, to: Locator): Promise<void> {
  const a = await from.boundingBox();
  const b = await to.boundingBox();
  if (!a || !b) throw new Error("dragTo: both ends must be on screen");
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
  await page.mouse.up();
}
