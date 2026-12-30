// Host lobby settings and the server's own limits (not game rules, so not in
// @skimjob/content). design §16 setup
export interface LobbySettings {
  readonly eventsEnabled: boolean;
  /** Others see that a DM happened (design §15.2). Server-only; M2-8. */
  readonly dmNotices: boolean;
}

export const DEFAULT_SETTINGS: LobbySettings = {
  eventsEnabled: true,
  dmNotices: true,
};

/** Session cookie lifetime. */
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const NICKNAME_MAX = 24;

/** "My games" (M2-12): the most games listed for one user. */
export const MY_GAMES_LIMIT = 50;

/** Chat limits (M2-8a): characters per message, messages per window per player, history sent on connect. */
export const CHAT_MAX_CHARS = 500;
export const CHAT_RATE = { messages: 8, windowMs: 10_000 } as const;
export const CHAT_HISTORY_LIMIT = 200;
/** Most combining marks in a row (stacked "zalgo" text); real scripts need far fewer. */
export const CHAT_MAX_MARKS = 8;

/** Themed names for bot seats, used in order; a bot seat is "<name>B" (RiyaB). */
export const BOT_NAMES = ["Riya", "Max", "Nico", "Juno", "Kofi", "Lena", "Omar", "Suki", "Tavi", "Wren", "Yara", "Zed"] as const;

const own = (o: object, k: string) => Object.hasOwn(o, k);

/** A setting key the server reads. */
export const isSettingKey = (k: string) => own(DEFAULT_SETTINGS, k);

/**
 * Host settings from untrusted JSON: missing fields take the defaults, unknown
 * fields are refused.
 */
export function parseSettings(input: unknown): { ok: true; settings: LobbySettings } | { ok: false; error: string } {
  if (input === undefined || input === null) return { ok: true, settings: DEFAULT_SETTINGS };
  if (typeof input !== "object" || Array.isArray(input)) return { ok: false, error: "settings must be an object" };
  for (const k of Object.keys(input)) if (!isSettingKey(k)) return { ok: false, error: `unknown setting ${JSON.stringify(k)}` };
  const raw = input as Record<string, unknown>;
  const s = { ...DEFAULT_SETTINGS, ...raw } as Record<keyof LobbySettings, unknown>;
  for (const k of ["eventsEnabled", "dmNotices"] as const) {
    if (typeof s[k] !== "boolean") return { ok: false, error: `${k} must be true or false` };
  }
  return { ok: true, settings: s as unknown as LobbySettings };
}

/**
 * A game's stored settings as the server uses them: missing fields take the
 * defaults (games made before a setting existed) and keys the server no longer
 * reads are dropped. A row that no longer parses keeps its own fields over the defaults.
 */
export function storedSettings(stored: unknown): LobbySettings {
  const raw = typeof stored === "object" && stored !== null && !Array.isArray(stored) ? (stored as Record<string, unknown>) : {};
  const known = Object.fromEntries(Object.entries(raw).filter(([k]) => isSettingKey(k)));
  const parsed = parseSettings({ ...DEFAULT_SETTINGS, ...known });
  return parsed.ok ? parsed.settings : ({ ...DEFAULT_SETTINGS, ...known } as LobbySettings);
}

// Control characters, and invisible / bidi-control ones (format characters
// except the zero-width joiner inside emoji, plus blank "letters").
// eslint-disable-next-line no-control-regex
const HIDDEN = /[\p{Cc}\u115f\u1160\u2800\u3164\uffa0]|(?!\u200d)\p{Cf}/u;

/** NFKC, lower case, without default-ignorable characters (ZWJ, variation selectors, U+034F …). */
const fold = (name: string) => name.normalize("NFKC").toLowerCase().replace(/\p{Default_Ignorable_Code_Point}/gu, "");

/** A bot seat's name: "<name>B", e.g. "RiyaB"; past the list, "<seat number>B". */
export const botName = (name: string) => `${name}B`;

/** Generated bot names ("RiyaB", "7B") are reserved: a human can't take one. */
export const isBotName = (name: string) => /^\d+b$/u.test(nicknameKey(name)) || BOT_NAMES.some((n) => nicknameKey(botName(n)) === nicknameKey(name));

/** Two nicknames are the same if they match ignoring case, width, whitespace and invisible characters. */
export const nicknameKey = (name: string) => fold(name).replace(/\s+/gu, "");

/** Letters that draw nothing: the Hangul fillers and the braille blank. */
const BLANK_LETTERS = /[\u115f\u1160\u2800\u3164\uffa0]/gu;

/**
 * Something visible is left once default-ignorable and format characters
 * (ZWJ, LRM/RLM/ALM, tag characters …), blank letters, combining marks and
 * whitespace are gone. Nicknames and chat text.
 */
export const hasVisibleText = (text: string) => fold(text).replace(BLANK_LETTERS, "").replace(/[\p{Cf}\p{M}\s]/gu, "").length > 0;
const visible = hasVisibleText;

/**
 * A person's display name: free text, trimmed, inner whitespace collapsed,
 * 1–24 characters, nothing invisible, not a bot name. Never an id.
 */
export function checkNickname(input: unknown): { ok: true; name: string } | { ok: false; error: string } {
  if (typeof input !== "string") return { ok: false, error: "nickname must be 1–24 characters" };
  const name = input.trim().replace(/\s+/gu, " ");
  if (name.length === 0 || [...name].length > NICKNAME_MAX || HIDDEN.test(name) || !visible(name)) return { ok: false, error: "nickname must be 1–24 visible characters" };
  if (isBotName(name)) return { ok: false, error: "that nickname is reserved for bots" };
  return { ok: true, name };
}

export function parseNickname(input: unknown): string | null {
  const r = checkNickname(input);
  return r.ok ? r.name : null;
}
