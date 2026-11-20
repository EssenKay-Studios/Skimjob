import { expect, type Browser, type Locator, type Page } from "@playwright/test";
import { grabAll, pickRoom } from "./move";
import { openPanel, skipRoleIntro, startGame } from "./setupGame";

/**
 * A meeting can fall due in a game that is not about meetings (a third of the bank gone, a raid): its vote window, then
 * its result card, sit over the page as modal dialogs until closed (design §9.6). Waits out the vote and closes the card (a phone's panel sheet is a dialog too, and stays).
 */
export async function clearMeeting(page: Page): Promise<void> {
  const card = page.getByRole("button", { name: "Back to the bank" });
  await expect
    .poll(
      async () => {
        if (await card.isVisible()) await card.click();
        return page.locator("dialog[open]:not(.bsheet)").count();
      },
      { message: "a meeting's vote and result card close", timeout: 90_000 },
    )
    .toBe(0);
}

/**
 * Waits for `target` to show, closing any meeting result card that comes up meanwhile (a card can land after the vote and the
 * Bail window, so "no dialog open" is not the same as "no card coming").
 */
export async function showsAfterCards(page: Page, target: Locator, timeout: number): Promise<void> {
  const card = page.getByRole("button", { name: "Back to the bank" });
  await expect
    .poll(
      async () => {
        if (await card.isVisible()) await card.click();
        return target.isVisible();
      },
      { message: "the target shows once a meeting's result card is closed", timeout },
    )
    .toBe(true);
}

/**
 * Opens the vote dialog from its "Vote now" button (the bottom bar's below 1024 px, the meeting panel's from it): nothing
 * opens it by itself (#344). Waits for the meeting to open first; returns the dialog.
 */
export async function openVote(page: Page, timeout = 20_000): Promise<Locator> {
  const dialog = page.getByRole("dialog", { name: "Who's skimming?" });
  // A phone's open sheet is modal: its own button then; otherwise the bottom bar's (or the laptop panel's).
  const sheet = page.locator("dialog.bsheet[open]");
  const scope = (await sheet.count()) ? sheet : page;
  await scope.getByRole("button", { name: "Vote now" }).first().click({ timeout });
  await expect(dialog).toBeVisible({ timeout });
  return dialog;
}

/**
 * People force a round-1 police briefing that shakes a bot down (design §9.2, §9.5, §9.7), whatever the bots do: the host
 * and two guests each grab the Vault's 3 coins (at least 8 rings on an empty 5-bulb bell, a Locksmith's one fewer
 * counted, is a raid) and a third guest lies low; then the four people's ballots name the same bot, more than the two
 * bots' ballots can carry (a Smooth Talker's counts twice). The game is paused while the people vote, so the window
 * can't close under them. Returns the game, the guests' pages and the shaken-down bot's name.
 */
export async function briefingShakesDownABot(page: Page, browser: Browser, seed: string) {
  const guests: Page[] = [];
  for (let i = 0; i < 3; i++) {
    const ctx = await browser.newContext({ viewport: page.viewportSize()! });
    await skipRoleIntro(ctx);
    guests.push(await ctx.newPage());
  }
  const game = await startGame(page.request, { bots: 2, guests: guests.map((g) => g.request), sessionLength: "1h", voteVisibility: "hiddenThenRevealed", seed });
  const people = [page, ...guests];
  for (const [i, p] of people.entries()) {
    await p.goto(`/game/${game.id}`);
    await openPanel(p, "This round");
    await pickRoom(p, i < 3 ? "Vault" : "Rooftop");
    await grabAll(p);
    await p.locator(".move__lock").click();
  }
  await expect(page.getByRole("heading", { name: "Police briefing" })).toBeVisible({ timeout: 45_000 });
  const hold = async (what: "pause" | "resume") => expect((await page.request.post(`/api/games/${game.id}/${what}`)).ok(), what).toBe(true);
  await hold("pause");
  let bot = "";
  try {
    for (const p of people) {
      const dialog = await openVote(p);
      const pick = dialog.getByRole("group", { name: "Your vote" }).getByRole("button");
      if (!bot) bot = (await pick.filter({ hasText: /\w+B$/ }).first().innerText()).trim().replace(/^\S\s*/, "");
      await pick.filter({ hasText: new RegExp(`${bot}$`) }).click();
      await dialog.getByRole("button", { name: "Cast vote" }).click();
      await expect(dialog.locator(".vote__status")).toContainText(`Your vote: shake down ${bot}.`);
    }
  } finally {
    await hold("resume");
  }
  return { game, guests, bot };
}
