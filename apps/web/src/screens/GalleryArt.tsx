// /dev/gallery: the M2-9 art (bank cutaway, room icons, crooks, spots), live.
import { useState, type ReactNode } from "react";
import { Segmented } from "../components/Segmented";
import { SketchFrame } from "../components/SketchFrame";
import { Underline } from "../components/Underline";
import { BANK_JOB } from "@skimjob/content";
import { BankCutaway, CORE_ROOMS, type BankOccupant, type RoomBell, type TimeOfDay } from "../art/BankCutaway";
import { BANK_ROOMS, BANK_ROOM_NAMES, type BankRoomId } from "../art/bankLayout";
import { CrookAvatar, CrookSvg } from "../art/Crook";
import { EXPRESSIONS } from "../art/crookLooks";
import { RoomIcon } from "../art/RoomIcon";
import { BustedSpot, EmptyFileSpot, JobDoneSpot, WaitingSpot } from "../art/Spots";
import "./gallery-art.css";

const CREW_NAMES = ["Mara", "Dez", "Lou", "Priya", "Otto", "Sam", "Ines", "Kofi", "Wren", "Bea", "Juno", "Tam"];

const TIERS = {
  small: CORE_ROOMS,
  mid: [...CORE_ROOMS, "depositBoxes", "serverRoom"],
  big: BANK_ROOMS,
} as const;

function ArtSection({ id, title, note, wide, children }: { id: string; title: string; note?: string; wide?: boolean; children: ReactNode }) {
  return (
    <SketchFrame as="section" seed={`g-${id}`} radius={16} shadow={0.5} className={wide ? "g-section g-section--wide" : "g-section"} aria-labelledby={`g-${id}`}>
      <header className="g-section__head">
        <h3 id={`g-${id}`}>
          <Underline seed={id}>{title}</Underline>
        </h3>
        {note && <p className="meta">{note}</p>}
      </header>
      {children}
    </SketchFrame>
  );
}

/** The cutaway with its knobs: crew size, time, layout, Wanted, Lockdown. */
export function BankSection() {
  const [tier, setTier] = useState<keyof typeof TIERS>("big");
  const [time, setTime] = useState<TimeOfDay>("day");
  const [layout, setLayout] = useState<"auto" | "wide" | "stacked">("auto");
  const [hot, setHot] = useState<"calm" | "hot">("calm");
  const [lock, setLock] = useState<"open" | "lockdown">("open");
  const [raid, setRaid] = useState<"none" | "raided" | "dark" | "reopened">("none");
  const [bells, setBells] = useState<"lit" | "preview" | "hidden">("lit");
  const [bank, setBank] = useState<"full" | "half" | "empty">("full");
  const [room, setRoom] = useState<BankRoomId | null>("vault");
  const rooms: readonly string[] = TIERS[tier];
  const crew = (seat: number, extra: Partial<BankOccupant> = {}): BankOccupant => ({ id: `p${seat}`, name: CREW_NAMES[seat]!, look: seat, ...extra });
  const occupants: Partial<Record<string, BankOccupant[]>> = {
    vault: [crew(0, { expression: "smug", sack: true }), crew(3, { expression: "nervous" })],
    lobby: [crew(1), crew(5, { bot: true }), crew(2, { ghost: true })],
    rooftop: [crew(4, { expression: "neutral" }), crew(2, { camera: true })],
    ...(rooms.includes("serverRoom") && { serverRoom: [crew(6, { bot: true, expression: "smug" })] }),
    ...(rooms.includes("managersOffice") && { managersOffice: [crew(9), crew(10, { expression: "smug" }), crew(11, { bot: true })] }),
  };
  const bell = (lit: number): RoomBell => (bells === "hidden" ? { lit, hidden: true } : bells === "preview" ? { lit, preview: 2 } : { lit });
  const bellRooms = Object.fromEntries(rooms.filter((r) => raid === "none" || r !== "depositBoxes").map((r, i) => [r, bell(i % BANK_JOB.alarm.bulbs)]));
  return (
    <ArtSection id="bank" title="Bank cutaway" note="M2-9, S4.1 · tap a room to select it · dashed crook = an alibi claim · blue, faded crook with a camera = seen on camera · Lockdown rooms can't be picked · a raided room is taped with a siren and no bell · the Vault's pile shrinks" wide>
      <div className="g-knobs">
        <Segmented
          seed="g-tier"
          label="Crew size"
          options={[
            { value: "small", label: "2–4" },
            { value: "mid", label: "5–8" },
            { value: "big", label: "9–12" },
          ]}
          value={tier}
          onChange={setTier}
        />
        <Segmented
          seed="g-time"
          label="Time"
          options={[
            { value: "day", label: "Day" },
            { value: "dusk", label: "Dusk" },
            { value: "night", label: "Night" },
          ]}
          value={time}
          onChange={setTime}
        />
        <Segmented
          seed="g-layout"
          label="Layout"
          options={[
            { value: "auto", label: "Auto" },
            { value: "wide", label: "Wide" },
            { value: "stacked", label: "Stacked" },
          ]}
          value={layout}
          onChange={setLayout}
        />
        <Segmented
          seed="g-wanted"
          label="Wanted"
          options={[
            { value: "calm", label: "0" },
            { value: "hot", label: "2" },
          ]}
          value={hot}
          onChange={setHot}
        />
        <Segmented
          seed="g-lock"
          label="Event"
          options={[
            { value: "open", label: "None" },
            { value: "lockdown", label: "Lockdown" },
          ]}
          value={lock}
          onChange={setLock}
        />
        <Segmented
          seed="g-raid"
          label="Raid"
          options={[
            { value: "none", label: "None" },
            { value: "raided", label: "Taped" },
            { value: "dark", label: "Power cut" },
            { value: "reopened", label: "Reopened" },
          ]}
          value={raid}
          onChange={setRaid}
        />
        <Segmented
          seed="g-bells"
          label="Bells"
          options={[
            { value: "lit", label: "Lit" },
            { value: "preview", label: "Preview" },
            { value: "hidden", label: "Hidden" },
          ]}
          value={bells}
          onChange={setBells}
        />
        <Segmented
          seed="g-pile"
          label="Bank"
          options={[
            { value: "full", label: "Full" },
            { value: "half", label: "Half" },
            { value: "empty", label: "Empty" },
          ]}
          value={bank}
          onChange={setBank}
        />
      </div>
      <div className="g-bank">
        <BankCutaway
          rooms={rooms}
          layout={layout}
          time={time}
          alarm={hot === "hot" ? 1 : 0}
          selected={room}
          onRoomSelect={(r) => setRoom((cur) => (cur === r ? null : r))}
          closed={lock === "lockdown" ? ["office"] : []}
          taped={raid === "raided" && rooms.includes("depositBoxes") ? { depositBoxes: BANK_JOB.alarm.tapedRounds } : {}}
          dark={raid === "dark" ? ["vault"] : []}
          reopened={raid === "reopened" && rooms.includes("depositBoxes") ? ["depositBoxes"] : []}
          bells={bellRooms}
          pile={bank === "full" ? 1 : bank === "half" ? 0.5 : 0}
          occupants={occupants}
        />
      </div>
      <p className="meta">Selected: {room ? BANK_ROOM_NAMES[room] : "none"}</p>
    </ArtSection>
  );
}

/** Room icons, crooks and spot art. */
export function ArtSections() {
  return (
    <>
      <ArtSection id="room-icons" title="Room icons" note="24-unit ink glyphs · on a colour blob for pickers">
        <div className="g-room-icons">
          {BANK_ROOMS.map((r, i) => (
            <figure key={r} className="g-room-icon">
              <span className="g-room-icon__blob" style={{ background: `color-mix(in srgb, var(--crew-${(i % 12) + 1}) 38%, var(--paper))` }}>
                <RoomIcon room={r} size={34} title={BANK_ROOM_NAMES[r]} />
              </span>
              <figcaption className="meta">{BANK_ROOM_NAMES[r]}</figcaption>
            </figure>
          ))}
        </div>
        <div className="g-row g-row--center">
          {BANK_ROOMS.map((r) => (
            <RoomIcon key={r} room={r} size={20} />
          ))}
          <span className="meta">20 px</span>
        </div>
      </ArtSection>

      <ArtSection id="crooks" title="Crook avatars" note="12 seats: 12 colours and 12 hat shapes (tell apart without colour) · initials tag · bot badge + antenna">
        <div className="g-crew">
          {CREW_NAMES.map((n, i) => (
            <figure key={n} className="g-crew__seat">
              <CrookAvatar name={n} look={i} size={48} bot={i === 5 || i === 11} />
              <figcaption className="meta">{n}</figcaption>
            </figure>
          ))}
        </div>
        <div className="g-row g-row--center">
          {EXPRESSIONS.map((e) => (
            <figure key={e} className="g-crew__seat">
              <CrookAvatar name="Mara" look={0} expression={e} size={60} />
              <figcaption className="meta">{e}</figcaption>
            </figure>
          ))}
        </div>
        <div className="g-row g-row--center">
          <CrookAvatar name="Dez" look={1} size={28} />
          <CrookAvatar name="Dez" look={1} size={36} status="ready" />
          <CrookAvatar name="Dez" look={1} size={44} status="away" />
          <CrookAvatar name="Bot Opportunist" look="Bot Opportunist" size={44} bot expression="smug" />
          <span className="meta">28 · 36 ready · 44 away · seeded bot</span>
        </div>
        <div className="g-row g-row--center">
          <CrookAvatar name="Mara" look={0} size={44} status="ready" presence="online" />
          <CrookAvatar name="Lou" look={2} size={44} presence="online" />
          <CrookAvatar name="Priya" look={3} size={44} status="ready" presence="offline" />
          <CrookAvatar name="Otto" look={4} size={44} presence="offline" />
          <CrookAvatar name="Bot Sam" look={5} size={44} bot status="ready" presence="online" />
          <span className="meta">seats: locked in (clay tick) · online (green dot) · offline, last seen (dashed dot) · a bot never shows online</span>
        </div>
      </ArtSection>

      <ArtSection id="figures" title="Crook figures" note="for the cutaway · name tag · sack · claimed (ghost, in the claimant's colour) · seen on camera">
        <div className="g-row g-row--center g-figures">
          {EXPRESSIONS.map((e, i) => (
            <CrookSvg key={e} name={`${CREW_NAMES[i]}`} look={i} expression={e} size={84} tag={CREW_NAMES[i]!.slice(0, 2)} />
          ))}
          <CrookSvg name="Otto with the loot" look={4} expression="smug" sack size={84} tag="Ot" />
          <CrookSvg name="Sam (bot)" look={5} bot size={84} tag="Sa" />
          <CrookSvg name="Ines, claimed" look={6} ghost size={84} tag="In" />
          <CrookSvg name="Kofi, on camera" look={7} camera size={84} tag="Ko" />
        </div>
      </ArtSection>

      <ArtSection id="spots" title="Spot illustrations" note="empty states · game over: job done / busted">
        <div className="g-spots">
          <figure>
            <WaitingSpot />
            <figcaption className="meta">Waiting for the crew</figcaption>
          </figure>
          <figure>
            <EmptyFileSpot />
            <figcaption className="meta">Nothing in the case file yet</figcaption>
          </figure>
          <figure>
            <JobDoneSpot />
            <figcaption className="meta">Job done (win)</figcaption>
          </figure>
          <figure>
            <BustedSpot />
            <figcaption className="meta">Busted (lose)</figcaption>
          </figure>
        </div>
      </ArtSection>
    </>
  );
}
