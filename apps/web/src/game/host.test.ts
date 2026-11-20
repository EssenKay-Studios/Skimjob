import { describe, expect, it } from "vitest";
import { controlOf, seatOffers, type Control } from "./host";

describe("controlOf", () => {
  it("reads a view frame's control, dropping bad parts", () => {
    expect(controlOf({ control: { pausedAt: 5, standIns: ["p1", 3], idle: ["p2"] } })).toEqual({ pausedAt: 5, standIns: ["p1"], idle: ["p2"], skip: null });
    expect(controlOf({ control: { pausedAt: "soon", standIns: null } })).toEqual({ pausedAt: null, standIns: [], idle: [], skip: null });
    // design §17.3: the Skip's window, taps and how many must tap; no window or a bad count means no Skip.
    expect(controlOf({ control: { skip: { window: "result:1", tapped: ["p1", 2], of: 3 } } })?.skip).toEqual({ window: "result:1", tapped: ["p1"], of: 3 });
    expect(controlOf({ control: { skip: { window: "result:1", tapped: [], of: 0 } } })?.skip).toBeNull();
    expect(controlOf({ control: { skip: { tapped: [], of: 2 } } })?.skip).toBeNull();
    expect(controlOf({ control: { skip: "yes" } })?.skip).toBeNull();
    expect(controlOf({ view: {} })).toBeNull();
    expect(controlOf({ control: [] })).toBeNull();
  });
});

describe("seatOffers (design §15)", () => {
  const seats = [
    { seat: 0, playerId: "p0", name: "Host" },
    { seat: 1, playerId: "p1", name: "Ana" },
    { seat: 2, playerId: "p2", name: "Bo" },
    { seat: 3, playerId: "p3", name: "Cy" },
  ];
  it("offers a bot for idle seats but the host's own, and the hand-back for stand-ins", () => {
    const c: Control = { pausedAt: null, standIns: ["p2"], idle: ["p0", "p1", "p2"], skip: null };
    expect(seatOffers(c, seats, "p0").map((o) => [o.kind, o.seat.name])).toEqual([
      ["replace", "Ana"],
      ["handBack", "Bo"],
    ]);
  });
});
