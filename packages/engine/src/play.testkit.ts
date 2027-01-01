// Test helpers (not exported from the package): a game of n seats (p0, p1, …)
// and whole rounds played through its commands. core §3
import type { ContentOverrides, GameConfig, GameEvent, GameState, PlayerId } from "./types";
import { createGame } from "./setup";
import { handleCommand } from "./handle";

export function config(players: number, contentOverrides?: ContentOverrides, extra: Partial<GameConfig> = {}): GameConfig {
  return {
    seed: "test-seed",
    players: Array.from({ length: players }, (_, i) => ({ id: `p${i}`, name: `P${i}`, isBot: i % 2 === 1 })),
    job: "bank",
    ...(contentOverrides && { contentOverrides }),
    ...extra,
  };
}

/** A new game; hired hands are off unless asked for, so 3 seats make 3 bodies. */
export const game = (players: number, contentOverrides?: ContentOverrides): GameState => createGame(config(players, { handsPerPlayer: 0, ...contentOverrides }));

/** Bells too big to raid, for tests of other rules. */
export const NO_RAIDS: ContentOverrides = { alarm: { bulbs: 1000 } };

export function run(state: GameState, ...commands: unknown[]): GameState {
  return commands.reduce<GameState>((s, c) => {
    const r = handleCommand(s, c);
    if (!r.ok) throw new Error(`refused ${JSON.stringify(c)}: ${r.reason}`);
    return r.state;
  }, state);
}

/** Why `command` is refused. */
export function refusal(state: GameState, command: unknown): string {
  const r = handleCommand(state, command);
  if (r.ok) throw new Error(`accepted ${JSON.stringify(command)}`);
  return r.reason;
}

/** The timer of the open step runs out. */
export const timeout = (state: GameState): GameState => run(state, { type: "advance", deadline: { kind: state.phase.kind, round: state.round } });

/** One seat's round: `[room, pocket, hired-hand rooms]`; Security watches the Vault unless `watch` names another room. */
export type Play = string | readonly [room: string, pocket?: number, hands?: readonly string[], watch?: string];

export function move(player: PlayerId, play: Play): unknown {
  const [room, pocket = 0, hands = [], watch = "vault"] = typeof play === "string" ? [play] : play;
  return { type: "submitMove", player, move: { room, pocket, hands, ...(room === "security" && { watch }) } };
}

/** Every seat's move (seat order), then everyone's alibi (true unless `alibis` says otherwise): the round is revealed. */
export function reveal(state: GameState, plays: readonly Play[], alibis: Readonly<Record<PlayerId, string>> = {}): GameState {
  const { round } = state;
  const moved = run(state, ...plays.map((play, i) => move(`p${i}`, play)));
  return run(moved, ...moved.playerOrder.map((id) => ({ type: "postAlibi", player: id, round, room: alibis[id] ?? moved.moves[id]?.room })));
}

/** `votes` cast, then everyone else skips. */
export function vote(state: GameState, votes: Readonly<Record<PlayerId, PlayerId>> = {}): GameState {
  const { round } = state;
  const cast = run(state, ...Object.entries(votes).map(([player, target]) => ({ type: "castVote", player, round, target })));
  return cast.phase.kind === "vote" && cast.round === round ? timeout(cast) : cast;
}

/** A whole round. */
export function play(state: GameState, plays: readonly Play[], votes: Readonly<Record<PlayerId, PlayerId>> = {}): GameState {
  const revealed = reveal(state, plays);
  return revealed.phase.kind === "vote" && revealed.round === state.round ? vote(revealed, votes) : revealed;
}

/** The latest event of a type. */
export function last<T extends GameEvent["type"]>(state: GameState, type: T): Extract<GameEvent, { type: T }> {
  const found = state.log.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type).at(-1);
  if (!found) throw new Error(`no ${type} in the log`);
  return found;
}

export const all = <T extends GameEvent["type"]>(state: GameState, type: T) => state.log.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

/** Each seat's public total, in seat order. */
export const totals = (state: GameState): number[] => state.playerOrder.map((id) => state.players[id]?.total ?? NaN);
/** Each seat's kept coins, in seat order. */
export const kept = (state: GameState): number[] => state.playerOrder.map((id) => state.players[id]?.kept ?? NaN);

/** Every coin's place: this must always be the bank's starting pile. Until the vote step ends, the round's coins are still in the players' hands. core §7 */
export const coinsInGame = (state: GameState): number => {
  const inHand = state.phase.kind === "vote" ? all(state, "coinsTaken").filter((e) => e.round === state.round).map((e) => e.duffel + e.pocket) : [];
  return state.bank + state.kitty + state.lost + [...totals(state), ...kept(state), ...inHand].reduce((a, b) => a + b, 0);
};
