import { expect, test } from "@playwright/test";
import { grabAll, pickRoom } from "./move";
import { openPanel, startGame } from "./setupGame";
import "./noRoleIntro";

// #361 (design §15.6): the countdown bar is time left over the window's full length, so reloading
// part-way into a round shows it part-drained, not full again.
test("reloading part-way into a round keeps the countdown bar part-drained @move", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const guest = await browser.newContext();
  // 1-hour preset at TIME_SCALE 0.1: 30 s rounds. The guest never moves, so the round runs its full length.
  const game = await startGame(page.request, { bots: 1, guests: [guest.request], sessionLength: "1h" });
  await page.goto(`/game/${game.id}`);
  await openPanel(page, "This round");
  await pickRoom(page, "Lobby");
  await grabAll(page);
  await page.locator(".move__lock").click();
  const fill = () => page.locator(".countdown__bar i").first().evaluate((el) => parseFloat(el.style.getPropertyValue("--left")));
  await expect.poll(fill, { timeout: 15_000 }).toBeLessThan(85);
  await page.reload();
  await openPanel(page, "This round");
  await expect(page.locator(".countdown__bar i").first()).toBeVisible();
  expect(await fill()).toBeLessThan(90);
});
