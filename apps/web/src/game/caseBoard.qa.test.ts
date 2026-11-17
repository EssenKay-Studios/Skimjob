// QA (S3b.5, PR #165): the case board helpers at the edges — many pins, 12
// seats, and the pin list the server takes. design §15.4
import type { Lead } from "@skimjob/engine";
import { describe, expect, it } from "vitest";
import { newestFirst, pinnedGroups, setPin } from "./caseBoard";

const SEATS = Array.from({ length: 12 }, (_, i) => `p${i + 1}`);
/** 9 rounds × 4 leads, each naming two seats. */
const BIG: Lead[] = Array.from({ length: 36 }, (_, i) => {
  const round = Math.floor(i / 4) + 1;
  return { id: `r${round}.room.x${i}`, kind: "room" as const, round, title: `Lead ${i}`, bell: false, names: [SEATS[i % 12]!], warnings: [], facts: [] };
});
// The server's id rule (apps/server settings PIN_ID_PATTERN): what the pins must pass.
const SERVER_ID = /^[A-Za-z0-9_.:-]{1,80}$/;

describe("QA: many pins and 12 seats (design §15.4)", () => {
  it("pinning every lead on a seat lists each once, grouped by seat, newest round first", () => {
    let pins: string[] = [];
    BIG.forEach((l, i) => (pins = setPin(pins, l.id, i % 5 === 0 ? null : SEATS[i % 12]!)));
    const groups = pinnedGroups(BIG, pins, SEATS);
    expect(groups.flatMap((g) => g.leads)).toHaveLength(36);
    expect(groups.at(-1)?.on).toBeNull();
    for (const g of groups) expect(g.leads.map((l) => l.round)).toEqual([...g.leads.map((l) => l.round)].sort((a, b) => b - a));
  });

  it("builds a list the server accepts: distinct ids, one per lead, back to empty", () => {
    let list: string[] = [];
    for (const l of BIG) list = setPin(list, l.id, "p12");
    for (const l of BIG) list = setPin(list, l.id, "p3");
    expect(list).toHaveLength(36);
    expect(new Set(list).size).toBe(list.length);
    for (const id of list) expect(id).toMatch(SERVER_ID);
    for (const l of BIG) list = setPin(list, l.id, undefined);
    expect(list).toEqual([]);
    expect(newestFirst(BIG).map((l) => l.id)).toEqual(newestFirst(newestFirst(BIG)).map((l) => l.id));
  });
});
