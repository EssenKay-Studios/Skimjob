// One finished game as a flat record: what the measures need, read from the
// event log (the full record of the game). core §10
//
// Pure: a finished GameState (plus the bot crew) in, plain data out.
import type { PersonalityId } from "@skimjob/bots";
import { jobFor, type EndedBy, type GameState, type PlayerId } from "@skimjob/engine";

export interface PlayerRecord {
  readonly id: PlayerId;
  readonly style: PersonalityId;
  /** Public total + kept coins. core §6.2 */
  readonly total: number;
  /** Coins pocketed over the game, whether or not a vote took them later. Coins lost in a raid don't count. */
  readonly pocketed: number;
  /** Of those, the coins never caught. */
  readonly kept: number;
  readonly winner: boolean;
}

export interface GameRecord {
  readonly seed: string;
  readonly players: number;
  readonly endedBy: EndedBy;
  readonly rounds: number;
  readonly raids: number;
  /** Coins handed in ÷ coins taken over the game; 1 if none were. core §6.2 */
  readonly honesty: number;
  /** Honesty is below the game's line, however the game ended. */
  readonly belowLine: boolean;
  /** Votes cast (skips left out), and the wrong ones. core §3.4 */
  readonly votes: number;
  readonly wrongVotes: number;
  readonly winners: readonly PlayerId[];
  readonly playerRecords: readonly PlayerRecord[];
  /** Bot commands the engine refused (should be 0). */
  readonly rejections: number;
}

/** Flatten a finished game. `crew[i]` is the play style in seat i. */
export function recordGame(state: GameState, crew: readonly PersonalityId[], rejections = 0): GameRecord {
  if (state.phase.kind !== "ended") throw new Error("recordGame: the game isn't over");
  const { endedBy, ranking, winners } = state.phase.outcome;
  const { handedIn, taken } = state.honesty;
  const honesty = taken === 0 ? 1 : handedIn / taken;
  const voted = state.log.filter((e) => e.type === "votesRevealed");
  const votes = voted.flatMap((e) => e.votes);
  const caught = voted.flatMap((e) => e.caught);
  return {
    seed: state.config.seed,
    players: state.playerOrder.length,
    endedBy,
    rounds: state.round,
    raids: state.log.filter((e) => e.type === "roomRaided").length,
    honesty,
    belowLine: honesty < jobFor(state.config).honestyLine,
    votes: votes.length,
    wrongVotes: votes.filter((v) => !v.right).length,
    winners,
    playerRecords: state.playerOrder.map((id, i): PlayerRecord => {
      const entry = ranking.find((e) => e.player === id);
      if (!entry) throw new Error(`recordGame: ${id} isn't in the ranking`);
      const lost = caught.filter((c) => c.player === id).reduce((sum, c) => sum + c.coins, 0);
      return { id, style: crew[i] as PersonalityId, total: entry.total, pocketed: entry.kept + lost, kept: entry.kept, winner: winners.includes(id) };
    }),
    rejections,
  };
}
