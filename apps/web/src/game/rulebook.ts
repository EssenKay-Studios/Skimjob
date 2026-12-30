// Pure helpers for the "This game" rulebook (design §15.6, §20): every number
// comes from content (with the game's overrides) or the view.
import { EVENT_CHANCE, EVENTS_FROM_ROUND, lineText, ordinal } from "@skimjob/content";
import type { PlayerView } from "@skimjob/engine";
import { crewSize, jobOf } from "./hud";

export interface NumberRow {
  readonly label: string;
  readonly value: string;
}

/** The rulebook's numbers, all from content and the game's setup (design §20; §5, §6, §7.5). */
export function numberRows(view: PlayerView): NumberRow[] {
  const job = jobOf(view);
  const { bulbs, tapedRounds, bustStars } = job.alarm;
  return [
    { label: "Bank", value: `${job.bank.coinsPerPlayer * crewSize(view)} coins (${job.bank.coinsPerPlayer} a player)` },
    { label: "Rounds", value: `up to ${job.roundCap}` },
    { label: "Bell", value: `${bulbs} bulbs; a ring past the ${ordinal(bulbs)} is a raid` },
    { label: "Raid", value: `seized grab, closed ${tapedRounds} rounds, Wanted +1` },
    { label: "Wanted", value: `${bustStars} stars is a bust` },
    { label: "Honesty line", value: `${lineText(job.honestyLine)} of what's taken` },
  ];
}

/** "from round 2 · 4 in 10": when the events deck may flip a card (design §13). */
export const eventsNote = `from round ${EVENTS_FROM_ROUND} · ${EVENT_CHANCE.in} in ${EVENT_CHANCE.of}`;
