import { expect, test, type Page } from "@playwright/test";
import { closePanel, openPanel, startGame, settle } from "./setupGame";
import { pickRoom, pileCoins } from "./move";

// The live game screen (M2-6) at every launch viewport (decisions.md
// 2026-11-01 "Web-first launch; responsive everywhere"): no horizontal
// overflow and every target at least 44 px, with the move panel open and a
// room picked (slider and the Security watch picker showing), and the bank
// board (M2-9) picking a room.

const VIEWPORTS = [
  { width: 360, height: 740 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
];

test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "viewports are set per test"));

async function smallTargets(page: Page) {
  await settle(page);
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("a[href], button, input, select, textarea, [role=button]")]
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 0 && (r.width < 44 || r.height < 44))
      .map(({ el, r }) => `${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim()} ${Math.round(r.width)}x${Math.round(r.height)}`),
  );
}

const overflow = (page: Page) =>
  page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth, viewport: window.innerWidth }));

for (const viewport of VIEWPORTS) {
  for (const touch of [false, true]) {
    test(`game screen at ${viewport.width}x${viewport.height}${touch ? " touch" : ""}: no overflow, targets ≥44px @move`, async ({ browser }) => {
      const ctx = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch });
      const page = await ctx.newPage();
      // The host pauses at once: round 1 stays open while the test looks around (design §16).
      const game = await startGame(page.request, { bots: 5 });
      expect((await page.request.post(`/api/games/${game.id}/pause`)).ok()).toBe(true);
      await page.goto(`/game/${game.id}`);
      await openPanel(page, "This round");
      await expect(page.getByRole("heading", { name: "Round 1 · Pick your room", level: 2 })).toBeVisible();
      await pickRoom(page, "Security");
      await expect(page.getByRole("group", { name: "Room to watch" })).toBeVisible();

      const o = await overflow(page);
      expect(o.scroll).toBeLessThanOrEqual(o.client);
      expect(o.viewport).toBe(viewport.width);
      expect(await smallTargets(page)).toEqual([]);

      await pickRoom(page, "Vault");
      // The coins and the two bags.
      await expect(page.locator("[data-pile=duffel]")).toBeVisible();
      await expect(page.locator("[data-pile=pocket]")).toBeVisible();
      const o2 = await overflow(page);
      expect(o2.scroll).toBeLessThanOrEqual(o2.client);
      expect(await smallTargets(page)).toEqual([]);
      // A coin picked up (#232): it lifts and drop places show in the Grab row and the Pocket, still fitting.
      await pileCoins(page, "room").first().click();
      await expect(page.getByRole("button", { name: "Drop the coin in your pocket" })).toBeVisible();
      const held = await overflow(page);
      expect(held.scroll).toBeLessThanOrEqual(held.client);
      expect(await smallTargets(page)).toEqual([]);
      await pileCoins(page, "room").first().click(); // put it down again

      // M2-9: the bank board is the main board; tapping a room picks it in the move panel.
      await closePanel(page); // below 1024 px the sheet covers the board
      const board = page.getByRole("region", { name: "The bank" });
      const bank = await board.locator(".bank__svg").boundingBox();
      expect(bank!.x).toBeGreaterThanOrEqual(0);
      expect(bank!.x + bank!.width).toBeLessThanOrEqual(viewport.width);
      await board.locator(".bank-room[data-room=office]").click();
      await openPanel(page, "This round");
      await expect(page.locator("#move-h")).toHaveText("Round 1 · Office");
      const o3 = await overflow(page);
      expect(o3.scroll).toBeLessThanOrEqual(o3.client);
      expect(await smallTargets(page)).toEqual([]);

      // The shell's other panels (side tabs from 1024 px, sheets below), each fitting the screen.
      for (const name of ["Crew", "Chat"] as const) {
        await openPanel(page, name);
        const o5 = await overflow(page);
        expect(o5.scroll, `${name} panel: overflow`).toBeLessThanOrEqual(o5.client);
        expect(await smallTargets(page), `${name} panel: small targets`).toEqual([]);
      }

      // From 1024 px the top bar's content sits in the shell's column: the logo and the status strip share a left edge, and the bar ends where the strip does.
      if (viewport.width >= 1024) {
        // The link's box hangs 6 px into the margin so the drawn logo, its first child, lines up with the gutter.
        const home = (await page.locator(".topbar__home > :first-child").first().boundingBox())!;
        const strip = (await page.locator(".shell__status").boundingBox())!;
        expect(Math.abs(home.x - strip.x), "logo and status strip share a left edge").toBeLessThanOrEqual(1);
        const last = (await page.locator(".topbar > :last-child").boundingBox())!;
        expect(Math.abs(last.x + last.width - (strip.x + strip.width)), "the top bar ends at the strip's right edge").toBeLessThanOrEqual(1);
      }
      await ctx.close();
    });
  }
}
