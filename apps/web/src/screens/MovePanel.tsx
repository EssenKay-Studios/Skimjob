// The move panel: for the room tapped on the bank, its coins, each in the duffel or
// your pocket (MoveForm), with previews (the bell bulbs they light, what the duffel
// adds to the share, "the bank may run short"). A move is final once locked in: then
// the panel shows what you took and the round's countdown. core §3.1; design §5.2, §15.6
import { useMemo, useState } from "react";
import type { Move, PlayerView, RoomId } from "@skimjob/engine";
import { Button } from "../components/Button";
import { MoveForm } from "../components/MoveForm";
import { SketchFrame } from "../components/SketchFrame";
import { Underline } from "../components/Underline";
import { CountdownBar } from "../components/Countdown";
import { useCountdown, useCountdownBar, type ClientCommand, type Reply } from "../game/useGame";
import { defaultRoom, justMissed, roomOptions, rulesetOfView, type Timer } from "../game/hud";
import { bagsOf, bellPreview, mayRunShort, shareEach } from "../game/move";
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
