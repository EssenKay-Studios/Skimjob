// /dev/gallery: the alibi pop-up, the snapshot card on a 12-crook round (a raided Vault, a
// Lobby that rang with nobody in it, a "Shift change" card, 4 coins missing, your own grab)
// and the card's key, closed and open (design §10). No server.
import { BANK_JOB, type RoomId } from "@skimjob/content";
import type { PlayerId } from "@skimjob/engine";
import { useState } from "react";
import { AlibiPopup } from "../components/AlibiPopup";
import { CountdownBar } from "../components/Countdown";
import { Button } from "../components/Button";
import { CardKey, SnapshotCard } from "../components/SnapshotCard";
import { SketchFrame } from "../components/SketchFrame";
import { Underline } from "../components/Underline";
import type { SeatLook } from "../game/board";
import type { Snapshot, SnapshotRoom } from "../game/snapshot";

const NAMES = ["Sam", "Ava", "Ben", "Cleo", "Dev", "Eli", "Fay", "Gus", "Hal", "Ivy", "Jo", "Kit"];
const CREW: ReadonlyMap<PlayerId, SeatLook> = new Map(NAMES.map((name, i) => [`p${i + 1}`, { look: i, name, bot: false, tag: name.slice(0, 2) }]));
const ROOMS = (["rooftop", "security", "office", "managersOffice", "serverRoom", "lobby", "vault", "depositBoxes"] as const).map((id) => ({ id, name: BANK_JOB.rooms[id]!.name, coins: BANK_JOB.rooms[id]!.coins }));

const room = (id: RoomId, bell: SnapshotRoom["bell"], crooks: [number, "says" | "fact"][], extra: Partial<SnapshotRoom> = {}): SnapshotRoom => ({
  id,
  name: BANK_JOB.rooms[id]!.name,
  bell,
  kind: id === "rooftop" ? "cools" : id === "security" ? "silent" : "rings",
  raided: null,
  quiet: false,
  crooks: crooks.map(([seat, kind]) => ({ player: `p${seat}`, kind })),
  ...extra,
});
const SNAP: Snapshot = {
  round: 4,
  floors: [
    [room("rooftop", 0, [[3, "says"]])],
    [room("security", 0, [[2, "says"], [9, "says"]], { inside: 1 }), room("office", 2, [[1, "says"], [4, "says"]]), room("managersOffice", 1, [[5, "fact"]]), room("serverRoom", 3, [[6, "says"]])],
    [room("lobby", 1, [], { quiet: true })],
    [room("vault", 5, [[7, "says"], [8, "says"], [10, "fact"], [11, "says"], [12, "says"]], { raided: 3 }), room("depositBoxes", 2, [])],
  ],
  card: "shiftChange",
  taken: 11,
  missing: 4,
  mine: { room: "office", took: 2, duffel: 1, pocket: 1, seized: 0 },
};

export function AlibiSection() {
  const [open, setOpen] = useState(false);
  return (
    <SketchFrame as="section" seed="g-alibi" radius={16} shadow={0.5} className="g-section" aria-labelledby="g-alibi">
      <header className="g-section__head">
        <h3 id="g-alibi">
          <Underline seed="alibi">Alibis and the snapshot card</Underline>
        </h3>
        <p className="meta">design §10 · the pop-up, its countdown bar, a 12-crook card and the key</p>
      </header>
      <div className="g-row">
        <Button variant="secondary" seed="g-alibi-open" aria-haspopup="dialog" onClick={() => setOpen(true)}>
          Open the alibi pop-up
        </Button>
      </div>
      <AlibiPopup round={open ? 4 : null} rooms={ROOMS} mine={{ room: "vault", took: 3, putIn: 2 }} left={{ text: "0:14", share: 0.7 }} onPost={async () => setOpen(false)} />
      {/* The countdown bar (Countdown.tsx): the pop-up's clock, and the action button's stand-in once you've acted (#344). */}
      <div className="g-row">
        <CountdownBar left={{ text: "2:14", share: 0.45 }} label="round ends in" />
        <CountdownBar left={{ text: "0:09", share: 0.1 }} label="closes in" />
      </div>
      <SnapshotCard snap={SNAP} crew={CREW} me="p1" bulbs={BANK_JOB.alarm.bulbs} />
      <CardKey />
      <CardKey defaultOpen />
    </SketchFrame>
  );
}
