import { expect, test } from "@playwright/test";
import { openPanel, startGame } from "./setupGame";
import "./noRoleIntro";

// QA (M2-10, PR #46; #202; #378): the seat's own pins stay private, the players'
// seat notes are gone (design §15.3), and 12 seats fit at the narrowest and widest widths.
// (The hidden-tab recap is reported as a bug on the PR, not tested here.)

test("pins stay private; hostile pin ids are refused; the seat-note route is gone @caseboard", async ({ browser }, info) => {
  test.skip(info.project.name !== "desktop", "one viewport is enough for the flow");
  test.setTimeout(60_000);
  const hostCtx = await browser.newContext();
  const guestCtx = await browser.newContext();
  const host = await hostCtx.newPage();
  const guest = await guestCtx.newPage();
  const game = await startGame(host.request, { bots: 2, guests: [guest.request], sessionLength: "1w" });
  // A lead pinned on the guest is saved for the host only.
  expect((await host.request.put(`/api/games/${game.id}/notes/pins`, { data: { pins: ["r1.crew:p2"] } })).ok()).toBe(true);
  const mine = (await (await host.request.get(`/api/games/${game.id}/notes`)).json()) as Record<string, unknown>;
  expect(mine).toEqual({ lastSeen: expect.any(Number), pins: ["r1.crew:p2"] });
  const theirs = (await (await guest.request.get(`/api/games/${game.id}/notes`)).json()) as Record<string, unknown>;
  expect(theirs.pins).toEqual([]);
  expect(theirs).not.toHaveProperty("board");
  // A pin id that isn't one is refused.
  expect((await host.request.put(`/api/games/${game.id}/notes/pins`, { data: { pins: ["<script>"] } })).status()).toBe(400);
  // design §15.3 (#378): no seat notes any more; a stranger reads nothing.
  expect((await host.request.patch(`/api/games/${game.id}/notes/board`, { data: { subject: "p2", note: "x" } })).status()).toBe(404);
  const strangerCtx = await browser.newContext();
  const stranger = strangerCtx.request;
  await stranger.post("/api/auth/guest", { data: { nickname: "Nosy" } });
  expect((await stranger.get(`/api/games/${game.id}/notes`)).status()).toBe(404);
  await guest.goto(`/game/${game.id}`);
  await openPanel(guest, "Case");
  await expect(guest.getByRole("region", { name: "Case board" }).getByRole("group", { name: "Pinned" })).toHaveCount(0);
  await strangerCtx.close();
  await hostCtx.close();
  await guestCtx.close();
});

for (const viewport of [
  { width: 360, height: 740 },
  { width: 1280, height: 800 },
]) {
  test(`12 seats at ${viewport.width}px: the Players strip, a tapped player and the crew fit, targets ≥44px @caseboard`, async ({ browser }, info) => {
    test.skip(info.project.name !== "mobile", "viewports are set per test");
    test.setTimeout(60_000);
    const ctx = await browser.newContext({ viewport, hasTouch: viewport.width < 1024, isMobile: viewport.width < 1024 });
    const page = await ctx.newPage();
    const game = await startGame(page.request, { bots: 11, sessionLength: "1w" });
    await page.goto(`/game/${game.id}`);
    await openPanel(page, "Case");
    const board = page.getByRole("region", { name: "Case board" });
    const seats = board.getByRole("list", { name: "Players" }).getByRole("button");
    await expect(seats).toHaveCount(11);
    // The last seat (the strip scrolls to it): its alibis and your case on it.
    await seats.nth(10).click();
    const about = board.getByRole("group", { name: /^About / });
    await expect(about).toContainText("Your case on");
    // Each panel (a side tab from 1024 px, a sheet below) fits and has 44 px targets.
    const fits = async (selector: string) => {
      const o = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
      expect(o.scroll).toBeLessThanOrEqual(o.client);
      const small = await page.evaluate(
        (sel) =>
          [...document.querySelectorAll<HTMLElement>(sel)]
            .map((el) => el.getBoundingClientRect())
            .filter((r) => r.width > 0 && (r.width < 44 || r.height < 44)).length,
        selector,
      );
      expect(small).toBe(0);
    };
    const box = await about.boundingBox();
    expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width);
    await fits(".cb button");
    await openPanel(page, "Crew");
    await expect(page.locator(".crew .crew-seat")).toHaveCount(12);
    await fits(".crew button");
    if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/qa-m210-12seats-${viewport.width}.png`, fullPage: true });
    await ctx.close();
  });
}
