import { expect, test, type APIRequestContext } from "@playwright/test";
import { openPanel } from "./setupGame";
import "./noRoleIntro";

// QA for #356: the rulebook's boxed sections flow down CSS columns (design §15.6,
// CLAUDE.md UI rules). Column count at the 900 / 1200 px breakpoints, reading order
// down each column then across, no section split over two columns, every box the
// full column width, and Close still works after scrolling to the end.

async function ok<T>(res: Awaited<ReturnType<APIRequestContext["post"]>>): Promise<T> {
  expect(res.ok(), `${res.url()} → ${res.status()} ${await res.text()}`).toBe(true);
  return (await res.json()) as T;
}

const ORDER = ["The game", "Roles in play", "Black market", "Rooms", "Events", "Numbers", "Terms"];

test("rulebook columns: breakpoints, reading order, no split, full-width boxes, Close @roles", async ({ page }) => {
  test.skip(test.info().project.name !== "desktop", "one run covers all widths");
  test.setTimeout(120_000);
  const req = page.context().request;
  await ok(await req.post("/api/auth/guest", { data: { nickname: "Host" } }));
  const game = await ok<{ id: string }>(await req.post("/api/games", { data: { settings: { sessionLength: "1h" } } }));
  for (let i = 0; i < 3; i++) await ok(await req.post(`/api/games/${game.id}/bots`, { data: {} }));
  await ok(await req.post(`/api/games/${game.id}/start`, { data: { seed: "rb-cols" } }));
  await ok(await req.patch("/api/me", { data: { tips: false } }));
  await page.goto(`/game/${game.id}`);
  await openPanel(page, "Crew");
  await page.locator(".role-card").getByRole("button", { name: "Rules", exact: true }).click({ timeout: 20_000 });
  const sheet = page.getByRole("dialog", { name: "This game" });
  await expect(sheet).toBeVisible();
  const close = sheet.locator(".btn", { hasText: "Close" });

  // Widest first, so the last pass (360 px, the tightest) ends by closing the sheet.
  for (const [width, cols] of [[1280, 3], [1200, 3], [1199, 2], [1024, 2], [900, 2], [899, 1], [768, 1], [390, 1], [360, 1]] as const) {
    await page.setViewportSize({ width, height: 800 });
    await sheet.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => undefined))));

    const layout = await sheet.locator(".rulebook").evaluate((book) => {
      const cs = getComputedStyle(book);
      const gap = parseFloat(cs.columnGap);
      const n = cs.columnCount === "auto" ? 1 : Number(cs.columnCount);
      const inner = book.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const secs = [...book.querySelectorAll<HTMLElement>(":scope > .rulebook__sec")].map((s) => {
        const r = s.getBoundingClientRect();
        return { title: s.querySelector("h3")!.textContent!, x: r.x, y: r.y, w: r.width, frags: s.getClientRects().length, mr: parseFloat(getComputedStyle(s).marginRight) };
      });
      return { n, colW: (inner - gap * (n - 1)) / n, secs };
    });

    expect(layout.n, `column count at ${width}px`).toBe(cols);
    const titles = layout.secs.map((s) => s.title);
    // DOM order follows the ticket's reading order (sections absent from this game skipped).
    expect(titles, `DOM order at ${width}px`).toEqual(ORDER.filter((t) => titles.includes(t)));
    expect(titles.length, `sections at ${width}px`).toBeGreaterThanOrEqual(6);
    // Visual order: down each column, then the next column to the right.
    const xs = [...new Set(layout.secs.map((s) => Math.round(s.x)))].sort((a, b) => a - b);
    expect(xs.length, `used columns at ${width}px`).toBe(cols);
    const visual = [...layout.secs].sort((a, b) => Math.round(a.x) - Math.round(b.x) || a.y - b.y).map((s) => s.title);
    expect(visual, `reading order at ${width}px`).toEqual(titles);
    for (const s of layout.secs) {
      expect(s.frags, `${s.title} in one piece at ${width}px`).toBe(1);
      expect(Math.abs(s.w + s.mr - layout.colW), `${s.title} spans its column at ${width}px`).toBeLessThanOrEqual(1);
    }

    // Scroll to the end and look; Close stays a 44 px target inside the viewport width.
    await sheet.locator(".rulebook__sec").last().scrollIntoViewIfNeeded();
    await page.screenshot({ path: test.info().outputPath(`rulebook-end-${width}.png`) });
    const box = (await close.boundingBox())!;
    expect(Math.min(box.width, box.height), `Close target at ${width}px`).toBeGreaterThanOrEqual(43.5);
    expect(box.x >= 0 && box.x + box.width <= width, `Close inside the width at ${width}px`).toBe(true);
  }
  // From the end of the sheet at 360 px, Close is still reachable and closes it.
  await close.click();
  await expect(sheet).toHaveCount(0);
});
