// QA #344: the action button names the step, then becomes a countdown once you've
// acted (design §15.6); lock-ins are final (§3.2, §9.5); nothing opens by itself
// when a vote opens. At every launch width, touch and mouse, with screenshots.
import { expect, test, type Page } from "@playwright/test";
import { callEmergency, closePanel, isWide, openPanel, settle, startGame } from "./setupGame";
import { grabAll, pickRoom } from "./move";
import { openVote } from "./meetingCards";
import "./noRoleIntro";

const WIDTHS = [360, 390, 768, 1024, 1280];

test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "viewports are set per test"));

/** The step's own place: the bottom bar below 1024 px; on a laptop, This round. */
const stepArea = (page: Page) => (isWide(page) ? page.locator(".round") : page.locator(".shell__dock"));
const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

for (const width of WIDTHS) {
  const touch = width < 1024;
  test(`${width} px: Pick a room → Grab from <Room> → Grabbed from <Room> with a countdown, final @move`, async ({ browser }, info) => {
    test.setTimeout(90_000);
    const ctx = await browser.newContext({ viewport: { width, height: width < 768 ? 800 : 900 }, hasTouch: touch, isMobile: touch });
    const page = await ctx.newPage();
    const game = await startGame(page.request, { bots: 3, sessionLength: "1w" });
    await page.goto(`/game/${game.id}`);
    await expect(page.locator(".hud__kicker")).toContainText(/Round 1 of/);
    // No room picked: the bar names it; This round says where to pick.
    if (!isWide(page)) {
      await expect(page.locator(".shell__dock-label")).toHaveText("No room picked");
      await expect(page.locator(".shell__dock").getByRole("button", { name: "Pick a room" })).toBeVisible();
      // Its label is the button's size (18 px Pangolin, #344).
      const [label, button] = await Promise.all([page.locator(".shell__dock-label"), page.locator(".shell__dock button")].map((l) => l.evaluate((el) => getComputedStyle(el).fontSize)));
      expect(label).toBe(button);
    }
    await openPanel(page, "This round");
    await expect(page.getByText("Tap a room on the bank.")).toBeVisible();
    await expect(page.locator(".move__room, .move__rooms")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Change$/ })).toHaveCount(0);
    await pickRoom(page, "Vault");
    await grabAll(page);
    await page.screenshot({ path: info.outputPath(`${width}-picked.png`) });
    if (!isWide(page)) {
      await closePanel(page);
      await expect(page.locator(".shell__dock").getByRole("button", { name: "Grab from Vault" })).toBeVisible();
      await openPanel(page, "This round");
    }
    await page.locator(".move__lock").click();
    await expect(page.getByText(/^Grabbed from Vault:/)).toBeVisible();
    // Final: no lock button, no Update/Change, the bank no longer picks.
    await expect(page.locator(".move__lock")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Update|Change/ })).toHaveCount(0);
    await expect(page.getByRole("group", { name: "The bank: pick a room" })).toHaveCount(0);
    if (!isWide(page)) await closePanel(page);
    const area = stepArea(page);
    await expect(area.locator(".countdown")).toBeVisible();
    await expect(area.locator(".countdown__text")).toContainText(/round ends in \d/);
    if (!isWide(page)) {
      await expect(page.locator(".shell__dock-label")).toHaveText("Grabbed from Vault");
      await expect(page.locator(".shell__dock button")).toHaveCount(0);
    }
    await settle(page);
    await noOverflow(page);
    await page.screenshot({ path: info.outputPath(`${width}-locked.png`), fullPage: true });
    await ctx.close();
  });

  test(`${width} px: an emergency opens nothing by itself; Vote now, then Voted: skip with the countdown @meeting`, async ({ browser }, info) => {
    test.setTimeout(150_000);
    const ctx = await browser.newContext({ viewport: { width, height: width < 768 ? 800 : 900 }, hasTouch: touch, isMobile: touch });
    const page = await ctx.newPage();
    // 15 min preset: the round ends soon; bots move on their own.
    const game = await startGame(page.request, { bots: 3 });
    await page.goto(`/game/${game.id}`);
    await openPanel(page, "This round");
    await pickRoom(page, "Lobby");
    await grabAll(page);
    await page.locator(".move__lock").click();
    if (!isWide(page)) await closePanel(page);
    await openPanel(page, "This round");
    await callEmergency(page);
    if (!isWide(page)) await closePanel(page);
    // The meeting opens: no dialog and no sheet come up by themselves.
    const vote = page.getByRole("button", { name: "Vote now" }).first();
    await expect(vote).toBeVisible({ timeout: 60_000 });
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await page.screenshot({ path: info.outputPath(`${width}-vote-now.png`) });
    const dialog = await openVote(page);
    await dialog.getByRole("button", { name: "Skip", exact: true }).click();
    await dialog.getByRole("button", { name: "Cast vote" }).click();
    await expect(dialog.locator(".vote__status")).toContainText("Your vote: skip. It's final.");
    await expect(dialog.getByRole("button", { name: /Change/ })).toHaveCount(0);
    await dialog.getByRole("button", { name: "Back to the board" }).click();
    await expect(dialog).toHaveCount(0);
    if (!isWide(page)) {
      await expect(page.locator(".shell__dock-label")).toHaveText("Voted: skip");
      await expect(page.locator(".shell__dock .countdown")).toBeVisible();
      await expect(page.locator(".shell__dock button")).toHaveCount(0);
    }
    await noOverflow(page);
    await page.screenshot({ path: info.outputPath(`${width}-voted.png`), fullPage: true });
    await ctx.close();
  });
}
