// QA for #346: a bot's hidden identity. design §15.1. Boundaries: seats 0 and
// 11, round 0 vs "no round", every personality × voice pair reachable.
import { VOICES } from "@skimjob/content";
import { describe, expect, it } from "vitest";
import { drawBotIdentity } from "./identity";
import { PERSONALITIES } from "./personalities";

describe("drawBotIdentity (QA)", () => {
  it("a stand-in in round 0 is not keyed like a bot seated before the start", () => {
    const differs = Array.from({ length: 50 }, (_, i) => `s${i}`).some((seed) => JSON.stringify(drawBotIdentity(seed, 3, 0)) !== JSON.stringify(drawBotIdentity(seed, 3)));
    expect(differs).toBe(true);
  });

  it("seats 0 and 11 draw valid identities, and the same call repeats exactly", () => {
    for (const seat of [0, 11]) {
      const a = drawBotIdentity("edge", seat);
      expect(Object.keys(PERSONALITIES)).toContain(a.personality);
      expect(VOICES.map((v) => v.id)).toContain(a.voice);
      expect(drawBotIdentity("edge", seat)).toEqual(a);
    }
  });

  it("any personality pairs with any voice", () => {
    const pairs = new Set<string>();
    for (let i = 0; i < 2000; i++) {
      const d = drawBotIdentity(`pair${i}`, i % 12);
      pairs.add(`${d.personality}/${d.voice}`);
    }
    expect(pairs.size).toBe(Object.keys(PERSONALITIES).length * VOICES.length);
  });

  it("is roughly uniform over personalities (no personality starved)", () => {
    const counts = new Map<string, number>();
    const n = 5000;
    for (let i = 0; i < n; i++) {
      const p = drawBotIdentity(`u${i}`, i % 12).personality;
      counts.set(p, (counts.get(p) ?? 0) + 1);
    }
    const expected = n / Object.keys(PERSONALITIES).length;
    for (const c of counts.values()) expect(Math.abs(c - expected) / expected).toBeLessThan(0.15);
  });
});
