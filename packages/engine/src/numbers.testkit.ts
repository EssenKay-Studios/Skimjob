// Test-only content overrides: numbers that scripted rule tests pin through GameConfig.contentOverrides,
// so they test the rules, not the current balance. Tests of the shipped numbers read @skimjob/content
// (bells.test.ts covers the real raid line). design §5.1, §5.2, §17.4
import type { ContentOverrides } from "./types";

/** A silent Lobby and a raid on the 5th ring: the numbers the scripted scenarios were built on. */
export const PINNED_NUMBERS: ContentOverrides = { rooms: { lobby: { quietCoins: 1 } }, alarm: { bulbs: 4 } };

/** `o` on top of PINNED_NUMBERS (its rooms and alarm merged field by field). */
export const withPinnedNumbers = (o: ContentOverrides | null | undefined): ContentOverrides => ({
  ...PINNED_NUMBERS,
  ...o,
  rooms: { ...PINNED_NUMBERS.rooms, ...o?.rooms },
  alarm: { ...PINNED_NUMBERS.alarm, ...o?.alarm },
});

/** Bells too big to raid (design §5.3), for tests of other rules whose scripted grabs would ring a raid. */
export const NO_RAIDS: ContentOverrides = { alarm: { bulbs: 1000 } };

/** Every seat without a move this round hands in one Lobby coin, for scenarios that need the bank drained faster. */
export const lobbyCoins = (s: { readonly playerOrder: readonly string[]; readonly moves: Readonly<Record<string, unknown>> }) =>
  s.playerOrder.filter((p) => !Object.hasOwn(s.moves, p)).map((player) => ({ type: "submitMove" as const, player, move: { room: "lobby", duffel: 1, pocket: 0 } }));
