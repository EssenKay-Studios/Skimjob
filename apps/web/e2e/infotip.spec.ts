import { ROOM_TEXT, TERMS, TIPS } from "@skimjob/content";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { settle } from "./setupGame";
import "./noRoleIntro";

// The InfoTip (design §15.6, §20.5, S3b.1) on the gallery page at the five launch
// widths: it opens on a tap, a hover and keyboard focus, shows the line from content
// inside the viewport, has 44 px targets, closes with Esc, a tap elsewhere or its
// close button, sits above a bottom sheet and honours reduced motion. Screenshots go
// to test-results/ (not committed).

const VIEWPORTS = [
  { width: 360, height: 740 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
];

test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "viewports are set per test"));

const tipButton = (page: Page, name: string) => page.getByRole("button", { name: `About ${name}` }).first();
const popover = (page: Page) => page.locator(".infotip__pop:popover-open");
type Box = { x: number; y: number; width: number; height: number };
/** The tip sits GAP (4 px) under or over its i, not on it. */
const nextTo = (t: Box, b: Box) => [t.y - (b.y + b.height), b.y - (t.y + t.height)].some((gap) => Math.abs(gap - 4) <= 1);

async function open(browser: Browser, viewport: { width: number; height: number }, touch = true) {
  const ctx = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch && viewport.width < 1024 });
  const p = await ctx.newPage();
  await p.goto("/dev/gallery");
  await p.getByRole("heading", { name: "InfoTip" }).scrollIntoViewIfNeeded();
  return p;
}

for (const viewport of VIEWPORTS) {
  test(`a tap opens the line from content inside a ${viewport.width} px screen, with 44 px targets @infotip`, async ({ browser }, info) => {
    const p = await open(browser, viewport, viewport.width < 1024);
    const bell = tipButton(p, "Bell");
    await settle(p); // a box measured mid-entrance can read 43.99…
    const b = (await bell.boundingBox())!;
    expect(b.width).toBeGreaterThanOrEqual(44);
    expect(b.height).toBeGreaterThanOrEqual(44);
    await bell.click();
    await expect(popover(p)).toBeVisible();
    await expect(popover(p)).toContainText(TIPS.bell.text);
    await expect(bell).toHaveAttribute("aria-expanded", "true");
    const t = (await popover(p).boundingBox())!;
    expect(t.x).toBeGreaterThanOrEqual(0);
    expect(t.x + t.width).toBeLessThanOrEqual(viewport.width);
    expect(t.y).toBeGreaterThanOrEqual(0);
    expect(t.y + t.height).toBeLessThanOrEqual(viewport.height);
    await settle(p);
    const close = (await popover(p).getByRole("button", { name: "Close" }).boundingBox())!;
    expect(close.width).toBeGreaterThanOrEqual(44);
    expect(close.height).toBeGreaterThanOrEqual(44);
    const o = await p.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
    expect(o.scroll).toBeLessThanOrEqual(o.client);
    await p.screenshot({ path: info.outputPath(`infotip-${viewport.width}.png`) });
    await p.context().close();
  });
}

test("a tip at the right edge stays inside the screen @infotip", async ({ browser }) => {
  const p = await open(browser, { width: 360, height: 740 });
  const far = p.locator(".g-infotips__edge .infotip__btn");
  await far.click();
  const t = (await popover(p).boundingBox())!;
  expect(t.x).toBeGreaterThanOrEqual(0);
  expect(t.x + t.width).toBeLessThanOrEqual(360);
  await p.context().close();
});

test("a tap on another tip or elsewhere closes it, and so does the close button @infotip", async ({ browser }) => {
  const p = await open(browser, { width: 390, height: 844 });
  await tipButton(p, "Duffel").click();
  await expect(popover(p)).toContainText(TERMS.duffel.text);
  await tipButton(p, "Stash").click();
  await expect(popover(p)).toHaveCount(1);
  await expect(popover(p)).toContainText(TERMS.stash.text);
  await p.getByRole("heading", { name: "InfoTip" }).click();
  await expect(popover(p)).toHaveCount(0);
  await tipButton(p, "Stash").click();
  await popover(p).getByRole("button", { name: "Close" }).click();
  await expect(popover(p)).toHaveCount(0);
  await expect(tipButton(p, "Stash")).toBeFocused();
  await p.context().close();
});

test("keyboard: Tab to the i opens it, Enter pins it, Esc closes it and keeps the focus @infotip", async ({ browser }) => {
  const p = await open(browser, { width: 1280, height: 800 }, false);
  const duffel = tipButton(p, "Duffel");
  await duffel.focus();
  await p.keyboard.press("Shift+Tab");
  await p.keyboard.press("Tab");
  await expect(duffel).toBeFocused();
  await expect(popover(p)).toContainText(TERMS.duffel.text);
  await p.keyboard.press("Enter");
  await expect(popover(p)).toHaveCount(1);
  await p.keyboard.press("Escape");
  await expect(popover(p)).toHaveCount(0);
  await expect(duffel).toBeFocused();
  await p.context().close();
});

for (const how of ["Enter", "Escape"]) {
  test(`keyboard: Tab to the i, Enter, Tab to Close, ${how} leaves the tip closed with the focus on the i @infotip`, async ({ browser }) => {
    const p = await open(browser, { width: 1280, height: 800 }, false);
    const duffel = tipButton(p, "Duffel");
    await duffel.focus();
    await p.keyboard.press("Shift+Tab");
    await p.keyboard.press("Tab");
    await p.keyboard.press("Enter");
    await p.keyboard.press("Tab");
    await expect(popover(p).getByRole("button", { name: "Close" })).toBeFocused();
    await p.keyboard.press(how);
    await expect(popover(p)).toHaveCount(0);
    await expect(duffel).toBeFocused();
    await p.waitForTimeout(400); // sleep: outlasts the 200 ms hover grace (InfoTip GRACE_MS) to prove the tip stays closed
    await expect(popover(p)).toHaveCount(0);
    await p.context().close();
  });
}

test("a tip opened near the bottom of the screen stays on it and does not cover its i @infotip", async ({ browser }) => {
  const viewport = { width: 360, height: 740 };
  const p = await open(browser, viewport);
  const btn = p.locator(".g-infotips__edge .infotip__btn");
  await btn.evaluate((el) => el.scrollIntoView({ block: "end" }));
  await btn.click();
  const t = (await popover(p).boundingBox())!;
  const b = (await btn.boundingBox())!;
  expect(t.y).toBeGreaterThanOrEqual(0);
  expect(t.y + t.height).toBeLessThanOrEqual(viewport.height);
  expect(t.y + t.height <= b.y || t.y >= b.y + b.height).toBe(true);
  await p.context().close();
});

test("tabbing onto an i below the screen scrolls to it and keeps its preview open @infotip", async ({ browser }) => {
  const p = await open(browser, { width: 1280, height: 800 }, false);
  await p.emulateMedia({ reducedMotion: "reduce" }); // no slide-in, so the box is where the tip was placed
  const duffel = tipButton(p, "Duffel");
  await duffel.focus();
  await p.keyboard.press("Shift+Tab");
  await duffel.evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - window.innerHeight - 58));
  expect((await duffel.boundingBox())!.y).toBeGreaterThan(800);
  await p.keyboard.press("Tab");
  await expect(duffel).toBeFocused();
  await settle(p);
  await expect(popover(p)).toContainText(TERMS.duffel.text);
  // Placed for where the i is after the scroll: GAP (4 px) under it or over it, not on it.
  const t = (await popover(p).boundingBox())!;
  const b = (await duffel.boundingBox())!;
  expect(b.y + b.height).toBeLessThanOrEqual(800);
  expect(nextTo(t, b)).toBe(true);
  await p.context().close();
});

test("a scroll moves an open tip along with its i, and scrolling the i off the screen closes it @infotip", async ({ browser }) => {
  const p = await open(browser, { width: 390, height: 844 });
  await p.emulateMedia({ reducedMotion: "reduce" });
  const duffel = tipButton(p, "Duffel");
  await duffel.click();
  const before = (await popover(p).boundingBox())!;
  await p.evaluate(() => window.scrollBy(0, -120));
  await settle(p);
  await expect(popover(p)).toHaveCount(1);
  const t = (await popover(p).boundingBox())!;
  expect(t.y).toBeGreaterThan(before.y + 100);
  expect(nextTo(t, (await duffel.boundingBox())!)).toBe(true);
  await p.evaluate(() => window.scrollTo(0, 0));
  await expect(popover(p)).toHaveCount(0);
  await expect(duffel).toHaveAttribute("aria-expanded", "false");
  await p.context().close();
});

test("pinning a tip just after the mouse leaves it keeps it open @infotip", async ({ browser }) => {
  const p = await open(browser, { width: 1280, height: 800 }, false);
  const duffel = tipButton(p, "Duffel");
  await duffel.focus();
  await p.keyboard.press("Shift+Tab");
  await p.keyboard.press("Tab");
  await expect(popover(p)).toContainText(TERMS.duffel.text);
  const b = (await duffel.boundingBox())!;
  await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await p.mouse.move(b.x + b.width / 2, b.y - 40);
  await p.keyboard.press("Enter"); // within the 200 ms grace
  await p.waitForTimeout(400); // sleep: outlasts the 200 ms hover grace (InfoTip GRACE_MS) to prove the tip stays
  await expect(popover(p)).toContainText(TERMS.duffel.text);
  await expect(duffel).toHaveAttribute("aria-expanded", "true");
  await p.context().close();
});

test("moving the mouse from one i to the next shows only the next tip @infotip", async ({ browser }) => {
  const p = await open(browser, { width: 1280, height: 800 }, false);
  await tipButton(p, "Vault").hover();
  await expect(popover(p)).toHaveCount(1);
  await tipButton(p, "Mole").hover();
  await expect(tipButton(p, "Mole")).toHaveAttribute("aria-expanded", "true");
  // At once, inside the first tip's 200 ms grace.
  expect(await popover(p).count()).toBe(1);
  await expect(tipButton(p, "Vault")).toHaveAttribute("aria-expanded", "false");
  await p.context().close();
});

test("a pinned tip stays open when the mouse hovers another i, and no preview opens until it closes @infotip", async ({ browser }) => {
  const p = await open(browser, { width: 1280, height: 800 }, false);
  const vault = tipButton(p, "Vault");
  await vault.click();
  await expect(popover(p)).toContainText(ROOM_TEXT.vault!);
  await tipButton(p, "Mole").hover();
  await p.waitForTimeout(400); // sleep: outlasts the 200 ms hover grace (InfoTip GRACE_MS) to prove the tip stays
  await expect(popover(p)).toHaveCount(1);
  await expect(popover(p)).toContainText(ROOM_TEXT.vault!);
  await expect(tipButton(p, "Mole")).toHaveAttribute("aria-expanded", "false");
  // The pinned tip closes on Esc; then a hover previews again.
  await p.keyboard.press("Escape");
  await expect(popover(p)).toHaveCount(0);
  await p.mouse.move(0, 0);
  await tipButton(p, "Mole").hover();
  await expect(tipButton(p, "Mole")).toHaveAttribute("aria-expanded", "true");
  await p.context().close();
});

test("the pointer can cross from the i onto the tip, and a tap on the tip's text keeps it open @infotip", async ({ browser }) => {
  const p = await open(browser, { width: 1280, height: 800 }, false);
  const vault = tipButton(p, "Vault");
  await vault.hover();
  const b = (await vault.boundingBox())!;
  const t = (await popover(p).boundingBox())!;
  await p.mouse.move(b.x + b.width / 2, t.y + t.height / 2, { steps: 12 });
  await p.waitForTimeout(400); // sleep: outlasts the 200 ms hover grace (InfoTip GRACE_MS) to prove the tip stays
  await expect(popover(p)).toBeVisible();
  await popover(p).locator("p").click();
  await p.waitForTimeout(400); // sleep: outlasts the 200 ms hover grace (InfoTip GRACE_MS) to prove the tip stays
  await expect(popover(p)).toBeVisible();
  await p.context().close();
});

test("a tap on the tip's text keeps it open on a phone @infotip", async ({ browser }) => {
  const p = await open(browser, { width: 390, height: 844 });
  await tipButton(p, "Vault").click();
  await popover(p).locator("p").click();
  await p.waitForTimeout(400); // sleep: outlasts the 200 ms hover grace (InfoTip GRACE_MS) to prove the tip stays
  await expect(popover(p)).toBeVisible();
  await p.context().close();
});

test("the i announces its line, and Esc closes a hover preview wherever the focus is @infotip", async ({ browser }) => {
  const p = await open(browser, { width: 1280, height: 800 }, false);
  await expect(tipButton(p, "Bell")).toHaveAccessibleDescription(TIPS.bell.text);
  await tipButton(p, "Bell").hover();
  await expect(popover(p)).toBeVisible();
  await p.keyboard.press("Escape");
  await expect(popover(p)).toHaveCount(0);
  await p.context().close();
});

test("a mouse hover previews the tip and leaving closes it, unless a click pinned it @infotip", async ({ browser }) => {
  const p = await open(browser, { width: 1280, height: 800 }, false);
  const vault = tipButton(p, "Vault");
  await vault.hover();
  await expect(popover(p)).toBeVisible();
  await p.getByRole("heading", { name: "InfoTip" }).hover();
  await expect(popover(p)).toHaveCount(0);
  await vault.click();
  await p.getByRole("heading", { name: "InfoTip" }).hover();
  await expect(popover(p)).toBeVisible();
  await p.context().close();
});

test("inside a bottom sheet the tip shows above it, and Esc closes the tip but not the sheet @infotip", async ({ browser }) => {
  const p = await open(browser, { width: 390, height: 844 });
  await p.getByRole("button", { name: "Open a sheet with a tip" }).click();
  const sheet = p.getByRole("dialog", { name: "Pocket" });
  await expect(sheet).toBeVisible();
  const pocket = sheet.getByRole("button", { name: "About Pocket" });
  await pocket.click();
  await expect(popover(p)).toBeVisible();
  await expect(popover(p)).toContainText(TIPS.movePocket.text);
  await p.keyboard.press("Escape");
  await expect(popover(p)).toHaveCount(0);
  await expect(sheet).toBeVisible();
  await p.context().close();
});

test("under reduced motion the tip does not animate @infotip", async ({ browser }) => {
  const p = await open(browser, { width: 390, height: 844 });
  await p.emulateMedia({ reducedMotion: "reduce" });
  await tipButton(p, "Bell").click();
  const name = await popover(p).evaluate((el) => getComputedStyle(el).animationName);
  expect(name).toBe("none");
  await p.context().close();
});
