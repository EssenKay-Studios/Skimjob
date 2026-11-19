// Test-only content overrides. design §5.1, §5.2, §17.4
import type { ContentOverrides } from "./types";

/**
 * The numbers many older scenarios were built on: a silent Lobby and a raid on the 5th ring. The
 * owner made the Lobby ring and moved the raid to a ring past the 5th bulb (19 Nov); a test that
 * isn't about those rules uses these overrides so its scenario still tests what it names. The real
 * numbers are covered in bells.test.ts and bells.qa.test.ts ("the raid line").
 */
export const OLD_NUMBERS: ContentOverrides = { rooms: { lobby: { quietCoins: 1 } }, alarm: { bulbs: 4 } };

/** `o` on top of OLD_NUMBERS (its rooms and alarm merged field by field). */
export const withOldNumbers = (o: ContentOverrides | null | undefined): ContentOverrides => ({
  ...OLD_NUMBERS,
  ...o,
  rooms: { ...OLD_NUMBERS.rooms, ...o?.rooms },
  alarm: { ...OLD_NUMBERS.alarm, ...o?.alarm },
});

/**
 * Every seat without a move this round hands in one Lobby coin: what a missed move did before it
 * went to the Rooftop (owner, 19 Nov). Scenarios that counted on missed moves taking coins (a
 * third of the bank, a regular meeting) run this before the round's deadline.
 */
export const lobbyCoins = (s: { readonly playerOrder: readonly string[]; readonly moves: Readonly<Record<string, unknown>> }) =>
  s.playerOrder.filter((p) => !Object.hasOwn(s.moves, p)).map((player) => ({ type: "submitMove" as const, player, move: { room: "lobby", duffel: 1, pocket: 0 } }));
