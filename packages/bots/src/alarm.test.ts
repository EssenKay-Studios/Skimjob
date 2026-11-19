// The bots' reading of the bells, the tape and Wanted. design §5
import { describe, expect, it } from "vitest";
import { BANK_JOB } from "@skimjob/content";
import { replay, setupEvents, viewFor, type GameConfig, type PlayerView } from "@skimjob/engine";
import { bustDanger, jobThisRound, openRooms, quietGrab, raidRisk, ringsLeft } from "./alarm";
import { seats } from "./testkit";

const config: GameConfig = { seed: "alarm", players: seats(3), job: "bank", eventsEnabled: false, voteVisibility: "hiddenThenRevealed" };
/** Ana's view of a new game where she holds `role` (a Lookout by default: no passive power). */
const game = (role = "lookout") => replay(config, setupEvents(config).map((e) => (e.type === "roleDealt" && e.player === "ana" ? { ...e, role } : e)));
const view = (patch: Partial<PlayerView> = {}, role?: string): PlayerView => ({ ...viewFor(game(role), "ana"), ...patch });

describe("bot bell reading — design §5", () => {
  it("open rooms leave out taped-off rooms (their bell is off) and a Lockdown room (design §5.3, §13)", () => {
    const v = view({ bells: { vault: 0, office: 1, lobby: 0, rooftop: 0 }, taped: { security: 3 }, card: { round: 1, id: "lockdown", room: "office" } });
    expect(openRooms(v)).toEqual(["vault", "lobby", "rooftop"]);
  });

  it("raid risk is the lit bulbs plus the grab's own rings, ÷ one more than the bell: all 5 lit is safe (owner, 19 Nov; design §5.2, §5.3)", () => {
    const v = view({ bells: { ...view().bells, vault: 3, office: 4 } });
    expect(raidRisk(v, BANK_JOB, "vault", 3)).toBe(1);
    expect(raidRisk(v, BANK_JOB, "office", 1)).toBe(5 / 6);
    expect(raidRisk(v, BANK_JOB, "office", 2)).toBe(1);
    // The Lobby's coin rings too (owner, 19 Nov).
    expect(raidRisk(v, BANK_JOB, "lobby", 1)).toBe(1 / 6);
  });

  it("a quiet grab is the most coins that don't raid the room alone, at least 1", () => {
    const v = view({ bells: { ...view().bells, vault: 3, office: 4 } });
    expect(quietGrab(v, BANK_JOB, "vault", 3)).toBe(2);
    expect(quietGrab(v, BANK_JOB, "office", 2)).toBe(1);
    expect(quietGrab({ ...v, bells: { ...v.bells, vault: 5 } }, BANK_JOB, "vault", 3)).toBe(3);
  });

  it("rings left is the whole room's share before a raid: the unlit bulbs, whoever grabs (owner, 19 Nov; design §5.2)", () => {
    const v = view({ bells: { ...view().bells, vault: 0, office: 3, lobby: 5 } });
    // A fresh 5-bulb Vault takes 5 rings: two crooks grabbing 3 each (6) raid it; 2 each (4) don't.
    expect(ringsLeft(v, BANK_JOB, "vault")).toBe(BANK_JOB.alarm.bulbs);
    expect(ringsLeft(v, BANK_JOB, "office")).toBe(BANK_JOB.alarm.bulbs - 3);
    expect(ringsLeft(v, BANK_JOB, "lobby")).toBe(0);
    // The Locksmith's own grab rings less, but the room's budget is the bell's, whoever is in it.
    expect(ringsLeft(view({ bells: v.bells }, "locksmith"), BANK_JOB, "vault")).toBe(BANK_JOB.alarm.bulbs);
  });

  it("the Locksmith's grab rings one time fewer, so it can take one coin more before a raid (design §5.2, §11.1)", () => {
    const v = view({ bells: { ...view().bells, vault: 3, office: 3 } }, "locksmith");
    expect(raidRisk(v, BANK_JOB, "vault", 3)).toBe(5 / 6);
    expect(raidRisk(v, BANK_JOB, "office", 2)).toBe(4 / 6);
    expect(quietGrab(v, BANK_JOB, "vault", 3)).toBe(3);
    expect(quietGrab(view({ bells: { ...view().bells, vault: 4 } }, "locksmith"), BANK_JOB, "vault", 3)).toBe(2);
  });

  it("bust danger reaches 1 one raid short of the bust line (design §5.5)", () => {
    expect([0, 1, 2].map((wanted) => bustDanger(view({ wanted })))).toEqual([0, 0.5, 1]);
  });

  it("the job this round includes Shift change's extra Vault coin (design §13)", () => {
    expect(jobThisRound(view({ round: 2, card: { round: 2, id: "shiftChange", room: null } })).rooms.vault?.coins).toBe(4);
    expect(jobThisRound(view()).rooms.vault?.coins).toBe(3);
  });
});
