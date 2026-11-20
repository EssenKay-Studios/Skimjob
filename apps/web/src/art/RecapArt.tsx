// The round recap's stickers (design §15.6 "This round"): one small hand-drawn sticker per line, a
// wobbly paper tile with a hatched shadow (ui-style §4) and the line's drawing on it. The drawings are
// the kit's own where one exists (the bell, the Rooftop's cooling bulb, the crossed-out bulb of a
// POWER CUT, the Wanted star, the coin, the event card, the CCTV badge, the role icons, the raccoon);
// the raid's siren and tape, the reopened room's torn tape, Soft shoes and the "?" over a hidden bell
// are drawn here in the same ink-and-offset-fill style. Decorative: the line's text carries the meaning.
import type { RoleId } from "@skimjob/content";
import type { RecapArt } from "../game/recap";
import { RoleIcon } from "./RoleIcon";
import { RaccoonNarrator } from "./Raccoon";
import { CameraBadge } from "./Crook";
import { STAR } from "../components/Bell";
import { Bell, Coin, CoolBulb, EventCard, NoBulb } from "../components/icons";
import "./recap-art.css";

const S = { fill: "none", stroke: "currentColor", strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const off = "translate(.9 .9)";

/** A police raid: the siren light over a strip of tape (the board's raid look, design §5.3). */
function RaidGlyph() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6.6 11.4a5.4 5.4 0 0 1 5.4-5.4V11.4z" fill="var(--art-siren-r)" />
      <path d="M12 6a5.4 5.4 0 0 1 5.4 5.4H12z" fill="var(--art-siren-b)" />
      <path d="M6.4 11.6a5.6 5.6 0 0 1 11.2 0zM5 11.6h14M12 2.4v1.4M5.4 4.4l1 1M18.6 4.4l-1 1" {...S} />
      <path d="M2.6 15.4 21.6 13l.6 4.6-19 2.4z" fill="var(--gold)" transform={off} />
      <path d="M2.4 15.2 21.4 12.8l.6 4.6-19 2.4z" {...S} strokeWidth={1.6} />
      <path d="M6.4 14.8l1.8 4.2M11 14.2l1.8 4.2M15.6 13.6l1.8 4.2" {...S} strokeWidth={1.5} />
    </svg>
  );
}

/** A room the Fixer reopened: the tape torn in two, its ends curling apart (design §11.1 REOPENED). */
function ReopenGlyph() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M2 9.4l8.6-1.6-.8 2.2 1.4 1.2-1 1.8L2.4 14.4z" fill="var(--gold)" transform={off} />
      <path d="M22 11.6l-8.4 1.6.9 1.8-1.5 1.4 1 1.8 8.2-1.6z" fill="var(--gold)" transform={off} />
      <path d="M2 9.2l8.6-1.6-.8 2.2 1.4 1.2-1 1.8L2.4 14.2zM22 11.4l-8.4 1.6.9 1.8-1.5 1.4 1 1.8 8.2-1.6z" {...S} strokeWidth={1.6} />
      <path d="M5 9.2l.8 4.2M18.6 12.4l.8 4.2" {...S} strokeWidth={1.4} />
      <path d="M11.4 4.4l.6 1.8M14.6 5l-.8 1.6M12.4 19.4l.4-1.6" {...S} strokeWidth={1.4} />
    </svg>
  );
}

/** Soft shoes: a padded sneaker, and the hush of no sound. */
function ShoesGlyph() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 13.6c2.4.2 4.4-.8 5.6-3l4 2.2c2 1 4.6 1.4 7 1.8.8.2 1.4 1 1.4 2v1.6H3z" fill="var(--clay-l)" transform={off} />
      <path d="M2.8 13.4c2.4.2 4.4-.8 5.6-3l4 2.2c2 1 4.6 1.4 7 1.8.8.2 1.4 1 1.4 2v1.4H2.8zM2.8 16.2h18.2" {...S} />
      <path d="M9.8 11.6l-1 1.6M11.8 12.6l-1 1.6" {...S} strokeWidth={1.4} />
      <path d="M15 4.6h3l-3 3.6h3.2" {...S} strokeWidth={1.5} />
    </svg>
  );
}

/** A bell the Hacker hid: the bell, with the board's "?" over it (design §5.1). */
function HiddenGlyph() {
  return (
    <span className="recap-art__stack">
      <Bell />
      <b className="recap-art__q">?</b>
    </span>
  );
}

/** "Seen on camera": the board's CCTV badge; offline, struck through. */
function CameraGlyph({ offline = false }: { offline?: boolean }) {
  return (
    <svg viewBox="0 0 18 18" aria-hidden="true">
      <CameraBadge />
      {offline && <path d="M2.6 2.8 15.4 15.2" stroke="var(--bad)" strokeWidth="2.1" strokeLinecap="round" />}
    </svg>
  );
}

/** One sheriff's star (the Wanted stars, design §5.4). */
function StarGlyph() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <path className="recap-art__star" d={STAR} />
    </svg>
  );
}

function glyph(art: RecapArt | "quiet", role?: RoleId) {
  switch (art) {
    case "raid":
      return <RaidGlyph />;
    case "wanted":
      return <StarGlyph />;
    case "cool":
      return <CoolBulb />;
    case "cut":
      return <NoBulb />;
    case "reopen":
      return <ReopenGlyph />;
    case "hidden":
      return <HiddenGlyph />;
    case "sold":
      return <Coin />;
    case "camera":
      return <CameraGlyph />;
    case "offline":
      return <CameraGlyph offline />;
    case "shoes":
      return <ShoesGlyph />;
    case "tip":
      return <EventCard />;
    case "role":
      return role ? <RoleIcon role={role} /> : null;
    case "quiet":
      return <RaccoonNarrator />;
  }
}

/** A wobbly tile, a little off square, in a 48-unit box. */
const TILE = "M7 3.4C17 2.6 31 2.8 41.4 3.6C44.6 4 45 6.6 44.8 10C44.4 20 44.6 30 44.2 39.4C44 43 42 44.6 38.6 44.6C28 45 18 44.8 8.4 44.4C5 44.2 3.4 42.4 3.4 39C3.2 29 3 18 3.4 8.4C3.6 5 4.6 3.6 7 3.4Z";

/** One recap line's sticker; `quiet` is the raccoon of a round with nothing to list. Decorative. */
export function RecapSticker({ art, role }: { readonly art: RecapArt | "quiet"; readonly role?: RoleId | undefined }) {
  return (
    <span className={`recap-art recap-art--${art}`} aria-hidden="true">
      <svg className="recap-art__tile" viewBox="0 0 48 48" focusable="false">
        <path d={TILE} fill="url(#sk-hatch)" transform="translate(2.6 2.8)" />
        <path className="recap-art__fill" d={TILE} />
        <path d={TILE} fill="none" stroke="var(--ink)" strokeWidth="1.8" strokeLinejoin="round" />
      </svg>
      <span className="recap-art__glyph">{glyph(art, role)}</span>
    </span>
  );
}
