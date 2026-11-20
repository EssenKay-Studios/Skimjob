// The Skip beside the countdown (design §17.3, owner 20 Nov): every person taps it to skip the rest of a
// window's timer. Two people in separate browsers plus bots: hidden while moves are owed; in the result
// window one tap skips nothing, both taps start the next round's planning, where it is hidden again.
import { expect, test, type Page } from "@playwright/test";
import { closePanel, openPanel, settle, startGame } from "./setupGame";
import { grabAll, pickRoom } from "./move";
import "./noRoleIntro";

const WIDTHS = [360, 390, 768, 1024, 1280];
const skip = (page: Page) => page.locator(".hud__timer").getByRole("button", { name: /^Skip the rest of the timer/ });

async function lockIn(page: Page) {
  await openPanel(page, "This round");
  await pickRoom(page, "Vault");
  await grabAll(page);
  await page.locator(".move__lock").click();
  await expect(page.getByText(/^Grabbed from Vault:/)).toBeVisible();
}

test("every person taps Skip to end the result window; one tap doesn't; it hides while moves are owed; fits 360–1280 @board", async ({ page, browser }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const guestCtx = await browser.newContext({ viewport: page.viewportSize()! });
  const guest = await guestCtx.newPage();
  // The one-day preset: a 12 min round and a 3 min result window at the E2E clock, so only the taps end it.
  const game = await startGame(page.request, { bots: 2, guests: [guest.request], sessionLength: "1d" });
  await page.goto(`/game/${game.id}`);
  await guest.goto(`/game/${game.id}`);
  for (const p of [page, guest]) await expect(p.locator(".hud__kicker")).toContainText(/Round 1 of/);

  // Planning owes moves: no Skip, even once one person has locked in.
  await lockIn(page);
  await expect(page.locator(".hud__timer")).toContainText("locks in");
  await expect(skip(page)).toHaveCount(0);
  await expect(skip(guest)).toHaveCount(0);
  await lockIn(guest);

  // The round ends early (10 s after everyone, bots included), the alibi window passes, then the result window.
  for (const p of [page, guest]) await expect(p.locator(".hud__title")).toHaveText("Round 1 result", { timeout: 30_000 });
  await expect(page.locator(".hud__timer")).toContainText("next round in");
  await expect(skip(page)).toHaveText("Skip 0/2");
  await expect(skip(page)).toHaveAttribute("aria-pressed", "false");

  // design §15.6: next to the countdown at every width, a 44 px target, no sideways scroll.
  for (const w of WIDTHS) {
    await page.setViewportSize({ width: w, height: 844 });
    await settle(page);
    await expect(skip(page)).toBeVisible();
    const box = await skip(page).evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect);
    expect(box.height, `at ${w}px`).toBeGreaterThanOrEqual(44);
    expect(box.right).toBeLessThanOrEqual(w);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await closePanel(page); // below 1024 px "This round" is a modal sheet over the top bar
  // One tap: it counts (and shows as yours) but skips nothing.
  await skip(page).click();
  await expect(skip(page)).toHaveText("Undo skip 1/2");
  await expect(skip(page)).toHaveAttribute("aria-pressed", "true");
  await expect(skip(page)).toHaveAccessibleName(/1 of 2 tapped, you included/);
  await expect(skip(guest)).toHaveText("Skip 1/2");
  await page.waitForTimeout(1000); // sleep: proves a negative (one tap doesn't end the window)
  await expect(page.locator(".hud__title")).toHaveText("Round 1 result");

  // The guest taps from the keyboard: the window closes now and round 2's planning starts, with no Skip (moves are owed).
  await closePanel(guest); // below 1024 px "This round" is a modal sheet over the top bar
  await skip(guest).focus();
  await guest.keyboard.press("Enter");
  for (const p of [page, guest]) {
    await expect(p.locator(".hud__kicker")).toContainText(/Round 2 of/);
    await expect(p.locator(".hud__timer")).toContainText("locks in");
    await expect(skip(p)).toHaveCount(0);
  }
  expect(errors).toEqual([]);
  await guestCtx.close();
});
