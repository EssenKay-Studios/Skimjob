// Your hired hands in the move (small crews only): pick a room for each. A hired hand is a
// body: it counts in the room's head-count and lights a bulb, and takes no coins. core §8
import type { RoomId } from "@skimjob/content";
import { CrookAvatar } from "../art/Crook";
import { HIRED_HAND_LOOK } from "../art/crookLooks";
import { Button } from "./Button";

export interface HiredHandsProps {
  /** The open rooms. */
  readonly rooms: readonly { readonly id: RoomId; readonly name: string }[];
  /** Where each of your hired hands goes; null: not placed yet. */
  readonly hands: readonly (RoomId | null)[];
  readonly onPlace: (hand: number, room: RoomId) => void;
}

export function HiredHands({ rooms, hands, onPlace }: HiredHandsProps) {
  return hands.map((at, i) => {
    const name = hands.length === 1 ? "Your hired hand" : `Hired hand ${i + 1}`;
    return (
      <div key={i} className="move__watch">
        <div className="move__hand">
          <CrookAvatar name={name} look={HIRED_HAND_LOOK} tag="HH" size={40} />
          <div>
            <p className="hand">{name}</p>
            <p className="meta">One more body in a room. Takes no coins.</p>
          </div>
        </div>
        <div className="move__chips" role="group" aria-label={`Room for ${name.toLowerCase()}`}>
          {rooms.map((r) => (
            <Button key={r.id} variant="toggle" seed={`hand-${i}-${r.id}`} pressed={at === r.id} onClick={() => onPlace(i, r.id)}>
              {r.name}
            </Button>
          ))}
        </div>
      </div>
    );
  });
}
