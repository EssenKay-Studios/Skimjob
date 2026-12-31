import { describe, expect, expectTypeOf, it } from "vitest";
import type {
  GameEvent,
  PrivateVisibility,
  PublicVisibility,
  RevealVisibility,
  Visibility,
} from "./index";
import { PUBLIC, REVEAL, canSee, privateTo } from "./index";
import { sampleEvents } from "./samples";

describe("visibility — design §17.2, §13", () => {
  const cases: Array<[string, Visibility, string, boolean, boolean]> = [
    ["public, during game", PUBLIC, "ana", false, true],
    ["private to self, during game", privateTo("ana"), "ana", false, true],
    ["private to someone else, during game", privateTo("ben"), "ana", false, false],
    ["reveal-only, during game", REVEAL, "ana", false, false],
    ["private to someone else, after the game", privateTo("ben"), "ana", true, true],
    ["reveal-only, after the game", REVEAL, "ana", true, true],
  ];
  it.each(cases)("%s", (_label, visibility, viewer, gameOver, expected) => {
    expect(canSee(visibility, viewer, gameOver)).toBe(expected);
  });
});

describe("event samples", () => {
  it("there is one sample per event type, keyed by its own type", () => {
    for (const [key, event] of Object.entries(sampleEvents)) {
      expect(event.type).toBe(key);
      expect(["public", "private", "reveal"]).toContain(event.visibility.kind);
    }
  });

  it("the public setup event does not carry the seed — design §17.2", () => {
    expect(JSON.stringify(sampleEvents.gameCreated)).not.toContain("seed");
    expect(sampleEvents.rngSeeded.visibility.kind).toBe("reveal");
  });
});

// Compile-time checks (enforced by `pnpm typecheck`): secrets can't be tagged public.
describe("event visibility is fixed by type — design §17.2", () => {
  it("secret events only accept their own visibility", () => {
    expectTypeOf<Extract<GameEvent, { type: "coinsTaken" }>["visibility"]>().toEqualTypeOf<PrivateVisibility>();
    expectTypeOf<Extract<GameEvent, { type: "moveSubmitted" }>["visibility"]>().toEqualTypeOf<PrivateVisibility>();
    expectTypeOf<Extract<GameEvent, { type: "rngSeeded" }>["visibility"]>().toEqualTypeOf<RevealVisibility>();
    expectTypeOf<Extract<GameEvent, { type: "roundRevealed" }>["visibility"]>().toEqualTypeOf<PublicVisibility>();

    // core §4
    for (const type of ["voteCast", "alibiPosted", "pocketKept", "handsArrested", "roomWatched"] as const) expect(sampleEvents[type].visibility.kind).toBe("private");

    // @ts-expect-error a player's take can never be public
    const leak: GameEvent = { type: "coinsTaken", visibility: PUBLIC, player: "ana", round: 1, room: "vault", duffel: 3, pocket: 0, lost: 0 };
    expect(leak).toBeDefined();
  });
});
