import { expect, type Locator, type Page } from "@playwright/test";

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
