import { LESSONS, RULESETS } from "@skimjob/content";
import { expect as baseExpect, test, type Locator, type Page } from "@playwright/test";
import { grabAll, pickRoom } from "./move";
import { openPanel, settle, skipRoleIntro } from "./setupGame";
import "./noRoleIntro";

// The role card at the start (owner, 19 Nov) would cover what these tests look at: shown already.
test.beforeEach(({ page }) => skipRoleIntro(page));

const expect = baseExpect.configure({ timeout: 15_000 });

// S4.10, design §14: Learn the game. From the start page a player starts a
// single-player game with 3 bots under the Learn ruleset (6 rounds, no shop) and a
// scripted guide pop-up opens at each step; a step once dismissed never returns.
// Which step is due is unit-tested in game/guide.test.ts. The host's pause holds
// the 15 min preset's short e2e round while the test reads.

const guide = RULESETS.learn!.guide;
const title = (id: string) => guide.find((s) => s.id === id)!.title;
const stepDialog = (page: Page, id: string) => page.getByRole("dialog", { name: title(id) });

async function gotIt(page: Page, id: string): Promise<void> {
  const dialog = stepDialog(page, id);
  await expect(dialog).toBeVisible({ timeout: 60_000 });
  await dialog.getByRole("button", { name: "Got it" }).click();
  await expect(dialog).toBeHidden();
}

/**
 * The pop-ups a round 1 raid and its briefing add, which can come before the steps this test checks: the raid,
 * shakedown, missing-coins and one-star lessons (design §20.6) and the guide's step after a meeting. Any other pop-up
 * (a guide step out of order) is left open, so the step the test waits for never shows and the test fails.
 */
const RAID_POPUPS = [LESSONS.raid.title, LESSONS.shakedown.title, LESSONS.missing.title, LESSONS.oneStar.title, title("meeting")];

/**
 * Clears one thing a round 1 raid put in the way, if any, and says whether it did: the briefing's vote waiting for you
 * (this game is untimed: you skip), its result card, or one of `RAID_POPUPS`. Whether the bots' grabs ring up a raid
 * in round 1 depends on the game's seed.
 */
async function clearOne(page: Page): Promise<boolean> {
  const seen = (l: Locator) => l.isVisible().catch(() => false);
  const tap = (l: Locator) => l.click({ timeout: 1000 }).then(() => true, () => false);
  const vote = page.getByRole("dialog", { name: "Who's skimming?" });
  if (await seen(vote)) {
    await tap(vote.getByRole("group", { name: "Your vote" }).getByRole("button", { name: "Skip" }));
    await tap(vote.getByRole("button", { name: "Cast vote" }));
    await tap(vote.getByRole("button", { name: "Back to the board" }));
    return true;
  }
  // A phone's open sheet is modal: its own Vote now button then (as openVote does).
  const sheet = page.locator("dialog.bsheet[open]");
  const now = ((await sheet.count()) ? sheet : page).getByRole("button", { name: "Vote now" }).first();
  const card = page.getByRole("button", { name: "Back to the bank" });
  const tips = RAID_POPUPS.map((name) => page.getByRole("dialog", { name }).getByRole("button", { name: "Got it" }));
  // The result card and the pop-ups sit over the page: they go before a Vote now button behind them.
  for (const l of [card, ...tips, now]) if ((await seen(l)) && (await tap(l))) return true;
  return false;
}

/** Clears everything in the way, until 5 s pass with nothing new. */
async function clearAll(page: Page): Promise<void> {
  let quiet = 0;
  await expect.poll(async () => ((await clearOne(page)) ? (quiet = 0) : ++quiet) >= 20, { message: "nothing is left in the way", intervals: [250], timeout: 60_000 }).toBe(true);
}

/** Starts a Learn the game from the start page and pauses it (the player is its host). */
async function startLearn(page: Page): Promise<string> {
  await page.goto("/");
  await page.getByRole("button", { name: "Learn the game" }).click();
  await expect(page.getByRole("heading", { name: "Learn the game" })).toBeVisible();
  await page.getByLabel("Your name in this game").fill("Mara");
  await page.getByRole("button", { name: "Start the lesson" }).click();
  await page.waitForURL(/\/game\//);
  const id = page.url().split("/game/")[1]!;
  expect((await page.request.post(`/api/games/${id}/pause`)).ok()).toBe(true);
  return id;
}

test("Learn the game: you and 3 bots, 6 rounds, no shop, a guide pop-up at each step @learn", async ({ page }) => {
  test.setTimeout(150_000);
  const id = await startLearn(page);

  // Round 1 opens with the welcome, then your role and your move, each once.
  const welcome = stepDialog(page, "welcome");
  await expect(welcome).toBeVisible();
  await expect(welcome).toContainText(`Guide · 1 of ${guide.length}`);
  for (const line of guide[0]!.lines) await expect(welcome).toContainText(line);
  await gotIt(page, "welcome");
  await page.reload();
  await gotIt(page, "role");
  await expect(welcome).toBeHidden();
  await gotIt(page, "move");

  await expect(page.getByText("Round 1 of 6")).toBeVisible();
  await openPanel(page, "This round");
  await expect(page.getByRole("button", { name: "Black market" })).toHaveCount(0);
  await pickRoom(page, "Lobby");
  await grabAll(page);
  await page.locator(".move__lock").click();

  // Locked in: the guide explains the alibi pop-up before it comes.
  await expect(stepDialog(page, "alibi")).toContainText("miss them and the crew sees the room you were really in");
  await gotIt(page, "alibi");
  expect((await page.request.post(`/api/games/${id}/resume`)).ok()).toBe(true);

  // The round resolves: the real alibi pop-up, then round 2 teaches the snapshot card.
  const popup = page.getByRole("dialog", { name: "Psst. Where were you?" });
  await expect(popup).toBeVisible({ timeout: 60_000 });
  await popup.getByRole("group", { name: "Where you say you were" }).getByRole("button", { name: /^Office/ }).click();
  await popup.getByRole("button", { name: "I was in the Office" }).click();
  // A raid in round 1 calls a briefing: its vote and result card go first, and the step waits for them.
  const snapshot = stepDialog(page, "snapshot");
  await expect.poll(async () => (await snapshot.isVisible()) || ((await clearOne(page)) && false), { message: "the snapshot step shows", timeout: 90_000 }).toBe(true);
  await gotIt(page, "snapshot");
  // Your Lobby coin rang its bell (owner, 19 Nov): the bell lesson follows the guide's step.
  const bell = page.getByRole("dialog", { name: LESSONS.bell.title });
  // After a raid and its briefing, their pop-ups (the raid lesson, the guide's meeting step, a late result card) may come first.
  await expect.poll(async () => (await bell.isVisible()) || ((await clearOne(page)) && false), { message: "the bell lesson shows", timeout: 30_000 }).toBe(true);
  await bell.getByRole("button", { name: "Got it" }).click();
  await expect(bell).toBeHidden();

  // Anything still queued after it (a lesson, a result card held behind the lesson) is closed too.
  await clearAll(page);

  // Round 2: the first bot's scripted line is in the crew chat, and a reload keeps it.
  const line = RULESETS.learn!.botLines[0]!.text;
  await openPanel(page, "Chat");
  await expect(page.getByText(line)).toBeVisible();
  await page.reload();
  // A reload shows a result card that wasn't closed on this device again.
  await clearAll(page);
  await openPanel(page, "Chat");
  await expect(page.getByText(line)).toBeVisible();
});

test("the guide pop-up fits every launch width with a 44 px Got it @learn", async ({ page }, info) => {
  test.skip(info.project.name !== "mobile", "viewports are set in the test");
  test.setTimeout(90_000);
  await startLearn(page);
  const dialog = stepDialog(page, "welcome");
  for (const vp of [
    { width: 360, height: 740 },
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1024, height: 768 },
    { width: 1280, height: 800 },
  ]) {
    await page.setViewportSize(vp);
    await expect(dialog).toBeVisible();
    await settle(page);
    const box = (await dialog.locator(".dialog__sheet").boundingBox())!;
    expect(box.x, `${vp.width}`).toBeGreaterThanOrEqual(-1);
    expect(box.x + box.width, `${vp.width}`).toBeLessThanOrEqual(vp.width + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${vp.width}`).toBe(true);
    const ok = dialog.getByRole("button", { name: "Got it" });
    expect(await ok.evaluate((el) => (el as HTMLElement).offsetHeight), `${vp.width}`).toBeGreaterThanOrEqual(44);
  }
});
