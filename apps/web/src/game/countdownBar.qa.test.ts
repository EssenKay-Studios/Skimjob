// QA (#361, PR #362): the countdown bar's share at its edges. design §15.6, §4.1
import { describe, expect, it } from "vitest";
import { barShare, type Timer } from "./hud";

const t = (key: string, dueAt: number, lengthMs: number, pausedAt: number | null = null): Timer => ({ key, dueAt, lengthMs, pausedAt });

describe("barShare edges (#361)", () => {
  it("a non-round window uses its own length, whatever else is pending", () => {
    expect(barShare([t("round:1", 100_000, 1_000), t("alibi:1", 30_000, 40_000)], "alibi:1", 10_000)).toBe(0.5);
    expect(barShare([t("closeMeeting:m1", 9_000, 12_000)], "closeMeeting:m1", 0)).toBe(0.75);
  });

  it("the share never goes above 1 (a client clock behind the server's) nor below 0", () => {
    expect(barShare([t("result:2", 20_000, 10_000)], "result:2", 0)).toBe(1);
    expect(barShare([t("result:2", 20_000, 10_000)], "result:2", 25_000)).toBe(0);
  });

  it("an early end due after the round's own deadline: the round shows, against its own length", () => {
    expect(barShare([t("round:3", 10_000, 40_000), t("roundEarly:3", 30_000, 5_000)], "round:3", 0)).toBe(0.25);
  });

  it("an early end while paused stays frozen at the grace's share of the round", () => {
    const timers = [t("round:4", 60_000, 60_000, 5_000), t("roundEarly:4", 11_000, 6_000, 5_000)];
    expect(barShare(timers, "round:4", 5_000)).toBe(0.1);
    expect(barShare(timers, "round:4", 500_000)).toBe(0.1);
  });

  it("the share falls as time passes: half-way into the window it is half", () => {
    const round = t("round:5", 60_000, 60_000);
    expect(barShare([round], "round:5", 30_000)).toBe(0.5);
    expect(barShare([round], "round:5", 45_000)).toBe(0.25);
  });
});
