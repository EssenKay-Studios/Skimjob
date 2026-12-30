// Test helpers: scripted engine games for the bot tests. Not exported from the package.
import { createGame, handleCommand, jobFor, type ContentOverrides, type GameConfig, type GameState, type PlayerId } from "@skimjob/engine";

const IDS = ["ana", "ben", "carl", "dee", "eve"];

export function seats(n: number): GameConfig["players"] {
  return Array.from({ length: n }, (_, i) => ({ id: IDS[i] ?? `p${i}`, name: IDS[i] ?? `P${i}`, isBot: true }));
}

/**
 * R6's room yields as coin limits,
 * a bank too big to run short (design §3.2) and bells too big to raid (§5.3), so the bot heuristics (alibis, suspicion)
 * keep their numbers.
 */
const R6_COINS: ContentOverrides = {
  rooms: { vault: { coins: 6 }, office: { coins: 4 }, lobby: { coins: 2 }, depositBoxes: { coins: 5 } },
  bank: { coinsPerPlayer: 100 },
  alarm: { bulbs: 1000 },
};

export function config(n: number, seed: string): GameConfig {
  return { seed, players: seats(n), job: "bank", eventsEnabled: false, contentOverrides: R6_COINS };
}

export function game(n: number, seed = "script-0"): GameState {
  return createGame(config(n, seed));
}

export function run(state: GameState, ...commands: unknown[]): GameState {
  return commands.reduce<GameState>((s, c) => {
    const r = handleCommand(s, c);
    if (!r.ok) throw new Error(`rejected ${JSON.stringify(c)}: ${r.reason}`);
    return r.state;
  }, state);
}

export type Plan = Record<PlayerId, { room: string; pocket?: number; watch?: string; alibi?: string | null }>;

export function round(state: GameState, plan: Plan): GameState {
  return closeAlibi(alibiWindow(state, plan));
}

/** `round`, but the alibi window is left open after the scripted alibis (design §10). */
export function alibiWindow(state: GameState, plan: Plan): GameState {
  const r = state.phase.kind === "planning" ? state.phase.round : 0;
  let s = run(
    state,
    ...Object.entries(plan).map(([player, m]) => ({
      type: "submitMove",
      player,
      // A full grab of the room's coins (design §3.2), `pocket` of them pocketed.
      move: { room: m.room, duffel: (jobFor(state.config).rooms[m.room]?.coins ?? 0) - (m.pocket ?? 0), pocket: m.pocket ?? 0, ...(m.watch ? { watch: m.watch } : {}) },
    })),
    { type: "advance", deadline: { kind: "round", round: r } },
  );
  for (const [player, m] of Object.entries(plan)) {
    const alibi = m.alibi === undefined ? m.room : m.alibi;
    if (alibi !== null && s.phase.kind === "alibi") s = run(s, { type: "postAlibi", player, round: r, room: alibi });
  }
  return s;
}

/** Close the alibi window, if it is open (design §10). */
export function closeAlibi(state: GameState): GameState {
  return state.phase.kind === "alibi" ? run(state, { type: "advance", deadline: { kind: "alibi", round: state.phase.round } }) : state;
}
