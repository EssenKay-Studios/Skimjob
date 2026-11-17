// The case board's web helpers: the leads' order, pins on players, the player chips. design §15.4
import { describe, expect, it } from "vitest";
import { newestFirst, pinnedGroups, pinOn, playerStat, setPin } from "./caseBoard";
import { FIXTURE, FIXTURE_LEADS } from "./caseBoard.fixture";

describe("leads list (design §15.4)", () => {
  it("is newest first, and keeps the board's order within a round", () => {
    const shuffled = [FIXTURE_LEADS[3]!, FIXTURE_LEADS[0]!, FIXTURE_LEADS[2]!, FIXTURE_LEADS[1]!];
    expect(newestFirst(shuffled).map((l) => l.id)).toEqual(["r4.room.office", "r4.haul", "r4.room.vault", "r3.room.security"]);
    expect(newestFirst([])).toEqual([]);
  });
});

describe("pins on a player (design §15.3, §15.4)", () => {
  it("pins a lead on a player or on nobody yet, one pin per lead, and unpins it", () => {
    let pins = setPin([], "r4.room.office", "p2");
    expect(pins).toEqual(["r4.room.office:p2"]);
    expect(pinOn(pins, "r4.room.office")).toBe("p2");
    pins = setPin(pins, "r4.room.vault", null);
    expect(pinOn(pins, "r4.room.vault")).toBeNull();
    // Moving it to another player replaces the pin.
    pins = setPin(pins, "r4.room.office", "p3");
    expect(pins).toEqual(["r4.room.vault", "r4.room.office:p3"]);
    pins = setPin(pins, "r4.room.office", undefined);
    expect(pins).toEqual(["r4.room.vault"]);
    expect(pinOn(pins, "r4.room.office")).toBeUndefined();
  });

  it("groups Pinned by player in seat order, then nobody yet, newest first in each", () => {
    const pins = ["r3.room.security:p2", "r4.room.vault", "r4.room.office:p2", "r4.haul:p6"];
    const groups = pinnedGroups(FIXTURE_LEADS, pins, ["p2", "p3", "p6"]);
    expect(groups.map((g) => [g.on, g.leads.map((l) => l.id)])).toEqual([
      ["p2", ["r4.room.office", "r3.room.security"]],
      ["p6", ["r4.haul"]],
      [null, ["r4.room.vault"]],
    ]);
  });

  it("drops pins whose lead or player is gone (and old fact pins), never showing them broken", () => {
    expect(pinnedGroups(FIXTURE_LEADS, ["r99.gone:p2", "r4.room.office:p9", "r4.room.vault:42.bell"], ["p2", "p3"])).toEqual([]);
  });
});

describe("player chips (design §15.4: ⚠ count and your ✓ / ✗ tally)", () => {
  it("counts the ⚠ that name a player and your marks on them", () => {
    expect(playerStat(FIXTURE, "p2")).toEqual({ warnings: 2, trusted: 0, liar: 1 });
    expect(playerStat(FIXTURE, "p3")).toEqual({ warnings: 0, trusted: 1, liar: 0 });
    expect(playerStat(FIXTURE, "nobody")).toEqual({ warnings: 0, trusted: 0, liar: 0 });
  });
});
