// Small builders for synthetic game records in the simulator's tests.
import type { GameRecord, PlayerRecord } from "./record";

export function seat(over: Partial<PlayerRecord> = {}): PlayerRecord {
  return {
    id: "p1",
    personality: "honest",
    stash: 0,
    grabbed: 20,
    pocketed: 0,
    winner: false,
    winCredit: 0,
    ...over,
  };
}

/** A game record; `winners` also sets the seats' winner flags and credit. */
export function gameRec(over: Partial<GameRecord> = {}): GameRecord {
  const base: GameRecord = {
    seed: "s",
    players: 4,
    result: "success",
    reason: null,
    endedRound: 12,
    honesty: 1,
    bankLeft: 4,
    capWithBankLeft: false,
    wanted: 1,
    raids: 1,
    stalls: 0,
    cards: 0,
    winners: [],
    playerRecords: [],
    rejections: 0,
    ...over,
  };
  const winners = base.winners;
  return {
    ...base,
    playerRecords: base.playerRecords.map((p) => ({
      ...p,
      winner: winners.includes(p.id),
      winCredit: winners.includes(p.id) ? 1 / winners.length : 0,
    })),
  };
}
