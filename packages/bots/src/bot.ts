// A bot player: the same Agent interface a human client would use. It gets its
// own viewFor() output and returns ordinary player commands. core §3, §4
//
// Bots are deterministic: all their randomness comes from their own seeded RNG,
// so same seed + same views = same commands. Their seed is their own, not the
// game's (which is secret).
import type { PlayerCommand, PlayerId, PlayerView } from "@skimjob/engine";
import { chooseAlibi, chooseMove } from "./move";
import type { Personality } from "./personalities";
import { botRandom, type Random } from "./random";
import { jobOf } from "./read";
import { suspicion, topSuspects } from "./suspicion";

/**
 * Anything that plays a seat. It sees only its own view and answers with the
 * commands it wants to send now; it is asked again whenever the view may have
 * changed, and returns [] when it has nothing to do.
 */
export interface Agent {
  readonly player: PlayerId;
  act(view: PlayerView): PlayerCommand[];
}

export interface BotOptions {
  readonly player: PlayerId;
  readonly personality: Personality;
  /** The bot's own seed. Never the game's seed: that is hidden from every player. */
  readonly seed: string;
}

export function createBot({ player, personality, seed }: BotOptions): Agent {
  const random = botRandom(seed);
  return {
    player,
    act: (view) => {
      if (view.me.id !== player) throw new Error(`bot ${player} was given ${view.me.id}'s view`);
      return decide(view, personality, random);
    },
  };
}

/** What the bot does in the open step, if it has not acted in it yet. core §3 */
function decide(view: PlayerView, p: Personality, random: Random): PlayerCommand[] {
  const { me, phase } = view;
  const player = me.id;
  if (phase.kind === "move" && me.move === null) return [{ type: "submitMove", player, move: chooseMove(view, p, random) }];
  if (phase.kind === "alibi" && me.alibi === null && me.move !== null) return [{ type: "postAlibi", player, round: phase.round, room: chooseAlibi(view, me.move, random) }];
  if (phase.kind === "vote" && me.vote === null && !view.raided.includes(player)) return [{ type: "castVote", player, round: phase.round, target: chooseVote(view, random) }];
  return [];
}

/** The coins a bot counts on from a right vote, shared as they are with the other right voters (bot setting). core §3.4 */
const VOTE_GAIN = 1;

/**
 * Its top suspect when it is certain, or when the chance is good enough that a
 * right vote's gain covers what a wrong one would cost it now; else a skip. core §3.4
 */
export function chooseVote(view: PlayerView, random: Random): PlayerId | null {
  const { players, score } = topSuspects(suspicion(view));
  const costs = jobOf(view).wrongVoteCosts;
  const cost = costs[Math.min(view.me.missStreak, costs.length - 1)] as number;
  if (score < cost / (cost + VOTE_GAIN)) return null;
  return players[Math.floor(random() * players.length)] ?? null;
}
