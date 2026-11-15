// Which teaching pop-up is due (design §15.6, §20.6): the first lesson, in
// priority order, that happened in about the last two rounds (or, for the Wanted
// warning, holds now) and that this player has not seen. Pure over the
// player's own view; the seen set lives on the account (a guest's in localStorage).
import { LESSONS, type LessonId } from "@skimjob/content";
import type { PlayerView } from "@skimjob/engine";
import { jobOf } from "./hud";

/** Priority order: the most serious first, so a queue never opens with the bell. */
const ORDER: readonly LessonId[] = ["raid", "oneStar", "shakedown", "powerCut", "missing", "bell"];

/** The lessons whose trigger is on in this view. */
export function happened(view: PlayerView): ReadonlySet<LessonId> {
  const resolved = view.ledger.find((x) => x.event.type === "roundResolved" && x.event.round === view.round - 3);
  const recent = view.ledger.filter((x) => x.seq > (resolved?.seq ?? -1)).map((x) => x.event);
  const out = new Set<LessonId>();
  for (const e of recent) {
    if (e.type === "roomRaided") out.add("raid");
    else if (e.type === "shakedownResolved") out.add("shakedown");
    else if (e.type === "powerCut") out.add("powerCut");
    else if (e.type === "roundResolved" && e.missing > 0) out.add("missing");
    else if (e.type === "bellsRung" && Object.values(e.bells).some((n) => n > 0)) out.add("bell");
  }
  if (view.wanted === jobOf(view).alarm.bustStars - 1 && view.wanted > 0) out.add("oneStar");
  return out;
}

/** The vote window owns the screen while a meeting runs: one sheet at a time (§20.6). */
export const heldByMeeting = (view: PlayerView): boolean => view.phase.kind === "meeting" || view.phase.kind === "shakedownPending";

/** The lesson to show now, or null: Tips off, the game over (the reveal has the floor), a meeting open, nothing new, or everything already seen. */
export function dueLesson(view: PlayerView, seen: ReadonlySet<string>, tips: boolean): LessonId | null {
  if (!tips || view.phase.kind === "ended" || heldByMeeting(view)) return null;
  const now = happened(view);
  return ORDER.find((id) => now.has(id) && !seen.has(id)) ?? null;
}

/** The lesson on screen: the one already open stays until dismissed, a newer one queues behind it (§20.6); Tips off closes it. */
export const latch = (current: LessonId | null, due: LessonId | null, tips: boolean): LessonId | null => (tips ? (current ?? due) : null);

/** Where a guest's seen lessons are kept on this device. */
export const lessonsKey = (player: string) => `skimjob.lessons.${player}`;

/** The pop-ups already shown, stored under `key`; junk and ids not in `known` are dropped. */
export function loadSeen(key: string, known: readonly string[]): Set<string> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string" && known.includes(x)) : []);
  } catch {
    return new Set();
  }
}

export function saveSeen(key: string, seen: ReadonlySet<string>): void {
  try {
    localStorage.setItem(key, JSON.stringify([...seen]));
  } catch {
    // Storage blocked: the pop-up may show again next visit, which is harmless.
  }
}
