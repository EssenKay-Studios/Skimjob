// Test helpers: a new engine game with chosen roles (the engine's own testkit), and closing an alibi window.
import { handleCommand, type GameState } from "@skimjob/engine";

export { createGame } from "../../../../packages/engine/src/deal.testkit";

/** design §10: closes the alibi window the game is in, if any (nobody posts), for tests about what follows it. */
export function pastAlibi(state: GameState): GameState {
  if (state.phase.kind !== "alibi") return state;
  const r = handleCommand(state, { type: "advance", deadline: { kind: "alibi", round: state.phase.round } });
  if (!r.ok) throw new Error(`alibi deadline refused: ${r.reason}`);
  return r.state;
}
