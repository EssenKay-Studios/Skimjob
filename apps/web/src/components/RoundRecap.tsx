// "This round"'s recap (design §15.6): the round's lines (game/recap.ts), each a small drawn scene and
// a few words; public lines first, then your cameras' in the private "Only you" band: a clay highlighter
// band and a small lock (ui-style "Round recap and the round's card"). A round with nothing to list shows one quiet line.
import type { PlayerId } from "@skimjob/engine";
import { RecapScene } from "../art/RecapArt";
import type { SeatLook } from "../game/board";
import { QUIET_ROUND, type RecapLine } from "../game/recap";
import { InfoTip } from "./InfoTip";
import { Lock } from "./icons";
import "./round-recap.css";

export interface RoundRecapProps {
  readonly round: number;
  readonly lines: readonly RecapLine[];
  readonly crew: ReadonlyMap<PlayerId, SeatLook>;
  /** Bulbs on a bell and the Wanted stars of a bust, from content (the scenes draw them). */
  readonly bulbs: number;
  readonly bustStars: number;
}

export function RoundRecap({ round, lines, crew, bulbs, bustStars }: RoundRecapProps) {
  const scene = (line: RecapLine | null) => <RecapScene line={line} bulbs={bulbs} bustStars={bustStars} crew={crew} />;
  if (lines.length === 0)
    return (
      <ul className="recap" aria-label={`What round ${round} did`}>
        <li className="recap__line recap__line--quiet">
          {scene(null)}
          <span className="recap__text meta">{QUIET_ROUND}</span>
        </li>
      </ul>
    );
  return (
    <ul className="recap" aria-label={`What round ${round} did`}>
      {lines.map((l, i) => {
        // The players a line names stand in its scene.
        // design §15.6 "Info on everything": the "i" at the end of the line says why it happened.
        const body = (
          <>
            <span className="recap__text">{l.text}</span>
            <InfoTip info={l.info} about={l.text} />
          </>
        );
        return (
          <li key={l.id} className={l.only ? "recap__line recap__line--mine" : "recap__line"} style={{ "--i": i } as React.CSSProperties}>
            {l.only ? (
              <div className="only-you">
                {scene(l)}
                <div className="only-you__body">
                  <span className="only-you__who">
                    <Lock /> Only you · your cameras
                  </span>
                  <span>{body}</span>
                </div>
              </div>
            ) : (
              <>
                {scene(l)}
                <span className="recap__body">{body}</span>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}
