// Commands in, events out. design §17.2
//
// `handleCommand` checks a command against the state, works out its events,
// folds them, and returns the new state — or a rejection that leaves the state
// untouched. Commands may come from untrusted clients, so bad input is always
// a rejection, never a throw.
//
// Randomness: handlers only draw through the `Draw` they are given. If they
// draw anything, `withRng` appends the reveal-only `rngAdvanced` after their
// events automatically, so replay restores the RNG (docs/decisions.md).
import type { GameEvent, GameState, PlayerId, RngState, Step } from "./types";
import { PUBLIC, REVEAL } from "./types";
import { pick, randomInt, shuffle } from "./rng";
import { applyEvent } from "./reduce";
import { isOver } from "./end";
import { closeAlibis, closeMoves, closeVote, postAlibi, submitMove } from "./round";
import { castVote, votersOf } from "./vote";
import { isObject, show } from "./check";

export type CommandResult =
  | { readonly ok: true; readonly state: GameState; readonly events: readonly GameEvent[] }
  | { readonly ok: false; readonly reason: string };

/** Seeded draws for one command. All engine randomness goes through here. */
export interface Draw {
  int(n: number): number;
  pick<T>(items: readonly T[]): T;
  shuffle<T>(items: readonly T[]): T[];
}

/** A handler's events, or the reason the command is refused. */
type HandlerResult = GameEvent[] | string;

/**
 * Run `fn` with a `Draw` over `rng`. If it drew anything and produced events,
 * `rngAdvanced` with the post-draw state is appended after them. A rejection
 * discards the draws.
 */
function withRng(rng: RngState, fn: (draw: Draw) => HandlerResult): HandlerResult {
  let state = rng;
  let drew = false;
  const step = <T>(r: { readonly value: T; readonly rng: RngState }): T => {
    state = r.rng;
    drew = true;
    return r.value;
  };
  const draw: Draw = {
    int: (n) => step(randomInt(state, n)),
    pick: (items) => step(pick(state, items)),
    shuffle: (items) => step(shuffle(state, items)),
  };
  const out = fn(draw);
  if (typeof out === "string" || !drew) return out;
  return [...out, { type: "rngAdvanced", visibility: REVEAL, words: state.words }];
}

type Handler = (state: GameState, command: Record<string, unknown>, draw: Draw) => HandlerResult;

/** What happens as each step ends. core §3 */
const CLOSE: Readonly<Record<Step, (state: GameState, round: number) => GameEvent[]>> = { move: closeMoves, alibi: closeAlibis, vote: closeVote };

/** The players who have acted in the open step, in seat order. core §3 */
export function lockedIn(state: GameState): PlayerId[] {
  const { kind } = state.phase;
  const acted = kind === "move" ? state.moves : kind === "alibi" ? state.alibis : kind === "vote" ? state.votes : {};
  return state.playerOrder.filter((id) => Object.hasOwn(acted, id));
}

/** A player's part of a step: it ends the step if it was the last one missing. core §3 */
const act =
  (handler: (state: GameState, command: Record<string, unknown>) => HandlerResult): Handler =>
  (state, command) => {
    const events = handler(state, command);
    if (typeof events === "string") return events;
    const after = events.reduce(applyEvent, state);
    const { kind, round } = after.phase as { kind: Step; round: number };
    const waiting = kind === "vote" ? votersOf(after) : after.playerOrder;
    return lockedIn(after).length < waiting.length ? events : [...events, ...CLOSE[kind](after, round)];
  };

/**
 * The scheduler says a step's timer has run out. It names the step and round,
 * so a retried or late one is refused instead of ending a later step. core §3
 */
const advance: Handler = (state, command) => {
  const { deadline } = command;
  if (!isObject(deadline)) return "advance needs a deadline";
  const { phase } = state;
  if (phase.kind !== "move" && phase.kind !== "alibi" && phase.kind !== "vote") return "no deadline is pending";
  if (deadline.kind !== phase.kind || deadline.round !== phase.round) {
    return `the ${show(deadline.kind)} deadline of round ${show(deadline.round)} is not pending (${phase.kind} of round ${phase.round} is)`;
  }
  return CLOSE[phase.kind](state, phase.round);
};

const HANDLERS: Readonly<Record<string, Handler>> = {
  abortGame: () => [{ type: "gameAborted", visibility: PUBLIC }],
  submitMove: act(submitMove),
  postAlibi: act(postAlibi),
  castVote: act(castVote),
  advance,
};

/** Every command type the engine handles. */
export const COMMAND_TYPES: readonly string[] = Object.keys(HANDLERS);

/** Apply one command. Never throws for bad input; a rejection leaves state as it was. */
export function handleCommand(state: GameState, command: unknown): CommandResult {
  const out = run(state, command);
  if (typeof out === "string") return { ok: false, reason: out };
  return { ok: true, state: out.reduce(applyEvent, state), events: out };
}

/** A command's events, or why it is refused. */
function run(state: GameState, command: unknown): HandlerResult {
  if (!isObject(command) || typeof command.type !== "string") return "command must be an object with a type";
  if (isOver(state.phase)) return "the game is over";
  if (state.phase.kind === "setup") return "the game has not started";
  const handler = Object.hasOwn(HANDLERS, command.type) ? HANDLERS[command.type] : undefined;
  if (!handler) return `command ${command.type} is not supported`;
  return withRng(state.rng, (draw) => handler(state, command, draw));
}
