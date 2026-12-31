// Small builders for synthetic game records in the simulator's tests.
import type { GameRecord, PlayerRecord } from "./record";

export const seat = (over: Partial<PlayerRecord> = {}): PlayerRecord => ({ id: "p1", style: "careful", total: 16, pocketed: 0, kept: 0, winner: false, ...over });

/** A game record; `winners` also sets the seats' winner flags. */
export function gameRec(over: Partial<GameRecord> = {}): GameRecord {
  const base: GameRecord = {
    seed: "s",
    players: over.playerRecords?.length ?? 4,
    endedBy: "bankLow",
    rounds: 8,
    raids: 1,
    honesty: 0.8,
    belowLine: false,
    votes: 8,
    wrongVotes: 2,
    winners: [],
    playerRecords: [],
    rejections: 0,
    ...over,
  };
  return { ...base, playerRecords: base.playerRecords.map((p) => ({ ...p, winner: base.winners.includes(p.id) })) };
}
