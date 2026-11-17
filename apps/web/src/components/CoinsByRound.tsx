// Coins by round (design §15.4): one bar per round, green for the coins that
// reached the duffel and red for those that never did, each number inside its
// segment and "N taken" above; under each bar "R4 · 3 missing". Then the
// honesty bar with the ⅔ line, "Honesty so far 30 of 36 (83%)", and the bank.
import { honesty as honestyOf, type CoinRound } from "@skimjob/engine";
import { lineText } from "@skimjob/content";
import { useLayoutEffect, useRef } from "react";
import { InfoTip } from "./InfoTip";
import "./honesty-meter.css";
import "./coinsbyround.css";

export interface CoinsByRoundProps {
  readonly coins: readonly CoinRound[];
  readonly bank: { readonly start: number; readonly now: number };
  readonly honesty: { readonly reached: number; readonly taken: number; readonly line: number };
  /** The round to highlight (the picked or latest one). */
  readonly latest: number;
}

export function CoinsByRound({ coins, bank, honesty, latest }: CoinsByRoundProps) {
  const most = Math.max(1, ...coins.map((c) => c.taken));
  const share = honestyOf(honesty);
  const pct = Math.round(share * 100);
  const scroller = useRef<HTMLDivElement>(null);
  // Many rounds on a phone scroll sideways, as the grid does: the latest round in view.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [coins.length]);
  return (
    <div className="cbr" role="group" aria-label="Coins by round">
      <h3 className="cb__h">
        Coins by round
        <InfoTip info={{ kind: "tip", id: "coinsByRound" }} />
        <span className="meta cbr__bank num">
          Bank {bank.start} → {bank.now}
        </span>
      </h3>
      <div className="cbr__box">
        <div ref={scroller} className="cbr__scroll">
        {/* At least 46 px a bar and 6 px gaps; fewer rounds share the width. */}
        <ol className="cbr__bars" style={{ minWidth: coins.length * 52 - 6 }}>
          {coins.map((c) => {
            const missing = c.taken - c.reached;
            return (
              <li key={c.round} className={c.round === latest ? "cbr__bar is-latest" : "cbr__bar"} aria-label={`Round ${c.round}: ${c.taken} taken, ${c.reached} reached the duffel, ${missing} missing`}>
                <span className="cbr__taken num" aria-hidden="true">
                  {c.taken} taken
                </span>
                <span className="cbr__stack" style={{ height: `${(c.taken / most) * 100}%` }} aria-hidden="true">
                  {missing > 0 && (
                    <span className="cbr__seg cbr__seg--missing num" style={{ flexGrow: missing }}>
                      {missing}
                    </span>
                  )}
                  {c.reached > 0 && (
                    <span className="cbr__seg cbr__seg--reached num" style={{ flexGrow: c.reached }}>
                      {c.reached}
                    </span>
                  )}
                </span>
                <span className="cbr__label" aria-hidden="true">
                  <b>R{c.round}</b>
                  <span className={missing > 0 ? "cbr__missing" : undefined}>{missing} missing</span>
                </span>
              </li>
            );
          })}
        </ol>
        </div>
        <p className="cbr__key meta">
          <span>
            <span className="cbr__sw cbr__seg--reached" aria-hidden="true" /> reached the duffel
          </span>
          <span>
            <span className="cbr__sw cbr__seg--missing" aria-hidden="true" /> never reached it
          </span>
        </p>
        <p className="meta num">
          Honesty so far {honesty.reached} of {honesty.taken} ({pct}%)
        </p>
        <div
          className={share >= honesty.line ? "honesty" : "honesty is-sunk"}
          role="meter"
          aria-label="Honesty so far"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          aria-valuetext={`${pct}% of what is taken reached the duffel; the line is ${lineText(honesty.line)}`}
        >
          <span className="honesty__fill" style={{ width: `${pct}%` }} />
          <span className="honesty__line" style={{ left: `${honesty.line * 100}%` }} />
        </div>
        <p className="meta">Below the {lineText(honesty.line)} line the heist fails and nobody wins.</p>
      </div>
    </div>
  );
}
