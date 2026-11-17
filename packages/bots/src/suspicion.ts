// The bots' suspicion: the case board's liar score (design §15.4), from the
// seat's own view, so a bot's "most likely liar" is the board's. design §19.3
//
// Rebuilt from the view each time it's needed, so a bot keeps no hidden memory
// of its own: same view, same scores.
import { caseData, type PlayerId, type PlayerView } from "@skimjob/engine";

/** Suspicion of every other player, in board order (most likely liar first). Higher is more suspicious. */
export function suspicion(view: PlayerView): Map<PlayerId, number> {
  return new Map(caseData(view).scores.map((s) => [s.player, s.points]));
}

/** The most suspicious other player and their score (the first in map order on a tie: the board's own tie-break), or null with nobody else. */
export function mostSuspicious(scores: ReadonlyMap<PlayerId, number>): { readonly player: PlayerId; readonly score: number } | null {
  let best: { player: PlayerId; score: number } | null = null;
  for (const [player, score] of scores) if (!best || score > best.score) best = { player, score };
  return best;
}
