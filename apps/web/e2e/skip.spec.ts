// The Skip beside the countdown (design §17.3): every person taps it to skip the rest of a
// window's timer. Two people in separate browsers plus bots: hidden while moves are owed; in the result
// window one tap skips nothing, both taps start the next round's planning, where it is hidden again.
// Below 1024 px an open sheet makes the top bar inert, so the sheet's head carries the same Skip.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { closePanel, isWide, openPanel, settle, startGame } from "./setupGame";
import { grabAll, pickRoom } from "./move";
import "./noRoleIntro";

const WIDTHS = [360, 390, 768, 1024, 1280];
const NAME = /skip the rest of the timer/;
/** The top bar's Skip. */
const skip = (page: Page) => page.locator(".hud__timer").getByRole("button", { name: NAME });
/** The open bottom sheet's Skip (phones and tablets). */
const sheetSkip = (page: Page) => page.locator("dialog.bsheet[open] .bsheet__head").getByRole("button", { name: NAME });

async function lockIn(page: Page) {
  await openPanel(page, "This round");
  await pickRoom(page, "Vault");
  await grabAll(page);
  await page.locator(".move__lock").click();
  await expect(page.getByText(/^Grabbed from Vault:/)).toBeVisible();
}

/** The clock sits on the countdown text's first line, never alone on a line of its own. */
async function clockBesideText(page: Page, w: number) {
  const box = (l: Locator) => l.evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect);
  const clock = await box(page.locator(".hud__clock"));
  const text = await box(page.locator(".hud__countdown"));
  expect(clock.top, `clock beside its text at ${w}px`).toBeLessThan(text.bottom);
  expect(clock.bottom, `clock beside its text at ${w}px`).toBeGreaterThan(text.top);
  expect(clock.right).toBeLessThanOrEqual(text.left);
}

/** At every width: the Skip and the clock beside the countdown, a 44 px target, no sideways scroll. design §15.6 */
async function fits(page: Page, shots: string, state: string) {
  for (const w of WIDTHS) {
    await page.setViewportSize({ width: w, height: 844 });
    await closePanel(page);
    await settle(page);
    await expect(skip(page)).toBeVisible();
    const box = await skip(page).evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect);
    expect(box.height, `at ${w}px`).toBeGreaterThanOrEqual(44);
    expect(box.right).toBeLessThanOrEqual(w);
    await clockBesideText(page, w);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.locator(".hud").screenshot({ path: `${shots}/skip-${state}-${w}.png` });
  }
}

test("every person taps Skip to end the result window; one tap doesn't; it hides while moves are owed; fits 360–1280 @board", async ({ page, browser }, info) => {
  test.setTimeout(150_000);
  const shots = info.outputPath();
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
  await fits(page, shots, "untapped");

  // Paused: shown but disabled, the clock still beside its (longer) text; no tap goes through.
  expect((await page.request.post(`/api/games/${game.id}/pause`, { data: {} })).ok()).toBe(true);
  await expect(skip(page)).toBeDisabled();
  await expect(page.locator(".hud__timer")).toContainText("(the host paused the game)");
  await fits(page, shots, "paused");
  expect((await page.request.post(`/api/games/${game.id}/resume`, { data: {} })).ok()).toBe(true);
  await expect(skip(page)).toBeEnabled();

  // One tap: it counts (and shows as yours) but skips nothing. On a phone with "This round" open, from the sheet's head.
  await page.setViewportSize({ width: 390, height: 844 });
  await openPanel(page, "This round");
  await expect(sheetSkip(page)).toHaveText("Skip 0/2");
  await sheetSkip(page).click();
  await expect(sheetSkip(page)).toHaveText("Undo skip 1/2");
  await expect(sheetSkip(page)).toHaveAttribute("aria-pressed", "true");
  await page.locator("dialog.bsheet[open] .bsheet__head").screenshot({ path: `${shots}/skip-sheet-390.png` });
  await expect(sheetSkip(page)).toHaveAccessibleName(/^Undo skip 1\/2, skip the rest of the timer: 1 of 2 tapped, yours included$/);
  await closePanel(page);
  await expect(skip(page)).toHaveText("Undo skip 1/2");
  await expect(skip(guest)).toHaveText("Skip 1/2");
  await fits(page, shots, "tapped");
  await page.waitForTimeout(1000); // sleep: proves a negative (one tap doesn't end the window)
  await expect(page.locator(".hud__title")).toHaveText("Round 1 result");

  // The guest taps from the keyboard (in its open sheet below 1024 px): the window closes now and round 2's
  // planning starts, with no Skip anywhere (moves are owed).
  if (!isWide(guest)) await openPanel(guest, "This round");
  const guestSkip = isWide(guest) ? skip(guest) : sheetSkip(guest);
  await expect(guestSkip).toHaveText("Skip 1/2");
  await guestSkip.focus();
  await guest.keyboard.press("Enter");
  for (const p of [page, guest]) {
    await expect(p.locator(".hud__kicker")).toContainText(/Round 2 of/);
    await expect(p.locator(".hud__timer")).toContainText("locks in");
    await expect(skip(p)).toHaveCount(0);
    await expect(sheetSkip(p)).toHaveCount(0);
  }
  expect(errors).toEqual([]);
  await guestCtx.close();
});
