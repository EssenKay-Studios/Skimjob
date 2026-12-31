// The round recap's scenes (design §15.6 "This round"): one small drawn scene per line, on a wobbly
// card with a hatched shadow and an ink outline (ui-style §4). Where the board already draws the thing,
// the scene is the board's own art at a small size: the room's back wall and interior (as the alibi
// pop-up's tiles), the raid's tape and siren, the bell's bulbs, the Wanted stars, the CCTV wash and
// camera badge with the crooks in frame, a vote's two crooks; the raccoon of a quiet round. Drawn here in the same
// ink-and-offset-fill style: the siren light. Decorative: the line's text carries the meaning.
import { useId, type ReactNode } from "react";
import type { RoomId } from "@skimjob/content";
import type { PlayerId } from "@skimjob/engine";
import type { SeatLook } from "../game/board";
import type { RecapLine } from "../game/recap";
import { AlarmBell, STAR } from "../components/Bell";
import { Coin, CoolBulb } from "../components/icons";
import type { BankRoomId } from "./bankLayout";
import { CameraBadge, CrookAvatar } from "./Crook";
import { RaccoonNarrator } from "./Raccoon";
import { RoomGlyph } from "./RoomIcon";
import { ROOM_WALL, RoomInterior } from "./rooms";
import "./recap-art.css";

const INK = "var(--art-ink)";
const W = 160;
const H = 100;

/** A card a little off square, in the scene's 160 × 100 box. */
const CARD = "M8 4.6C40 3 100 3.4 151 4.2C155.6 4.4 156.4 7 156.2 11C155.6 37 156 63 155.6 89C155.4 94 153.4 95.6 149 95.6C104 96.6 56 96.4 11 95.8C6.4 95.6 4.4 93.6 4.4 89C4 63 3.8 36 4.4 11C4.6 6.6 5.6 4.8 8 4.6Z";

// ---------------------------------------------------------------- scene pieces (in the 160 × 100 box)

/** The room as the board draws it: its back wall and interior. */
function RoomBack({ room, uid }: { room: RoomId; uid: string }) {
  const known = Object.hasOwn(ROOM_WALL, room);
  return (
    <>
      <rect width={W} height={H} fill={(known && ROOM_WALL[room as BankRoomId]) || "var(--art-wall-roof)"} />
      {known && <RoomInterior id={room as BankRoomId} w={W} h={H} uid={uid} />}
    </>
  );
}

/** The raid: police tape across the room and the siren light turning. design §5.3 */
function Raid({ uid }: { uid: string }) {
  return (
    <>
      <rect width={W} height={H} fill="var(--art-siren-r)" opacity=".16" />
      <rect x={-20} y={42} width={W + 40} height="16" fill={`url(#${uid}-tape)`} stroke={INK} strokeWidth="1.6" transform="rotate(-10 80 50)" />
      <rect x={-20} y={58} width={W + 40} height="16" fill={`url(#${uid}-tape)`} stroke={INK} strokeWidth="1.6" transform="rotate(8 80 66)" />
      <g transform="translate(130 22) scale(1.45)">
        <path d="M-26 6L0 0 -26 -6Z" fill="var(--art-siren-r)" opacity=".35" />
        <path d="M26 6L0 0 26 -6Z" fill="var(--art-siren-b)" opacity=".35" />
        <path d="M-9 5A9 9 0 0 1 0 -4V5Z" fill="var(--art-siren-r)" />
        <path d="M0 -4A9 9 0 0 1 9 5H0Z" fill="var(--art-siren-b)" />
        <path d="M-9.4 5.4A9.4 9.4 0 0 1 9.4 5.4ZM-12 5.4h24v4h-24z" fill="none" stroke={INK} strokeWidth="1.8" strokeLinejoin="round" />
      </g>
    </>
  );
}

/** The room's name tag, as on the board: its icon on a paper tag in the corner. */
function RoomTag({ room }: { room: RoomId }) {
  if (!Object.hasOwn(ROOM_WALL, room)) return null;
  return (
    <g transform="translate(10 66) rotate(-3)">
      <rect x="2.4" y="2.8" width="30" height="24" rx="5" fill="url(#sk-hatch)" opacity=".55" />
      <rect width="30" height="24" rx="5" fill="var(--paper-hi)" stroke={INK} strokeWidth="1.8" />
      <g transform="translate(4 1) scale(.92)" color={INK}>
        <RoomGlyph room={room as BankRoomId} />
      </g>
    </g>
  );
}

/** The CCTV wash and scanlines over the watched room (the crooks' "seen on camera" look). */
function CameraWash() {
  return (
    <>
      <rect width={W} height={H} fill="var(--sky)" opacity={0.34} />
      {[10, 20, 30, 40, 50, 60, 70, 80, 90].map((y) => (
        <path key={y} d={`M0 ${y}H${W}`} stroke={INK} strokeWidth="1.1" opacity=".22" />
      ))}
      <path d="M12 12h12M12 12v12M148 12h-12M148 12v12M12 88h12M12 88v-12M148 88h-12M148 88v-12" stroke="var(--paper-hi)" strokeWidth="2.4" strokeLinecap="round" />
    </>
  );
}

/** A Wanted poster: the stars up to the new level, the new ones in clay with a burst. design §5.4 */
function Poster({ from, to, max }: { from: number; to: number; max: number }) {
  const size = 34;
  const x0 = W / 2 - (max * size + (max - 1) * 6) / 2;
  return (
    <>
      <rect width={W} height={H} fill="var(--manilla)" />
      <text x={W / 2} y="30" textAnchor="middle" className="recap-scene__poster">
        WANTED
      </text>
      {Array.from({ length: max }, (_, i) => {
        const lit = i < to;
        const fresh = lit && i >= from;
        return (
          <g key={i} transform={`translate(${x0 + i * (size + 6)} 44) scale(${size / 20})`}>
            {fresh && <path d="M10 -2.6v-2.4M1.6 2.4l-1.8-1.6M18.4 2.4l1.8-1.6M-1.6 12h-2.2M21.6 12h2.2" stroke="var(--clay-d)" strokeWidth="1.3" strokeLinecap="round" />}
            <path d={STAR} fill={lit ? "var(--gold)" : "var(--paper2)"} stroke={fresh ? "var(--clay-d)" : INK} strokeWidth={fresh ? 1.6 : 1.2} strokeLinejoin="round" />
          </g>
        );
      })}
    </>
  );
}

/** At most this many crooks fit a frame's foot at phone width (92 px); more show two and "+N". */
const IN_FRAME = 3;

/** Crooks in the camera's frame, at most three (else two and "+N": the line's text names everyone). */
function InFrame({ players, crew }: { players: readonly PlayerId[]; crew: ReadonlyMap<PlayerId, SeatLook> }) {
  const shown = players.slice(0, players.length > IN_FRAME ? IN_FRAME - 1 : IN_FRAME);
  return (
    <span className="recap-scene__crooks">
      {shown.map((p) => (
        <CrookAvatar key={p} name={crew.get(p)?.name ?? p} look={crew.get(p)?.look ?? 0} tag={crew.get(p)?.tag} bot={crew.get(p)?.bot ?? false} size={22} />
      ))}
      {players.length > shown.length && <b className="recap-scene__more">+{players.length - shown.length}</b>}
    </span>
  );
}

export interface RecapSceneProps {
  /** The line to draw; null: the raccoon of a quiet round. */
  readonly line: RecapLine | null;
  /** Bulbs on a bell and the Wanted stars of a bust, from content. design §5.1, §5.5 */
  readonly bulbs: number;
  readonly bustStars: number;
  readonly crew: ReadonlyMap<PlayerId, SeatLook>;
}

/** One recap line's scene. Decorative: the text beside it says what it shows. */
export function RecapScene({ line, bulbs, bustStars, crew }: RecapSceneProps) {
  const uid = `rs${useId().replace(/:/g, "")}`;
  const art = line?.art ?? "quiet";
  const room = line?.room;
  let back: ReactNode;
  let over: ReactNode = null;
  let html: ReactNode = null;
  if (room && art !== "wanted") {
    back = <RoomBack room={room} uid={uid} />;
    if (art === "raid")
      over = (
        <>
          <Raid uid={uid} />
          <RoomTag room={room} />
        </>
      );
    if (art === "cool") {
      over = <rect width={W} height={H} fill="var(--paper-hi)" opacity=".38" />;
      html = (
        <span className="recap-scene__bells">
          <AlarmBell bulbs={bulbs} lit={line?.from ?? 0} size="xs" />
          <span className="recap-scene__cool">
            <CoolBulb />
          </span>
          <AlarmBell bulbs={bulbs} lit={line?.to ?? 0} size="xs" />
        </span>
      );
    }
    if (art === "camera") {
      over = (
        <>
          <CameraWash />
          <g transform="translate(14 14) scale(1.6)">
            <CameraBadge />
          </g>
        </>
      );
      html = (
        <>
          {line?.taken !== undefined && (
            <span className="recap-scene__coins">
              <Coin />
              <b className="num">{line.taken}</b>
            </span>
          )}
          <InFrame players={line?.players ?? []} crew={crew} />
        </>
      );
    }
  } else if (art === "vote") {
    back = <rect width={W} height={H} fill={line?.right === undefined ? "var(--oat)" : line.right ? "var(--good-l)" : "var(--bad-l)"} />;
    if (line?.right !== undefined) over = <path d="M70 72C77 69 83 69 90 72M84 65.5L90.6 72.2L82 77" fill="none" stroke={INK} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />;
    html = (
      <>
        {line?.coins !== undefined && (
          <span className="recap-scene__coins">
            <Coin />
            <b className="num">{line.coins}</b>
          </span>
        )}
        <span className="recap-scene__vote">
          {line?.players?.map((p) => (
            <CrookAvatar key={p} name={crew.get(p)?.name ?? p} look={crew.get(p)?.look ?? 0} tag={crew.get(p)?.tag} bot={crew.get(p)?.bot ?? false} size={28} />
          ))}
        </span>
      </>
    );
  } else if (art === "wanted") {
    back = <Poster from={line?.from ?? 0} to={line?.to ?? 0} max={bustStars} />;
  } else {
    // The raccoon of a quiet round.
    back = <rect width={W} height={H} fill="var(--oat)" />;
    html = (
      <span className="recap-scene__glyph">
        <RaccoonNarrator size={56} />
      </span>
    );
  }
  return (
    <span className={`recap-scene recap-scene--${art}`} aria-hidden="true">
      <svg className="recap-scene__svg" viewBox={`0 0 ${W} ${H}`} focusable="false">
        <defs>
          <clipPath id={`${uid}-card`}>
            <path d={CARD} />
          </clipPath>
          <pattern id={`${uid}-tape`} width="22" height="16" patternUnits="userSpaceOnUse" patternTransform="skewX(-30)">
            <rect width="22" height="16" fill="var(--gold)" />
            <rect width="11" height="16" fill="var(--ink)" />
          </pattern>
        </defs>
        <path d={CARD} fill="url(#sk-hatch)" transform="translate(4 4.4)" />
        <g clipPath={`url(#${uid}-card)`}>
          {back}
          {over}
        </g>
        <path d={CARD} fill="none" stroke={INK} strokeWidth="2.4" strokeLinejoin="round" />
      </svg>
      {html}
    </span>
  );
}

