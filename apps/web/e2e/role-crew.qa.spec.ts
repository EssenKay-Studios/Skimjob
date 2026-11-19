import { expect, test, type Page } from "@playwright/test";
import { isWide, openPanel, startGame } from "./setupGame";
import "./noRoleIntro";

// QA #327: the role section lives in Crew (design §11, §15.6), and a move power's "Use power"
// (design §11.1) brings up the move panel every time, even when This round was scrolled away from it.
// The default seed deals the host the Electrician (a move power), as in roles.spec.ts.

const usePower = async (page: Page) => {
  await openPanel(page, "Crew");
  await page.locator(".crew-panel .role-card").getByRole("button", { name: "Role card", exact: true }).click();
  const card = page.getByRole("dialog").filter({ hasText: "Your role · secret" });
  await card.getByRole("button", { name: "Use power" }).click();
  await expect(card).toHaveCount(0);
  if (!isWide(page)) await expect(page.locator("dialog.bsheet[open] .bsheet__head h2")).toHaveText("This round");
  await expect(page.locator("#move-h")).toBeInViewport();
};

test("Use power twice in a row, with This round scrolled to the meetings each time, lands on the move both times @roles", async ({ page }) => {
  test.setTimeout(90_000);
  const game = await startGame(page.request, { bots: 4, sessionLength: "1h" });
  await page.goto(`/game/${game.id}`);
  await openPanel(page, "This round");
  await expect(page.locator("#move-h")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(".round .role-card")).toHaveCount(0);
  for (let i = 0; i < 2; i++) {
    await page.locator("#meetings-h").scrollIntoViewIfNeeded();
    await usePower(page);
  }
});

test("at the 1024 px boundary the role section sits in the Crew side tab, under the crew, never in the This round column @roles", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "sets its own viewport");
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1024, height: 768 });
  const game = await startGame(page.request, { bots: 4, sessionLength: "1h" });
  await page.goto(`/game/${game.id}`);
  await expect(page.locator("#move-h")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(".round .role-card")).toHaveCount(0);
  await openPanel(page, "Crew");
  const role = page.locator(".crew-panel .role-card");
  await expect(role).toBeVisible();
  const crew = await page.locator(".crew-panel .crew").boundingBox();
  const box = await role.boundingBox();
  expect(box!.y).toBeGreaterThanOrEqual(crew!.y + crew!.height);
  await usePower(page);
});
