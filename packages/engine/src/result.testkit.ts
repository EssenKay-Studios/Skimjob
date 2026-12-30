// Test helper (not exported from the package): for scripted tests that aren't
// about alibis. A round deadline is followed at once by its alibi window's close
// (design §10, nobody posts) and so the next round's start.
import type { GameEvent, GameState } from "./types";
import { handleCommand, type CommandResult } from "./handle";

const isRoundDeadline = (command: unknown): boolean => {
  const c = command as { type?: unknown; deadline?: { kind?: unknown } } | null;
  return c?.type === "advance" && c.deadline?.kind === "round";
};

/** Closes the alibi window the game is in, if any (nobody posted). design §10 */
export function closeAlibiWindow(state: GameState): CommandResult {
  if (state.phase.kind !== "alibi") return { ok: true, state, events: [] };
  const closed = handleCommand(state, { type: "advance", deadline: { kind: "alibi", round: state.phase.round } });
  if (!closed.ok) throw new Error(`alibi deadline refused: ${closed.reason}`);
  return closed;
}

/** The command, then (after a round deadline) its alibi window closed with nobody posting. */
export function handleThroughResult(state: GameState, command: unknown): CommandResult {
  const r = handleCommand(state, command);
  if (!r.ok || !isRoundDeadline(command)) return r;
  const closed = closeAlibiWindow(r.state);
  if (!closed.ok) return closed;
  const events: GameEvent[] = [...r.events, ...closed.events];
  return { ok: true, state: closed.state, events };
}
