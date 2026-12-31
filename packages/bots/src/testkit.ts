// Test helpers: scripted engine games for the bot tests. Not exported from the package.
import { createGame, handleCommand, type ContentOverrides, type GameConfig, type GameState, type PlayerId } from "@skimjob/engine";

const IDS = ["ana", "ben", "carl", "dee", "eve", "fay", "gus"];

export function config(n: number, seed = "script", contentOverrides: ContentOverrides | null = null): GameConfig {
  const players = Array.from({ length: n }, (_, i) => ({ id: IDS[i] ?? `p${i}`, name: IDS[i] ?? `P${i}`, isBot: true }));
  return { seed, players, job: "bank", contentOverrides };
}

export function run(state: GameState, ...commands: unknown[]): GameState {
  return commands.reduce<GameState>((s, c) => {
    const r = handleCommand(s, c);
    if (!r.ok) throw new Error(`rejected ${JSON.stringify(c)}: ${r.reason}`);
    return r.state;
  }, state);
}

/** One player's scripted round. `alibi`: the real room if left out; `hands`: the Rooftop; `vote`: a skip. */
export interface Turn {
  readonly room: string;
  readonly pocket?: number;
  readonly watch?: string;
  readonly hands?: readonly string[];
  readonly alibi?: string;
  readonly vote?: PlayerId;
}
export type Turns = Readonly<Record<PlayerId, Turn>>;

/** Everyone's moves and alibis: the round is revealed, and its vote open unless too few can vote. */
export function reveal(state: GameState, turns: Turns): GameState {
  const { round } = state;
  const ids = Object.keys(turns);
  const moves = ids.map((player) => {
    const { room, pocket = 0, watch, hands } = turns[player] as Turn;
    const placed = hands ?? Array.from({ length: state.players[player]!.hands }, () => "rooftop");
    return { type: "submitMove", player, move: { room, pocket, hands: placed, ...(watch ? { watch } : {}) } };
  });
  const alibis = ids.map((player) => ({ type: "postAlibi", player, round, room: turns[player]!.alibi ?? turns[player]!.room }));
  return run(state, ...moves, ...alibis);
}

/** A whole round, votes included. */
export function round(state: GameState, turns: Turns): GameState {
  const open = reveal(state, turns);
  const voters = Object.keys(turns).filter((id) => !open.raided.includes(id));
  return run(open, ...voters.map((player) => ({ type: "castVote", player, round: state.round, target: turns[player]!.vote ?? null })));
}

export const game = (n: number, seed?: string, overrides?: ContentOverrides): GameState => createGame(config(n, seed, overrides));
