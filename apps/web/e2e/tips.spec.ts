import { expect, test } from "@playwright/test";
import "./noRoleIntro";

// S3b.3, design §15.6: the per-user Tips setting on the landing page. It is on
// by default, saved on the user (a guest here), and survives reloads.

const VIEWPORTS = [
  { width: 360, height: 740 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
];

test("the Tips setting is on by default and an Off choice survives a reload @auth", async ({ page }) => {
  await page.request.post("/api/auth/guest", { data: { nickname: "Tipster" } });
  await page.goto("/");
  const tips = page.getByRole("group", { name: "Tips" });
  await expect(tips.getByRole("button", { name: "On" })).toHaveAttribute("aria-pressed", "true");
  await tips.getByRole("button", { name: "Off" }).click();
  await expect(tips.getByRole("button", { name: "Off" })).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(tips.getByRole("button", { name: "Off" })).toHaveAttribute("aria-pressed", "true");
  expect((await (await page.request.get("/api/me")).json()).user.tips).toBe(false);
  await tips.getByRole("button", { name: "On" }).click();
  await page.reload();
  await expect(tips.getByRole("button", { name: "On" })).toHaveAttribute("aria-pressed", "true");
});

test("signed out, the landing page has no Tips setting @auth", async ({ page }) => {
  const me = page.waitForResponse((r) => r.url().endsWith("/api/me"));
  await page.goto("/");
  expect((await me).status()).toBe(401);
  await expect(page.getByRole("group", { name: "Tips" })).toHaveCount(0);
});

test("the Tips toggle fits every launch width with 44 px targets @auth", async ({ page }) => {
  await page.request.post("/api/auth/guest", { data: { nickname: "Tipster" } });
  for (const vp of VIEWPORTS) {
    await page.setViewportSize(vp);
    await page.goto("/");
    await page.mouse.move(0, 0);
    const tips = page.getByRole("group", { name: "Tips" });
    await expect(tips).toBeVisible();
    for (const name of ["On", "Off"]) {
      // Layout size (offsetHeight), not the bounding box: a hovered button is rotated and scaled.
      const btn = tips.getByRole("button", { name });
      expect(await btn.evaluate((el) => (el as HTMLElement).offsetHeight), `${name} at ${vp.width}`).toBeGreaterThanOrEqual(44);
      const box = (await btn.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 1);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
});

// Busy, not disabled: a disabled button drops keyboard focus to <body>.
test("while a save is in flight the Tips buttons keep keyboard focus and ignore presses @auth", async ({ page }) => {
  await page.request.post("/api/auth/guest", { data: { nickname: "Tipster" } });
  let release: () => void = () => {};
  const held = new Promise<void>((r) => (release = r));
  let saves = 0;
  await page.route("**/api/me", async (route) => {
    if (route.request().method() === "PATCH") {
      saves++;
      await held;
    }
    await route.continue();
  });
  await page.goto("/");
  const tips = page.getByRole("group", { name: "Tips" });
  const on = tips.getByRole("button", { name: "On" });
  const off = tips.getByRole("button", { name: "Off" });
  await expect(on).toBeVisible(); // the Tips row appears only once /me answers; Tab before that skips it
  await page.getByRole("button", { name: "Join crew" }).focus();
  await page.keyboard.press("Tab");
  await expect(on).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(off).toBeFocused();
  await page.keyboard.press("Space");
  await expect(off).toHaveAttribute("aria-disabled", "true");
  await expect(on).toBeDisabled();
  await expect(off).toBeFocused();
  await page.keyboard.press("Space"); // ignored: the first save is still out
  await page.keyboard.press("Shift+Tab");
  await expect(on).toBeFocused();
  await page.keyboard.press("Enter"); // ignored too
  await page.keyboard.press("Tab");
  await expect(off).toBeFocused();
  release();
  await expect(off).toHaveAttribute("aria-pressed", "true");
  await expect(off).not.toHaveAttribute("aria-disabled");
  await expect(on).toBeEnabled();
  await expect(off).toBeFocused();
  expect(saves).toBe(1);
  expect((await (await page.request.get("/api/me")).json()).user.tips).toBe(false);
});
