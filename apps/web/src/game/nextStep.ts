// The action button's moment (design §15.6, owner 16 Nov): what it says, what it
// opens, and once you've acted (or with nothing to do) the countdown in its place.
// Every lock-in is final (design §3.2, §9.5, §9.6), so a done step has no button.
import { MEETING_TITLE } from "@skimjob/engine";
import type { PlayerView, RoomId } from "@skimjob/engine";
import { roomName } from "@skimjob/engine";
import { namesOf, phaseInfo } from "./hud";
import { bailPromptOf, openMeetingOf } from "./meeting";

export interface NextStep {
  /** The text to the button's left (the bottom bar's label). */
  readonly label: string;
  /** The button, and what it opens: "This round", or the vote dialog. Null once you've acted, or with nothing to do. */
  readonly action: { readonly text: string; readonly opens: "round" | "vote" } | null;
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
      if (picked) return { label: roomName(picked), action: { text: `Grab from ${roomName(picked)}`, opens: "round" }, timer: null };
      return { label: "No room picked", action: { text: "Pick a room", opens: "round" }, timer: null };
    }
    case "alibi": {
      const room = alibiRoom(view, p.round);
      return { label: room ? `You said: ${roomName(room)}` : info.title, action: null, timer: phaseTimer };
    }
    case "meeting": {
      const m = openMeetingOf(view)!;
      if (!m.mine) return { label: MEETING_TITLE[m.kind], action: { text: "Vote now", opens: "vote" }, timer: null };
      return { label: `Voted: ${m.mine.kind === "skip" ? "skip" : namesOf(view)(m.mine.target)}`, action: null, timer: phaseTimer };
    }
    case "shakedownPending": {
      const bail = bailPromptOf(view);
      if (bail && !bail.answered) return { label: "Shakedown on you", action: { text: "Use your Bail?", opens: "round" }, timer: null };
      if (bail) return { label: `Bail: ${bail.use ? "used" : "kept"}`, action: null, timer: phaseTimer };
      return { label: `Shakedown on ${p.target === view.me.id ? "you" : namesOf(view)(p.target)}`, action: null, timer: phaseTimer };
    }
    case "result": {
      // design §9.3: once an emergency is called, its notice runs instead of the window.
      const e = view.pendingEmergency;
      if (e) return { label: MEETING_TITLE.emergency, action: null, timer: { key: `openMeeting:${e.meetingId}`, label: "opens in" } };
      return { label: info.title, action: null, timer: phaseTimer };
    }
    case "awaitingMeeting":
      return { label: MEETING_TITLE[p.meeting], action: null, timer: phaseTimer };
    default:
      return { label: info.title, action: null, timer: phaseTimer };
  }
}
