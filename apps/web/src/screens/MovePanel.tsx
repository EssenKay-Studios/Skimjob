// The move panel: for the room tapped on the bank, its coins, each in the duffel or
// your pocket (MoveForm), with previews (the bell bulbs they light, what the duffel
// adds to the share, "the bank may run short"). A move is final once locked in: then
// the panel shows what you took and the round's countdown. core §3.1; design §5.2, §15.6
import { useMemo, useState, type ReactNode } from "react";
import type { Move, PlayerView, RoomId } from "@skimjob/engine";
import { CrookAvatar } from "../art/Crook";
import { HIRED_HAND_LOOK } from "../art/crookLooks";
import { AlarmBell, type AlarmBellProps } from "../components/Bell";
import { Button } from "../components/Button";
import { CoinBags } from "../components/CoinBags";
import { Play } from "../components/icons";
import { SketchFrame } from "../components/SketchFrame";
import { Underline } from "../components/Underline";
import { CountdownBar } from "../components/Countdown";
import { useCountdown, useCountdownBar, type ClientCommand, type Reply } from "../game/useGame";
import { defaultRoom, justMissed, roomOptions, rulesetOfView, type Timer } from "../game/hud";
import { bagsOf, bellPreview, mayRunShort, shareEach, type Bags } from "../game/move";
import { roomName } from "@skimjob/engine";

export interface MovePanelProps {
  readonly view: PlayerView;
  readonly round: number;
  readonly timers: readonly Timer[];
  readonly offset: number;
  readonly send: (cmd: ClientCommand, done?: string) => Promise<Reply>;
  /**
   * The room tapped on the bank board for the round being planned, not yet locked in, and the move's draft. Both live
   * on the game screen, so closing the phone sheet to tap a room on the bank keeps the split.
   */
  readonly pick: { readonly room: RoomId | null; readonly draft: MoveDraft; readonly setDraft: (patch: Partial<MoveDraft>) => void };
}

/** The move being planned, before it is locked in. */
export interface MoveDraft {
  readonly pocket: number;
  readonly watch: RoomId | null;
}

export function MovePanel(props: MovePanelProps) {
  const mine = props.view.me.move;
  return mine ? <LockedMove {...props} move={mine} /> : <PlanMove {...props} />;
}

/** design §3.2: locked in, final: what you grabbed and the round's countdown, in place of the lock button. */
function LockedMove({ round, timers, offset, move }: MovePanelProps & { move: Move }) {
  const left = useCountdownBar(timers, `round:${round}`, offset);
  const room = roomName(move.room);
  const coins = move.duffel + move.pocket;
  return (
    <SketchFrame as="section" seed="game-move" radius={18} shadow={0.5} className="panel move" aria-labelledby="move-h">
      <div className="panel__head">
        <h2 id="move-h" className="panel__title">
          <Underline seed={`move-${round}`}>{`Round ${round} · ${room}`}</Underline>
        </h2>
      </div>
      <p className="hand move__done" role="status">
        {coins > 0 ? `Grabbed from ${room}: ${move.duffel} to the duffel, ${move.pocket} in your pocket.` : `Grabbed from ${room}: no coins here.`}
      </p>
      {left && (
        <div className="move__foot">
          <CountdownBar left={left} label="round ends in" />
        </div>
      )}
    </SketchFrame>
  );
}

function PlanMove({ view, round, timers, offset, send, pick }: MovePanelProps) {
  const options = useMemo(() => roomOptions(view), [view]);
  const { room } = pick;
  const { pocket, watch } = pick.draft;
  const [busy, setBusy] = useState(false);
  const countdown = useCountdown(timers, `round:${round}`, offset);
  const picked = options.find((o) => o.id === room) ?? null;
  const bags = bagsOf(picked?.coins ?? 0, pocket);
  const missed = justMissed(view);
  const move: Move | null = picked && picked.closed === null && (!picked.watcher || watch) ? { room: picked.id, ...bags, ...(picked.watcher && watch ? { watch } : {}) } : null;
  const preview = picked && picked.coins > 0 ? bellPreview(view, picked, picked.coins) : null;

  const lock = async () => {
    if (!move) return;
    setBusy(true);
    await send({ type: "submitMove", move }, "Locked in.");
    setBusy(false);
  };

  return (
    <MoveForm
      round={round}
      room={picked}
      locksIn={countdown?.text ?? null}
      bags={bags}
      onBags={(next) => pick.setDraft({ pocket: next.pocket })}
      bell={preview && { bulbs: preview.bulbs, lit: preview.lit ?? 0, preview: preview.adds }}
      canLock={move !== null && !busy}
      onLock={() => void lock()}
      // design §14 (owner, 19 Nov): an untimed game (Learn the game) has no deadline to miss.
      final={
        rulesetOfView(view).untimed
          ? "Your move is final once you lock it in. No clock: take your time."
          : `Your move is final once you lock it in. Miss the deadline and you lie low on the ${roomName(defaultRoom(view))}, taking nothing.`
      }
      notes={
        <>
          {missed && (
            <p className="move__missed" role="status">
              {`You missed round ${missed.round}: you lay low on the ${roomName(missed.room)}, taking nothing.`}
            </p>
          )}
          {/* design §3.2: computed from public information (the bank, the rooms in play, the crew size). */}
          {mayRunShort(view, options) && (
            <p className="move__short" role="status">
              The bank may run short this round: grabs can be cut ({view.bank} coins left).
            </p>
          )}
          {options
            .filter((o) => o.closed !== null)
            .map((o) => (
              <p key={o.id} className="meta">
                {o.name}: {o.closed}
              </p>
            ))}
          {picked?.watcher && (
            <div className="move__watch">
              <p className="meta">Which room do the cameras watch?</p>
              <div className="move__chips" role="group" aria-label="Room to watch">
                {options
                  .filter((o) => o.id !== picked.id)
                  .map((o) => (
                    <Button key={o.id} variant="toggle" seed={`watch-${o.id}`} pressed={watch === o.id} onClick={() => pick.setDraft({ watch: o.id })}>
                      {o.name}
                    </Button>
                  ))}
              </div>
            </div>
          )}
        </>
      }
    >
      {preview && (
        <>
          {/* design §5.3: the others' rings are unknown, so only your own are warned about. */}
          {preview.raid && <p className="move__warn">Your coins alone would ring past the last bulb: a raid, and you'd lose them.</p>}
          <p className="meta move__share" aria-live="polite">
            {bags.duffel > 0
              ? `Share is ${view.share}. Your ${bags.duffel} duffel ${bags.duffel === 1 ? "coin adds" : "coins add"} about ${Math.round(shareEach(view, bags.duffel) * 10) / 10} to each share.`
              : `Share is ${view.share}. Nothing from you goes to the share.`}
          </p>
        </>
      )}
    </MoveForm>
  );
}

interface MoveFormProps {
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

/** The move being planned: the room, its fixed coins in the two bags, and Lock it in. core §3.1 */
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

/** Your hired hands (small crews only): pick a room for each. A hired hand is a body that takes no coins. core §8 */
export function HiredHands({ rooms, hands, onPlace }: { rooms: readonly { readonly id: RoomId; readonly name: string }[]; hands: readonly (RoomId | null)[]; onPlace: (hand: number, room: RoomId) => void }) {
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
