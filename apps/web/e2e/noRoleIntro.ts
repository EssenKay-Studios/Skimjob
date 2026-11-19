// Your role card opens by itself at the start of a game while Tips are on (owner, 19 Nov; design §15.6).
// Imported by every spec but roles.spec.ts (which tests the card): during each test, its page and every
// context the test opens see each game's role card as already shown, like a player who closed it once.
import { test, type Browser } from "@playwright/test";
import { skipRoleIntro } from "./setupGame";

const plain = new WeakMap<Browser, Browser["newContext"]>();

test.beforeEach(async ({ context, browser }) => {
  await skipRoleIntro(context);
  const open = browser.newContext.bind(browser);
  plain.set(browser, browser.newContext);
  browser.newContext = async (options) => {
    const c = await open(options);
    await skipRoleIntro(c);
    return c;
  };
});

// The browser is shared by the worker's other spec files: put newContext back after each test.
test.afterEach(({ browser }) => {
  const original = plain.get(browser);
  if (original) browser.newContext = original;
});
