import { mkdirSync } from "node:fs";
import { openVote } from "./meetingCards";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { closePanel, expectRankingReadable, gameOver, isWide, keepRoundOpen, openLeads, openPanel, showResult, startGame, settle } from "./setupGame";
import { dragTo, grabAll, pickRoom, pileCoins, tapMove } from "./move";
import "./noRoleIntro";

// M2-6 acceptance (docs/m2-plan.md): a host and a guest play a 15-min game
// against bots to the end in the browser and see the ranking.
// The server runs with TIME_SCALE=0.1 (playwright.config.ts): 4.5 s rounds and
// 12 s meetings, enough for the host to vote (the fast clock's 6 s windows weren't).
// SHOTS_DIR=… saves mid-round and game-over screenshots per viewport.
const SHOTS = process.env.SHOTS_DIR;

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await settle(page);
  await page.screenshot({ path: `${SHOTS}/game-${name}-${page.viewportSize()!.width}.png`, fullPage: true });
}

test("a host and a guest play a 15-min game against bots to the end @move", async ({ page, browser }) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const guestCtx = await browser.newContext({ viewport: page.viewportSize()! });
  const guest = await guestCtx.newPage();
  const game = await startGame(page.request, { bots: 2, guests: [guest.request] });

  // The alibi window (design §10) is about a second of real time at this clock, shorter than a loaded runner's
  // click round trips, so the host's alibi is posted from inside the page (no round trips): in the pop-up pick the
  // Lobby, post, and note that the confirmation ("Alibi posted.") was shown (issue #127).
  await page.addInitScript(() => {
    const w = window as unknown as { __alibiShown?: boolean };
    setInterval(() => {
      const post = [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "I was in the Lobby");
      const lobby = [...document.querySelectorAll(".alibi__tile")].find((b) => b.querySelector(".alibi__name")?.textContent?.trim() === "Lobby");
      (post && !post.disabled ? post : (lobby as HTMLButtonElement | undefined))?.click();
      if (document.body.innerText.includes("Alibi posted.")) w.__alibiShown = true;
    }, 25);
  });
  await page.goto(`/game/${game.id}`);
  await guest.goto(`/game/${game.id}`);
  await expect(page.locator(".hud__kicker")).toContainText(/Round \d+ of 12/);
  await openPanel(page, "Crew");
  await expect(page.locator(".crew-seat")).toHaveCount(4);
  await closePanel(page);

  // Until the end: the host moves every round (Office, all in) and posts alibis; the guest never moves.
  const over = page.getByRole("list", { name: "Final ranking" });
  let alibis = 0;
  let moves = 0;
  let votes = 0;
  while (!(await gameOver(page).isVisible())) {
    // Every interaction below waits generously for its click and counts only what the UI confirms ("Vote cast",
    // "Grabbed from Office", "Alibi posted."), never the click itself. A click that fails under load (the
    // sheet still animating, the round gone) is retried on the next pass. The three steps run side by side:
    // one that stalls on a vanished button (a 5 s click timeout) must not eat the result or vote window.
    // Issue #127: 1 s clicks that were counted, or followed by "Back to the board", left votes/alibis at 0.
    const landed = (l: Locator) => l.waitFor({ state: "visible", timeout: 5000 }).then(() => true, () => false);
    const click = (l: Locator) => l.click({ timeout: 5000 }).catch(() => {});

    // Each meeting (M2-7, design §9): "Vote now" opens the vote dialog (#344); the host skips.
    const vote = async () => {
      const dialog = page.getByRole("dialog", { name: "Who's skimming?" });
      if ((await page.getByRole("button", { name: "Vote now" }).count()) > 0) await openVote(page, 5000).catch(() => {});
      if (!(await dialog.isVisible().catch(() => false))) return;
      await click(dialog.getByRole("group", { name: "Your vote" }).getByRole("button", { name: "Skip" }));
      await click(dialog.getByRole("button", { name: "Cast vote" }));
      if (await landed(dialog.getByText("Your vote: skip. It's final."))) {
        votes++;
        await click(dialog.getByRole("button", { name: "Back to the board" }));
      }
    };
    const move = async () => {
      // Below 1024 px the move panel is a sheet, and the page's own timer (the alibi poster) wants it open too: keep it open.
      await keepRoundOpen(page);
      if (!(await page.locator(".move__lock").isVisible().catch(() => false))) return;
      await pickRoom(page, "Office", 5000).catch(() => {});
      await grabAll(page, 5000).catch(() => {});
      await click(page.locator(".move__lock"));
      if (await landed(page.getByText(/^Grabbed from Office:/))) moves++;
    };
    await Promise.all([vote(), move()]);
    await page.waitForTimeout(150); // sleep: paces the vote/move race loop
  }
  expect(moves).toBeGreaterThan(0);
  alibis = (await page.evaluate(() => (window as unknown as { __alibiShown?: boolean }).__alibiShown)) ? 1 : 0;
  expect(alibis).toBeGreaterThan(0);
  expect(votes).toBeGreaterThan(0);

  // Game over: stamp, ranking of all four, winners marked.
  await showResult(page);
  // The server seeds each game afresh, so read the ending this game reached and check its own lines (design §5.5, §8, §20.2).
  const panel = page.locator("section.over");
  const ending = await panel.getAttribute("data-ending");
  const STAMPS: Record<string, string> = { success: "JOB DONE", bust: "BUSTED", theft: "BUSTED" };
  expect(Object.keys(STAMPS), `ending ${ending}`).toContain(ending);
  await expect(page.locator(".over__stamp")).toHaveText(STAMPS[ending!]!);
  if (ending === "bust") await expect(panel).toContainText("Busted. On a bust, only the Rooftop gets away.");
  await expect(over.locator(".ranking__row")).toHaveCount(4);
  // The laptop columns are narrow: the rows stay readable at 1280 and at 1024 (this test runs on both projects' widths; the sheet is the same code below 1024).
  await expectRankingReadable(page);
  if (isWide(page)) {
    await page.setViewportSize({ width: 1024, height: 768 });
    await expectRankingReadable(page);
    await page.setViewportSize({ width: 1280, height: 800 });
  }
  await shot(page, "over");

  // The case board keeps the game's facts (design §15.4): the round haul, the host's alibi and grab, the host's
  // ballot (private in the default Hidden mode: seen by you, not a public fact) and the ending.
  const ENDS: Record<string, string> = { success: "Job done! The crew got away with it", bust: "Busted: Wanted hit the bust line and the heist failed", theft: "The heist was sunk by theft" };
  await openPanel(page, "Case");
  const leads = await openLeads(page);
  await expect(leads).toContainText(/Fact Round 1: \d+ taken/);
  await expect(leads).toContainText("Said You say you were in the Lobby");
  await expect(leads).toContainText(/Seen by you Round \d+, Office: you grabbed \d+ coins/);
  await expect(leads).toContainText("Seen by you You voted to skip.");
  await expect(leads).toContainText(ENDS[ending!]!);

  // The guest missed every deadline: the default move is on their board (design §3.3), and they see the end too.
  await showResult(guest);
  await openPanel(guest, "Case");
  await expect(await openLeads(guest, 1)).toContainText("Seen by you You missed round 1's deadline: you lay low on the Rooftop, grabbing nothing.");
  expect(errors).toEqual([]);
  await guestCtx.close();
});

test("the move panel: pick a room, coins into the bags, lock it in, change it; reconnects after a dropped socket @move", async ({ page, browser }) => {
  test.setTimeout(60_000);
  // Keep a handle on the page's sockets so the test can drop the game's (not Vite's, which would reload the page).
  await page.addInitScript(() => {
    const Real = window.WebSocket;
    const all: WebSocket[] = [];
    (window as unknown as { __sockets: WebSocket[] }).__sockets = all;
    window.WebSocket = class extends Real {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols);
        all.push(this);
      }
    } as typeof WebSocket;
  });
  const gameSockets = () => page.evaluate(() => (window as unknown as { __sockets: WebSocket[] }).__sockets.filter((ws) => ws.url.includes("/api/games/")).length);
  // The 1-hour preset (30 s rounds at TIME_SCALE 0.1): time to look around in round 1.
  // An absent guest who never moves keeps round 1 open: once the whole crew has locked in, a round ends
  // a few seconds later (owner decision, 2 Nov).
  const idle = await browser.newContext();
  const game = await startGame(page.request, { bots: 3, guests: [idle.request], sessionLength: "1h" });
  await page.goto(`/game/${game.id}`);
  await openPanel(page, "This round");
  await expect(page.getByRole("heading", { name: "Round 1 · Pick your room", level: 2 })).toBeVisible();
  await expect(page.getByText("Miss the deadline and you lie low on the Rooftop, grabbing nothing.")).toBeVisible();
  await expect(page.locator(".move__lock")).toBeDisabled();
  // design §15.6: no room buttons and no room row; rooms are picked on the bank.
  await expect(page.getByText("Tap a room on the bank.")).toBeVisible();
  await expect(page.getByRole("group", { name: "Rooms", exact: true })).toHaveCount(0);

  // Security needs a room to watch before it can lock in. design §6.1
  await pickRoom(page, "Security");
  await expect(page.locator(".move__lock")).toHaveText("Grab from Security");
  await expect(page.locator(".move__lock")).toBeDisabled();
  await page.getByRole("group", { name: "Room to watch" }).getByRole("button", { name: "Vault" }).click();
  await expect(page.locator(".move__lock")).toBeEnabled();

  // The Vault's 3 coins start in the Grab row: tap one to pick it up, tap the Pocket to drop it; a drag sends another (design §3.2).
  await pickRoom(page, "Vault");
  // A fresh move holds nothing: the 3 coins are in the Grab row and Lock it in waits for one in a bag.
  await expect(pileCoins(page, "room")).toHaveCount(3);
  await expect(pileCoins(page, "duffel")).toHaveCount(0);
  await expect(pileCoins(page, "pocket")).toHaveCount(0);
  await expect(page.locator(".move__lock")).toBeDisabled();
  await tapMove(page, "room", "duffel");
  await expect(page.locator(".move__lock")).toBeEnabled();
  await grabAll(page);
  await expect(pileCoins(page, "duffel")).toHaveCount(3);
  await tapMove(page, "duffel", "pocket");
  await expect(pileCoins(page, "pocket")).toHaveCount(1);
  await dragTo(page, pileCoins(page, "duffel").first(), page.locator("[data-pile=pocket]"));
  await expect(pileCoins(page, "pocket")).toHaveCount(2);
  await expect(pileCoins(page, "duffel")).toHaveCount(1);
  // The previews follow the grab: the Vault's bell (a Locksmith's grab rings one fewer) and what the duffel adds to the share (5 in the crew).
  await expect(page.locator(".coin-bags").getByRole("img", { name: /^Bell: 0 of 5 lit, your grab adds [23]$/ })).toBeVisible();
  await expect(page.getByText("Your 1 duffel coin adds about 0.2 to each share.")).toBeVisible();
  // By keyboard: Enter picks a pocket coin up, Enter on the duffel's drop place puts it there.
  await pileCoins(page, "pocket").first().focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Drop the coin in the duffel" }).press("Enter");
  await expect(pileCoins(page, "duffel")).toHaveCount(2);
  await tapMove(page, "duffel", "pocket");
  await expect(pileCoins(page, "pocket")).toHaveCount(2);
  await expect(page.locator(".move__lock")).toHaveText("Grab from Vault");
  await page.locator(".move__lock").click();
  // design §3.2: final once locked in: what you grabbed and the round's countdown, no button and no room to pick.
  await expect(page.getByText("Grabbed from Vault: 1 to the duffel, 2 in your pocket.")).toBeVisible();
  await expect(page.locator(".move__lock")).toHaveCount(0);
  await expect(page.locator(".move .countdown")).toContainText("round ends in");
  await expect(page.getByRole("group", { name: "The bank: pick a room" })).toHaveCount(0);
  await openPanel(page, "Crew");
  await expect(page.locator(".crew-seat.is-you .crook-avatar--ready")).toBeVisible(); // your own "locked in" mark (everyone's is public)
  // Lock-ins are public (an owner decision), never a room or split. The bots lock in only after every person (design §17.3): the idle guest hasn't, so none has yet.
  await expect(page.locator(".crew-seat:not(.is-you) .crook-avatar--ready")).toHaveCount(0);
  await expect(page.locator(".crew-seat:not(.is-you)").filter({ hasText: "Guest 1" })).toContainText("not here yet");
  await expect(page.locator(".crew-seat:not(.is-you)").filter({ hasText: /[a-z]B\b/ }).first()).toContainText("bot");
  await shot(page, "mid-round");

  await openPanel(page, "This round");

  // Drop the socket: the screen says it is reconnecting, opens a new one, and the move is still there.
  expect(await gameSockets()).toBe(1);
  await page.evaluate(() => (window as unknown as { __sockets: WebSocket[] }).__sockets.filter((ws) => ws.url.includes("/api/games/")).forEach((ws) => ws.close()));
  await expect(page.getByText("Reconnecting…")).toBeVisible();
  await expect(page.getByText("Reconnecting…")).toBeHidden({ timeout: 10_000 });
  expect(await gameSockets()).toBe(2);
  await expect(page.getByText("Grabbed from Vault: 1 to the duffel, 2 in your pocket.")).toBeVisible();
  await idle.close();
});

test("the bank board: tap a room to pick it, see who you saw and the alibi claims; claim a role (M2-9, R4b); the bells cool when the next round starts @board", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // The 1-hour preset: 30 s rounds and 6 s result windows at TIME_SCALE 0.1.
  // An absent guest keeps the round to its full length (it would end soon after everyone locks in: owner decision, 2 Nov).
  const idle = await browser.newContext();
  const game = await startGame(page.request, { bots: 4, guests: [idle.request], sessionLength: "1h" });
  await page.goto(`/game/${game.id}`);
  await openPanel(page, "This round");
  await expect(page.getByRole("heading", { name: "Round 1 · Pick your room", level: 2 })).toBeVisible();
  await closePanel(page);
  const board = page.getByRole("region", { name: "The bank" });
  await expect(board.getByText("Round 1: tap a room to pick it.")).toBeVisible();
  // The honesty meter reads full before any coin is taken (design §7.5).
  await expect(page.getByRole("meter", { name: "Honesty" })).toHaveAttribute("aria-valuenow", "100");

  // The board drives the move panel: the only place to pick a room (#344).
  await board.locator(".bank-room[data-room=vault]").click();
  await openPanel(page, "This round");
  await expect(page.locator("#move-h")).toHaveText("Round 1 · Vault");
  await closePanel(page);
  await expect(board.locator(".bank-room[data-room=vault]")).toHaveAttribute("aria-pressed", "true");
  await expect(board.getByText(/heading for the Vault/)).toBeVisible();
  await openPanel(page, "This round");
  await pickRoom(page, "Office");
  await expect(board.locator(".bank-room[data-room=office]")).toHaveAttribute("aria-pressed", "true");
  await expect(board.locator(".bank-room[data-room=vault]")).toHaveAttribute("aria-pressed", "false");
  // Only you stand in the bank while planning: nobody else's pick is drawn.
  await expect(board.locator(".bank-room .crook-fig")).toHaveCount(1);
  await grabAll(page);
  await page.locator(".move__lock").click();
  await expect(page.getByText(/^Grabbed from Office:/)).toBeVisible();
  await closePanel(page);
  await expect(board.getByText("Round 1: you're locked in to the Office.")).toBeVisible();

  // Claim a role from the role card in Crew (#327), any time (owner, 2 Nov): once between meetings.
  await openPanel(page, "Crew");
  const card = page.locator(".role-card");
  await card.getByRole("button", { name: "Claim role" }).click();
  await card.getByRole("group", { name: "Role to claim" }).getByRole("button", { name: "Lookout" }).click();
  await card.getByRole("button", { name: "Claim the Lookout" }).click();
  await expect(card.getByText("You claimed to be the Lookout. One claim between meetings")).toBeVisible();
  await expect(card.getByRole("button", { name: "Claim role" })).toHaveCount(0);

  // The alibi window: the board shows the resolved round, with you in the Office, under the alibi pop-up (design §10).
  await expect(page.getByRole("dialog", { name: "Psst. Where were you?" })).toBeVisible({ timeout: 45_000 });
  await expect(board.getByText(/as you saw it/)).toBeVisible();
  await expect(board.locator(".bank-room.is-selected[data-room=office]")).toBeVisible();
  await expect(card.getByText("You claimed to be the Lookout. One claim between meetings")).toBeVisible();

  // Between rounds the bells show the round's rings; they drop to the cooled bulbs when round 2's planning starts
  // (design §5.6). Your 2 Office coins rang it twice, so it shows at least 2 lit unless it was raided.
  const lit = async () =>
    Object.fromEntries(
      (await board.locator("[data-bell]").evaluateAll((els) => els.map((e) => [(e as HTMLElement).dataset.bell!, e.querySelector(".bell")?.getAttribute("aria-label") ?? ""])))
        .flatMap(([room, label]) => (/^Bell: (\d+) of/.test(label!) ? [[room!, Number(/^Bell: (\d+)/.exec(label!)![1])]] : [])),
    ) as Record<string, number>;
  const rung = await lit();
  if (rung.office !== undefined) expect(rung.office).toBeGreaterThanOrEqual(2);
  await expect(board.getByText("Round 2: tap a room to pick it.")).toBeVisible({ timeout: 90_000 });
  const cooled = await lit();
  const both = Object.keys(rung).filter((room) => room in cooled);
  expect(both.length).toBeGreaterThan(0);
  // Every room turns off a bulb (the Rooftop cools one more), so no bell is above its rung count less one.
  for (const room of both) expect(cooled[room], room).toBeLessThanOrEqual(Math.max(0, rung[room]! - 1));
  expect(errors).toEqual([]);
  await idle.close();
});

test("shows the default move after a missed round (design §5.1) @move", async ({ page }) => {
  test.setTimeout(60_000);
  const game = await startGame(page.request, { bots: 2 });
  await page.goto(`/game/${game.id}`);
  await openPanel(page, "This round");
  await expect(page.getByRole("heading", { name: "Round 2 · Pick your room", level: 2 })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("status").filter({ hasText: "You missed round 1: you lay low on the Rooftop, grabbing nothing." })).toBeVisible();
});

test("a game you're not in says so @move", async ({ page }) => {
  await page.request.post("/api/auth/guest", { data: { nickname: "Nosy" } });
  await page.goto("/game/00000000-0000-0000-0000-000000000000");
  await expect(page.getByRole("heading", { name: "No job here" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Back to the start" })).toBeVisible();
});

test("This round recaps the round just resolved: its public result, then your cameras, folded into Last round while planning @recap", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // The 1-hour preset; an absent guest keeps the round to its full length (it lies low on the Rooftop).
  const idle = await browser.newContext();
  const game = await startGame(page.request, { bots: 3, guests: [idle.request], sessionLength: "1h" });
  await page.goto(`/game/${game.id}`);
  await openPanel(page, "This round");
  // design §3.4: watch the Vault from Security.
  await pickRoom(page, "Security");
  await page.getByRole("group", { name: "Room to watch" }).getByRole("button", { name: "Vault" }).click();
  await page.locator(".move__lock").click();
  await expect(page.locator(".move__done")).toHaveText(/^Grabbed from Security/);

  // design §15.6: from the round's resolution, This round lists what it did.
  await expect(page.getByRole("dialog", { name: "Psst. Where were you?" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("dialog", { name: "Psst. Where were you?" })).toBeHidden({ timeout: 30_000 });
  await openPanel(page, "This round");
  await expect(page.getByRole("heading", { name: "Round 1: what happened" })).toBeVisible();
  const recap = page.getByRole("list", { name: "What round 1 did" });
  // The public result, as the board and the top bar show it: every raided room, and Wanted after them.
  const items = recap.getByRole("listitem");
  const shared = items.filter({ hasNot: page.locator(".power-note") });
  const wanted = Number(/Wanted (\d+)/.exec((await page.locator(".hud__wanted .wanted").getAttribute("aria-label")) ?? "")![1]);
  if (wanted > 0) await expect(shared.filter({ hasText: `Wanted up to ${wanted}` })).toHaveCount(1);
  else await expect(shared.filter({ hasText: /raided|Wanted/ })).toHaveCount(0);
  for (const t of await shared.locator(".recap__text").allTextContents()) expect(t).toMatch(/^(\w[\w' ]* raided: \d+ coins? seized|Wanted up to \d|Rooftop cooled (the \w[\w' ]*|Security)( twice| three times| \d+ times)?|Power cut in .+|Bell hidden in .+|.+ reopens next round|Someone bought .+)$/);
  // Only you: who your cameras saw in the Vault and how many coins were taken there, in the private band.
  const cams = items.filter({ hasText: /Cameras/ });
  await expect(cams).toHaveCount(1);
  await expect(cams).toContainText("Only you · your cameras");
  await expect(cams).toContainText(/Cameras: .+ in the Vault, \d+ taken|Cameras offline in the Vault/);
  await shot(page, "recap");
  // design §15.6: each line's "i" says why it happened; the cameras' says what Security shows.
  await cams.getByRole("button", { name: /^About: Cameras/ }).click();
  const why = page.getByRole("note", { name: "Security cameras" });
  await expect(why).toBeVisible();
  await expect(why).toContainText("every coin taken there, seized ones too");
  await shot(page, "recap-tip");
  await page.keyboard.press("Escape");
  await expect(why).toBeHidden();

  // design §15.6: while round 2 is planned, the recap folds into a closed "Last round" under the move.
  await expect(page.getByRole("heading", { name: "Round 2 · Pick your room", level: 2 })).toBeVisible({ timeout: 60_000 });
  const last = page.locator("details.recap-last");
  await expect(last).not.toHaveAttribute("open", "");
  await last.locator("summary").click();
  await expect(last.getByRole("list", { name: "What round 1 did" }).getByRole("listitem").filter({ hasText: /Cameras/ })).toHaveCount(1);
  await shot(page, "recap-last");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
  await idle.close();
});
