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
    const scores = after({ ...honest, ana: { room: "vault", pocket: 2 } }, "fay");
    expect(scores.ana).toBe(1);
    expect(scores.ben).toBeLessThan(1 / 3); // Ana's lie explains most of the missing coins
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

describe("hired hands hide a lie from the count, so the missing coins and past rounds speak — core §3.3, §8", () => {
  /** Ben skims 1 behind a hired hand; Dee's hand-in leaves room for it too. */
  const skim: Turns = {
    ana: { room: "vault" },
    ben: { room: "vault", pocket: 1, hands: ["office"], alibi: "office" },
    carl: { room: "vault" },
    dee: { room: "office" },
  };
  /** Dee hands in the most any room gives, so only Ben could have pocketed. */
  const alone: Turns = { ...skim, dee: { room: "vault" } };
  const bySeat = (...turns: Turns[]) => {
    const last = turns.pop()!;
    return suspicion(viewFor(reveal(turns.reduce(round, game(4)), last), "ana"));
  };

  it("one missing coin is shared by the players whose hand-in leaves room for it", () => {
    const first = bySeat(skim);
    expect(first.get("ben")).toBeCloseTo(1 / 2);
    expect(first.get("dee")).toBeCloseTo(1 / 2);
    expect(first.get("carl")).toBe(0);
  });

  it("is certain when the missing coins need every player who could have them, and clears everyone when none are missing", () => {
    expect(bySeat(alone).get("ben")).toBe(1);
    const both = bySeat({ ...skim, dee: { room: "vault", pocket: 1, hands: ["office"], alibi: "office" } });
    expect([both.get("ben"), both.get("dee")]).toEqual([1, 1]);
    expect([...bySeat({ ...skim, ben: { room: "office" } }).values()]).toEqual([0, 0, 0]);
  });

  it("the hunch grows as coins go missing round after round, and shrinks when none do", () => {
    expect(bySeat(alone, alone, skim).get("ben")).toBeCloseTo(3 / 4);
    const clean: Turns = { ...alone, ben: { room: "office" } };
    expect(bySeat(clean, clean, skim).get("ben")).toBeCloseTo(1 / 3);
  });

  it("goes by past rounds alone when nothing adds up: somebody lied with an empty pocket", () => {
    // Dee hands in 2 and claims the Lobby, yet pocketed nothing; the one missing coin can't explain both plain lies.
    const turns: Turns = { ...skim, ben: { room: "vault", pocket: 1, alibi: "lobby" }, dee: { room: "office", alibi: "lobby" } };
    expect(bySeat(turns).get("ben")).toBeCloseTo(1 / 3);
  });
});
