import { expect, test, type APIRequestContext } from "@playwright/test";
import { openPanel } from "./setupGame";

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
    await about.scrollIntoViewIfNeeded();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(0);
    const box = await about.boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= width, `section inside the viewport at ${width}px`).toBe(true);
    await page.screenshot({ path: test.info().outputPath(`rulebook-about-${width}.png`) });
  }
});
