// The move panel: for the room tapped on the bank, grab coins, drag each coin
// into the duffel or your pocket, with previews (the bell bulbs your grab lights,
// what the duffel adds to the share, "the bank may run short"). A move is final
// once locked in: then the panel shows what you grabbed and the round's
// countdown. design §3.2, §5.2, §15.6; mockup 1b
import { useMemo, useState } from "react";
import type { Move, PlayerView, RoomId } from "@skimjob/engine";
import { AlarmBell } from "../components/Bell";
import { CoinBags } from "../components/CoinBags";
import { Button } from "../components/Button";
import { Play } from "../components/icons";
import { SketchFrame } from "../components/SketchFrame";
import { Underline } from "../components/Underline";
import { CountdownBar } from "../components/Countdown";
import { useCountdown, useCountdownBar, type ClientCommand, type Reply } from "../game/useGame";
import { defaultRoom, justMissed, roomOptions, rulesetOfView, type Timer } from "../game/hud";
import { bagsOf, bellPreview, grabOf, mayRunShort, shareEach } from "../game/move";
import { roomName } from "@skimjob/engine";

export interface MovePanelProps {
  readonly view: PlayerView;
  readonly round: number;
  readonly timers: readonly Timer[];
  readonly offset: number;
  readonly send: (cmd: ClientCommand, done?: string) => Promise<Reply>;
  /**
   * The room tapped on the bank board for the round being planned, not yet locked in, and the move's draft. Both live
   * on the game screen, so closing the phone sheet to tap a room on the bank keeps the coins picked.
   */
  readonly pick: { readonly room: RoomId | null; readonly draft: MoveDraft; readonly setDraft: (patch: Partial<MoveDraft>) => void };
}

/** The move being planned, before it is locked in. */
export interface MoveDraft {
  /** Coins asked for (the grab is capped at the room's limit). */
  readonly wanted: number;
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
  const { wanted, pocket, watch } = pick.draft;
  const [busy, setBusy] = useState(false);
  const countdown = useCountdown(timers, `round:${round}`, offset);
  const picked = options.find((o) => o.id === room) ?? null;
  const grab = picked ? grabOf(picked.coins, wanted) : 0;
  const bags = bagsOf(grab, pocket);
  const missed = justMissed(view);
  // design §3.2: a coin room needs at least 1 coin in a bag to lock in.
  const move: Move | null = picked && picked.closed === null && (picked.coins === 0 || grab > 0) && (!picked.watcher || watch) ? { room: picked.id, duffel: bags.duffel, pocket: bags.pocket, ...(picked.watcher && watch ? { watch } : {}) } : null;
  const preview = picked && picked.coins > 0 ? bellPreview(view, picked, grab) : null;

  const lock = async () => {
    if (!move) return;
    setBusy(true);
    // design §3.2: the grab is the coins in the two bags.
    await send({ type: "submitMove", move }, "Locked in.");
    setBusy(false);
  };

  return (
    <SketchFrame as="section" seed="game-move" radius={18} shadow={0.5} className="panel move" aria-labelledby="move-h">
      <div className="panel__head">
        <h2 id="move-h" className="panel__title">
          <Underline seed={`move-${round}`}>{`Round ${round} · ${picked ? picked.name : "Pick your room"}`}</Underline>
        </h2>
        {countdown && <span className="meta">locks in {countdown.text}</span>}
      </div>
      {missed && (
        <p className="move__missed" role="status">
          {`You missed round ${missed.round}: you lay low on the ${roomName(missed.room)}, grabbing nothing.`}
        </p>
      )}
      {/* design §3.2: computed from public information (the bank, the rooms in play, the crew size). */}
      {mayRunShort(view, options) && (
        <p className="move__short" role="status">
          The bank may run short this round: grabs can be cut ({view.bank} coins left).
        </p>
      )}
      {/* design §3.2, §15.6: rooms are picked on the bank only. */}
      {!picked && <p className="hand move__empty">Tap a room on the bank.</p>}
      {options.filter((o) => o.closed !== null).map((o) => (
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
      {picked && picked.coins === 0 && <p className="meta">No coins to grab here.</p>}
      {picked && preview && (
        <>
          <CoinBags
            key={picked.id}
            limit={picked.coins}
            bags={bags}
            onBags={(next) => {
              pick.setDraft({ wanted: next.duffel + next.pocket, pocket: next.pocket });
            }}
            bell={<AlarmBell bulbs={preview.bulbs} lit={preview.lit ?? 0} preview={preview.adds} />}
          />
          {/* design §5.3: the others' rings are unknown, so only your own grab is warned about. */}
          {preview.raid && grab > 0 && <p className="move__warn">Your grab alone would ring past the last bulb: a raid, and you'd lose the grab.</p>}
          <p className="meta move__share" aria-live="polite">
            {bags.duffel > 0
              ? `Share is ${view.share}. Your ${bags.duffel} duffel ${bags.duffel === 1 ? "coin adds" : "coins add"} about ${Math.round(shareEach(view, bags.duffel) * 10) / 10} to each share.`
              : `Share is ${view.share}. Nothing from you goes to the share.`}
          </p>
        </>
      )}
      <div className="move__foot">
        <Button variant="primary" seed="lock" icon={<Play />} disabled={!move || busy} onClick={lock} className="move__lock">
          {picked ? `Grab from ${picked.name}` : "Pick a room"}
        </Button>
        <p className="meta move__status" aria-live="polite">
          {/* design §14 (owner, 19 Nov): an untimed game (Learn the game) has no deadline to miss. */}
          {rulesetOfView(view).untimed
            ? "Your move is final once you lock it in. No clock: take your time."
            : `Your move is final once you lock it in. Miss the deadline and you lie low on the ${roomName(defaultRoom(view))}, grabbing nothing.`}
        </p>
      </div>
    </SketchFrame>
  );
}
