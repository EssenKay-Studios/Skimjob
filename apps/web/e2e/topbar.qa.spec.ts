import { expect, test, type Page } from "@playwright/test";
import { closePanel, openPanel, settle, startGame } from "./setupGame";
import "./noRoleIntro";

// QA (PR #335, #240): the top bar's money drawings at their edges, past the cap, a three-digit share,
// an almost-empty and an empty bank, your stash matching the role section, and the strip inside the
// safe-area insets with its "i" tips still 44 px targets (design §6.1, §7, §7.3, §15.6; ui-style responsive).
const WIDTHS = [360, 390, 768, 1024, 1280];

/** Rewrites every view the real server sends with `patch`, so the top bar shows the given numbers. */
async function patchViews(page: Page, patch: { stash: number; share: number; bank: number }) {
  await page.routeWebSocket(/\/api\/games\/.*\/ws$/, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((m) => {
      if (typeof m !== "string" || !m.startsWith('{"view"')) return ws.send(m);
      const msg = JSON.parse(m) as { view: { me: { stash: number }; share: number; bank: number } };
      msg.view.me.stash = patch.stash;
      msg.view.share = patch.share;
      msg.view.bank = patch.bank;
      ws.send(JSON.stringify(msg));
    });
  });
}

test("past the cap the pouch and duffel stay full, a big share writes small, an almost-empty safe keeps one coin @board", async ({ page }, info) => {
  test.skip(info.project.name !== "mobile", "viewports are set per test");
  test.setTimeout(90_000);
  const game = await startGame(page.request, { bots: 4 });
  await patchViews(page, { stash: 177, share: 150, bank: 1 });
  await page.goto(`/game/${game.id}`);
  // design §7, §15.6 (owner, 19 Nov): your pocket is your stash above the share; the role card keeps the whole stash.
  await expect(page.getByRole("img", { name: "Your pocket: 27 coins" })).toBeVisible();
  await expect(page.locator(".hud__pocket .money-bag__num")).toHaveText("27");
  await openPanel(page, "Crew");
  await expect(page.locator(".role-card__stash .num")).toHaveText("177");
  await closePanel(page);
  // Past the cap of 12 the bags stay full and only the number counts on.
  await expect(page.locator(".hud__pocket .money-bag__coin")).toHaveCount(12);
  await expect(page.locator(".hud__share .money-bag__coin")).toHaveCount(12);
  await expect(page.locator(".hud__share .money-bag__num")).toHaveText("150");
  await expect(page.locator(".hud__share .money-bag__num")).toHaveClass(/money-bag__num--long/);
  // design §6.1: 1 coin left of a full bank still shows one coin, and no total.
  await expect(page.locator(".hud__bank .money-bag__coin")).toHaveCount(1);
  await expect(page.locator(".hud__bank .money-bag__num")).toHaveText("1");
  await expect(page.locator(".hud")).not.toContainText("/");
  // The three-digit number stays inside its drawing at every width.
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await settle(page);
    const fits = await page.evaluate(() => {
      const num = document.querySelector(".hud__share .money-bag__num")!.getBoundingClientRect();
      const art = document.querySelector(".hud__share .money-bag__art")!.getBoundingClientRect();
      return num.left >= art.left && num.right <= art.right;
    });
    expect(fits, `${width}px: 150 inside the duffel`).toBe(true);
    await page.screenshot({ path: test.info().outputPath(`topbar-big-${width}.png`), clip: { x: 0, y: 0, width, height: 360 } });
  }
});

test("an empty stash, share and bank draw no coins @board", async ({ page }, info) => {
  test.skip(info.project.name !== "mobile", "one run is enough");
  test.setTimeout(90_000);
  const game = await startGame(page.request, { bots: 2 });
  await patchViews(page, { stash: 0, share: 0, bank: 0 });
  await page.goto(`/game/${game.id}`);
  await expect(page.getByRole("img", { name: "Bank: 0 coins left" })).toBeVisible();
  await expect(page.locator(".hud .money-bag__coin")).toHaveCount(0);
  await expect(page.locator(".hud .money-bag__num")).toHaveText(["0", "0", "0"]);
});

test("with a notch the top bar stays inside the safe area, padded, and its i tips stay 44 px targets @board", async ({ page }, info) => {
  test.skip(info.project.name !== "mobile", "viewports are set per test");
  test.setTimeout(90_000);
  const game = await startGame(page.request, { bots: 4 });
  const cdp = await page.context().newCDPSession(page);
  const inset = 48;
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { left: inset, right: inset, top: 30, bottom: 20 } });
  await page.goto(`/game/${game.id}`);
  await page.locator(".hud__pocket").waitFor();
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await settle(page);
    const m = await page.evaluate(() => {
      const r = (q: string) => document.querySelector(q)!.getBoundingClientRect();
      const tips = [...document.querySelectorAll(".hud .infotip")].map((t) => t.getBoundingClientRect()).map((b) => Math.min(b.width, b.height));
      return {
        hudLeft: r(".hud").left,
        hudRight: window.innerWidth - r(".hud").right,
        stats: [...document.querySelectorAll(".hud .hud__stat")].map((s) => ({ left: s.getBoundingClientRect().left, right: s.getBoundingClientRect().right })),
        tips,
        overflow: document.documentElement.scrollWidth > window.innerWidth,
        inner: window.innerWidth,
      };
    });
    expect(m.overflow, `${width}px overflow`).toBe(false);
    expect(m.hudLeft, `${width}px: the strip clear of the left inset`).toBeGreaterThanOrEqual(inset);
    expect(m.hudRight, `${width}px: the strip clear of the right inset`).toBeGreaterThanOrEqual(inset);
    for (const { left: l, right: r } of m.stats) {
      expect(l, `${width}px: a stat inside the left inset`).toBeGreaterThanOrEqual(inset);
      expect(m.inner - r, `${width}px: a stat inside the right inset`).toBeGreaterThanOrEqual(inset);
    }
    expect(m.tips, `${width}px: five i tips`).toHaveLength(5);
    for (const t of m.tips) expect(t, `${width}px: an i tip's target`).toBeGreaterThanOrEqual(44);
    await page.screenshot({ path: test.info().outputPath(`topbar-notch-${width}.png`), clip: { x: 0, y: 0, width, height: 360 } });
  }
});
