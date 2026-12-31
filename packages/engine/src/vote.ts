// The vote: who may vote, the command, and what the votes are worth. core §3.4
import type { GameEvent, GameState, PlayerId, PlayerState, VotesRevealed } from "./types";
import { PUBLIC, privateTo } from "./types";
import { playerFor, show } from "./check";
import { jobFor } from "./overrides";

/** The players who may vote and be voted for this round: those not raided. core §3.4, §5.2 */
export const votersOf = (state: GameState): PlayerId[] => state.playerOrder.filter((id) => !state.raided.includes(id));

/** core §3.4: one final vote, or `null` to skip. */
export function castVote(state: GameState, command: Record<string, unknown>): GameEvent[] | string {
  const player = playerFor(state, command);
  if (typeof player === "string") return player;
  const { round, target } = command;
  if (state.phase.kind !== "vote" || round !== state.phase.round) return `the vote for round ${show(round)} is not open`;
  if (state.raided.includes(player.id)) return "you were raided, so you can't vote this round";
  if (Object.hasOwn(state.votes, player.id)) return `you already voted in round ${round}`;
  if (target !== null) {
    if (typeof target !== "string" || !Object.hasOwn(state.players, target)) return `unknown player ${show(target)}`;
    if (target === player.id) return "you can't vote for yourself";
    if (state.raided.includes(target)) return "that player was raided, so nobody can vote for them this round";
  }
  return [
    { type: "voteLocked", visibility: PUBLIC, player: player.id, round },
    { type: "voteCast", visibility: privateTo(player.id), player: player.id, round, target },
  ];
}

/**
 * The votes by name with the coins each moves: the right voters split what
 * their thief (`pocketOf`) pocketed, the remainder is the kitty's; a wrong
 * voter pays by how many they have missed in a row. core §3.4
 */
export function tallyVotes(state: GameState, round: number, pocketOf: (id: PlayerId) => number): VotesRevealed {
  const { wrongVoteCosts } = jobFor(state.config);
  const cast = votersOf(state).flatMap((voter) => {
    const target = state.votes[voter];
    return target ? [{ voter, target }] : [];
  });
  const caught = state.playerOrder.flatMap((player) => {
    const voters = cast.filter((v) => v.target === player).length;
    const coins = pocketOf(player);
    return voters > 0 && coins > 0 ? [{ player, coins, kitty: coins % voters, each: Math.floor(coins / voters) }] : [];
  });
  const votes = cast.map(({ voter, target }) => {
    const thief = caught.find((c) => c.player === target);
    if (thief) return { voter, target, right: true, coins: thief.each };
    const { missStreak } = state.players[voter] as PlayerState;
    return { voter, target, right: false, coins: wrongVoteCosts[Math.min(missStreak, wrongVoteCosts.length - 1)] as number };
  });
  return { type: "votesRevealed", visibility: PUBLIC, round, votes, caught: caught.map(({ player, coins, kitty }) => ({ player, coins, kitty })) };
}
