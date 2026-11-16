// The countdown bar: a hatched bar draining as a window runs out, a label and the
// time left. The alibi pop-up's clock, and the action button's stand-in once you've
// acted (design §10, §15.6).
import type { CSSProperties, ReactNode } from "react";

export interface CountdownLeft {
  /** Time left, "2:14". */
  readonly text: string;
  /** Its share of the window, 0–1. */
  readonly share: number;
}

export function CountdownBar({ left, label, className }: { left: CountdownLeft; label: ReactNode; className?: string }) {
  return (
    <p className={["countdown meta", className].filter(Boolean).join(" ")}>
      <span className="countdown__bar" aria-hidden="true">
        <i style={{ "--left": `${Math.round(Math.min(1, Math.max(0, left.share)) * 100)}%` } as CSSProperties} />
      </span>
      <span className="countdown__text">
        {label} <b className="num">{left.text}</b>
      </span>
    </p>
  );
}
