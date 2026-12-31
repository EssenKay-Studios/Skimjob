// Test helper (not exported from the package): a game state with everything
// hidden from one player changed. If their view changes with it, it leaks. core §4
import type { GameEvent, GameState, Move, PlayerId, PlayerState } from "./types";
import { REVEAL, canSee, privateTo } from "./types";

/**
 * `state` with everything hidden from `viewer` changed: the others' kept coins,
 * hired hands, moves, alibis and votes, the seed and RNG, and the log's hidden
 * events (removed, and junk ones added). Who has acted, and nothing about how,
 * is public, so the keys stay. After the game nothing is hidden.
 */
export function scrub(state: GameState, viewer: PlayerId): GameState {
  if (state.phase.kind === "ended") return state;
  const other = state.playerOrder.find((id) => id !== viewer) as PlayerId;
  const junk: GameEvent[] = [
    { type: "rngAdvanced", visibility: REVEAL, words: [9, 9, 9, 9] },
    { type: "coinsTaken", visibility: privateTo(other), player: other, round: 1, room: "vault", duffel: 0, pocket: 3, lost: 0 },
    { type: "pocketKept", visibility: privateTo(other), player: other, round: 1, coins: 3, kept: 33 },
    { type: "handsArrested", visibility: privateTo(other), player: other, round: 1, count: 2 },
    { type: "roomWatched", visibility: privateTo(other), player: other, round: 1, room: "vault", seen: [viewer] },
  ];
  const others = <T>(chosen: Readonly<Record<PlayerId, T>>, fake: T): Record<PlayerId, T> =>
    Object.fromEntries(Object.entries(chosen).map(([id, choice]) => [id, id === viewer ? choice : fake]));
  const player = (p: PlayerState): PlayerState => ({ ...p, kept: p.kept + 101, hands: p.hands + 7, arrested: 5, consecutiveMissedMoves: 5 });
  return {
    ...state,
    config: { ...state.config, seed: "scrubbed" },
    rng: { words: [1, 2, 3, 4] },
    players: Object.fromEntries(Object.entries(state.players).map(([id, p]) => [id, id === viewer ? p : player(p)])),
    moves: others<Move>(state.moves, { room: "lobby", pocket: 1, watch: "office", hands: ["lobby", "lobby", "lobby"] }),
    alibis: others(state.alibis, "nowhere"),
    votes: others<PlayerId | null>(state.votes, "nobody"),
    log: state.log.filter((e) => canSee(e.visibility, viewer, false)).flatMap((e) => [e, ...junk]),
  };
}
