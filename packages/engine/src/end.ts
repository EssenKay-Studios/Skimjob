// The end of the game: the final ranking and the winners. core §6
import type { EndedBy, GameEnded, GameState, Outcome, Phase, PlayerId, PlayerState, RankEntry } from "./types";
import { PUBLIC } from "./types";
import { jobFor } from "./overrides";
import { honesty } from "./shares";

/** The game is finished: it ended (core §6.1) or the host ended it early (design §16). */
export const isOver = (phase: Phase): boolean => phase.kind === "ended" || phase.kind === "aborted";

/** Everyone, highest total first; equal totals keep seat order. core §6.2 */
export function ranking(state: GameState): RankEntry[] {
  return state.playerOrder
    .map((player): RankEntry => {
      const { total, kept } = state.players[player] as PlayerState;
      return { player, total: total + kept, publicTotal: total, kept };
    })
    .sort((a, b) => b.total - a.total); // stable
}

/** Every player tied for the highest total in `ranked` (highest first). core §6.2 */
const topOf = (ranked: readonly RankEntry[]): PlayerId[] => ranked.filter((e) => e.total === ranked[0]?.total).map((e) => e.player);

const ended = (outcome: Outcome): GameEnded => ({ type: "gameEnded", visibility: PUBLIC, outcome });

/** A bust: only the `escapees`, the round's Rooftop players, can win. core §5.3 */
export function bust(state: GameState, escapees: readonly PlayerId[]): GameEnded {
  const ranked = ranking(state);
  return ended({ result: "failed", reason: "bust", endedBy: "bust", escapees, ranking: ranked, winners: topOf(ranked.filter((e) => escapees.includes(e.player))) });
}

/** The bank ran low or nobody took a coin: the highest total wins, unless honesty is below the line. core §6.2 */
export function heistOver(state: GameState, endedBy: Exclude<EndedBy, "bust">): GameEnded {
  const ranked = ranking(state);
  if (honesty(state.honesty) < jobFor(state.config).honestyLine) return ended({ result: "failed", reason: "theft", endedBy, ranking: ranked, winners: [] });
  return ended({ result: "success", endedBy, ranking: ranked, winners: topOf(ranked) });
}
