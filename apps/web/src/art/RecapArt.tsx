// The round recap's scenes (design §15.6 "This round"): one small drawn scene per line, on a wobbly
// card with a hatched shadow and an ink outline (ui-style §4). Where the board already draws the thing,
// the scene is the board's own art at a small size: the room's back wall and interior (as the alibi
// pop-up's tiles), the raid's tape and siren, the POWER CUT and REOPENED signs (§11.1), the bell's bulbs,
// the Wanted stars, the CCTV wash and camera badge with the crooks in frame, the role icons. Drawn here in
// the same ink-and-offset-fill style: each perk's picture, the siren light, the torn tape ends.
// Decorative: the line's text carries the meaning.
import { useId, type ReactNode } from "react";
import { ROLES, type PerkId, type RoleId, type RoomId } from "@skimjob/content";
import type { PlayerId } from "@skimjob/engine";
import type { SeatLook } from "../game/board";
import type { RecapLine } from "../game/recap";
import { AlarmBell, STAR } from "../components/Bell";
import { Coin, CoolBulb, EventCard } from "../components/icons";
import type { BankRoomId } from "./bankLayout";
import { RoomSign } from "./BankCutaway";
import { CameraBadge, CrookAvatar } from "./Crook";
import { RaccoonNarrator } from "./Raccoon";
import { RoleIcon } from "./RoleIcon";
import { RoomGlyph } from "./RoomIcon";
import { ROOM_WALL, RoomInterior } from "./rooms";
import "./recap-art.css";

const INK = "var(--art-ink)";
const S = { fill: "none", stroke: "currentColor", strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const off = "translate(.9 .9)";
const W = 160;
const H = 100;

/** A card a little off square, in the scene's 160 × 100 box. */
const CARD = "M8 4.6C40 3 100 3.4 151 4.2C155.6 4.4 156.4 7 156.2 11C155.6 37 156 63 155.6 89C155.4 94 153.4 95.6 149 95.6C104 96.6 56 96.4 11 95.8C6.4 95.6 4.4 93.6 4.4 89C4 63 3.8 36 4.4 11C4.6 6.6 5.6 4.8 8 4.6Z";

// ---------------------------------------------------------------- each perk's picture (24 units, ink + offset fill)

const PERK_ART: Readonly<Record<PerkId, () => React.JSX.Element>> = {
  // Tail: footprints stepping after someone, and the magnifier on them.
  tail: () => (
    <>
      <path d="M4 16.4c0-1.6 1-2.8 2.2-2.8s2 1.2 1.8 2.8c-.2 1.4-1 2.4-2 2.4s-2-1-2-2.4zM8.6 10.6c0-1.6 1-2.8 2.2-2.8s2 1.2 1.8 2.8c-.2 1.4-1 2.4-2 2.4s-2-1-2-2.4z" fill="var(--kraft)" transform={off} />
      <path d="M4 16.4c0-1.6 1-2.8 2.2-2.8s2 1.2 1.8 2.8c-.2 1.4-1 2.4-2 2.4s-2-1-2-2.4zM8.6 10.6c0-1.6 1-2.8 2.2-2.8s2 1.2 1.8 2.8c-.2 1.4-1 2.4-2 2.4s-2-1-2-2.4z" {...S} strokeWidth={1.5} />
      <path d="M5.4 20.6h1.4M10 14.8h1.4" {...S} strokeWidth={1.5} />
      <circle cx="17" cy="7.4" r="3.6" fill="var(--sky)" opacity=".55" transform={off} />
      <circle cx="16.8" cy="7.2" r="3.6" {...S} />
      <path d="M19.4 9.8l3 3" {...S} strokeWidth={2.4} />
    </>
  ),
  // Check ballot: a folded ballot slip, an eye peeking over it.
  ballot: () => (
    <>
      <path d="M4.6 9h14.8v12H4.6z" fill="var(--paper-hi)" transform={off} />
      <path d="M4.4 8.8h15v12.4h-15z" {...S} />
      <path d="M7.4 13.4l1.6 1.6 2.6-3M13.8 14h3M7.6 18h9" {...S} strokeWidth={1.5} />
      <path d="M6.4 5.2c1.6-2 3.6-3 5.6-3s4 1 5.6 3c-1.6 2-3.6 3-5.6 3s-4-1-5.6-3z" {...S} fill="var(--sight-l)" strokeWidth={1.5} />
      <circle cx="12" cy="5.2" r="1.3" fill="currentColor" />
    </>
  ),
  // Soft shoes: a padded sneaker, and the hush of no sound.
  softShoes: () => (
    <>
      <path d="M3 13.6c2.4.2 4.4-.8 5.6-3l4 2.2c2 1 4.6 1.4 7 1.8.8.2 1.4 1 1.4 2v1.6H3z" fill="var(--clay-l)" transform={off} />
      <path d="M2.8 13.4c2.4.2 4.4-.8 5.6-3l4 2.2c2 1 4.6 1.4 7 1.8.8.2 1.4 1 1.4 2v1.4H2.8zM2.8 16.2h18.2" {...S} />
      <path d="M9.8 11.6l-1 1.6M11.8 12.6l-1 1.6" {...S} strokeWidth={1.4} />
      <path d="M15 4.6h3l-3 3.6h3.2" {...S} strokeWidth={1.5} />
    </>
  ),
  // Blackout: a bulb gone dark, a crescent moon in it, the cut cord.
  blackout: () => (
    <>
      <path d="M8.6 14.4c-1.8-1.2-3-3.2-3-5.4 0-3.6 2.8-6.2 6.4-6.2s6.4 2.6 6.4 6.2c0 2.2-1.2 4.2-3 5.4z" fill="var(--art-sky-night)" transform={off} />
      <path d="M8.4 14.2c-1.8-1.2-3-3.2-3-5.4 0-3.6 2.8-6.2 6.4-6.2s6.4 2.6 6.4 6.2c0 2.2-1.2 4.2-3 5.4zM8.6 16.6h6.4M9.4 19h4.8" {...S} />
      <path d="M13.6 6.2a2.8 2.8 0 1 0 1.4 4.4 2.4 2.4 0 0 1-1.4-4.4z" fill="var(--gold)" />
      <path d="M11.8 19.4v1.6M11.8 22.6v.4" {...S} strokeWidth={1.5} />
    </>
  ),
  // Bail: a banded bundle of notes and the key to the cell.
  bail: () => (
    <>
      <path d="M3.4 9.4h13.8v8.4H3.4z" fill="var(--good-l)" transform={off} />
      <path d="M3.2 9.2h13.8v8.4H3.2zM5 7.4h13.6v8.4" {...S} />
      <path d="M8.6 9.2v8.4M11.4 9.2v8.4" stroke="var(--gold)" strokeWidth="2.6" />
      <path d="M8.6 9.2v8.4M11.4 9.2v8.4" {...S} strokeWidth={1.1} />
      <circle cx="18.6" cy="19.4" r="2" {...S} strokeWidth={1.6} />
      <path d="M17.2 18l-3.2-3.2M14.6 15.4l-1 1M15.6 16.4l-.8.8" {...S} strokeWidth={1.6} />
    </>
  ),
  // Plant evidence: a snapshot of a crook, pinned up.
  plantEvidence: () => (
    <>
      <path d="M5 5.4l13.2-1.2 1.2 15.4L6.2 20.8z" fill="var(--paper-hi)" transform={off} />
      <path d="M4.8 5.2 18 4l1.2 15.4L6 20.6z" {...S} />
      <path d="M6.4 7.6l10-.9.8 9.2-10 .9z" fill="var(--sight-l)" />
      <path d="M11.6 10.6a1.8 1.8 0 1 1 .3 0zM9 15.8c.4-2 1.6-3 3-3.2 1.4-.1 2.6.8 3.2 2.8" {...S} strokeWidth={1.4} />
      <circle cx="11.4" cy="4.6" r="1.7" fill="var(--bad)" stroke="currentColor" strokeWidth="1.2" />
    </>
  ),
};

/** A perk's picture (also for the black market's "Someone bought …"), in its own 24-unit box. */
export function PerkArt({ perk }: { readonly perk: PerkId }) {
  const Draw = PERK_ART[perk];
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <Draw />
    </svg>
  );
}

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

/** A paper card taped down, the size of the scene's drawing: a role's, a perk's or the event's. */
function PaperCard({ x, band }: { x: number; band?: string | undefined }) {
  return (
    <g transform={`translate(${x} 51) rotate(-4)`}>
      <rect x="-30" y="-34" width="64" height="72" rx="5" fill="url(#sk-hatch)" opacity=".6" />
      <rect x="-33" y="-37" width="64" height="72" rx="5" fill="var(--paper-hi)" stroke={INK} strokeWidth="2" />
      {band && <path d="M-31.4 22H29.4V30.4a3.4 3.4 0 0 1-3.4 3.4H-28a3.4 3.4 0 0 1-3.4-3.4Z" fill={band} />}
      <rect x="-15" y="-42" width="28" height="10" fill="var(--kraft)" opacity=".8" transform="rotate(5)" />
    </g>
  );
}

/** The black market's stall: a striped awning over a counter. design §12 */
function Stall({ uid }: { uid: string }) {
  return (
    <>
      <rect width={W} height={H} fill="var(--lead-market-l)" />
      <rect y="78" width={W} height="22" fill="var(--art-wood)" />
      <path d={`M0 78H${W}`} stroke={INK} strokeWidth="1.8" />
      <path d={`M0 0H${W}V14${Array.from({ length: 8 }, () => "q-10 10 -20 0").join("")}Z`} fill={`url(#${uid}-awning)`} stroke={INK} strokeWidth="1.8" strokeLinejoin="round" />
    </>
  );
}

/** The Fixer's reopened room: the tape torn, its ends hanging at each side. design §11.1 */
function TornTape({ uid }: { uid: string }) {
  return (
    <>
      <path d="M-4 46l40 -6 -4 9 6 5 -5 7 -37 5z" fill={`url(#${uid}-tape)`} stroke={INK} strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M164 58l-36 5 5 -8 -6 -6 4 -7 33 -5z" fill={`url(#${uid}-tape)`} stroke={INK} strokeWidth="1.6" strokeLinejoin="round" />
    </>
  );
}

/** The CCTV wash and scanlines over the watched room (the crooks' "seen on camera" look). */
function CameraWash({ dark = false }: { dark?: boolean }) {
  return (
    <>
      <rect width={W} height={H} fill={dark ? "var(--art-sky-night)" : "var(--sky)"} opacity={dark ? 0.86 : 0.34} />
      {[10, 20, 30, 40, 50, 60, 70, 80, 90].map((y) => (
        <path key={y} d={`M0 ${y}H${W}`} stroke={INK} strokeWidth="1.1" opacity=".22" />
      ))}
      <path d="M12 12h12M12 12v12M148 12h-12M148 12v12M12 88h12M12 88v-12M148 88h-12M148 88v-12" stroke="var(--paper-hi)" strokeWidth="2.4" strokeLinecap="round" />
    </>
  );
}

/** The sign of the raid's template, smaller, centred on the card. */
function Sign({ text, icon = false }: { text: string; icon?: boolean }) {
  return (
    <g transform="translate(80 40) scale(.86) translate(-80 -50)">
      <RoomSign w={W} h={H - 20} text={text} signW={icon ? 146 : 116} icon={icon} />
    </g>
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
function InFrame({ players, crew, side = false }: { players: readonly PlayerId[]; crew: ReadonlyMap<PlayerId, SeatLook>; side?: boolean }) {
  const shown = players.slice(0, players.length > IN_FRAME ? IN_FRAME - 1 : IN_FRAME);
  return (
    <span className={side ? "recap-scene__crooks recap-scene__crooks--side" : "recap-scene__crooks"}>
      {shown.map((p) => (
        <CrookAvatar key={p} name={crew.get(p)?.name ?? p} look={crew.get(p)?.look ?? 0} tag={crew.get(p)?.tag} bot={crew.get(p)?.bot ?? false} size={22} />
      ))}
      {players.length > shown.length && <b className="recap-scene__more">+{players.length - shown.length}</b>}
    </span>
  );
}

const tint = (role: RoleId) => (ROLES[role]?.kind === "eyes" ? "var(--sight-l)" : "var(--oat)");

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
  if (room && (art === "raid" || art === "cut" || art === "reopen" || art === "hidden" || art === "cool" || art === "camera" || art === "offline")) {
    back = <RoomBack room={room} uid={uid} />;
    if (art === "raid")
      over = (
        <>
          <Raid uid={uid} />
          <RoomTag room={room} />
        </>
      );
    if (art === "cut")
      over = (
        <>
          <rect width={W} height={H} fill="var(--art-sky-night)" opacity=".72" />
          <Sign text="POWER CUT" icon />
        </>
      );
    if (art === "reopen")
      over = (
        <>
          <TornTape uid={uid} />
          <Sign text="REOPENED" />
        </>
      );
    if (art === "hidden" || art === "cool") over = <rect width={W} height={H} fill="var(--paper-hi)" opacity=".38" />;
    if (art === "hidden")
      html = (
        <span className="recap-scene__bells">
          <AlarmBell bulbs={bulbs} lit={0} hidden size="xs" />
        </span>
      );
    if (art === "cool")
      html = (
        <span className="recap-scene__bells">
          <AlarmBell bulbs={bulbs} lit={line?.from ?? 0} size="xs" />
          <span className="recap-scene__cool">
            <CoolBulb />
          </span>
          <AlarmBell bulbs={bulbs} lit={line?.to ?? 0} size="xs" />
        </span>
      );
    if (art === "camera" || art === "offline")
      over = (
        <>
          <CameraWash dark={art === "offline"} />
          {line?.role || line?.perk ? (
            // A Lookout's feed carries its binoculars, a planted sighting its pinned snapshot; Security and Tail the CCTV badge.
            <g transform="translate(14 14) scale(1.25)">
              <circle cx="12" cy="12" r="12.4" fill={line.role ? "var(--sky)" : "var(--lead-market-l)"} stroke={INK} strokeWidth="1.6" />
              <g transform="translate(3.6 3.6) scale(.7)" color={INK}>
                {line.role ? <RoleIcon role={line.role} size={24} /> : <PerkArt perk={line.perk!} />}
              </g>
            </g>
          ) : (
            <g transform="translate(14 14) scale(1.6)">
              <CameraBadge />
            </g>
          )}
          {art === "offline" && <path d="M16 16l26 26" stroke="var(--bad)" strokeWidth="3.4" strokeLinecap="round" />}
        </>
      );
    if (art === "camera")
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
  } else if (art === "wanted") {
    back = <Poster from={line?.from ?? 0} to={line?.to ?? 0} max={bustStars} />;
  } else {
    // A drawing on a taped paper card: a perk's at the black market's stall, a role's on its kind's colour
    // (the role card's tags), the event card's on the round's; the raccoon of a quiet round. Named players stand beside it.
    const players = line?.players ?? [];
    const x = players.length > 0 ? 58 : 80;
    back =
      art === "perk" ? (
        <Stall uid={uid} />
      ) : art === "role" && room ? (
        // The room the power acted on, washed back behind its card.
        <>
          <RoomBack room={room} uid={uid} />
          <rect width={W} height={H} fill="var(--paper-hi)" opacity=".42" />
        </>
      ) : (
        <rect width={W} height={H} fill={art === "role" && line?.role ? tint(line.role) : art === "tip" ? "var(--lead-round-l)" : "var(--oat)"} />
      );
    if (art !== "quiet") over = <PaperCard x={x} band={art === "role" && line?.role ? (ROLES[line.role]?.kind === "eyes" ? "var(--sky)" : "var(--art-slate-l)") : undefined} />;
    html = (
      <>
        <span className={players.length > 0 ? "recap-scene__glyph recap-scene__glyph--left" : "recap-scene__glyph"}>
          {art === "perk" && line?.perk ? <PerkArt perk={line.perk} /> : art === "role" && line?.role ? <RoleIcon role={line.role} size={44} /> : art === "tip" ? <EventCard /> : <RaccoonNarrator size={56} />}
        </span>
        {players.length > 0 && <InFrame players={players} crew={crew} side />}
      </>
    );
  }
  return (
    <span className={`recap-scene recap-scene--${art}`} aria-hidden="true">
      <svg className="recap-scene__svg" viewBox={`0 0 ${W} ${H}`} focusable="false">
        <defs>
          <clipPath id={`${uid}-card`}>
            <path d={CARD} />
          </clipPath>
          <pattern id={`${uid}-awning`} width="20" height="20" patternUnits="userSpaceOnUse">
            <rect width="20" height="20" fill="var(--paper-hi)" />
            <rect width="10" height="20" fill="var(--clay)" />
          </pattern>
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

