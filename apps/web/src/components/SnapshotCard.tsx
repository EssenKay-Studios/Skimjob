// The snapshot card (design §10): one round as the crew tells it, next to what everyone saw.
// One row per floor, each split into its rooms: wall colour, icon, name, bell; who says they
// were there (dashed ring) or was shown there for giving no alibi (solid ring, a fact); a raid,
// a room that rang with nobody in it, the event card and the missing coins. Tapping a crook
// opens your private trust mark for them. Built by game/snapshot.ts from public facts only.
// At the reveal (design §18) the same card is told true: each alibi stamped TRUE or LIE, and
// each liar drawn again, in a red ring under "really:", in the room they were really in.
import type { RoomId } from "@skimjob/content";
import type { AlibiMark, GridCell, PlayerId } from "@skimjob/engine";
import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { RoomIcon } from "../art/RoomIcon";
import { ROOM_WALL } from "../art/rooms";
import type { BankRoomId } from "../art/bankLayout";
import type { SeatLook } from "../game/board";
import { cardName, roomName as roomNameOf, the } from "@skimjob/engine";
import type { Snapshot, SnapshotCrook, SnapshotRoom } from "../game/snapshot";
import { useMedia } from "../game/useMedia";
import { Avatar } from "./Avatar";
import { AlarmBell, QuietBell } from "./Bell";
import { PowerNote } from "./PowerNote";
import { SHELL_WIDE_QUERY } from "./GameShell";
import { InfoTip } from "./InfoTip";
import { Close, Coin, Lock, Tick, Warn } from "./icons";
import { BagArt } from "./CoinBags";
import { SketchFrame } from "./SketchFrame";
import "./alibi.css";

export interface SnapshotCardProps {
  readonly snap: Snapshot;
  /** Everyone's seat look (game/board.ts `seatLooks`). */
  readonly crew: ReadonlyMap<PlayerId, SeatLook>;
  readonly me: PlayerId;
  /** Your trust marks by "round/target" (game/snapshot.ts `myMarks`). */
  readonly marks: ReadonlyMap<string, AlibiMark>;
  /** Bulbs on a bell, from content. */
  readonly bulbs: number;
  /** Marks a crook; without it the card is read-only (the reveal). */
  readonly onMark?: (round: number, target: PlayerId, mark: AlibiMark | null) => void;
  /** The heading under "After the alibis"; the case board passes "Round N". */
  readonly title?: string | undefined;
  /** The reveal (design §18): where everyone really was. Stamps each alibi TRUE or LIE. */
  readonly truth?: ReadonlyMap<PlayerId, RoomId>;
  /** This round's row of the case board's grid per player (engine `caseData`): who was with you, the ⚠ and your own take. */
  readonly cells?: ReadonlyMap<PlayerId, GridCell>;
}

const MARK_WORD: Record<AlibiMark, string> = { trusted: "Trusted", liar: "Liar" };

export function SnapshotCard({ snap, crew, me, marks, bulbs, onMark, title = `Round ${snap.round}, as told`, truth, cells }: SnapshotCardProps) {
  const size = useMedia(SHELL_WIDE_QUERY) ? 24 : 22;
  const headId = useId(); // the Case board and This round can show the same round at once
  const [open, setOpen] = useState<{ target: PlayerId; anchor: HTMLElement } | null>(null);
  const name = (p: PlayerId) => crew.get(p)?.name ?? p;
  const said = new Map(snap.floors.flat().flatMap((r) => r.crooks.flatMap((c) => (c.kind === "says" ? [[c.player, r.id] as const] : []))));
  // design §10.2: your own take this round, private to you.
  const mine = truth ? undefined : cells?.get(me)?.take;
  /** design §10.3: you saw them in your room but their alibi says elsewhere. Nothing is marked until you tap. */
  const hintFor = (p: PlayerId): string | undefined => {
    const at = mine && mine !== "satOut" ? mine.room : null;
    return at !== null && cells?.get(p)?.withYou && said.has(p) && said.get(p) !== at ? `You saw ${name(p)} in ${the(at)}.` : undefined;
  };
  const lied = (p: PlayerId) => truth !== undefined && truth.has(p) && truth.get(p) !== said.get(p);
  const crook = (c: SnapshotCrook, room: string) => {
    const look = crew.get(c.player);
    const mark = truth ? undefined : marks.get(`${snap.round}/${c.player}`);
    const stamp = truth && c.kind === "says" ? (lied(c.player) ? "LIE" : "TRUE") : null;
    // design §10.2: from your own sighting (private to you) and the board's ⚠ checks; never at the reveal.
    const cell = truth ? undefined : cells?.get(c.player);
    const what = `${c.player === me ? "You" : name(c.player)} ${c.kind === "says" ? `say${c.player === me ? "" : "s"} the ${room}` : `gave no alibi: in the ${room}`}${cell?.withYou ? ", was with you" : ""}${cell?.warned ? ", doesn't add up" : ""}${mark ? `, marked ${MARK_WORD[mark]}` : ""}${stamp ? `: ${stamp}` : ""}`;
    const face = (
      <>
        <Avatar name={name(c.player)} initials={look?.tag} seat={look?.look} size={size} title={what} />
        {cell?.warned && (
          <span className="snap__warn" aria-hidden="true">
            !
          </span>
        )}
        {mark && <span className={`snap__badge snap__badge--${mark}`} aria-hidden="true">{mark === "trusted" ? <Tick /> : <Close />}</span>}
        {stamp && <span className={`snap__stamp snap__stamp--${stamp.toLowerCase()}`}>{stamp}</span>}
      </>
    );
    const cls = `snap__crook snap__crook--${c.kind}${cell?.withYou ? " is-with" : ""}`;
    return (
      <li key={c.player}>
        {c.player === me || !onMark ? (
          <span className={cls}>{face}</span>
        ) : (
          <button type="button" className={cls} aria-label={`${what}. Mark ${name(c.player)}`} aria-haspopup="true" onClick={(e) => setOpen({ target: c.player, anchor: e.currentTarget })}>
            {face}
          </button>
        )}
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
              <Avatar name={name(p)} initials={crew.get(p)?.tag} seat={crew.get(p)?.look} size={size} title={`${p === me ? "You were" : `${name(p)} was`} really in the ${room.name}`} />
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
            <div key={r.id} className={["snap__room", r.quiet && "is-quiet", r.raided !== null && "is-raided", r.mark === "dark" && "is-dark", r.mark === "reopened" && "is-reopened"].filter(Boolean).join(" ")} data-room={r.id} style={{ "--wall": ROOM_WALL[r.id as BankRoomId] ?? "var(--art-wall-roof)" } as CSSProperties}>
              <div className="snap__room-head">
                <span className="snap__room-title">
                  <RoomIcon room={r.id as BankRoomId} size={16} />
                  <span className="snap__room-name hand">{r.name}</span>
                </span>
                {r.raided !== null ? <span className="snap__raid">raided −{r.raided}</span> : r.bell !== null && (r.kind === "rings" ? <AlarmBell bulbs={bulbs} lit={r.bell === "hidden" ? 0 : r.bell} hidden={r.bell === "hidden"} size="xs" /> : <QuietBell kind={r.kind} size="xs" />)}
              </div>
              {/* Owner, 19 Nov: the raid's template for the round's public marks. */}
              {r.mark === "dark" && <p className="snap__mark">Power cut: nobody seen</p>}
              {r.mark === "reopened" && <p className="snap__mark">Reopened</p>}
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
            {mine === "satOut" ? (
              "sat out"
            ) : (
              <>
                {roomNameOf(mine.room)} · took <b className="num">{mine.took}</b> ·{" "}
                {mine.seized > 0 ? (
                  "seized in the raid"
                ) : (
                  <>
                    <b className="num">{mine.duffel}</b> to the duffel, <b className="num">{mine.pocket}</b> in your pocket
                  </>
                )}
              </>
            )}
          </span>
        </p>
      )}
      {snap.powers.map((line) => (
        <PowerNote key={line}>{line}</PowerNote>
      ))}
      {open && (
        <MarkPopover
          hint={hintFor(open.target)}
          name={name(open.target)}
          mark={marks.get(`${snap.round}/${open.target}`) ?? null}
          anchor={open.anchor}
          onPick={(m) => {
            onMark?.(snap.round, open.target, m);
            setOpen(null);
          }}
          onClose={() => setOpen(null)}
        />
      )}
    </SketchFrame>
  );
}

const MARGIN = 8;

/**
 * design §10: a crook's trust mark, floating at their avatar: their name, then the two
 * states it isn't in (unmarked: Trusted, Liar; Trusted: Clear, Liar; Liar: Trusted, Clear).
 * A native popover: a tap elsewhere or Esc closes it with no change.
 */
export function MarkPopover({
  name,
  mark,
  anchor,
  onPick,
  onClose,
  hint,
}: {
  name: string;
  mark: AlibiMark | null;
  anchor: HTMLElement | null;
  onPick: (mark: AlibiMark | null) => void;
  onClose: () => void;
  /** design §10.3: one line when you saw them in your room but their alibi says elsewhere. */
  hint?: string | undefined;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.showPopover();
    const r = anchor?.getBoundingClientRect();
    if (r) {
      el.style.left = `${Math.min(Math.max(r.left + r.width / 2 - el.offsetWidth / 2, MARGIN), window.innerWidth - el.offsetWidth - MARGIN)}px`;
      el.style.top = `${Math.min(r.bottom, window.innerHeight - el.offsetHeight - MARGIN)}px`;
    }
    el.querySelector("button")?.focus();
  }, [anchor]);
  const options: (AlibiMark | null)[] = mark === null ? ["trusted", "liar"] : mark === "trusted" ? [null, "liar"] : ["trusted", null];
  return (
    <div ref={ref} className="markpop" popover="auto" role="group" aria-label={`Your mark on ${name}`} onToggle={(e) => (e as unknown as ToggleEvent).newState === "closed" && onClose()}>
      <span className="markpop__name">{name}</span>
      <span className="markpop__opts">
        {options.map((m) => (
          <button key={m ?? "clear"} type="button" className={`markpop__btn markpop__btn--${m ?? "clear"}`} aria-label={m ? `Mark ${name} ${MARK_WORD[m]}` : `Clear your mark on ${name}`} onClick={() => onPick(m)}>
            <span className="markpop__dot">{m === "trusted" ? <Tick /> : m === "liar" ? <Close /> : null}</span>
          </button>
        ))}
      </span>
      {hint && (
        <span className="markpop__hint">
          {hint} <b>Liar?</b>
        </span>
      )}
    </div>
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
            <li>
              <span className="cardkey__ring cardkey__ring--with" aria-hidden="true" /> was with you
            </li>
            <li>
              <span className="cardkey__mark cardkey__warn" aria-hidden="true">
                <Warn />
              </span>{" "}
              doesn't add up
            </li>
            <li>
              <span className="cardkey__mark snap__badge--liar" aria-hidden="true">
                <Close />
              </span>{" "}
              your mark (or{" "}
              <span className="cardkey__mark cardkey__inline snap__badge--trusted" aria-hidden="true">
                <Tick />
              </span>
              <span className="visually-hidden">a tick</span>)
              <InfoTip info={{ kind: "tip", id: "trustMarks" }} />
            </li>
          </ul>
          <p className="cardkey__tip">Tap a crook to mark them Trusted or Liar. Only you see your marks, and they go in your case board.</p>
        </div>
      )}
    </div>
  );
}
