// The snapshot card (design §10): one round as the crew tells it, next to what everyone saw.
// One row per floor, each split into its rooms: wall colour, icon, name, bell; who says they
// were there (dashed ring) or was shown there for giving no alibi (solid ring, a fact); a raid,
// a room that rang with nobody in it (the round's "doesn't add up" check), the event card, the
// missing coins and your own grab. Built by game/snapshot.ts from public facts and your own grab.
// At the reveal (design §18) the same card is told true: each alibi stamped TRUE or LIE, and
// each liar drawn again, in a red ring under "really:", in the room they were really in.
import type { RoomId } from "@skimjob/content";
import type { PlayerId } from "@skimjob/engine";
import { useId, useState, type CSSProperties } from "react";
import { CrookAvatar } from "../art/Crook";
import { RoomIcon } from "../art/RoomIcon";
import { ROOM_WALL } from "../art/rooms";
import type { BankRoomId } from "../art/bankLayout";
import type { SeatLook } from "../game/board";
import { cardName, roomName as roomNameOf } from "@skimjob/engine";
import type { Snapshot, SnapshotCrook, SnapshotRoom } from "../game/snapshot";
import { useMedia } from "../game/useMedia";
import { AlarmBell, QuietBell } from "./Bell";
import { SHELL_WIDE_QUERY } from "./GameShell";
import { InfoTip } from "./InfoTip";
import { Coin, Lock } from "./icons";
import { BagArt } from "./CoinBags";
import { SketchFrame } from "./SketchFrame";
import "./alibi.css";

export interface SnapshotCardProps {
  readonly snap: Snapshot;
  /** Everyone's seat look (game/board.ts `seatLooks`). */
  readonly crew: ReadonlyMap<PlayerId, SeatLook>;
  readonly me: PlayerId;
  /** Bulbs on a bell, from content. */
  readonly bulbs: number;
  /** The heading under "After the alibis". */
  readonly title?: string | undefined;
  /** The reveal (design §18): where everyone really was. Stamps each alibi TRUE or LIE. */
  readonly truth?: ReadonlyMap<PlayerId, RoomId>;
}

/** More players say they were in the room than bodies were inside. core §3.3 */
export const overclaimed = (r: SnapshotRoom) => r.inside !== undefined && r.crooks.length > r.inside;

export function SnapshotCard({ snap, crew, me, bulbs, title = `Round ${snap.round}, as told`, truth }: SnapshotCardProps) {
  const size = useMedia(SHELL_WIDE_QUERY) ? 30 : 28;
  const headId = useId(); // "This round" and the reveal can show the same round at once
  const name = (p: PlayerId) => crew.get(p)?.name ?? p;
  const said = new Map(snap.floors.flat().flatMap((r) => r.crooks.flatMap((c) => (c.kind === "says" ? [[c.player, r.id] as const] : []))));
  // design §10.2: your own grab this round, private to you; never at the reveal.
  const mine = truth ? null : snap.mine;
  const lied = (p: PlayerId) => truth !== undefined && truth.has(p) && truth.get(p) !== said.get(p);
  const crook = (c: SnapshotCrook, room: string) => {
    const look = crew.get(c.player);
    const stamp = truth && c.kind === "says" ? (lied(c.player) ? "LIE" : "TRUE") : null;
    const what = `${c.player === me ? "You" : name(c.player)} ${c.kind === "says" ? `say${c.player === me ? "" : "s"} the ${room}` : `gave no alibi: in the ${room}`}${stamp ? `: ${stamp}` : ""}`;
    return (
      <li key={c.player}>
        <span className={`snap__crook snap__crook--${c.kind}${c.player === me ? " is-me" : ""}`}>
          <CrookAvatar name={what} look={look?.look ?? 0} tag={look?.tag} size={size} />
          {stamp && <span className={`snap__stamp snap__stamp--${stamp.toLowerCase()}`}>{stamp}</span>}
        </span>
      </li>
    );
  };
  /** design §18: the liars who were really in this room, each in a red ring under "really:". */
  const really = (room: SnapshotRoom) => {
    const liars = [...said.keys()].filter((p) => lied(p) && truth?.get(p) === room.id);
    return (
      liars.length > 0 && (
        <li className="snap__really">
          <span className="snap__really-h">really:</span>
          {liars.map((p) => (
            <span key={p} className="snap__liar">
              <CrookAvatar name={`${p === me ? "You were" : `${name(p)} was`} really in the ${room.name}`} look={crew.get(p)?.look ?? 0} tag={crew.get(p)?.tag} size={size} />
            </span>
          ))}
        </li>
      )
    );
  };
  return (
    <SketchFrame as="section" seed={`snap-${snap.round}`} radius={14} shadow={0.4} className="snap" aria-labelledby={headId}>
      <div className="snap__head">
        <div className="snap__title">
          <p className="snap__kicker meta">{truth ? "Every alibi, checked" : "After the alibis"}</p>
          <h3 id={headId} className="hand">
            {title}
          </h3>
        </div>
        <InfoTip info={{ kind: "tip", id: "snapshot" }} />
        {snap.card && <span className="snap__event">{cardName(snap.card)}</span>}
      </div>
      {snap.floors.map((floor, i) => (
        <div key={i} className="snap__floor">
          {floor.map((r) => (
            <div key={r.id} className={["snap__room", (r.quiet || overclaimed(r)) && "is-quiet", r.raided !== null && "is-raided"].filter(Boolean).join(" ")} data-room={r.id} style={{ "--wall": ROOM_WALL[r.id as BankRoomId] ?? "var(--art-wall-roof)" } as CSSProperties}>
              <div className="snap__room-head">
                <span className="snap__room-title">
                  <RoomIcon room={r.id as BankRoomId} size={16} />
                  <span className="snap__room-name hand">{r.name}</span>
                </span>
                {r.inside !== undefined && <span className="snap__inside num">{r.inside} inside</span>}
                {r.raided !== null ? <span className="snap__raid">raided −{r.raided}</span> : r.bell !== null && (r.kind === "rings" ? <AlarmBell bulbs={bulbs} lit={r.bell} size="xs" /> : <QuietBell kind={r.kind} size="xs" />)}
              </div>
              {overclaimed(r) && !truth && <p className="snap__quiet">doesn't add up</p>}
              {r.quiet && !truth && <p className="snap__quiet">rang, nobody says they were here</p>}
              <ul className="snap__crooks" aria-label={`Crew in the ${r.name}`}>
                {r.crooks.map((c) => crook(c, r.name))}
                {really(r)}
              </ul>
            </div>
          ))}
        </div>
      ))}
      <p className="snap__coins">
        <span className="snap__coin" aria-hidden="true">
          <Coin />
        </span>
        <span>
          <b className="num">
            {snap.taken} {snap.taken === 1 ? "coin" : "coins"}
          </b>{" "}
          taken from the bank
        </span>
      </p>
      <p className="snap__duffel">
        <BagArt bag="duffel" />
        <span>
          <span className="num">{snap.taken - snap.missing}</span> reached the duffel ·{" "}
          <b className="num snap__lost">
            {snap.missing} {snap.missing === 1 ? "coin" : "coins"}
          </b>{" "}
          never did
        </span>
      </p>
      {mine && (
        <p className="snap__mine">
          <span className="snap__coin" aria-hidden="true">
            <Lock />
          </span>
          <span>
            <b>You:</b>{" "}
            {roomNameOf(mine.room)} · took <b className="num">{mine.took}</b> ·{" "}
            {mine.seized > 0 ? (
              "seized in the raid"
            ) : (
              <>
                <b className="num">{mine.duffel}</b> to the duffel, <b className="num">{mine.pocket}</b> in your pocket
              </>
            )}
            {mine.hands && ` · Your hired ${mine.hands.length === 1 ? "hand" : "hands"}: ${mine.hands.map(roomNameOf).join(", ")}`}
          </span>
        </p>
      )}
    </SketchFrame>
  );
}

/** design §10.2: "How to read the card", closed by default. */
export function CardKey({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const body = `${useId()}-key`;
  return (
    <div className="cardkey">
      <button type="button" className="cardkey__btn" aria-expanded={open} aria-controls={body} onClick={() => setOpen(!open)}>
        How to read the card
        <svg className="cardkey__chev" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M3.5 6l4.6 4.4L12.6 6" />
        </svg>
      </button>
      <InfoTip info={{ kind: "tip", id: "cardKey" }} />
      {open && (
        <div id={body} className="cardkey__body">
          <ul className="cardkey__rows">
            <li>
              <span className="cardkey__ring cardkey__ring--says" aria-hidden="true" /> says
            </li>
            <li>
              <span className="cardkey__ring cardkey__ring--fact" aria-hidden="true" /> no alibi
            </li>
          </ul>
          <p className="cardkey__tip">A room that rang with nobody saying they were there doesn't add up.</p>
        </div>
      )}
    </div>
  );
}
