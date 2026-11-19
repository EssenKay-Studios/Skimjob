// Content needed to set up a game: player-count limits and the role deal by
// crew size. Rooms by player count live on the job (jobs.ts). design §11.3, §16

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 12;

/**
 * Longest meeting `slot` a command may name (an opaque label, e.g. an ISO
 * time, ~24 characters). It is stored in the log and sent to every seat. design §11.1, §17.2
 */
export const MAX_SLOT_LENGTH = 64;

/** The crew's emergency pool by crew size [tunable]: 1 meeting for 3–6 players, 2 for 7–12. design §9.3 */
export const EMERGENCY_POOL: Readonly<Record<number, number>> = { 3: 1, 4: 1, 5: 1, 6: 1, 7: 2, 8: 2, 9: 2, 10: 2, 11: 2, 12: 2 };

/** Seats of each role kind in a deal: `either` seats go to eyes or shadows, drawn at random. */
export interface RoleDealCounts {
  readonly eyes: number;
  readonly shadows: number;
  readonly either: number;
}

/**
 * The deal by crew size (design §11.3, §19.2 seam 8): every player gets a
 * role, eyes and shadows differ by at most one (an odd crew's extra seat is
 * `either`). Up to 10 players every role is distinct; at 11–12 a role may
 * repeat, at most `MAX_ROLE_COPIES` times.
 */
export const ROLE_DEAL: Readonly<Record<number, RoleDealCounts>> = {
  3: { eyes: 1, shadows: 1, either: 1 },
  4: { eyes: 2, shadows: 2, either: 0 },
  5: { eyes: 2, shadows: 2, either: 1 },
  6: { eyes: 3, shadows: 3, either: 0 },
  7: { eyes: 3, shadows: 3, either: 1 },
  8: { eyes: 4, shadows: 4, either: 0 },
  9: { eyes: 4, shadows: 4, either: 1 },
  10: { eyes: 5, shadows: 5, either: 0 },
  11: { eyes: 5, shadows: 5, either: 1 },
  12: { eyes: 6, shadows: 6, either: 0 },
};

/** The most copies of one role a deal may hold (11–12 players). design §11.3 */
export const MAX_ROLE_COPIES = 2;

/**
 * The alibi window after every round's result, in every session preset (owner, 13 Nov): each
 * player may post one alibi for the round until it closes. The server's number (the engine has no
 * clock), kept here so it is one value. design §4.1, §10
 */
export const ALIBI_WINDOW_MS = 20_000;

/**
 * The most chat lines one bot posts in a window between two game events (a phase change starts
 * the next); whispers don't count (owner, 18 Nov, #383). A server number. design §16
 */
export const BOT_LINES_PER_WINDOW = 5;

/**
 * A bot line is at most this many characters and words, slots filled (the phrase catalog's lines
 * all fit; a longer one is dropped, never cut), and a bot never says one of its last
 * `BOT_REPEAT_LINES` lines again (owner, 18 Nov, #386; people's limit is unchanged). design §16
 */
export const BOT_LINE_MAX_CHARS = 80;
export const BOT_LINE_MAX_WORDS = 5;
export const BOT_REPEAT_LINES = 5;

/** A question put to the whole crew is answered by at most this many bots [tunable]. A server number. design §15.2 */
export const BOT_ANSWERS_TO_ALL = 2;

/**
 * Bots talk facts, never trash (owner, 18 Nov): no line of the phrase catalog contains one of
 * these words. design §15.2
 */
export const BOT_BANNED_WORDS: readonly string[] = [
  "clown", "coward", "dumb", "fool", "idiot", "loser", "moron", "pathetic", "rat", "rookie", "shame", "stupid", "sucker", "trash",
];

/** The host is offered "replace with a bot" for a player who missed this many rounds in a row. design §15 */
export const REPLACE_AFTER_MISSED_ROUNDS = 2;

/**
 * Coins drawn in the top bar's stash pouch and share duffel: one coin per coin up to this many; past it the
 * bag stays full and only its number keeps counting [tunable]. A backend value, not a setting (owner, 15 Nov, #240).
 */
export const BAG_COINS_MAX = 12;
