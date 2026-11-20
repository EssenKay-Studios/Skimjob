import { expect, test } from "@playwright/test";
import { settle } from "./setupGame";
import "./noRoleIntro";

// QA for #346 (design §15.1, §16): bots stay unlabelled for every seat, the guest
// sees the settings read-only and no Add bot button, there is no Talking bots
// setting, and the host's Add bot panel holds a single button (no personality
// picker) at every width.

const NAMES = /Honest|Opportunist|Greedy|Cautious|Random|Deadpan|Hothead|Smooth talker|Nervous wreck|Old-timer|Showbiz|Armchair detective|Sunny optimist/;

for (const width of [360, 390, 768, 1024, 1280]) {
  test(`${width}px: one Add bot button, unlabelled bots, settings read-only for the guest, no Talking bots @lobby`, async ({ browser }, info) => {
    test.skip(info.project.name !== "desktop", "one run is enough: viewport set per test");
    const ctx = await browser.newContext({ viewport: { width, height: 800 }, hasTouch: true, isMobile: true });
    const host = await ctx.newPage();
    await host.goto("/");
    const { id, code } = await host.evaluate(async () => {
      const send = (method: string, url: string, body: unknown) => fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
      await send("POST", "/api/auth/guest", { nickname: "Mara" });
      const g = await send("POST", "/api/games", {});
      // An old client still sending a personality gets a plain bot.
      await send("POST", `/api/games/${g.id}/bots`, { personality: "greedy" });
      await send("POST", `/api/games/${g.id}/bots`, {});
      await send("PATCH", `/api/games/${g.id}/settings`, { settings: { dmNotices: false } });
      return { id: g.id as string, code: g.inviteCode as string };
    });
    await host.goto(`/lobby/${id}`);
    await settle(host);
    const panel = host.locator(".addbot");
    await expect(panel.getByRole("button")).toHaveCount(1);
    await expect(panel.getByRole("button", { name: "Add bot" })).toBeVisible();
    await expect(host.locator(".seat--bot")).toHaveCount(2);
    await expect(host.locator(".seats")).not.toContainText(NAMES);
    await expect(host.getByRole("group", { name: "DM notices" }).getByRole("button", { name: "Off" })).toHaveAttribute("aria-pressed", "true");
    // design §16: bots always talk; there is no setting for it.
    await expect(host.getByRole("group", { name: "Talking bots" })).toHaveCount(0);
    await host.screenshot({ path: info.outputPath(`lobby-host-${width}.png`), fullPage: true });

    const guest = await (await browser.newContext({ viewport: { width, height: 800 }, hasTouch: true, isMobile: true })).newPage();
    await guest.goto(`/join/${code}`);
    await guest.getByLabel("Your nickname").fill("Lou");
    await guest.getByRole("button", { name: "Join the crew" }).click();
    await expect(guest).toHaveURL(/\/lobby\//);
    await settle(guest);
    await expect(guest.getByRole("button", { name: "Add bot" })).toHaveCount(0);
    await expect(guest.locator(".seat--bot")).toHaveCount(2);
    await expect(guest.locator(".seats")).not.toContainText(NAMES);
    await expect(guest.getByRole("group", { name: "DM notices" })).toContainText("Off");
    await expect(guest.getByRole("group", { name: "DM notices" }).getByRole("button")).toHaveCount(0);
    await expect(guest.getByRole("group", { name: "Talking bots" })).toHaveCount(0);
    expect(await guest.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await guest.screenshot({ path: info.outputPath(`lobby-guest-${width}.png`), fullPage: true });
  });
}
