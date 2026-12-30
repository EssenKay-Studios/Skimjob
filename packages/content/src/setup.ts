// Content needed to set up a game: player-count limits and the server's numbers.
// Rooms by player count live on the job (jobs.ts). design §16

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 12;

/**
 * The alibi window after every round's result (owner, 13 Nov): each
 * player may post one alibi for the round until it closes. The server's number (the engine has no
 * clock), kept here so it is one value. design §4.1, §10
 */
export const ALIBI_WINDOW_MS = 20_000;

/**
 * The most chat lines one bot posts in a window between two game events (a phase change starts
 * the next); whispers don't count (owner, #383). A server number. design §16
 */
export const BOT_LINES_PER_WINDOW = 5;

/**
 * A bot line is at most this many characters and words, slots filled (the phrase catalog's lines
 * all fit; a longer one is dropped, never cut), and a bot never says one of its last
 * `BOT_REPEAT_LINES` lines again (owner, #386; people's limit is unchanged). design §16
 */
export const BOT_LINE_MAX_CHARS = 80;
export const BOT_LINE_MAX_WORDS = 5;
export const BOT_REPEAT_LINES = 5;

/** A question put to the whole crew is answered by at most this many bots [tunable]. A server number. design §15.2 */
export const BOT_ANSWERS_TO_ALL = 2;

/**
 * Bots talk facts, never trash (owner): no line of the phrase catalog contains one of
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
