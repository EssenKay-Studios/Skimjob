// The teaching pop-up (design §15.6, §20.6): "What just happened / What it
// means / What you can do", one lesson at a time. A native modal dialog, so
// focus moves into it and goes back to where it was; the text is from content.
import { LESSONS, type GuideStep, type LessonId } from "@skimjob/content";
import type { PlayerView } from "@skimjob/engine";
import { useEffect, useState } from "react";
import { saveLesson, type Me } from "../api";
import { dueLesson, heldByMeeting, latch, lessonsKey, loadSeen, saveSeen } from "../game/teaching";
import { Button } from "./Button";
import { DialogSheet } from "./MeetingKit";
import "./teaching.css";

/** Stays mounted while closed, so the browser can hand focus back to where it was. */
export function TeachingPopup({ lesson, busy, onGotIt, onTipsOff }: { lesson: LessonId | null; busy: boolean; onGotIt: () => void; onTipsOff: () => void }) {
  return (
    <DialogSheet open={lesson !== null} onClose={onGotIt} seed="teaching" labelledBy="teaching-h">
      {lesson && (
        <div className="teaching">
          <p className="meta">Tip</p>
          <h2 id="teaching-h">{LESSONS[lesson].title}</h2>
          <dl className="teaching__rows">
            <dt>What just happened</dt>
            <dd>{LESSONS[lesson].happened}</dd>
            <dt>What it means</dt>
            <dd>{LESSONS[lesson].means}</dd>
            <dt>What you can do</dt>
            <dd>{LESSONS[lesson].canDo}</dd>
          </dl>
          <div className="teaching__foot">
            <Button variant="primary" seed="teaching-ok" onClick={onGotIt}>
              Got it
            </Button>
            {/* Busy, not disabled: one save at a time, and a disabled button drops keyboard focus. */}
            <Button variant="small" seed="teaching-off" aria-disabled={busy || undefined} onClick={() => !busy && onTipsOff()}>
              Turn tips off
            </Button>
          </div>
        </div>
      )}
    </DialogSheet>
  );
}

/** A scripted guide step (design §14): its place in the guide, its title and lines, and "Got it". Same sheet as a lesson. */
export function GuidePopup({ step, place, onGotIt }: { step: GuideStep | null; place: string; onGotIt: () => void }) {
  return (
    <DialogSheet open={step !== null} onClose={onGotIt} seed="guide" labelledBy="guide-h">
      {step && (
        <div className="teaching">
          <p className="meta">Guide · {place}</p>
          <h2 id="guide-h">{step.title}</h2>
          {step.lines.map((line) => (
            <p key={line} className="teaching__line">
              {line}
            </p>
          ))}
          <div className="teaching__foot">
            <Button variant="primary" seed="guide-ok" onClick={onGotIt}>
              Got it
            </Button>
          </div>
        </div>
      )}
    </DialogSheet>
  );
}

/**
 * Shows the due pop-up for this player, if any; "Got it" (or Esc) marks it seen for good:
 * on the account, so it follows them to every device, or on this device for a guest.
 * One at a time: the lesson on screen stays until dismissed and a newer one queues behind it,
 * and the sheet steps aside while a meeting's vote window or result card is open (§20.6).
 */
export function TeachingPopups({ view, me, saving, held, onTipsOff }: { view: PlayerView; me: Me; saving: boolean; held: boolean; onTipsOff: () => void }) {
  const tips = me.tips;
  const [seen, setSeen] = useState(() => (me.guest ? loadSeen(lessonsKey(me.id), Object.keys(LESSONS)) : new Set(me.lessons)));
  const [current, setCurrent] = useState<LessonId | null>(null);
  const due = dueLesson(view, seen, tips);
  const latched = latch(current, due, tips);
  useEffect(() => setCurrent(latched), [latched]);
  const lesson = tips && !held && !heldByMeeting(view) && view.phase.kind !== "ended" ? latched : null;
  const gotIt = () => {
    // The dialog's own close event lands here once more after it hides: nothing is showing then.
    if (!lesson) return;
    const next = new Set(seen).add(lesson);
    if (me.guest) saveSeen(lessonsKey(me.id), next);
    // A failed save shows the pop-up again on the next visit, which is harmless.
    else saveLesson(lesson).catch(() => {});
    setSeen(next);
    setCurrent(null);
  };
  return <TeachingPopup lesson={lesson} busy={saving} onGotIt={gotIt} onTipsOff={onTipsOff} />;
}
