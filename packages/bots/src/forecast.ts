// A bot's own stash rank and the crew's course (design §19.3): whether it rates
// itself top, and whether the crew is on course to win together. Bot settings, not rules.
import type { PlayerView } from "@skimjob/engine";
import { ofType } from "./read";

/** It rates itself top when what it holds above the share is at least this many times the average other player's estimated pocket (bot setting). */
const TOP_FACTOR = 2;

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
 * the duffel (§7.5) and the bot's own stash is the share, nothing pocketed.
 */
export const crewWinOn = (view: PlayerView): boolean => view.honesty.reached === view.honesty.taken && view.me.stash === view.share;

