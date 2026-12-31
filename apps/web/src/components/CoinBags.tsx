// The move's coins (docs/ui-style.md "Round-move panel"): the room's fixed coins,
// each in the crew duffel or your own pocket. Tap a coin to pick it up (it lifts),
// then tap the other bag to drop it there, or drag it. Mouse, touch and keyboard
// work the same. core §3.1
import { useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { moveCoin, type Bags } from "../game/move";
import { InfoTip } from "./InfoTip";
import { SketchFrame } from "./SketchFrame";

type Bag = keyof Bags;

/** A pointer must travel this far (px) before a press on a coin is a drag, not a tap. */
const DRAG_FROM = 6;

const BAG_NAME: Record<Bag, string> = { duffel: "the duffel", pocket: "your pocket" };

/** The coin picked up: which bag it is in, and which of its coins it is. */
interface Held {
  readonly from: Bag;
  readonly index: number;
}

function CoinButton({ bag, index, picked, onTap, onDrop }: { bag: Bag; index: number; picked: boolean; onTap: () => void; onDrop: () => void }) {
  const press = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const [offset, setOffset] = useState<{ x: number; y: number } | null>(null);
  const finish = (e: PointerEvent<HTMLButtonElement>) => {
    const drag = offset !== null;
    press.current = null;
    setOffset(null);
    if (!drag) return;
    dragged.current = true;
    const target = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el.hasAttribute("data-pile"))?.getAttribute("data-pile");
    if (target && target !== bag) onDrop();
  };
  return (
    <button
      type="button"
      className={`coin-btn${offset ? " is-dragging" : ""}${picked ? " is-picked" : ""}`}
      style={offset ? { translate: `${offset.x}px ${offset.y}px` } : undefined}
      aria-pressed={picked}
      aria-label={`Coin ${index + 1} in ${BAG_NAME[bag]}`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        dragged.current = false;
        press.current = { x: e.clientX, y: e.clientY };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const from = press.current;
        if (!from) return;
        const x = e.clientX - from.x;
        const y = e.clientY - from.y;
        if (offset || Math.hypot(x, y) > DRAG_FROM) setOffset({ x, y });
      }}
      onPointerUp={finish}
      onPointerCancel={() => {
        press.current = null;
        setOffset(null);
      }}
      onClick={() => {
        if (dragged.current) dragged.current = false;
        else onTap();
      }}
    >
      <i className="coin" />
    </button>
  );
}

/** The duffel or pocket, drawn small (the bags here, the snapshot card's duffel line). */
export function BagArt({ bag }: { bag: Bag }) {
  return bag === "duffel" ? (
    <svg width="34" height="27" viewBox="0 0 50 40" aria-hidden="true">
      <path d="M14 12c0-6 22-6 22 0" fill="none" stroke="var(--art-ink)" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M5 16c0-3 3-5 6-5h28c3 0 6 2 6 5l1 16c0 3-2 5-5 5H9c-3 0-5-2-5-5z" fill="var(--olive)" stroke="var(--art-ink)" strokeWidth="2" />
      <path d="M5 22h40" stroke="var(--art-ink)" strokeWidth="1.6" strokeDasharray="3 2" />
      <rect x="21" y="18" width="8" height="7" rx="1.5" fill="var(--gold)" stroke="var(--art-ink)" strokeWidth="1.4" />
    </svg>
  ) : (
    <svg width="34" height="27" viewBox="0 0 50 40" aria-hidden="true">
      <path d="M8 5h34v18c0 8-8 14-17 14S8 31 8 23z" fill="var(--clay)" stroke="var(--art-ink)" strokeWidth="2" />
      <path d="M8 11h34" stroke="var(--art-ink)" strokeWidth="1.6" />
      <path d="M12 15c4 2 22 2 26 0" fill="none" stroke="var(--art-ink)" strokeWidth="1.4" strokeDasharray="3 2" />
    </svg>
  );
}

interface BagBoxProps {
  readonly bag: Bag;
  readonly coins: number;
  readonly held: Held | null;
  readonly onTap: (index: number) => void;
  /** A coin dragged out of this bag onto the other one. */
  readonly onDragOut: () => void;
  /** The held coin, dropped in this bag. */
  readonly onDrop: () => void;
}

function BagBox({ bag, coins, held, onTap, onDragOut, onDrop }: BagBoxProps) {
  // The held coin may be dropped in the other bag.
  const open = held !== null && held.from !== bag;
  return (
    <SketchFrame
      seed={`bag-${bag}`}
      radius={12}
      shadow={0.35}
      fill={bag === "duffel" ? "var(--good-l)" : "var(--clay-l)"}
      className={`bag bag--${bag}`}
      data-pile={bag}
      onClick={(e: MouseEvent) => {
        if (open && !(e.target as Element).closest("button")) onDrop();
      }}
    >
      <div className="bag__head">
        <BagArt bag={bag} />
        <span className="hand bag__name">{bag === "duffel" ? "Duffel" : "Pocket"}</span>
        <b className="num bag__count" aria-label={`${coins} in ${BAG_NAME[bag]}`}>
          {coins}
        </b>
        <InfoTip info={{ kind: "tip", id: bag === "duffel" ? "moveDuffel" : "movePocket" }} />
      </div>
      <div className="bag__coins">
        {Array.from({ length: coins }, (_, i) => (
          <CoinButton key={i} bag={bag} index={i} picked={held?.from === bag && held.index === i} onTap={() => onTap(i)} onDrop={onDragOut} />
        ))}
        {open ? (
          <button type="button" className="coin-btn" aria-label={`Drop the coin in ${BAG_NAME[bag]}`} onClick={onDrop}>
            <i className="coin is-slot" />
          </button>
        ) : (
          coins === 0 && <span className="meta">Tap or drag a coin here</span>
        )}
      </div>
    </SketchFrame>
  );
}

export interface CoinBagsProps {
  /** The room's coins, split into the two bags. */
  readonly bags: Bags;
  /** A coin moved: the bags after it. */
  readonly onBags: (bags: Bags) => void;
}

/** The two bags the room's coins go into. */
export function CoinBags({ bags, onBags }: CoinBagsProps) {
  const [held, setHeld] = useState<Held | null>(null);
  const move = (from: Bag) => {
    setHeld(null);
    onBags(moveCoin(bags, from));
  };
  const box = (bag: Bag) => (
    <BagBox
      bag={bag}
      coins={bags[bag]}
      held={held}
      // A tap on a coin drops the held one in that coin's bag when it came from the other; otherwise it picks this coin up (or puts it down).
      onTap={(index) => {
        if (held && held.from !== bag) move(held.from);
        else setHeld(held?.index === index ? null : { from: bag, index });
      }}
      onDragOut={() => move(bag)}
      onDrop={() => held && move(held.from)}
    />
  );
  return (
    <div
      className="coin-bags"
      onKeyDown={(e: KeyboardEvent) => {
        if (e.key !== "Escape" || !held) return;
        // Esc puts the coin down; it doesn't also close the sheet the panel sits in.
        e.preventDefault();
        e.stopPropagation();
        setHeld(null);
      }}
    >
      <p className="meta coin-bags__hint" aria-live="polite">
        {held ? `Tap the ${held.from === "duffel" ? "Pocket" : "Duffel"} to drop it.` : "Tap a coin to pick it up, or drag it."}
      </p>
      <div className="coin-bags__bags">
        {box("duffel")}
        {box("pocket")}
      </div>
    </div>
  );
}
