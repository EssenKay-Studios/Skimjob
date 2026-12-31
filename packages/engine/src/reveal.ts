// The end-of-game reveal summary: who placed where and each round as it really
// was. Pure, and read only from the log handed in, which in a view is the
// viewer's own reveal log (`visibleLog(..., true)`), so it can't say anything
// that log doesn't. core §4, §6.2
import type { GameEvent, Outcome, PlayerId, RevealMove, RevealRound, RevealSeat, RevealSummary } from "./types";

/** The reveal summary of a finished game from `log` (a reveal log, in order) and its `outcome`. core §6.2 */
export function revealSummary(log: readonly GameEvent[], { ranking, winners }: Outcome): RevealSummary {
  const seats = ranking.map(
    (entry): RevealSeat => ({ ...entry, place: 1 + ranking.filter((e) => e.total > entry.total).length, winner: winners.includes(entry.player) }),
  );

  const totals = new Map<PlayerId, number>();
  const add = (id: PlayerId, coins: number): void => void totals.set(id, (totals.get(id) ?? 0) + coins);
  const rounds: RevealRound[] = [];
  for (const e of log) if (e.type === "gameCreated") for (const seat of e.players) totals.set(seat.id, 0);
  for (const started of log) {
    if (started.type !== "roundStarted") continue;
    const { round } = started;
    const events = log.filter((e) => "round" in e && e.round === round);
    const of = <T extends GameEvent["type"]>(type: T) => events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);
    const revealed = of("roundRevealed")[0];
    const votes = of("votesRevealed")[0];
    const settled = of("roundSettled")[0] ?? null;
    const moves = of("coinsTaken").map(({ player, room, duffel, pocket, lost }): RevealMove => {
      const missed = of("defaultMoveAssigned").find((e) => e.player === player);
      const move = (missed ?? of("moveSubmitted").find((e) => e.player === player))?.move;
      const caught = votes?.caught.find((c) => c.player === player)?.coins ?? 0;
      return { player, room, duffel, pocket, lost, caught, missed: missed !== undefined, alibi: revealed?.alibis[player] ?? room, hands: move?.hands ?? [] };
    });
    for (const id of totals.keys()) add(id, (settled?.cut ?? 0) + (settled?.payments[id] ?? 0) + (of("bankSplit")[0]?.cut ?? 0));
    for (const { player, coins } of of("pocketKept")) add(player, coins);
    rounds.push({ round, moves, raids: of("roomRaided"), votes: votes?.votes ?? [], settled, totals: Object.fromEntries(totals) });
  }
  return { seats, rounds };
}
