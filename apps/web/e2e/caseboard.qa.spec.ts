import { expect, test, type Page } from "@playwright/test";
import "./noRoleIntro";

// QA (S3b.5, PR #165): the case board shell on /dev/gallery (design §15.4, §15.6).
// Screenshots at the five widths (evidence in test-results), keyboard and
// screen-reader names, the shell's case panel, reduced motion and the theme tokens.

const WIDTHS = [360, 390, 768, 1024, 1280];

test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "viewports are set per test"));

async function gallery(browser: import("@playwright/test").Browser, width: number, reducedMotion: "no-preference" | "reduce" = "no-preference") {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, hasTouch: true, isMobile: width < 1024, reducedMotion });
  const page = await ctx.newPage();
  await page.goto("/dev/gallery");
  const section = page.locator('section[aria-labelledby="g-caseboard"]');
  await section.scrollIntoViewIfNeeded();
  return { ctx, page, section, board: section.getByRole("region", { name: "Case board" }).first() };
}

/** Elements sticking out of the board's right edge (the frame's own hatched shadow aside). */
const overflowing = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('section[aria-labelledby="g-caseboard"] .cb')].flatMap((board) => {
      const edge = board.getBoundingClientRect().right + 0.5;
      return [...board.querySelectorAll<HTMLElement>("*")]
        .filter((el) => !el.closest(".sk-art, .cb__players, .cb__rounds, .ag") && el.getBoundingClientRect().right > edge)
        .map((el) => el.getAttribute("class") ?? el.tagName);
    }),
  );

for (const width of WIDTHS) {
  test(`${width}px: everything opened and pinned still fits; screenshot @caseboard`, async ({ browser }, info) => {
    const { ctx, page, section, board } = await gallery(browser, width);
    const leads = board.getByRole("group", { name: "Leads" });
    await board.getByRole("button", { name: "All", exact: true }).click(); // every round (#245)
    // Open every lead and pin every lead on Ben: the longest the board gets, with Ben tapped too.
    for (const btn of await leads.locator(".cb__lead-btn").all()) await btn.click();
    for (const pin of await leads.locator(".cb__pin").all()) {
      await pin.click();
      await page.locator(".pinpop:popover-open").getByRole("button", { name: "Ben", exact: true }).click();
    }
    await expect(board.getByRole("group", { name: "Pinned" }).locator(".cb__lead")).toHaveCount(6);
    await board.getByRole("list", { name: "Players" }).getByRole("button", { name: /^Ben,/ }).click();
    await expect(board.getByRole("group", { name: "About Ben" }).locator(".cb__lead")).toHaveCount(6);
    expect(await overflowing(page)).toEqual([]);
    // The Players strip scrolls inside the board: the strip itself stays within its edge.
    expect(await board.locator(".cb__players").evaluate((el) => el.getBoundingClientRect().right <= el.closest(".cb")!.getBoundingClientRect().right)).toBe(true);
    const o = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    expect(o[0]).toBeLessThanOrEqual(o[1]!);
    await section.screenshot({ path: info.outputPath(`caseboard-${width}.png`) });
    await ctx.close();
  });
}

test("keyboard: Tab reaches a lead, Enter opens it, its pin opens the Pin on list, a player chip toggles @caseboard", async ({ browser }) => {
  const { ctx, page, board } = await gallery(browser, 1280);
  const office = board.getByRole("group", { name: "Leads" }).locator(".cb__lead-btn", { hasText: "Office" });
  await office.focus();
  await page.keyboard.press("Enter");
  await expect(office).toHaveAttribute("aria-expanded", "true");
  // aria-controls points at the opened facts.
  const panel = await office.getAttribute("aria-controls");
  await expect(board.locator(`[id="${panel}"]`)).toContainText("The bell rang 2 times (2 lit).");
  await page.keyboard.press("Tab"); // the lead's one pin
  await expect(page.locator(":focus")).toHaveAttribute("aria-label", "Pinned on Ben: Office");
  // Focus is visible on the pin (not hover-only styling).
  expect(await page.locator(":focus").evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe("none");
  await page.keyboard.press("Enter");
  const pop = page.locator(".pinpop:popover-open");
  await expect(pop).toBeVisible();
  await pop.getByRole("button", { name: "Nobody yet" }).focus();
  await page.keyboard.press("Enter");
  await expect(pop).toHaveCount(0);
  await expect(board.getByRole("group", { name: "Leads" }).getByRole("button", { name: "Pinned on nobody yet: Office" })).toBeVisible();
  // Tapping the pin again closes the list with no change.
  const pinBtn = board.getByRole("group", { name: "Leads" }).getByRole("button", { name: "Pinned on nobody yet: Office" });
  await pinBtn.click();
  await expect(pop).toBeVisible();
  await pinBtn.click();
  await expect(pop).toHaveCount(0);
  await expect(board.getByRole("group", { name: "Leads" }).getByRole("button", { name: "Pinned on nobody yet: Office" })).toBeVisible();
  // The Share button on the "you saw" line is reachable too.
  await expect(board.getByRole("group", { name: "Leads" }).getByRole("button", { name: "Share" })).toBeEnabled();
  // A Players chip toggles with the keyboard and says it is pressed.
  const ben = board.getByRole("list", { name: "Players" }).getByRole("button", { name: /^Ben,/ });
  await ben.press("Enter");
  await expect(ben).toHaveAttribute("aria-pressed", "true");
  await expect(board.getByRole("group", { name: "About Ben" })).toBeVisible();
  await expect(ben).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(ben).toHaveAttribute("aria-pressed", "false");
  await ctx.close();
});

test("screen reader: the board's regions, groups and buttons all have names @caseboard", async ({ browser }) => {
  const { ctx, board } = await gallery(browser, 390);
  const unnamed = await board.evaluate((root) =>
    [...root.querySelectorAll<HTMLElement>("button, [role=img], [role=group]")]
      .filter((el) => !(el.getAttribute("aria-label") ?? el.textContent ?? "").trim())
      .map((el) => el.outerHTML.slice(0, 80)),
  );
  expect(unnamed).toEqual([]);
  // Icons are hidden from the reader; the only drawn pictures it hears are named avatars.
  const loud = await board.evaluate((root) => [...root.querySelectorAll("svg:not([aria-hidden=true])")].filter((el) => !(el.getAttribute("role") === "img" && el.getAttribute("aria-label"))).length);
  expect(loud).toBe(0);
  await ctx.close();
});

test("the shell's Case tab holds the board, with 44px targets, at 360 and 1280 @caseboard", async ({ browser }) => {
  for (const width of [360, 1280]) {
    const ctx = await browser.newContext({ viewport: { width, height: 800 }, hasTouch: true, isMobile: width < 1024 });
    const page = await ctx.newPage();
    await page.goto("/dev/gallery");
    const caseTab = page.getByRole("button", { name: /^Case/ }).first();
    if (await caseTab.isVisible()) await caseTab.click();
    const board = page.getByRole("region", { name: "Case board" }).filter({ has: page.locator(".cb__card") });
    await expect(board.first()).toBeAttached();
    // Far down the gallery, getBoundingClientRect loses a sub-pixel to float rounding (44 px reads 43.9995): allow 0.01 px.
    // Poll: a button read mid-entrance, or before fonts and styles settle on a loaded runner, is not a real shortfall; a real one never clears.
    await expect.poll(() => page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>(".cb button")]
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.width > 0 && (r.width < 43.99 || r.height < 43.99))
        .map(({ el, r }) => `${el.className} ${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim()} ${r.width}x${r.height}`),
    )).toEqual([]);
    await ctx.close();
  }
});

test("reduced motion: nothing on the board moves (colour fades aside) @caseboard", async ({ browser }) => {
  const { ctx, board } = await gallery(browser, 390, "reduce");
  await board.locator(".cb__lead-btn").first().click();
  const moving = await board.evaluate((root) =>
    [root, ...root.querySelectorAll<HTMLElement>("*")]
      .map((el) => getComputedStyle(el))
      .filter((s) => {
        const durations = s.transitionDuration.split(",").map(parseFloat);
        const moving = s.transitionProperty.split(",").map((p) => p.trim()).filter((p, i) => (durations[i % durations.length] ?? 0) > 0 && !["fill", "color", "background-color", "border-color", "stroke", "opacity"].includes(p));
        return (s.animationName !== "none" && s.animationDuration !== "0s") || moving.length > 0;
      }).length,
  );
  expect(moving).toBe(0);
  await ctx.close();
});
