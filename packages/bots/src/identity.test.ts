// design §15.1: a bot's personality and voice come from the seed and the seat.
import { VOICES } from "@skimjob/content";
import { describe, expect, it } from "vitest";
import { drawBotIdentity } from "./identity";
import { PERSONALITIES } from "./personalities";

describe("drawBotIdentity", () => {
  it("is the same for the same seed, seat and round", () => {
    expect(drawBotIdentity("s", 2)).toEqual(drawBotIdentity("s", 2));
    expect(drawBotIdentity("s", 2, 5)).toEqual(drawBotIdentity("s", 2, 5));
  });

  it("draws known personalities and voices, and varies with seed, seat and round", () => {
    const ids = new Set<string>();
    const voices = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const d = drawBotIdentity(`seed${i}`, i % 12, i % 7 === 0 ? i : undefined);
      expect(Object.keys(PERSONALITIES)).toContain(d.personality);
      expect(VOICES.map((v) => v.id)).toContain(d.voice);
      ids.add(d.personality);
      voices.add(d.voice);
    }
    expect(ids.size).toBe(Object.keys(PERSONALITIES).length);
    expect(voices.size).toBe(VOICES.length);
  });
});
