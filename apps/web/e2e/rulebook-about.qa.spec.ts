import { expect, test, type APIRequestContext } from "@playwright/test";
import { openPanel } from "./setupGame";
import "./noRoleIntro";

// QA for #325: the rulebook opens with "The game" (design §1, §6, §8, §15.6) and
// fits at every launch width (CLAUDE.md UI rules).

async function ok<T>(res: Awaited<ReturnType<APIRequestContext["post"]>>): Promise<T> {
  expect(res.ok(), `${res.url()} → ${res.status()} ${await res.text()}`).toBe(true);
  return (await res.json()) as T;
}

test("the rulebook opens with The game and fits at 360-1280 px @roles", async ({ page }) => {
  test.skip(test.info().project.name !== "desktop", "one run covers all widths");
  test.setTimeout(90_000);
  const req = page.context().request;
  await ok(await req.post("/api/auth/guest", { data: { nickname: "Host" } }));
  const game = await ok<{ id: string }>(await req.post("/api/games", { data: { settings: { sessionLength: "1h" } } }));
  for (let i = 0; i < 3; i++) await ok(await req.post(`/api/games/${game.id}/bots`, { data: {} }));
  await ok(await req.post(`/api/games/${game.id}/start`, { data: { seed: "rb-about" } }));
  await ok(await req.patch("/api/me", { data: { tips: false } }));
  await page.goto(`/game/${game.id}`);
  await openPanel(page, "Crew");
  await page.locator(".role-card").getByRole("button", { name: "Rules", exact: true }).click({ timeout: 20_000 });
  const sheet = page.getByRole("dialog", { name: "This game" });
  await expect(sheet).toBeVisible();
  const headings = sheet.locator(".rulebook__sec h3");
  await expect(headings.first()).toHaveText("The game");
  await expect(headings.nth(1)).toHaveAttribute("id", "rb-roles");
  const about = sheet.locator("section[aria-labelledby='rb-about']");
  await expect(about).toContainText("robs one bank");
  await expect(about).toContainText("How you win: If at least");
  await expect(about).toContainText("two-thirds");
  await expect(about).toContainText("How the crew loses:");
  for (const width of [360, 390, 768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await sheet.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => undefined))));
    await about.scrollIntoViewIfNeeded();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(0);
    await expect
      .poll(async () => {
        const box = await about.boundingBox();
        return !!box && box.x >= 0 && box.x + box.width <= width;
      }, { message: `section inside the viewport at ${width}px` })
      .toBe(true);
    // #356: every section is boxed (a sketch frame) and none splits across columns.
    const secs = sheet.locator(".rulebook__sec");
    expect(await secs.count()).toBeGreaterThanOrEqual(5);
    // SketchFrame draws its outline as an svg.sk-art child; one per boxed section.
    expect(await sheet.locator(".rulebook__sec > svg.sk-art").count()).toBe(await secs.count());
    // Line length stays as long as before the boxes (main: 308 / 338 / 340 / 305 / 338 px; the sheet now keeps 10px inline padding below 900px).
    const lineMin = { 360: 288, 390: 318, 768: 320, 1024: 305, 1280: 338 }[width]!;
    expect((await about.locator("p").first().boundingBox())!.width, `about paragraph width at ${width}px`).toBeGreaterThanOrEqual(lineMin);
    const boxes = await secs.evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ x: r.x, y: r.y, b: r.bottom, w: r.width })));
    if (width <= 768) {
      expect(new Set(boxes.map((b) => Math.round(b.x / 40))).size, `one column at ${width}px`).toBe(1);
    } else {
      // Columns end roughly level (within the tallest section) and a section sits close under the one above it.
      const cols = new Map<number, number>();
      for (const b of boxes) cols.set(Math.round(b.x / 40), Math.max(cols.get(Math.round(b.x / 40)) ?? 0, b.b));
      const ends = [...cols.values()];
      const shortest = Math.min(...boxes.map((b) => b.b - b.y));
      expect(Math.max(...ends) - Math.min(...ends), `column bottoms at ${width}px`).toBeLessThanOrEqual(shortest * 2);
      for (const b of boxes) {
        const above = boxes.filter((o) => Math.round(o.x / 40) === Math.round(b.x / 40) && o.b <= b.y + 1).map((o) => o.b);
        if (above.length) expect(b.y - Math.max(...above), `gap above a section at ${width}px`).toBeLessThanOrEqual(30);
      }
    }
    await page.screenshot({ path: test.info().outputPath(`rulebook-about-${width}.png`) });
  }
});
