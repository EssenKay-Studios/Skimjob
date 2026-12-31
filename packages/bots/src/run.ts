// Plays one all-bot game to the end: the engine plus agents, with a minimal
// stand-in for the server's scheduler (a step's timer runs out as soon as each
// agent has had its say). For bot tests and the simulator.
//
// Only the scheduler here reads the full game state, as the real server does;
// agents only ever get viewFor() output. core §3, §4
import {
  createGame,
  handleCommand,
  viewFor,
  type GameConfig,
  type GameState,
  type PlayerCommand,
  type PlayerId,
  type PlayerSeat,
} from "@skimjob/engine";
import { createBot, type Agent } from "./bot";
import type { Personality } from "./personalities";

export interface Rejection {
  readonly player: PlayerId;
  readonly command: PlayerCommand;
  readonly reason: string;
}

export interface BotGameResult {
  /** The finished game. Its log is the full record (and the reveal). */
  readonly state: GameState;
  /** Agent commands the engine refused. A correct bot makes none. */
  readonly rejections: readonly Rejection[];
}

/** Give up after this many steps (three a round); a game takes about 25. There is no round cap (core §6.1). */
const MAX_STEPS = 600;

/** One bot per seat, each with its own seed derived from `seed` and its seat id. */
export function createBots(seats: readonly PlayerSeat[], personalityFor: (seat: PlayerSeat, index: number) => Personality, seed: string): Agent[] {
  return seats.map((seat, i) => createBot({ player: seat.id, personality: personalityFor(seat, i), seed: `${seed}/${seat.id}` }));
}

/**
 * Run a game to the end. In each step every agent, in seat order, sees its view
 * and sends its commands. The engine ends the step once everyone has acted; if
 * someone has not (a seat with no agent), its timer runs out, as for an absent player.
 */
export function runBotGame(config: GameConfig, agents: readonly Agent[]): BotGameResult {
  let state = createGame(config);
  for (const agent of agents) {
    if (!state.playerOrder.includes(agent.player)) throw new Error(`agent for unknown seat ${agent.player}`);
  }
  const rejections: Rejection[] = [];
  for (let steps = 0; steps < MAX_STEPS; steps++) {
    const step = state.phase;
    if (step.kind !== "move" && step.kind !== "alibi" && step.kind !== "vote") return { state, rejections };
    const open = () => state.phase.kind === step.kind && state.round === step.round;
    for (const agent of agents) {
      if (!open()) break;
      for (const command of agent.act(viewFor(state, agent.player))) {
        const r = handleCommand(state, command);
        if (r.ok) state = r.state;
        else rejections.push({ player: agent.player, command, reason: r.reason });
      }
    }
    if (!open()) continue;
    const r = handleCommand(state, { type: "advance", deadline: { kind: step.kind, round: step.round } });
    if (!r.ok) throw new Error(`the ${step.kind} step of round ${step.round} did not end: ${r.reason}`);
    state = r.state;
  }
  throw new Error(`game not over after ${MAX_STEPS} steps`);
}
