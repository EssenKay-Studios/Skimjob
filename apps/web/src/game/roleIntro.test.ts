// design §15.6 (owner, 19 Nov): the role card opens by itself at the start of a game.
import { viewFor, type PlayerView } from "@skimjob/engine";
import { describe, expect, it } from "vitest";
import { createGame } from "./deal.testkit";
import { roleIntroDue, roleIntroKey } from "./useRoleIntro";

const view = (): PlayerView =>
  viewFor(
    createGame({
      seed: "intro",
      players: [1, 2, 3].map((i) => ({ id: `p${i}`, name: `P${i}`, isBot: false })),
      job: "bank",
      eventsEnabled: false,
      voteVisibility: "hiddenThenRevealed",
    }),
    "p1",
  );

describe("the role card at the start of a game (owner, 19 Nov)", () => {
  it("is due once per game while Tips are on and the game runs", () => {
    const v = view();
    expect(v.phase.kind).toBe("planning");
    expect(roleIntroDue(v, true, false)).toBe(true);
    expect(roleIntroDue(v, true, true)).toBe(false);
    expect(roleIntroDue(v, false, false)).toBe(false);
  });

  it("never over a meeting or after the game", () => {
    const v = view();
    expect(roleIntroDue({ ...v, phase: { kind: "meeting", meetingId: "m", meeting: "emergency" } } as PlayerView, true, false)).toBe(false);
    expect(roleIntroDue({ ...v, phase: { kind: "ended" } } as unknown as PlayerView, true, false)).toBe(false);
  });

  it("is kept per game and player on this device", () => {
    expect(roleIntroKey("g1", "p1")).toBe("skimjob.roleIntro.g1.p1");
    expect(roleIntroKey("g2", "p1")).not.toBe(roleIntroKey("g1", "p1"));
  });
});
