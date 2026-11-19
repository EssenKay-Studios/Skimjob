// A bot's public ending forecast and its own stash rank (design §19.3): the
// chance of success, a bust or a heist sunk by theft, from honesty so far
// (design §7.5) and Wanted (alarm.ts); and whether it rates itself top. The
// Mole and the Fixer, who also win a heist sunk by theft (§8.4), lean toward
// it once its forecast passes `LEAN_AT` and they rate themselves top; everyone
// else plays for success. Bot settings, not rules.
import { honesty, type PlayerView } from "@skimjob/engine";
import { bustDanger } from "./alarm";
import { jobOf, ofType, winsSunk } from "./read";

export interface Forecast {
  readonly success: number;
  readonly bust: number;
  readonly theft: number;
}

/** The Mole or Fixer leans toward theft once that ending's forecast passes this [0.8] (bot setting). */
export const LEAN_AT = 0.8;

/** It rates itself top when what it holds above the share is at least this many times the average other player's estimated pocket (bot setting). */
const TOP_FACTOR = 2;

const clamp = (x: number): number => Math.min(1, Math.max(0, x));

/**
 * The public ending forecast. Bust: half as likely one raid short of the
 * bust line (alarm.ts `bustDanger` 1), nothing below half of that. Sunk by
 * theft: honesty so far (design §7.5) against the line, an even chance when
 * exactly on it, certain an eighth of the line below. Success: neither.
 */
export function forecast(view: PlayerView): Forecast {
  const job = jobOf(view);
  const bust = clamp(bustDanger(view, job) - 0.5);
  const line = job.honestyLine;
  const theft = clamp(((line - honesty(view.honesty)) / line) * 4 + 0.5);
  return { success: (1 - bust) * (1 - theft), bust, theft };
}

/**
 * Whether the bot rates itself ahead in the stash race (design §8: the biggest stash wins): what it holds above
 * the share (§7.6) against the others' share of the coins that went missing (public, §7.4) that it didn't pocket itself.
 */
export function ratesSelfTop(view: PlayerView): boolean {
  const mine = view.me.stash - view.share;
  if (mine <= 0) return false;
  const missing = ofType(view.ledger, "roundResolved").reduce((sum, e) => sum + e.missing, 0);
  const pocketed = ofType(view.caseFile, "coinsGrabbed").reduce((sum, e) => sum + e.pocket, 0);
  const others = Math.max(1, view.players.length);
  return mine >= (TOP_FACTOR * Math.max(0, missing - pocketed)) / others;
}

/**
 * Whether the crew is on course to win together (design §8.2: every stash equal): every coin taken has reached
 * the duffel (§7.5) and the bot's own stash is the share, nothing pocketed and nothing spent on a perk.
 */
export const crewWinOn = (view: PlayerView): boolean => view.honesty.reached === view.honesty.taken && view.me.stash === view.share;

/**
 * Whether this is the last round as far as the bot can tell: the round cap (design §6.2), or a bank no bigger
 * than what left it last round (§6.1). No meeting follows the last round, so nothing pocketed in it can be shaken down.
 */
export function lastRound(view: PlayerView): boolean {
  const banks = ofType(view.ledger, "roundResolved").map((e) => e.bank);
  const before = banks.at(-2) ?? ofType(view.ledger, "bankFilled")[0]?.coins;
  return view.round >= jobOf(view).roundCap || (banks.length > 0 && before !== undefined && view.bank <= before - view.bank);
}

/** The failure this bot leans toward now (the Mole and the Fixer: theft), or null: it plays for success. design §8.4, §19.3 */
export function leaning(view: PlayerView): "theft" | null {
  if (!winsSunk(view.me.role) || !ratesSelfTop(view)) return null;
  return forecast(view).theft >= LEAN_AT ? "theft" : null;
}
