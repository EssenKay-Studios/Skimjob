import { expect, test, type Page } from "@playwright/test";
import { openPanel, startGame } from "./setupGame";

// The case board (design §15.4, S3b.5, #378) on /dev/gallery at the five launch widths:
// the most likely liar with its reasons, player chips (tap one for their alibis and
// your case on them), Who says where, Coins by round, evidence rows that open, pins on
// a player, and the phone sheet holding the same board. No overflow (the grid's own
// sideways scroll aside), 44 px targets, no hover needed, reduced motion honoured.

const VIEWPORTS = [
  { width: 360, height: 740 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
];

test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "viewports are set per test"));

async function open(browser: import("@playwright/test").Browser, viewport: { width: number; height: number }, reducedMotion: "no-preference" | "reduce" = "no-preference", id = "g-caseboard") {
  const ctx = await browser.newContext({ viewport, hasTouch: true, isMobile: viewport.width < 1024, reducedMotion });
  const page = await ctx.newPage();
  await page.goto("/dev/gallery");
  const section = page.locator(`section[aria-labelledby="${id}"]`);
  await section.scrollIntoViewIfNeeded();
  // The first board in the section: the one with leads, not the empty one or the sheet's.
  return { ctx, page, section, board: section.getByRole("region", { name: "Case board" }).first() };
}

const smallTargets = (page: Page, root: string) =>
  page.evaluate(
    (sel) =>
      [...document.querySelectorAll<HTMLElement>(`${sel} a[href], ${sel} button, ${sel} [role=button]`)]
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.width > 0 && (r.width < 44 || r.height < 44))
        .map(({ el, r }) => `${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim()} ${Math.round(r.width)}x${Math.round(r.height)}`),
    root,
  );
const overflow = (page: Page) => page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));

/** Picks who a lead's pin is on from its "Pin on" pop-over. */
async function pinOn(page: Page, pin: import("@playwright/test").Locator, who: string) {
  await pin.click();
  await page.locator(".pinpop:popover-open").getByRole("button", { name: who, exact: true }).click();
  await expect(page.locator(".pinpop:popover-open")).toHaveCount(0);
}

for (const viewport of VIEWPORTS) {
  test(`leads, pins on players and the player chips at ${viewport.width}x${viewport.height}: no overflow, targets ≥44px @caseboard`, async ({ browser }) => {
    const { ctx, page, board } = await open(browser, viewport);
    const leads = board.getByRole("group", { name: "Leads" });
    // It opens on the latest round (4); All shows every round, newest first.
    await expect(leads.locator(".cb__title")).toHaveText(["Office", "Vault", "3 coins went missing"]);
    await board.getByRole("button", { name: "All", exact: true }).click();
    await expect(leads.locator(".cb__title")).toHaveText(["Office", "Vault", "3 coins went missing", "Security", "Black market", "Vault"]);
    await expect(leads.getByRole("img", { name: "Doesn't add up" })).toHaveCount(4);
    // An evidence row: round chip, no red fill; its facts stay folded until opened.
    await expect(leads.locator(".cb__round").first()).toHaveText("R4");
    await expect(leads.getByText("The bell rang 2 times (2 lit).")).toHaveCount(0);
    await leads.locator(".cb__lead-btn", { hasText: "Office" }).click();
    // Opened: the yellow "doesn't add up" note, then a plain list with an icon per line; Share on the "you saw" line.
    await expect(leads.locator(".cb__note")).toHaveText("Said Security in R4; you saw Ben in the Office.");
    await expect(leads.getByRole("img", { name: "You saw" })).toHaveCount(1);
    await expect(leads.getByRole("img", { name: "Said" })).toHaveCount(1);
    await expect(leads.getByRole("img", { name: "Fact" })).toHaveCount(1);
    await expect(leads.getByRole("button", { name: "Share" })).toHaveCount(1);

    // Pinned, grouped by player: the demo starts with two on Ben and one on nobody yet.
    const pinned = board.getByRole("group", { name: "Pinned" });
    await expect(pinned.locator(".cb__on")).toHaveText([/On Ben · 2$/, /Not on anyone yet · 1$/]);
    await pinOn(page, leads.getByRole("button", { name: "Pin: Black market" }), "Cy");
    await expect(pinned.locator(".cb__on")).toHaveText([/On Ben · 2$/, /On Cy · 1$/, /Not on anyone yet · 1$/]);
    await expect(leads.getByRole("button", { name: "Pinned on Cy: Black market" })).toHaveAttribute("aria-pressed", "true");
    // Moving a pin to another player, then unpinning.
    await pinOn(page, leads.getByRole("button", { name: "Pinned on Ben: Office" }), "Nobody yet");
    await expect(pinned.locator(".cb__on")).toHaveText([/On Ben · 1$/, /On Cy · 1$/, /Not on anyone yet · 2$/]);
    await pinOn(page, leads.getByRole("button", { name: "Pinned on Cy: Black market" }), "Unpin");
    await expect(leads.getByRole("button", { name: "Pin: Black market" })).toHaveAttribute("aria-pressed", "false");

    // The chips: ⚠ count and your ✓ / ✗ tally; a tap shows their alibis and your case on them.
    await expect(board.getByRole("button", { name: "Ben, 2 warnings, marked Liar 1, Trusted 0" })).toBeVisible();
    await expect(board.getByRole("button", { name: "Cy, 0 warnings, marked Liar 0, Trusted 1" })).toBeVisible();
    await board.getByRole("list", { name: "Players" }).getByRole("button", { name: /^Ben,/ }).click();
    const about = board.getByRole("group", { name: "About Ben" });
    await expect(about).toContainText("Ben's alibis · your marks ✗1 ✓0 · ⚠ 2");
    await expect(about.getByRole("group", { name: "Ben's alibis" }).getByRole("button")).toHaveCount(4);
    await expect(about).toContainText("Your case on Ben");
    await expect(about.locator(".cb__title")).toHaveText(["Security"]);

    const o = await overflow(page);
    expect(o.scroll).toBeLessThanOrEqual(o.client);
    expect(await smallTargets(page, 'section[aria-labelledby="g-caseboard"] .cb')).toEqual([]);
    await ctx.close();
  });
}

test("the most likely liar: points, every reason line by line, the runner-up; or nobody @caseboard", async ({ browser }) => {
  const { ctx, section, board } = await open(browser, VIEWPORTS[1]!);
  const card = board.locator(".cb__card").first();
  await expect(card).toContainText("Most likely liar · from all leads and your marks");
  await expect(card.locator(".cb__who")).toHaveText("Ben · 3 points");
  await expect(card.getByRole("list", { name: "Why Ben" }).locator("li")).toHaveText([
    "+1Said Security in R4; you saw Ben in the Office.",
    "+1Said Security in R3; you watched Security and didn't see Ben.",
    "+1R3: you marked Ben Liar.",
  ]);
  await expect(card.locator(".cb__next")).toHaveText("Next: Fin 1 · Cy −1");
  await expect(section.getByRole("region", { name: "Case board" }).last().locator(".cb__card")).toContainText("Nobody yet.");
  await ctx.close();
});

for (const viewport of VIEWPORTS) {
  test(`Who says where and Coins by round at ${viewport.width}px: latest in view, a cell picks its round, bars fit @caseboard`, async ({ browser }) => {
    const { ctx, page, board } = await open(browser, viewport);
    const grid = board.getByRole("group", { name: "Who says where" }).locator(".ag");
    await expect(grid.locator("tbody tr")).toHaveCount(6);
    // design §15.4: your own row shows what you took; the latest round is in view.
    await expect(grid.getByRole("button", { name: "You, round 3: say the Vault, took 3 · 2+1 pkt" })).toBeVisible();
    const latest = grid.getByRole("button", { name: /^Ben, round 4: says Security, was with you, doesn't add up/ });
    await expect.poll(() => latest.evaluate((b) => b.getBoundingClientRect().right <= b.closest(".ag")!.getBoundingClientRect().right + 1)).toBe(true);
    // The grid scrolls inside itself; the page never does.
    if (await grid.evaluate((el) => el.scrollWidth > el.clientWidth)) expect(await grid.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    // Tapping a cell opens that round.
    await grid.getByRole("button", { name: /^Ben, round 3:/ }).click();
    await expect(board.getByRole("group", { name: "Round", exact: true }).getByRole("button", { name: "3", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(board.getByRole("group", { name: "Leads" }).locator(".cb__title")).toHaveText(["Security", "Black market", "Vault"]);
    // Coins by round: a bar per round, the honesty so far and the bank, inside the board.
    const coins = board.getByRole("group", { name: "Coins by round" });
    await expect(coins.locator(".cbr__bar")).toHaveCount(4);
    await expect(coins.getByRole("listitem", { name: "Round 4: 11 taken, 8 reached the duffel, 3 missing" })).toBeVisible();
    await expect(coins).toContainText("Honesty so far 30 of 36 (83%)");
    await expect(coins).toContainText("Bank 80 → 44");
    expect(await coins.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    const o = await overflow(page);
    expect(o.scroll).toBeLessThanOrEqual(o.client);
    await ctx.close();
  });
}

test("expanded (the laptop panel): two columns, the grid fits and the round buttons wrap, nothing scrolls sideways @caseboard", async ({ browser }) => {
  const { ctx, page, board } = await open(browser, VIEWPORTS[4]!, "no-preference", "g-caseboard-wide");
  const cols = board.locator(".cb__cols > .cb__col");
  const [a, b] = await cols.evaluateAll((els) => els.map((e) => e.getBoundingClientRect()));
  expect(b!.left).toBeGreaterThanOrEqual(a!.right);
  expect(Math.abs(b!.top - a!.top)).toBeLessThan(2);
  expect(await board.locator(".ag.is-fit").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(await board.locator(".cb__rounds").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(await board.locator(".cb__players").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  const o = await overflow(page);
  expect(o.scroll).toBeLessThanOrEqual(o.client);
  expect(await smallTargets(page, 'section[aria-labelledby="g-caseboard-wide"] .cb')).toEqual([]);
  await ctx.close();
});

test("the same board opens in a phone bottom sheet and pins work there @caseboard", async ({ browser }) => {
  const { ctx, page, section } = await open(browser, VIEWPORTS[0]!);
  await section.getByRole("button", { name: "Open as a phone sheet" }).click();
  const sheet = page.getByRole("dialog", { name: "Case board" });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "All", exact: true }).click();
  await pinOn(page, sheet.getByRole("button", { name: "Pin: Black market" }), "Dot");
  await expect(sheet.getByRole("group", { name: "Pinned" })).toContainText("On Dot · 1");
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toBeHidden();
  await ctx.close();
});

test("reduced motion: the pin does not animate @caseboard", async ({ browser }) => {
  const { ctx, board } = await open(browser, VIEWPORTS[1]!, "reduce");
  const duration = await board.locator(".cb__pin").first().evaluate((el) => getComputedStyle(el).transitionDuration);
  expect(duration).toBe("0s");
  await ctx.close();
});

for (const viewport of VIEWPORTS) {
  test(`the player chips are one row of compact avatar + initials chips at ${viewport.width}px, ⚠ top-right, your marks bottom-left @caseboard`, async ({ browser }) => {
    const { ctx, board } = await open(browser, viewport);
    const strip = board.locator(".cb__players");
    const chips = strip.locator(".cb__player");
    await expect(chips).toHaveCount(5);
    const tops = await chips.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(new Set(tops).size, "one row").toBe(1);
    // No full names on the strip: each chip is the avatar (its initials badge) plus count badges.
    for (const [i, tag] of ["Be", "Cy", "Do", "Ev", "Fi"].entries()) {
      await expect(chips.nth(i).locator(".crook-tag__text")).toHaveText(tag);
      expect(await chips.nth(i).evaluate((el) => [...el.children].filter((c) => !c.matches(".crook-avatar")).map((c) => c.textContent).join(""))).toMatch(/^\d*$/);
    }
    await expect(chips.nth(2).locator(".cb__badge")).toHaveCount(0);
    await expect(chips.first().locator(".cb__liar")).toHaveText("1");
    await expect(chips.nth(1).locator(".cb__trusted")).toHaveText("1");
    // design §15.4: the ⚠ count sits on the chip's top-right corner, the marks bottom-left, inside the chip.
    const [chip, warn, marks] = await Promise.all([chips.first().boundingBox(), chips.first().locator(".cb__warn").boundingBox(), chips.first().locator(".cb__marks").boundingBox()]);
    expect(warn!.y - chip!.y).toBeLessThanOrEqual(4);
    expect(chip!.x + chip!.width - (warn!.x + warn!.width)).toBeLessThanOrEqual(4);
    expect(marks!.x - chip!.x).toBeLessThanOrEqual(4);
    expect(chip!.y + chip!.height - (marks!.y + marks!.height)).toBeLessThanOrEqual(4);
    // The strip never scrolls vertically.
    expect(await strip.evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true);
    for (const b of await chips.all()) {
      const r = (await b.boundingBox())!;
      expect(Math.min(r.width, r.height)).toBeGreaterThanOrEqual(44);
    }
    await ctx.close();
  });
}

test("a pinned pin looks different from an unpinned one (shape, not colour alone), and the row sits in Pinned @caseboard", async ({ browser }) => {
  const { ctx, page, board } = await open(browser, VIEWPORTS[1]!);
  await board.getByRole("button", { name: "All", exact: true }).click();
  const leads = board.getByRole("group", { name: "Leads" });
  const off = await leads.getByRole("button", { name: "Pin: Black market" }).innerHTML();
  await pinOn(page, leads.getByRole("button", { name: "Pin: Black market" }), "Nobody yet");
  const on = await leads.getByRole("button", { name: "Pinned on nobody yet: Black market" }).innerHTML();
  expect(on).not.toBe(off);
  expect(on).toContain("var(--clay)");
  expect(off).not.toContain("var(--clay)");
  await expect(board.getByRole("group", { name: "Pinned" })).toContainText("Black market");
  await ctx.close();
});

// The live game keeps the case board in the shell at every width: a side tab beside the bank from 1024 px, a bottom sheet below it.
for (const width of [960, 980, 1023, 1024, 1280]) {
  test(`in the live game the case board has its own place at ${width} px @caseboard`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await ctx.newPage();
    const game = await startGame(page.request, { bots: 3, sessionLength: "1w" });
    await page.goto(`/game/${game.id}`);
    await openPanel(page, "Case");
    const board = page.getByRole("region", { name: "Case board" });
    const bank = page.getByRole("region", { name: "The bank" });
    await expect(board).toBeVisible();
    const b = (await board.boundingBox())!;
    if (width >= 1024) {
      // In the left column, level with the bank and to its left.
      const k = (await bank.boundingBox())!;
      expect(b.x + b.width).toBeLessThanOrEqual(k.x + 1);
    } else {
      // In the sheet, inside the screen.
      await expect(page.locator("dialog.bsheet[open] .bsheet__head h2")).toHaveText("Case");
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(width);
    }
    const o = await overflow(page);
    expect(o.scroll).toBeLessThanOrEqual(o.client);
    await ctx.close();
  });
}

for (const viewport of VIEWPORTS) {
  test(`the one-row round picker at ${viewport.width}px: latest picked and in view, All, no wrap @caseboard`, async ({ browser }) => {
    const { ctx, page, board } = await open(browser, viewport);
    const picker = board.getByRole("group", { name: "Round", exact: true });
    const leads = board.getByRole("group", { name: "Leads" });
    const latest = picker.getByRole("button", { name: "4 latest" });
    const all = picker.getByRole("button", { name: "All", exact: true });
    // design §15.4 (#245): opens on the latest round, picked, its leads only, and in view without scrolling.
    await expect(latest).toHaveAttribute("aria-pressed", "true");
    await expect(all).toHaveAttribute("aria-pressed", "false");
    await expect(leads.locator(".cb__title")).toHaveText(["Office", "Vault", "3 coins went missing"]);
    const row = picker.locator(".cb__rounds");
    const inView = (el: import("@playwright/test").Locator) =>
      el.evaluate((b) => {
        const r = b.getBoundingClientRect();
        const box = b.parentElement!.getBoundingClientRect();
        return r.left >= box.left - 1 && r.right <= box.right + 1;
      });
    await expect.poll(() => inView(latest)).toBe(true);
    // One line at every width: every button on the same row, and only the rounds scroll.
    const tops = await picker.locator("button").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    expect(new Set(tops).size, "one row").toBe(1);
    expect(await row.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    // Each lead's round and kind are in its button's name.
    await expect(leads.locator(".cb__lead-btn").first()).toHaveAccessibleName(/^R4 Room Office/);
    await expect(leads.locator(".cb__lead-btn").nth(2)).toHaveAccessibleName(/^R4 Missing coins 3 coins went missing/);
    // An older round: gold, its leads; the latest keeps its tag. All: every round, newest first.
    await picker.getByRole("button", { name: "3", exact: true }).click();
    await expect(picker.getByRole("button", { name: "3", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(latest).toHaveAttribute("aria-pressed", "false");
    await expect(leads.locator(".cb__title")).toHaveText(["Security", "Black market", "Vault"]);
    await picker.getByRole("button", { name: "2", exact: true }).click();
    await expect(leads).toContainText("Nothing in round 2.");
    await all.click();
    await expect(all).toHaveAttribute("aria-pressed", "true");
    await expect(leads.locator(".cb__title")).toHaveCount(6);
    await expect(picker.locator("button[aria-pressed=true]")).toHaveCount(1);
    // Not played yet: dashed and disabled.
    await expect(picker.getByRole("button", { name: "12", exact: true })).toBeDisabled();
    const o = await overflow(page);
    expect(o.scroll).toBeLessThanOrEqual(o.client);
    expect(await smallTargets(page, 'section[aria-labelledby="g-caseboard"] .cb__picker')).toEqual([]);
    await ctx.close();
  });
}

test("the round row scrolls by keyboard: Tab brings a focused round into view; reduced motion jumps @caseboard", async ({ browser }) => {
  const { ctx, page, board } = await open(browser, VIEWPORTS[0]!, "reduce");
  const row = board.locator(".cb__rounds");
  expect(await row.evaluate((el) => getComputedStyle(el).scrollBehavior)).toBe("auto");
  expect(await row.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0); // scrolled to the latest round
  await board.getByRole("button", { name: "All", exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(board.getByRole("button", { name: "1", exact: true })).toBeFocused();
  await expect.poll(() => row.evaluate((el) => el.scrollLeft)).toBe(0);
  await ctx.close();
});

test("the gallery shows every lead kind: swatch, dot and name @caseboard", async ({ browser }) => {
  const { ctx, page } = await open(browser, VIEWPORTS[1]!);
  const kinds = page.locator('section[aria-labelledby="g-lead-kinds"] .g-lead-kind');
  await expect(kinds).toHaveText(["Room--lead-room", "Meeting--lead-meeting", "Black market--lead-market", "Missing coins--lead-missing", "Wanted rising--lead-wanted", "The round--lead-round", "The crew--lead-crew", "The end--lead-end"]);
  const colours = await kinds.locator(".cb__dot").evaluateAll((els) => els.map((e) => getComputedStyle(e).backgroundColor));
  expect(new Set(colours).size).toBe(8);
  await ctx.close();
});
