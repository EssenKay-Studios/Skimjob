// "This round"'s recap (design §15.6): the round's lines (game/recap.ts) as a list of small drawn
// stickers, one short line each; public lines first, then yours in the private "Only you" band
// (design §11.1). A round with nothing to list shows one quiet line.
import type { PlayerId } from "@skimjob/engine";
import { CrookAvatar } from "../art/Crook";
import { RecapSticker } from "../art/RecapArt";
import type { SeatLook } from "../game/board";
import { QUIET_ROUND, type RecapLine, type RecapOnly } from "../game/recap";
import { PowerNote } from "./PowerNote";
import "./round-recap.css";

const WHO: Readonly<Record<RecapOnly, string | null>> = { cameras: "your cameras", power: "your power", perk: "your perk", you: null };

export function RoundRecap({ round, lines, crew }: { readonly round: number; readonly lines: readonly RecapLine[]; readonly crew: ReadonlyMap<PlayerId, SeatLook> }) {
  if (lines.length === 0)
    return (
      <ul className="recap" aria-label={`What round ${round} did`}>
        <li className="recap__line recap__line--quiet">
          <RecapSticker art="quiet" />
          <span className="recap__text meta">{QUIET_ROUND}</span>
        </li>
      </ul>
    );
  return (
    <ul className="recap" aria-label={`What round ${round} did`}>
      {lines.map((l, i) => {
        const art = <RecapSticker art={l.art} role={l.role} />;
        const body = (
          <>
            <span className="recap__text">{l.text}</span>
            {l.players && l.players.length > 0 && (
              <span className="recap__who" aria-hidden="true">
                {l.players.map((p) => (
                  <CrookAvatar key={p} name={crew.get(p)?.name ?? p} look={crew.get(p)?.look ?? 0} tag={crew.get(p)?.tag} bot={crew.get(p)?.bot ?? false} size={26} />
                ))}
              </span>
            )}
          </>
        );
        return (
          <li key={l.id} className={l.only ? "recap__line recap__line--mine" : "recap__line"} style={{ "--i": i } as React.CSSProperties}>
            {l.only ? (
              <PowerNote art={art} who={WHO[l.only]}>
                {body}
              </PowerNote>
            ) : (
              <>
                {art}
                <span className="recap__body">{body}</span>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}
