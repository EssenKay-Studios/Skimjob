// QA for PR #312 (#238, design §15.6): which panel the live game shows first.
// Phones: the tab bar reads This round · Case · Chat · Crew and no sheet opens
// on entry; Crew and Chat open by touch. Laptops: the side panel opens on Case
// (tabs Case · Chat · Crew) on first load, after leaving and coming back, after
// a reload, and after widening from a phone; Crew and Chat open by mouse.
// SHOTS_DIR=… saves the entry screen at every launch width.
import { mkdirSync } from "node:fs";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { settle, startGame } from "./setupGame";
import "./noRoleIntro";

const SHOTS = process.env.SHOTS_DIR;
const PHONES = [
  { width: 360, height: 740 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
];
const LAPTOPS = [
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
];

test.beforeEach(({}, info) => test.skip(!info.project.name.startsWith("mobile"), "viewports are set per test"));

const open = async (browser: Browser, width: number, height: number) => {
  const wide = width >= 1024;
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: !wide, isMobile: !wide });
  const page = await ctx.newPage();
  const game = await startGame(page.request, { bots: 3, sessionLength: "1w" });
  await page.goto(`/game/${game.id}`);
  return { ctx, page, game };
};

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await settle(page);
  await page.screenshot({ path: `${SHOTS}/${name}-${page.viewportSize()!.width}.png` });
}

const side = (page: Page) => page.getByRole("group", { name: "Side panel" }).getByRole("button");

async function opensOnCase(page: Page) {
  await expect(side(page)).toHaveText([/^Case/, /^Chat/, /^Crew/, ""]); // then Expand (#378)
  await expect(side(page).first()).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".shell__left [aria-pressed=true]")).toHaveCount(1);
  await expect(page.locator(".shell__right h2").first()).toHaveText("This round");
}

for (const vp of PHONES) {
  test(`phone ${vp.width}: This round · Case · Chat · Crew, nothing open on entry, Crew and Chat open by touch @shell`, async ({ browser }) => {
    const { ctx, page } = await open(browser, vp.width, vp.height);
    const tabs = page.getByRole("navigation", { name: "Game panels" }).getByRole("button");
    await expect(tabs).toHaveText([/^This round/, /^Case/, /^Chat/, /^Crew/]);
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await shot(page, "entry");
    for (const name of ["Crew", "Chat"]) {
      await tabs.filter({ hasText: new RegExp(`^${name}`) }).tap();
      const sheet = page.getByRole("dialog", { name });
      await expect(sheet).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.locator("dialog[open]")).toHaveCount(0);
    }
    await ctx.close();
  });
}

for (const vp of LAPTOPS) {
  test(`laptop ${vp.width}: the side panel opens on Case, again after leaving, reloading and switching @shell`, async ({ browser }) => {
    const { ctx, page, game } = await open(browser, vp.width, vp.height);
    await opensOnCase(page);
    await shot(page, "entry");
    // Crew and Chat open by mouse.
    await side(page).filter({ hasText: /^Crew/ }).click();
    await expect(side(page).nth(2)).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("img", { name: /\(you\)/ })).toBeVisible();
    await side(page).filter({ hasText: /^Chat/ }).click();
    await expect(side(page).nth(1)).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".chat__input")).toBeVisible();
    // Leave for home and come back: Case again, not the last tab used.
    await page.goto("/");
    await page.goto(`/game/${game.id}`);
    await opensOnCase(page);
    await side(page).filter({ hasText: /^Crew/ }).click();
    await page.reload();
    await opensOnCase(page);
    await ctx.close();
  });
}

test("a phone widened to a laptop shows Case in the side panel @shell", async ({ browser }) => {
  const { ctx, page } = await open(browser, 390, 844);
  await expect(page.getByRole("navigation", { name: "Game panels" })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  await opensOnCase(page);
  await ctx.close();
});
