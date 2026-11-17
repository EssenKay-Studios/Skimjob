// Who says where (design §15.4): one row per player and one column per round;
// each cell shows the claimed room (icon and name) with the card's rings (dashed
// says, solid no alibi, thick black was with you), its ⚠ and your mark. Your own
// row also shows what you took and where it went, private to you. Tapping a cell
// opens that round's card. Latest round in view: in the narrow column it scrolls
// sideways; `fit` (the expanded laptop panel) fits every round instead.
import { useLayoutEffect, useRef, type CSSProperties } from "react";
import { roomName, the, type GridCell, type GridRow, type OwnTake, type PlayerId } from "@skimjob/engine";
import type { BankRoomId } from "../art/bankLayout";
import { RoomIcon } from "../art/RoomIcon";
import { ROOM_WALL } from "../art/rooms";
import type { SeatLook } from "../game/board";
import { Avatar } from "./Avatar";
import { Close, Tick } from "./icons";
import "./alibigrid.css";

export interface AlibiGridProps {
  readonly rows: readonly GridRow[];
  readonly me: PlayerId;
  readonly crew: ReadonlyMap<PlayerId, SeatLook>;
  /** Columns up to here; one more dashed column shows the next round to come. */
  readonly roundCap: number;
  /** The latest round played: highlighted, and kept in view. */
  readonly latest: number;
  /** The round the board has picked, if any. */
  readonly picked?: number | null;
  readonly onPick: (round: number) => void;
  /** Fit every round in the width (the expanded laptop panel): nothing scrolls sideways. */
  readonly fit?: boolean;
  /** One player's row with no avatar column (a tapped player). */
  readonly bare?: boolean;
  readonly label: string;
}

/** "2 · 2 duffel", "3 · 2+1 pkt", "2 · seized" or "sat out". design §15.4 */
const takeText = (t: OwnTake): string =>
  t === "satOut" ? "sat out" : t.seized > 0 ? `${t.took} · seized` : t.pocket > 0 ? `${t.took} · ${t.duffel}+${t.pocket} pkt` : `${t.took} · ${t.duffel} duffel`;

export function AlibiGrid({ rows, me, crew, roundCap, latest, picked = null, onPick, fit = false, bare = false, label }: AlibiGridProps) {
  const scroller = useRef<HTMLDivElement>(null);
  // The latest round in view: scrolled to the row's end.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && !fit) el.scrollLeft = el.scrollWidth;
  }, [latest, fit]);
  const name = (p: PlayerId) => (p === me ? "You" : (crew.get(p)?.name ?? p));
  const rounds = Array.from({ length: Math.min(roundCap, latest + (bare ? 0 : 1)) }, (_, i) => i + 1);
  const style = { "--ag-cols": rounds.length } as CSSProperties;
  const describe = (p: PlayerId, c: GridCell) =>
    `${name(p)}, round ${c.round}: ` +
    [
      c.room === null ? "nothing known" : c.kind === "fact" ? `no alibi, in ${the(c.room)}` : `${p === me ? "say" : "says"} ${the(c.room)}`,
      c.take !== undefined ? `took ${takeText(c.take)}` : null,
      c.withYou ? "was with you" : null,
      c.warned ? "doesn't add up" : null,
      c.mark ? `you marked ${c.mark === "liar" ? "Liar" : "Trusted"}` : null,
    ]
      .filter(Boolean)
      .join(", ");
  return (
    <div ref={scroller} className={["ag", fit && "is-fit", bare && "is-bare"].filter(Boolean).join(" ")} role="group" aria-label={label}>
      <table className="ag__table" style={style}>
        <thead>
          <tr>
            {!bare && <td />}
            {rounds.map((r) => (
              <th key={r} scope="col" className={[r === latest && "is-latest", r > latest && "is-future"].filter(Boolean).join(" ") || undefined}>
                R{r}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.player}>
              {!bare && (
                <th scope="row" className="ag__who">
                  <Avatar name={name(row.player)} initials={row.player === me ? "You" : crew.get(row.player)?.tag} seat={crew.get(row.player)?.look} size={28} />
                </th>
              )}
              {rounds.map((r) => {
                const c = row.cells[r - 1];
                if (!c || r > latest) return <td key={r} className="ag__empty" />;
                const cls = ["ag__cell", `ag__cell--${c.kind ?? "none"}`, c.withYou && "is-with", r === latest && "is-latest", r === picked && "is-picked"].filter(Boolean).join(" ");
                return (
                  <td key={r}>
                    <button type="button" className={cls} style={{ "--wall": (c.room && ROOM_WALL[c.room as BankRoomId]) || "var(--art-wall-roof)" } as CSSProperties} aria-label={describe(row.player, c)} onClick={() => onPick(r)}>
                      {c.room && <RoomIcon room={c.room as BankRoomId} size={16} />}
                      <span className="ag__room">{c.room ? roomName(c.room) : "?"}</span>
                      {c.take !== undefined && <span className="ag__take num">{takeText(c.take)}</span>}
                      {c.warned && (
                        <span className="ag__warn" aria-hidden="true">
                          !
                        </span>
                      )}
                      {c.mark && (
                        <span className={`ag__mark snap__badge--${c.mark}`} aria-hidden="true">
                          {c.mark === "trusted" ? <Tick /> : <Close />}
                        </span>
                      )}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
