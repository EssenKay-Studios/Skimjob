// The countdown bar: a hatched bar draining as a window runs out, a label and the
// time left. The hatch marches while the clock runs, so a long window (a 5-minute
// round drains about a pixel every two seconds) still reads as running. The alibi pop-up's clock, and the action button's stand-in once you've
// acted (design §10, §15.6).
import type { CSSProperties, ReactNode } from "react";

export interface CountdownLeft {
  /** Time left, "2:14". */
  readonly text: string;
  /** Its share of the window, 0–1. */
  readonly share: number;
  /** The window is on hold (the host paused the game): the hatch stops marching. */
  readonly paused?: boolean;
}

export function CountdownBar({ left, label, className }: { left: CountdownLeft; label: ReactNode; className?: string }) {
  return (
    <p className={["countdown meta", className].filter(Boolean).join(" ")}>
      <span className={left.paused ? "countdown__bar is-paused" : "countdown__bar"} aria-hidden="true">
        <i style={{ "--left": `${+(Math.min(1, Math.max(0, left.share)) * 100).toFixed(2)}%` } as CSSProperties} />
      </span>
      <span className="countdown__text">
        {label} <b className="num">{left.text}</b>
      </span>
    </p>
  );
}
