// The move panel's helpers, from real engine views. design §3.2, §5.2
import { createGame, viewFor, type GameConfig, type PlayerView } from "@skimjob/engine";
import { describe, expect, it } from "vitest";
import { roomOptions } from "./hud";
import { bagsOf, bellPreview, mayRunShort, moveCoin, shareEach } from "./move";

const config = (n = 5): GameConfig => ({
  seed: "move-test",
  players: Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `P${i + 1}`, isBot: i > 0 })),
  job: "bank",
  eventsEnabled: false,
});
const viewOf = (n = 5): PlayerView => viewFor(createGame(config(n)), "p1");
const option = (view: PlayerView, id: string) => roomOptions(view).find((o) => o.id === id)!;

describe("the two bags (core §3.1)", () => {
  it("a fresh move has every coin of the room in the duffel; the pocket is never above the room's coins", () => {
    expect(bagsOf(3, 0)).toEqual({ duffel: 3, pocket: 0 });
    expect(bagsOf(3, 1)).toEqual({ duffel: 2, pocket: 1 });
    expect(bagsOf(2, 5)).toEqual({ duffel: 0, pocket: 2 });
    expect(bagsOf(0, 2)).toEqual({ duffel: 0, pocket: 0 });
  });

  it("moves one coin to the other bag, and nothing when the giving bag has none", () => {
    expect(moveCoin({ duffel: 2, pocket: 0 }, "duffel")).toEqual({ duffel: 1, pocket: 1 });
    expect(moveCoin({ duffel: 1, pocket: 1 }, "pocket")).toEqual({ duffel: 2, pocket: 0 });
    expect(moveCoin({ duffel: 0, pocket: 2 }, "duffel")).toEqual({ duffel: 0, pocket: 2 });
  });
});

describe("the bell preview (design §5.2, §5.3)", () => {
  it("lights the rings of the grab: every coin rings, the Lobby's too (owner, 19 Nov)", () => {
    const v = viewOf();
    expect(bellPreview(v, option(v, "office"), 1)).toMatchObject({ bulbs: 5, lit: 0, adds: 1, raid: false });
    expect(bellPreview(v, option(v, "office"), 2)).toMatchObject({ adds: 2 });
    expect(bellPreview(v, option(v, "vault"), 3)).toMatchObject({ adds: 3, raid: false });
    expect(bellPreview(v, option(v, "lobby"), 1)).toMatchObject({ adds: 1, raid: false });
  });

  it("shows the bulbs already lit and caps what the grab adds at the last bulb", () => {
    const v = viewOf();
    const lit = { ...v, bells: { ...v.bells, vault: 2 } };
    expect(bellPreview(lit, option(lit, "vault"), 3)).toMatchObject({ lit: 2, adds: 3 });
  });

  it("warns of a raid when your grab alone rings past the last bulb; all of them lit is still safe (owner, 19 Nov)", () => {
    const v = viewOf();
    // The Vault's 3 coins ring 3 times: two short of 5 bulbs, unless the job's bell has fewer.
    expect(bellPreview(v, option(v, "vault"), 3).raid).toBe(false);
    const three = viewFor(createGame({ ...config(), contentOverrides: { alarm: { bulbs: 3 } } }), "p1");
    expect(bellPreview(three, option(three, "vault"), 3)).toMatchObject({ bulbs: 3, adds: 3, raid: false });
    const two = viewFor(createGame({ ...config(), contentOverrides: { alarm: { bulbs: 2 } } }), "p1");
    expect(bellPreview(two, option(two, "vault"), 3)).toMatchObject({ bulbs: 2, adds: 2, raid: true });
  });

  it("warns of a raid when the bulbs already lit plus your rings pass the last one (design §5.3: lit + rings > bulbs; owner, 19 Nov)", () => {
    const v = viewOf();
    const at = (lit: number) => ({ ...v, bells: { ...v.bells, vault: lit } });
    expect(bellPreview(at(3), option(v, "vault"), 3)).toMatchObject({ lit: 3, adds: 2, raid: true }); // 3 + 3 > 5
    expect(bellPreview(at(2), option(v, "vault"), 3)).toMatchObject({ lit: 2, adds: 3, raid: false }); // 2 + 3 = 5: all lit, safe
    expect(bellPreview(at(1), option(v, "vault"), 2)).toMatchObject({ raid: false }); // 1 + 2 < 5
  });
});

describe("the share preview (design §7.1)", () => {
  it("divides your duffel coins by the crew", () => {
    expect(shareEach(viewOf(5), 3)).toBeCloseTo(0.6);
    expect(shareEach(viewOf(4), 0)).toBe(0);
  });
});

describe("the bank may run short (design §3.2)", () => {
  it("is true when every player's biggest possible grab adds up to more than the bank", () => {
    const v = viewOf(5);
    const opts = roomOptions(v);
    expect(mayRunShort({ ...v, bank: 80 }, opts)).toBe(false);
    expect(mayRunShort({ ...v, bank: 15 }, opts)).toBe(false); // 5 players x 3 = 15: exactly covered
    expect(mayRunShort({ ...v, bank: 14 }, opts)).toBe(true);
  });

  it("counts only the rooms still open: a closed Vault lowers the biggest grab to 2", () => {
    const v = { ...viewOf(5), bank: 14, taped: { vault: 3 } };
    expect(mayRunShort(v, roomOptions(v))).toBe(false);
  });

  it("counts a Shift change surge", () => {
    const v = { ...viewOf(5), bank: 15 };
    const surged = { ...v, card: { round: v.round, id: "shiftChange", room: null } };
    expect(mayRunShort(surged, roomOptions(surged))).toBe(true); // 4 x 5 = 20 > 15
  });
});
