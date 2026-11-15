import { expect, test, type Browser } from "@playwright/test";
import { openPanel, startGame } from "./setupGame";

// QA (#246, PR #313): the case board's Players strip as compact avatar + initials
// chips (design §15.4) in a live 12-seat game, at the five launch widths, by touch
// and by mouse: one row, no name text, distinct initials, ≥44 px, no vertical
// scroll; a tapped chip goes red and names the player in "About <name>" and on
// the note. Plus, on the gallery: the ⚠ and pin badges stay inside the chip and
// clear of the initials themselves (they may touch the initials badge's edge).

const VIEWPORTS = [
  { width: 360, height: 740 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
];

test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "viewports are set per test"));

const overlap = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

async function context(browser: Browser, viewport: (typeof VIEWPORTS)[number], touch: boolean) {
  return browser.newContext({ viewport, hasTouch: touch, isMobile: touch && viewport.width < 1024 });
}

for (const viewport of VIEWPORTS) {
  for (const touch of [true, false]) {
    test(`12 seats at ${viewport.width}px by ${touch ? "touch" : "mouse"}: one row of initials chips, a tapped chip is red and named @caseboard`, async ({ browser }, info) => {
      test.setTimeout(60_000);
      const ctx = await context(browser, viewport, touch);
      const page = await ctx.newPage();
      const game = await startGame(page.request, { bots: 11, sessionLength: "1w" });
      await page.goto(`/game/${game.id}`);
      await openPanel(page, "Case");
      const board = page.getByRole("region", { name: "Case board" });
      const strip = board.getByRole("list", { name: "Players" });
      const chips = strip.getByRole("button");
      await expect(chips).toHaveCount(11);
      const tops = await chips.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
      expect(new Set(tops).size, "one row").toBe(1);
      // Two-letter initials, all different; no letters drawn outside the avatar.
      const tags = await chips.locator(".crook-tag__text").allTextContents();
      expect(tags).toHaveLength(11);
      for (const t of tags) expect(t).toMatch(/^\S{2}$/u);
      expect(new Set(tags).size, "initials tell seats apart").toBe(11);
      const outside = await chips.evaluateAll((els) => els.map((el) => [...el.children].filter((c) => !c.matches(".crook-avatar")).map((c) => c.textContent).join("")));
      for (const o of outside) expect(o).toMatch(/^\d*$/);
      // No vertical scroll from the strip; chips ≥44 px.
      expect(await strip.evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true);
      for (const b of await chips.all()) {
        const r = (await b.boundingBox())!;
        expect(Math.min(r.width, r.height)).toBeGreaterThanOrEqual(44);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      // The last chip (scrolled to): pressed, red, and its full name shows above the leads and on the note.
      const last = chips.nth(10);
      const name = (await last.getAttribute("aria-label"))!.split(",")[0]!;
      if (touch) await last.tap();
      else await last.click();
      await expect(last).toHaveAttribute("aria-pressed", "true");
      const [bg, clay] = await last.evaluate((el) => {
        const probe = document.createElement("div");
        probe.style.background = "var(--clay-l)";
        el.appendChild(probe);
        const want = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return [getComputedStyle(el).backgroundColor, want];
      });
      expect(bg).toBe(clay);
      await expect(board.locator(".cb__filter")).toContainText(`About ${name}`);
      await expect(board.getByRole("group", { name: `Your note on ${name}` })).toBeVisible();
      await page.screenshot({ path: info.outputPath(`chips-12-${viewport.width}-${touch ? "touch" : "mouse"}.png`) });
      await ctx.close();
    });
  }
}

for (const viewport of VIEWPORTS) {
  test(`gallery at ${viewport.width}px: ⚠ and pin badges sit inside the chip, clear of the initials @caseboard`, async ({ browser }, info) => {
    const ctx = await context(browser, viewport, true);
    const page = await ctx.newPage();
    await page.goto("/dev/gallery");
    const section = page.locator('section[aria-labelledby="g-caseboard"]');
    await section.scrollIntoViewIfNeeded();
    const board = section.getByRole("region", { name: "Case board" }).first();
    const ben = board.locator(".cb__player").first();
    // Ben has 1 ⚠ and 1 pin in the demo: both badges are drawn.
    await board.getByRole("button", { name: "All", exact: true }).click();
    await board.locator(".cb__players").screenshot({ path: info.outputPath(`strip-${viewport.width}.png`) });
    const chip = (await ben.boundingBox())!;
    const tag = (await ben.locator(".crook-tag__text").boundingBox())!;
    for (const sel of [".cb__warn", ".cb__pinct"]) {
      const badge = ben.locator(sel);
      if ((await badge.count()) === 0) continue;
      const b = (await badge.boundingBox())!;
      expect(b.x).toBeGreaterThanOrEqual(chip.x);
      expect(b.y).toBeGreaterThanOrEqual(chip.y);
      expect(b.x + b.width).toBeLessThanOrEqual(chip.x + chip.width + 0.5);
      expect(b.y + b.height).toBeLessThanOrEqual(chip.y + chip.height + 0.5);
      expect(overlap(b, tag), `${sel} covers the initials`).toBe(false);
    }
    await ctx.close();
  });
}
