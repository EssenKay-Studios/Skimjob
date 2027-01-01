// The top bar's money (#240, approved mockups on mockups/240): your stash in a coin
// pouch, the share in a duffel and the bank in a safe with a see-through door. Each
// is drawn semi-transparent with its number written inside and gold coins in it.
// design §6.1 (the bank), §7.3 (the share), §7 (the stash), §15.6
import { useId } from "react";
import { BAG_COINS_MAX, type InfoRef } from "@skimjob/content";
import { InfoTip } from "./InfoTip";
import "./money-bag.css";

export type MoneyKind = "pouch" | "duffel" | "safe";

type Slot = readonly [x: number, y: number];

/** Coin places from the bottom up, in drawing order. */
const rows = (...list: readonly (readonly [y: number, xs: readonly number[]])[]): readonly Slot[] => list.flatMap(([y, xs]) => xs.map((x): Slot => [x, y]));

interface Drawing {
  readonly width: number;
  /** The outline coins are clipped to. */
  readonly body: string;
  readonly slots: readonly Slot[];
  /** Where the number sits. */
  readonly text: Slot;
}

const DRAWINGS: Record<MoneyKind, Drawing> = {
  pouch: {
    width: 64,
    body: "M24 12 Q32 8 40 12 L37.5 18 Q55 24 55 40 Q55 55 32 55 Q9 55 9 40 Q9 24 26.5 18 Z",
    slots: rows(
      [50, [16, 24, 32, 40, 48]],
      [43.5, [14, 22, 30, 38, 46, 52]],
      [37, [16, 24, 32, 40, 48]],
      [30.5, [19, 27, 35, 43]],
    ),
    text: [32, 39],
  },
  duffel: {
    width: 72,
    body: "M12 22 Q12 18 18 18 L54 18 Q60 18 60 24 L60 46 Q60 52 52 52 L20 52 Q12 52 12 46 Z",
    slots: rows([47.5, [18, 26, 34, 42, 50, 56]], [41, [16, 24, 32, 40, 48, 56]], [34.5, [18, 26, 34, 42, 50, 56]], [28, [16, 24, 32, 40, 48, 56]]),
    text: [36, 39],
  },
  safe: {
    width: 64,
    // The see-through door: the coins show through it.
    body: "M15 13 L44 13 L44 48 L15 48 Z",
    slots: rows(...[44, 37.5, 31, 24.5, 18].map((y) => [y, [19, 25.5, 32, 38.5]] as const)),
    text: [29.5, 31],
  },
};

/** Coin places in each drawing (art, not a rule): the pouch and duffel hold the cap, the safe's 20 stand for the whole bank. */
export const bagSlots = (kind: MoneyKind) => DRAWINGS[kind].slots.length;

/** Stash and share: one coin per coin, up to the cap; past it the bag stays full. */
export const bagCoins = (coins: number) => Math.min(Math.max(coins, 0), BAG_COINS_MAX);

/** The bank: its coins as a share of the starting bank, so the safe starts full; never empty while a coin is left. design §6.1 */
export const safeCoins = (left: number, total: number) => (left <= 0 || total <= 0 ? 0 : Math.max(1, Math.round((bagSlots("safe") * Math.min(left, total)) / total)));

/** One small drawn coin, for inside an SVG. */
export function Coin({ x, y }: { x: number; y: number }) {
  return (
    <g className="money-bag__coin">
      <circle cx={x} cy={y} r="3.9" fill="var(--gold)" stroke="var(--art-gold-d)" strokeWidth="1" />
      <path d={`M${x - 1.6} ${y - 1.2} q1.6 -1.3 3.2 0`} fill="none" stroke="var(--paper-hi)" strokeWidth=".9" strokeLinecap="round" />
    </g>
  );
}

/** The outline, handle and trim drawn over the coins. */
function Trim({ kind }: { kind: MoneyKind }) {
  const ink = { fill: "none", stroke: "var(--ink)", strokeLinecap: "round", strokeLinejoin: "round" } as const;
  if (kind === "pouch")
    return (
      <>
        <path d={DRAWINGS.pouch.body} {...ink} strokeWidth="2" />
        <path d="M24.5 17.5 Q32 20.5 39.5 17.5" {...ink} strokeWidth="1.6" />
        <path d="M39 17 q5 -1 7 -5" {...ink} strokeWidth="1.4" />
      </>
    );
  if (kind === "duffel")
    return (
      <>
        <path d={DRAWINGS.duffel.body} {...ink} strokeWidth="2" />
        <path d="M26 18 Q26 8 36 8 Q46 8 46 18" {...ink} strokeWidth="1.9" />
        <path d="M15 24 L57 24" {...ink} strokeWidth="1.2" strokeDasharray="2.2 2.2" />
        <rect x="8" y="30" width="5" height="12" rx="2" fill="var(--paper)" stroke="var(--ink)" strokeWidth="1.3" />
        <rect x="59" y="30" width="5" height="12" rx="2" fill="var(--paper)" stroke="var(--ink)" strokeWidth="1.3" />
      </>
    );
  return (
    <>
      <path d={SAFE_BOX} {...ink} strokeWidth="2" />
      <path d={DRAWINGS.safe.body} {...ink} strokeWidth="1.6" />
      <circle cx="49.5" cy="24" r="3.2" fill="var(--paper)" stroke="var(--ink)" strokeWidth="1.4" />
      <path d="M49.5 21.6 L49.5 23.2" {...ink} strokeWidth="1.2" />
      <path d="M49.5 31 L49.5 40" {...ink} strokeWidth="2.4" />
      <path d="M14 54 L14 57.5 M50 54 L50 57.5" {...ink} strokeWidth="2.4" />
    </>
  );
}

const SAFE_BOX = "M10 10 Q10 7 13 7 L51 7 Q54 7 54 10 L54 51 Q54 54 51 54 L13 54 Q10 54 10 51 Z";

/** One drawing: `coins` gold coins in it (from `bagCoins` or `safeCoins`) and `value` written inside. */
export function MoneyArt({ kind, value, coins, label }: { kind: MoneyKind; value: number; coins: number; label: string }) {
  const clip = `money-${useId().replace(/[^\w-]/g, "")}`;
  const d = DRAWINGS[kind];
  const [tx, ty] = d.text;
  return (
    <svg className="money-bag__art" role="img" aria-label={label} viewBox={`0 0 ${d.width} 60`} width={(d.width * 54) / 60} height="54">
      <defs>
        <clipPath id={clip}>
          <path d={d.body} />
        </clipPath>
      </defs>
      <path d={kind === "safe" ? SAFE_BOX : d.body} className="money-bag__glass" />
      {kind === "safe" && <path d={d.body} className="money-bag__door" />}
      <g clipPath={`url(#${clip})`}>
        {d.slots.slice(0, coins).map(([x, y]) => (
          <Coin key={`${x},${y}`} x={x} y={y} />
        ))}
      </g>
      <Trim kind={kind} />
      <text x={tx} y={ty} className={`money-bag__num${value >= 100 ? " money-bag__num--long" : ""}`} textAnchor="middle" dominantBaseline="middle">
        {value}
      </text>
    </svg>
  );
}

/** A top-bar stat: the drawing, then its name with its "i" tip. */
export function MoneyBag({ kind, name, info, className, ...art }: { kind: MoneyKind; name: string; info: InfoRef; value: number; coins: number; label: string; className?: string }) {
  return (
    <div className={`hud__stat money-bag${className ? ` ${className}` : ""}`}>
      <MoneyArt kind={kind} {...art} />
      <span className="meta">
        {name} <InfoTip info={info} untitled />
      </span>
    </div>
  );
}
