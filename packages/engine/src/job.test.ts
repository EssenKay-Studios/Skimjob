// Job helpers: rooms by crew size. core §2
import { describe, expect, it } from "vitest";
import { BANK_JOB } from "@skimjob/content";
import { jobById, roomDef, roomsInPlay } from "./job";

const bank = BANK_JOB;

describe("jobById", () => {
  it("finds the bank and rejects unknown or inherited ids", () => {
    expect(jobById("bank")).toBe(BANK_JOB);
    for (const id of ["museum", "toString", "__proto__", ""]) expect(() => jobById(id)).toThrow(/unknown job/);
  });
});

describe("rooms in play — core §2", () => {
  it("5 rooms at 3–4, 6 at 5–8, 7 at 9–14", () => {
    for (let n = 3; n <= 14; n++) expect(roomsInPlay(bank, n)).toHaveLength(n <= 4 ? 5 : n <= 8 ? 6 : 7);
  });

  it("roomDef rejects rooms the job doesn't have", () => {
    expect(roomDef(bank, "vault").coins).toBe(3);
    expect(() => roomDef(bank, "casinoFloor")).toThrow(/no room/);
    expect(() => roomDef(bank, "constructor")).toThrow(/no room/);
  });
});
