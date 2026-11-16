// Plays one all-bot game to the end: the engine plus agents, with a minimal
// stand-in for the server's scheduler (every deadline passes as soon as each
// agent has had its say). For bot tests and the simulator (task 10).
//
// Only the scheduler here reads the full game state, as the real server does;
// agents only ever get viewFor() output. design §17.3, §17.4
import {
  isOver,
  createGame,
  handleCommand,
  viewFor,
  type Command,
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
  /** Scheduler steps taken. */
  readonly steps: number;
}

export interface BotGameOptions {
  /** Give up (throw) after this many steps; a game takes about 30. */
  readonly maxSteps?: number;
}

/**
 * One bot per seat, each with its own seed derived from `seed` and its seat id,
 * and one shared `crewSeed` for the crew's hunch (from `seed`, which the
 * players never see: the sim and tests pass the game's seed).
 */
export function createBots(
  seats: readonly PlayerSeat[],
  personalityFor: (seat: PlayerSeat, index: number) => Personality,
  seed: string,
): Agent[] {
  return seats.map((seat, i) => createBot({ player: seat.id, personality: personalityFor(seat, i), seed: `${seed}/${seat.id}`, crewSeed: `${seed}/crew` }));
}

/**
 * Run a game to the end. Each step, every agent (in seat order) sees its view
 * and sends its commands; then one deadline passes: an open meeting closes, a
 * pending shakedown's window ends, a called emergency opens, the round resolves,
 * the meeting it called opens (the server picks a slot if
 * nobody locked one in), or its result window closes. Seats without an agent just
 * get default moves, like an absent player.
 */
export function runBotGame(config: GameConfig, agents: readonly Agent[], options: BotGameOptions = {}): BotGameResult {
  const maxSteps = options.maxSteps ?? 200;
  let state = createGame(config);
  for (const agent of agents) {
    if (!state.playerOrder.includes(agent.player)) throw new Error(`agent for unknown seat ${agent.player}`);
  }
  const rejections: Rejection[] = [];
  const system = (command: Command): void => {
    const r = handleCommand(state, command);
    if (!r.ok) throw new Error(`scheduler command refused: ${JSON.stringify(command)}: ${r.reason}`);
    state = r.state;
  };

  for (let steps = 0; ; steps++) {
    if (isOver(state.phase)) return { state, rejections, steps };
    if (steps >= maxSteps) throw new Error(`game not over after ${maxSteps} steps`);
    for (const agent of agents) {
      for (const command of agent.act(viewFor(state, agent.player))) {
        if (isOver(state.phase)) break;
        const r = handleCommand(state, command);
        if (r.ok) state = r.state;
        else rejections.push({ player: agent.player, command, reason: r.reason });
      }
    }
    for (const command of deadlinesDue(state)) system(command);
  }
}

/**
 * The scheduler's next step: an open meeting closes, a pending shakedown's
 * window ends, a called emergency opens, the round resolves, its alibi window
 * closes, the meeting it called opens (the server picks a slot if nobody
 * locked one in), or its result window closes.
 */
export function deadlinesDue(state: GameState): Command[] {
  const phase = state.phase;
  if (phase.kind === "meeting") return [{ type: "advance", deadline: { kind: "closeMeeting", meetingId: phase.meetingId } }];
  if (phase.kind === "shakedownPending") return [{ type: "advance", deadline: { kind: "resolveShakedown", meetingId: phase.meetingId } }];
  if (state.pendingEmergency) return [{ type: "advance", deadline: { kind: "openMeeting", meetingId: state.pendingEmergency.meetingId } }];
  if (phase.kind === "planning") return [{ type: "advance", deadline: { kind: "round", round: phase.round } }];
  // design §10: the bots posted theirs; the alibi window closes.
  if (phase.kind === "alibi") return [{ type: "advance", deadline: { kind: "alibi", round: phase.round } }];
  // design §9.3: the bots had their say; nobody called an emergency, so the window closes.
  if (phase.kind === "result") return [{ type: "advance", deadline: { kind: "result", round: phase.round } }];
  if (phase.kind !== "awaitingMeeting") return [];
  const open: Command = { type: "advance", deadline: { kind: "openMeeting", meetingId: phase.meetingId } };
  return state.scheduledMeeting ? [open] : [{ type: "scheduleMeeting", meetingId: phase.meetingId, slot: `server-${phase.meetingId}` }, open];
}
