// The alibi pop-up (core §3.2): once every move is in, "Psst. Where were you?" Pick the room
// you say you were in (true or a lie; your real room is picked to start with) before the
// window's countdown runs out. One alibi a round, never changed. It has no close button: posting closes it, and it leaves on its own
// when the window ends, answered or not.
import type { RoomId } from "@skimjob/content";
import { useState, type CSSProperties } from "react";
import { RaccoonNarrator } from "../art/Raccoon";
import { RoomIcon } from "../art/RoomIcon";
import { ROOM_WALL, RoomInterior } from "../art/rooms";
import type { BankRoomId } from "../art/bankLayout";
import { Button } from "./Button";
import { CountdownBar, type CountdownLeft } from "./Countdown";
import { Lock } from "./icons";
import { InfoTip } from "./InfoTip";
import { DialogSheet } from "./Dialog";
import "./alibi.css";

export interface AlibiPopupProps {
  /** The round whose window is open and you haven't answered; null: closed. */
  readonly round: number | null;
  readonly rooms: readonly { readonly id: RoomId; readonly name: string; readonly coins: number }[];
  /** Your own round, private to you: your room, the coins you took and the ones you put in. */
  readonly mine: { readonly room: RoomId; readonly took: number; readonly putIn: number } | null;
  /** Time left in the window ("0:14") and its share of the whole, 0–1; null while unknown. */
  readonly left: CountdownLeft | null;
  readonly onPost: (round: number, room: RoomId) => Promise<void>;
}

const ART_W = 160;
const ART_H = 80;

/** Stays mounted while closed, so the browser can hand focus back to where it was. */
export function AlibiPopup({ round, rooms, mine, left, onPost }: AlibiPopupProps) {
  const [pick, setPick] = useState<{ round: number; room: RoomId } | null>(null);
  const [busy, setBusy] = useState(false);
  const said = pick && pick.round === round ? pick.room : mine?.room;
  const room = rooms.find((r) => r.id === said);
  return (
    // ponytail: no way to dismiss it but posting or the window ending (the owner's call); Esc and a tap outside do nothing.
    <DialogSheet open={round !== null} onClose={() => {}} seed="alibi" labelledBy="alibi-h">
      {round !== null && (
        <div className="alibi">
          <div className="alibi__head">
            <RaccoonNarrator size={52} />
            <div>
              <p className="meta">Round {round} alibi</p>
              <h2 id="alibi-h">Psst. Where were you?</h2>
            </div>
          </div>
          {left && <CountdownBar left={left} label="closes in" />}
          {mine && (
            <div className="only-you">
              <div className="only-you__body">
                <span className="only-you__who">
                  <Lock /> Only you
                </span>
                <span>
                  You were in the <b>{rooms.find((r) => r.id === mine.room)?.name}</b>: took <b className="num">{mine.took}</b>, put <b className="num">{mine.putIn}</b> in the duffel.
                </span>
              </div>
            </div>
          )}
          <div className="alibi__rooms" role="group" aria-label="Where you say you were">
            {rooms.map((r) => (
              <button key={r.id} type="button" className="alibi__tile" aria-pressed={room?.id === r.id} onClick={() => setPick({ round, room: r.id })}>
                <svg className="alibi__art" viewBox={`0 0 ${ART_W} ${ART_H}`} aria-hidden="true" style={{ "--wall": ROOM_WALL[r.id as BankRoomId] ?? "var(--art-wall-roof)" } as CSSProperties}>
                  <rect width={ART_W} height={ART_H} />
                  <RoomInterior id={r.id as BankRoomId} w={ART_W} h={ART_H} uid={`alibi-${r.id}`} />
                </svg>
                <span className="alibi__name">
                  <RoomIcon room={r.id as BankRoomId} size={20} />
                  {r.name}
                </span>
                <span className="alibi__note">
                  {r.coins === 0 ? "No coins" : `${r.coins} ${r.coins === 1 ? "coin" : "coins"}`}
                  {/* The room gives what the crew will see you put in. */}
                  {mine?.putIn === r.coins && <b className="alibi__fits">fits your {mine.putIn}</b>}
                </span>
              </button>
            ))}
          </div>
          {/* The tip comes after the tiles: the dialog focuses its first control as it opens, and a focused "i" opens its tip over them. */}
          <div className="alibi__foot panel__act">
            <Button
              variant="primary"
              seed="alibi-post"
              disabled={!room || busy}
              onClick={async () => {
                setBusy(true);
                await onPost(round, room!.id);
                setBusy(false);
              }}
            >
              {room ? `I was in the ${room.name}` : "Pick a room"}
            </Button>
            <InfoTip info={{ kind: "tip", id: "alibiPopup" }} />
          </div>
        </div>
      )}
    </DialogSheet>
  );
}
