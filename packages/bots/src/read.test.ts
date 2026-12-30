// Bots read the game's rules from their own view, content overrides included. design §19.3
import { describe, expect, it } from "vitest";
import { BANK_JOB } from "@skimjob/content";
import { createGame, viewFor } from "@skimjob/engine";
import { jobOf } from "./read";
import { config } from "./testkit";

describe("jobOf with content overrides (design §19.3)", () => {
  it("no overrides: the shipped job", () => {
    expect(jobOf(viewFor(createGame({ ...config(4, "x"), contentOverrides: null }), "ana"))).toBe(BANK_JOB);
  });

  it("uses the overridden numbers from the public gameCreated", () => {
    const view = viewFor(createGame({ ...config(4, "read"), contentOverrides: { rooms: { vault: { coins: 9 } }, alarm: { bulbs: 7 } } }), "ana");
    expect(jobOf(view).rooms.vault?.coins).toBe(9);
    expect(jobOf(view).alarm.bulbs).toBe(7);
  });
});
