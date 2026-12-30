// What players say: one public "said" event for every statement (design §19.2
// seam 5): alibis (§10). Talk changes no rule; it is put on the ledger so it is
// structured and lasting (the snapshot card, the reveal, and bots, which don't
// read chat).
import type { GameEvent, GameState, Statement } from "./types";
import { PUBLIC } from "./types";
import { playerFor, show } from "./check";

const said = (statement: Statement): GameEvent => ({ type: "said", visibility: PUBLIC, statement });

const statements = (state: GameState): Statement[] => state.log.flatMap((e) => (e.type === "said" ? [e.statement] : []));

/** design §10: one alibi per player per round, only in that round's alibi window, any room in play. */
export function postAlibi(state: GameState, command: Record<string, unknown>): GameEvent[] | string {
  const player = playerFor(state, command);
  if (typeof player === "string") return player;
  const { round, room } = command;
  if (state.phase.kind !== "alibi" || round !== state.phase.round) return `the alibi window for round ${show(round)} is not open`;
  if (typeof room !== "string" || !state.rooms.includes(room)) return `room ${show(room)} is not open in this game`;
  if (statements(state).some((s) => s.player === player.id && s.round === round)) return `you already posted an alibi for round ${round}`;
  return [said({ kind: "alibi", player: player.id, round, room })];
}
