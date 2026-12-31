// What a bot works out from a round's reveal. core §3.3, §4, §8
import { describe, expect, it } from "vitest";
import { viewFor } from "@skimjob/engine";
import { suspicion } from "./suspicion";
import { game, reveal, round, type Turns } from "./testkit";

/** `viewer`'s suspicion after the first round of a crew the size of `turns`. */
const after = (turns: Turns, viewer: string) => Object.fromEntries(suspicion(viewFor(reveal(game(Object.keys(turns).length), turns), viewer)));

const honest: Turns = { ana: { room: "vault" }, ben: { room: "office" }, carl: { room: "office" }, dee: { room: "lobby" }, eve: { room: "serverRoom" }, fay: { room: "rooftop" } };

describe("suspicion with no hired hands (6 or more players) — core §3.3", () => {
  it("is empty before the first reveal, and clears everyone when no coin is missing", () => {
    expect(suspicion(viewFor(game(6), "ana")).size).toBe(0);
    expect(after(honest, "ana")).toEqual({ ben: 0, carl: 0, dee: 0, eve: 0, fay: 0 });
  });

  it("a claimed room with nobody in it exposes the liar to everyone", () => {
    const turns = { ...honest, eve: { room: "vault", pocket: 1, alibi: "serverRoom" } };
    expect(after(turns, "fay")).toEqual({ ana: 0, ben: 0, carl: 0, dee: 0, eve: 1 });
  });

  it("claims past the head-count are shared by the claimants; the only true one among them is certain", () => {
    // Ben alone was in the Office; Carl skimmed the Vault and claims it.
    const turns = { ...honest, carl: { room: "vault", pocket: 1, alibi: "office" } };
    expect(after(turns, "fay")).toMatchObject({ ben: 0.5, carl: 0.5, eve: 0 });
    expect(after(turns, "ben")).toMatchObject({ carl: 1, eve: 0 });
  });

  it("a thief knows the missing coins are its own", () => {
    expect(Object.values(after({ ...honest, carl: { room: "vault", pocket: 1, alibi: "office" } }, "carl"))).toEqual([0, 0, 0, 0, 0]);
  });

  it("a hand-in that does not fit the claimed room is a lie", () => {
    expect(after({ ...honest, ana: { room: "vault", pocket: 2 } }, "fay")).toMatchObject({ ana: 1, ben: 0 });
  });

  it("a false claim with no coin missing suspects nobody", () => {
    expect(after({ ...honest, ben: { room: "office", alibi: "lobby" } }, "fay")).toMatchObject({ ben: 0, dee: 0 });
  });
});

describe("Security — core §4", () => {
  const watching = (turns: Turns, watch: string): Turns => ({ ...turns, fay: { room: "security", watch } });

  it("shows exactly who pocketed in the watched room, and clears the rest of it", () => {
    const turns = watching({ ...honest, ben: { room: "vault", pocket: 1, alibi: "office" } }, "vault");
    expect(after(turns, "fay")).toEqual({ ana: 0, ben: 1, carl: 0, dee: 0, eve: 0 });
  });

  it("whoever claims the watched room unseen lied", () => {
    expect(after(watching({ ...honest, ben: { room: "vault", pocket: 1, alibi: "office" } }, "office"), "fay")).toMatchObject({ ben: 1, carl: 0 });
  });
});

describe("raids — core §3.3, §5.2", () => {
  it("leaves out the raided players, and a claim to the raided room by anyone else is a lie", () => {
    const bells = { alarm: { bulbs: 1 } };
    const turns: Turns = { ...honest, dee: { room: "vault", pocket: 2, alibi: "lobby" }, ben: { room: "serverRoom", alibi: "vault" }, eve: { room: "lobby" }, carl: { room: "office" } };
    const view = viewFor(reveal(game(6, "raid", bells), turns), "fay");
    expect(view.raided).toEqual(["ana", "dee"]);
    const scores = suspicion(view);
    expect([...scores.keys()].sort()).toEqual(["ben", "carl", "eve"]);
    expect(scores.get("ben")).toBe(0); // no room with more coins than its hand-in had anyone else in it
  });
});

describe("hired hands hide a lie from the count, so past rounds speak — core §8", () => {
  const skim: Turns = {
    ana: { room: "vault" },
    ben: { room: "vault", pocket: 1, hands: ["office"], alibi: "office" },
    carl: { room: "vault" },
    dee: { room: "vault" },
  };

  it("a covered lie is only a hunch at first", () => {
    const first = suspicion(viewFor(reveal(game(4), skim), "ana"));
    expect(first.get("ben")).toBeCloseTo(1 / 3);
    expect(first.get("carl")).toBe(0); // handed in the most any room gives
  });

  it("the hunch grows as coins go missing round after round with nobody else to blame", () => {
    const state = reveal(round(round(game(4), skim), skim), skim);
    expect(suspicion(viewFor(state, "ana")).get("ben")).toBeCloseTo(3 / 5);
  });

  it("and shrinks when none do", () => {
    const clean: Turns = { ...skim, ben: { room: "office" } };
    expect(suspicion(viewFor(reveal(round(round(game(4), clean), clean), skim), "ana")).get("ben")).toBeCloseTo(1 / 5);
  });
});
