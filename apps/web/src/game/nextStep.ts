// The action button's moment (design §15.6, owner 16 Nov): what it says, what it
// opens, and once you've acted (or with nothing to do) the countdown in its place.
// Every lock-in is final (design §3.2), so a done step has no button.
import type { PlayerView, RoomId } from "@skimjob/engine";
import { roomName } from "@skimjob/engine";
import { phaseInfo } from "./hud";

export interface NextStep {
  /** The text to the button's left (the bottom bar's label). */
  readonly label: string;
  /** The button: it opens "This round". Null once you've acted, or with nothing to do. */
  readonly action: { readonly text: string } | null;
  /** The countdown in the button's place: its timer key and label. */
  readonly timer: { readonly key: string; readonly label: string } | null;
}

/** Your alibi room for `round`, once posted. design §10 */
function alibiRoom(view: PlayerView, round: number): RoomId | null {
  for (const { event: e } of view.ledger) if (e.type === "said" && e.statement.kind === "alibi" && e.statement.player === view.me.id && e.statement.round === round) return e.statement.room;
  return null;
}

/** The step now, with `picked` the room tapped on the bank this round (not yet locked in). */
export function nextStep(view: PlayerView, picked: RoomId | null): NextStep {
  const p = view.phase;
  const info = phaseInfo(view);
  const phaseTimer = info.timerKey ? { key: info.timerKey, label: info.timerLabel } : null;
  switch (p.kind) {
    case "planning": {
      const move = view.me.move;
      if (move) return { label: `Grabbed from ${roomName(move.room)}`, action: null, timer: { key: `round:${p.round}`, label: "round ends in" } };
      if (picked) return { label: roomName(picked), action: { text: `Grab from ${roomName(picked)}` }, timer: null };
      return { label: "No room picked", action: { text: "Pick a room" }, timer: null };
    }
    case "alibi": {
      const room = alibiRoom(view, p.round);
      return { label: room ? `You said: ${roomName(room)}` : info.title, action: null, timer: phaseTimer };
    }
    default:
      return { label: info.title, action: null, timer: phaseTimer };
  }
}
