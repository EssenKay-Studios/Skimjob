// The move being planned (docs/ui-style.md "Round-move panel"): the room tapped on the
// bank, its fixed coins and its bell, the two bags they go into, and Lock it in.
// Presentational: the game's MovePanel fills it from the player's view. core §3.1
import type { ReactNode } from "react";
import type { Bags } from "../game/move";
import { AlarmBell, type AlarmBellProps } from "./Bell";
import { Button } from "./Button";
import { CoinBags } from "./CoinBags";
import { Play } from "./icons";
import { SketchFrame } from "./SketchFrame";
import { Underline } from "./Underline";

export interface MoveFormProps {
  readonly round: number;
  /** The room tapped on the bank, with its coins per visitor; null until one is. */
  readonly room: { readonly name: string; readonly coins: number } | null;
  /** Time left to lock in, "1:24"; null while unknown or untimed. */
  readonly locksIn: string | null;
  readonly bags: Bags;
  readonly onBags: (bags: Bags) => void;
  /** The room's bell, with the bulbs your move would add. */
  readonly bell: AlarmBellProps | null;
  /** Above the coins: what the player must know or choose first. */
  readonly notes?: ReactNode;
  /** Under the coins. */
  readonly children?: ReactNode;
  /** Under the button: that the move is final, and what a miss does. */
  readonly final: string;
  readonly canLock: boolean;
  readonly onLock: () => void;
}

export function MoveForm({ round, room, locksIn, bags, onBags, bell, notes, children, final, canLock, onLock }: MoveFormProps) {
  return (
    <SketchFrame as="section" seed="game-move" radius={18} shadow={0.5} className="panel move" aria-labelledby="move-h">
      <div className="panel__head">
        <h2 id="move-h" className="panel__title">
          <Underline seed={`move-${round}`}>{`Round ${round} · ${room ? room.name : "Pick your room"}`}</Underline>
        </h2>
        {locksIn && <span className="meta">locks in {locksIn}</span>}
      </div>
      {notes}
      {/* design §15.6: rooms are picked on the bank only. */}
      {!room && <p className="hand move__empty">Tap a room on the bank.</p>}
      {room && (
        <div className="move__room">
          <span className="hand">{room.coins > 0 ? `${room.coins} ${room.coins === 1 ? "coin" : "coins"} here` : "No coins here"}</span>
          {bell && <AlarmBell {...bell} />}
        </div>
      )}
      {room && room.coins > 0 && <CoinBags key={room.name} bags={bags} onBags={onBags} />}
      {children}
      <div className="move__foot">
        <Button variant="primary" seed="lock" icon={<Play />} disabled={!canLock} onClick={onLock} className="move__lock">
          {room ? "Lock it in" : "Pick a room"}
        </Button>
        <p className="meta move__status" aria-live="polite">
          {final}
        </p>
      </div>
    </SketchFrame>
  );
}
