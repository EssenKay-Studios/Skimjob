// Your role card opens by itself at the start of a game while Tips are on (owner, 19 Nov; design §15.6).
// Imported by every spec but roles.spec.ts (which tests the card): each test's page, and every context a
// test opens, sees each game's role card as already shown, like a player who closed it once.
import { test, type Browser } from "@playwright/test";
import { skipRoleIntro } from "./setupGame";

test.beforeEach(async ({ context, browser }) => {
  await skipRoleIntro(context);
  const b = browser as Browser & { roleIntroSkipped?: true };
  if (b.roleIntroSkipped) return;
  const open = b.newContext.bind(b);
  b.newContext = async (options) => {
    const c = await open(options);
    await skipRoleIntro(c);
    return c;
  };
  b.roleIntroSkipped = true;
});
