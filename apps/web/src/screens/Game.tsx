// /game/:id: the game screen, mounted in the GameShell (design §15.6). HUD, seats,
// move panel, the alibi pop-up and the round's snapshot card (design §10), and the game-over ranking, all
// from the player's own view over the live channel, and the chat (M2-8b,
// GameChat.tsx) and the bank board (M2-9 art, figures from the view only: game/board.ts),
// the host strip (M2-13, GameHost.tsx) and (M2-11) the end-of-game reveal
// (components/Reveal.tsx, from `view.reveal.summary`).
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { PlayerView, RoomId } from "@skimjob/engine";
import { Button } from "../components/Button";
import { Chip } from "../components/Chip";
import { WantedStars } from "../components/Bell";
import { HonestyMeter } from "../components/HonestyMeter";
import { bagCoins, MoneyBag, safeCoins } from "../components/MoneyBag";
import { GameShell, type ShellPanel } from "../components/GameShell";
import { Bubble, Clock, EventCard, Star } from "../components/icons";
import { InfoTip, MoreInGame } from "../components/InfoTip";
import { BankCutaway } from "../art/BankCutaway";
import type { BankRoomId } from "../art/bankLayout";
import { CrookAvatar } from "../art/Crook";
import { AlibiPopup } from "../components/AlibiPopup";
import { CardKey, SnapshotCard } from "../components/SnapshotCard";
import { ownGrab, snapshotOf, snapshotRounds } from "../game/snapshot";
import { EndingNote, Reveal } from "../components/Reveal";
import { RulebookSheet } from "../components/Rulebook";
import { BustedSpot, JobDoneSpot } from "../art/Spots";
import { SketchFrame } from "../components/SketchFrame";
import { useToast } from "../components/Toast";
import { Underline } from "../components/Underline";
import { boardScene, seatLooks } from "../game/board";
import { recapOf, recapRound } from "../game/recap";
import { RoundRecap } from "../components/RoundRecap";
import { cardName, describeEvent, roomName } from "@skimjob/engine";
import {
  alibiDue,
  bankTotal,
  pocketOf,
  defaultRoom,
  jobOf,
  justMissed,
  namesOf,
  outcomeOf,
  phaseInfo,
  presenceInfo,
  roomOptions,
  seatsOf,
  skipInfo,
  type Presence,
  type Timer,
} from "../game/hud";
import { endingText } from "../game/reveal";
import { nextStep, type NextStep } from "../game/nextStep";
import { CountdownBar } from "../components/Countdown";
import { SkipButton } from "../components/SkipButton";
import { useCountdown, useCountdownBar, useGame, useNow, type ClientCommand, type Connection, type GameChannel, type Reply } from "../game/useGame";
import { api, ApiError, sentence, UNREACHABLE, type LobbyView } from "../api";
import { navigate } from "../router";
import { useGameChat } from "./GameChat";
import { MovePanel, type MoveDraft } from "./MovePanel";
import { GameHost, HostMenu } from "./GameHost";
import { GameMenu } from "../components/GameMenu";
import { GuidePopup, TeachingPopups } from "../components/TeachingPopup";
import { useGuide } from "../game/useGuide";
import { useTips, type TipsState } from "../game/useTips";
import { TopBar } from "./TopBar";
import "./game.css";

type Access = { kind: "checking" } | { kind: "ok"; dmNotices: boolean; game: LobbyView } | { kind: "lobby" } | { kind: "error"; title: string; text: string };

/** Before opening the socket: is this a started game you sit in? (The upgrade's own 401/404 can't be read by a browser.) */
function useAccess(id: string): Access {
  const [access, setAccess] = useState<Access>({ kind: "checking" });
  useEffect(() => {
    let live = true;
    api<LobbyView>("GET", `/games/${encodeURIComponent(id)}`).then(
      (game) =>
        live &&
        setAccess(game.status === "lobby" ? { kind: "lobby" } : { kind: "ok", dmNotices: game.settings.dmNotices !== false, game }),
      (e: unknown) => {
        if (!live) return;
        if (e instanceof ApiError && e.status === 401) return setAccess({ kind: "error", title: "Sign in first", text: "Join the crew from your invite link, then come back to this game." });
        if (e instanceof ApiError && e.status > 0 && e.status < 500) return setAccess({ kind: "error", title: "No job here", text: sentence(e.message) });
        setAccess({ kind: "error", title: "Can't reach the hideout", text: e instanceof ApiError ? e.message : UNREACHABLE });
      },
    );
    return () => {
      live = false;
    };
  }, [id]);
  return access;
}

export function Game({ id }: { id: string }) {
  const access = useAccess(id);
  const channel = useGame(id, access.kind === "ok");
  const toast = useToast();
  const tips = useTips();
  // Another sheet owns the screen: the alibi pop-up (one sheet at a time, §20.6). Then the guide's steps and the teaching pop-ups.
  const sheetOpen = channel.view !== null && alibiDue(channel.view) !== null;
  const guide = useGuide(id, channel.view, sheetOpen);
  const send = async (cmd: ClientCommand, done?: string): Promise<Reply> => {
    const r = await channel.send(cmd);
    if (!r.ok) toast(sentence(r.reason), "bad");
    else if (done) toast(done, "good");
    return r;
  };

  if (access.kind === "error" || access.kind === "lobby") {
    return (
      <div className="page">
        <GameTop connection={null} />
        <main>
          <SketchFrame as="section" seed="game-err" radius={20} tape tilt={-0.5} className="sheet game-msg enter-sheet" aria-labelledby="game-msg">
            <h1 id="game-msg">{access.kind === "lobby" ? "Not started yet" : access.title}</h1>
            <p>{access.kind === "lobby" ? "The host hasn't started this job. Wait in the lobby." : access.text}</p>
            <Button variant="primary" seed="game-err-go" onClick={() => navigate(access.kind === "lobby" ? `/lobby/${id}` : "/")}>
              {access.kind === "lobby" ? "Go to the lobby" : "Back to the start"}
            </Button>
          </SketchFrame>
        </main>
      </div>
    );
  }

  const view = channel.view;
  return (
    <div className="page">
      <GameTop
        connection={access.kind === "ok" ? channel.connection : null}
        tips={tips}
        view={view}
        host={access.kind === "ok" && access.game.youAreHost && view && view.phase.kind !== "ended" && view.phase.kind !== "aborted" ? <HostMenu gameId={id} game={access.game} view={view} control={channel.control} /> : null}
      />
      {view?.phase.kind === "aborted" ? (
        <main className="game">
          <SketchFrame as="section" seed="game-aborted" radius={20} tape tilt={-0.5} className="sheet game-msg enter-sheet" aria-labelledby="game-aborted-h">
            <h1 id="game-aborted-h">The host ended the game</h1>
            <p>Nobody wins and nothing is scored.</p>
            <Button variant="primary" seed="game-aborted-go" onClick={() => navigate("/")}>
              Back to the start
            </Button>
          </SketchFrame>
        </main>
      ) : !view ? (
        <main className="game" aria-busy="true">
          <SketchFrame seed="game-load" radius={20} className="sheet game-msg" aria-live="polite">
            <h1>Casing the joint…</h1>
            <p>Opening the game.</p>
          </SketchFrame>
        </main>
      ) : (
        <>
        <GuidePopup step={guide.step} place={guide.place} onGotIt={guide.gotIt} />
        {tips.me && <TeachingPopups view={view} me={tips.me} saving={tips.saving} held={sheetOpen || guide.step !== null} onTipsOff={() => tips.change(false)} />}
        <Board
          view={view}
          timers={channel.timers}
          offset={channel.offset}
          send={send}
          gameId={id}
          channel={channel}
          dmNotices={access.kind === "ok" && access.dmNotices}
          host={access.kind === "ok" ? access.game : null}
        />
        </>
      )}
    </div>
  );
}

function GameTop({ connection, tips, host, view }: { connection: Connection | null; tips?: TipsState; host?: ReactNode; view?: PlayerView | null }) {
  const label = connection === "reconnecting" ? "Reconnecting…" : connection === "connecting" ? "Connecting…" : connection === "signedOut" ? "Signed out" : null;
  return (
    <TopBar>
      <span aria-live="polite">{label && <Chip colour={connection === "signedOut" ? "var(--bad)" : "var(--gold)"}>{label}</Chip>}</span>
      {tips?.me && <GameMenu tips={tips.me.tips} busy={tips.saving} onChange={tips.change} view={view}>{host}</GameMenu>}
    </TopBar>
  );
}

interface BoardProps {
  readonly view: PlayerView;
  readonly timers: readonly Timer[];
  readonly offset: number;
  readonly send: (cmd: ClientCommand, done?: string) => Promise<Reply>;
}

/** The room tapped on the bank for the round being planned, not yet locked in, and the move's draft (MovePanel). */
interface Pick {
  readonly room: RoomId | null;
  readonly setRoom: (room: RoomId) => void;
  readonly draft: MoveDraft;
  readonly setDraft: (patch: Partial<MoveDraft>) => void;
}

const NO_DRAFT: MoveDraft = { pocket: 0, watch: null };

function Board({ view, timers, offset, send, gameId, channel, dmNotices, host }: BoardProps & { gameId: string; channel: GameChannel; dmNotices: boolean; host: LobbyView | null }) {
  const outcome = outcomeOf(view);
  const planning = view.phase.kind === "planning" ? view.phase.round : null;
  const skipShown = skipInfo(channel.control, view.me.id);
  // design §17.3: the same Skip in the top bar and, on phones, in the open sheet's head (the page behind it is inert).
  const skip = skipShown && <SkipButton skip={skipShown} onSkip={channel.sendSkip} />;
  const [picked, setPicked] = useState<{ round: number; room: RoomId } | null>(null);
  const [draft, setDraft] = useState<{ round: number; draft: MoveDraft } | null>(null);
  const pick: Pick = {
    room: (picked && picked.round === planning ? picked.room : null) ?? view.me.move?.room ?? null,
    setRoom: (room) => planning !== null && setPicked({ round: planning, room }),
    draft: draft && draft.round === planning ? draft.draft : NO_DRAFT,
    setDraft: (patch) => planning !== null && setDraft((d) => ({ round: planning, draft: { ...(d && d.round === planning ? d.draft : NO_DRAFT), ...patch } })),
  };
  const ctx = useMemo(() => ({ me: view.me.id, name: namesOf(view) }), [view]);
  // Every tip ends with "More in This game", which opens the rulebook; so does the Rules button.
  const [rules, setRules] = useState(false);
  const chat = useGameChat({ gameId, view, channel, dmNotices });
  const [open, setOpen] = useState<string | null>(null);
  const panels: readonly ShellPanel[] = [
    {
      id: "round",
      title: outcome ? "The result" : "This round",
      place: "right",
      tab: { icon: <Clock /> },
      node: (
        <div className="round">
          {host && <GameHost gameId={gameId} game={host} view={view} control={channel.control} />}
          {outcome ? (
            <>
              <GameOver view={view} />
              <RecapPanel view={view} />
            </>
          ) : (
            <Actions view={view} timers={timers} offset={offset} send={send} pick={pick} />
          )}
          {view.reveal && (
            <Reveal
              kept={new Map(view.reveal.summary.seats.map((s) => [s.player, s.stash - view.share]))}
              honesty={{ ...view.honesty, line: jobOf(view).honestyLine }}
              summary={view.reveal.summary} ctx={ctx} looks={seatLooks(view)} cards={new Map(snapshotRounds(view).map((r) => [r, snapshotOf(view, r)!]))} bulbs={jobOf(view).alarm.bulbs}
            />
          )}
        </div>
      ),
    },
    { id: "chat", title: "Chat", place: "left", tab: { icon: <Bubble />, badge: chat.unread }, node: chat.node },
    {
      id: "crew",
      title: "Crew",
      place: "left",
      tab: { icon: <Star /> },
      node: <Seats view={view} presence={channel.presence} offset={offset} />,
    },
  ];
  return (
    <MoreInGame.Provider value={() => setRules(true)}>
      <GameShell
        status={<GameHud view={view} timers={timers} offset={offset} skip={skip} />}
        sheetAction={skip}
        board={<BankBoard view={view} pick={planning !== null && !view.me.move ? pick : null} />}
        dock={
          outcome ? undefined : (
            <Dock
              step={nextStep(view, pick.room)}
              timers={timers}
              offset={offset}
              onAct={() => setOpen("round")}
            />
          )
        }
        panels={panels}
        open={open}
        onOpen={setOpen}
      />
      {/* design §10: the alibi pop-up, over whichever panel is open. */}
      <AlibiAsk view={view} timers={timers} offset={offset} send={send} />
      <RulebookSheet open={rules} onClose={() => setRules(false)} view={view} />
    </MoreInGame.Provider>
  );
}

/** The bottom bar on phones and tablets: the step's label, then its action button or, once done, its countdown. design §15.6 */
function Dock({ step, timers, offset, onAct }: { step: NextStep; timers: readonly Timer[]; offset: number; onAct: () => void }) {
  const left = useCountdownBar(timers, step.action ? null : (step.timer?.key ?? null), offset);
  return (
    <>
      <span className="hand shell__dock-label">{step.label}</span>
      {step.action ? (
        <>
          <span className="shell__fill" />
          <Button variant="primary" seed="dock-round" onClick={onAct}>
            {step.action.text}
          </Button>
        </>
      ) : left ? (
        <CountdownBar left={left} label={step.timer!.label} className="shell__dock-countdown" />
      ) : null}
    </>
  );
}

function GameHud({ view, timers, offset, skip }: { view: PlayerView; timers: readonly Timer[]; offset: number; skip: ReactNode }) {
  const phase = phaseInfo(view);
  const countdown = useCountdown(timers, phase.timerKey, offset);
  const { roundCap, honestyLine } = jobOf(view); // design §6.2, §7.5
  return (
    <Hud
      kicker={view.round > 0 ? `Round ${view.round} of ${roundCap}` : "Setting up"}
      title={phase.title}
      countdown={countdown && { ...countdown, label: phase.timerLabel }}
      skip={skip}
      pocket={pocketOf(view)}
      share={view.share}
      bank={{ left: view.bank, start: bankTotal(view) }}
      honesty={{ ...view.honesty, line: honestyLine }}
      wanted={{ stars: view.wanted, bust: bustOf(view) }}
      event={view.card && view.card.round === view.round ? { id: view.card.id, label: eventLabel(view) } : null}
    />
  );
}

interface HudProps {
  readonly kicker: string;
  readonly title: string;
  readonly countdown: { readonly label: string; readonly text: string; readonly paused?: boolean } | null;
  readonly skip?: ReactNode;
  /** Your kept coins (private, so only ever yours) and your public total. core §4 */
  readonly pocket: number;
  readonly share: number;
  readonly bank: { readonly left: number; readonly start: number };
  readonly honesty: { readonly reached: number; readonly taken: number; readonly line: number };
  readonly wanted: { readonly stars: number; readonly bust: number };
  readonly event?: { readonly id: string; readonly label: string } | null;
}

/** The status strip, from plain numbers (the gallery's round demo fills it with sample ones). */
export function Hud({ kicker, title, countdown, skip, pocket, share, bank, honesty, wanted, event }: HudProps) {
  return (
    <section className="hud" aria-label="Heist status">
      <div className="hud__phase">
        <p className="kicker hud__kicker">{kicker}</p>
        <h1 className="hud__title">{title}</h1>
        {countdown && (
          <p className="hud__timer">
            <span className="hud__clock" aria-hidden="true">
              <Clock />
            </span>
            <span className="hud__countdown">
              {countdown.label} <b className="num">{countdown.text}</b>
              {countdown.paused && " (the host paused the game)"}
            </span>
            {/* design §17.3: every person taps to skip the rest of this window. */}
            {skip}
          </p>
        )}
      </div>
      <div className="hud__stats">
        <div className="hud__bags">
          <MoneyBag
            className="hud__pocket"
            kind="pouch"
            name="Pocket"
            info={{ kind: "term", id: "pocket" }}
            value={pocket}
            coins={bagCoins(pocket)}
            label={`Your pocket: ${pocket} coins`}
          />
          <MoneyBag
            className="hud__share"
            kind="duffel"
            name="Share"
            info={{ kind: "term", id: "share" }}
            value={share}
            coins={bagCoins(share)}
            label={`Share: ${share} coins`}
          />
          {/* design §6.1: the bank's coins left, public; the safe empties as a share of the starting bank. */}
          <MoneyBag
            className="hud__bank"
            kind="safe"
            name="Bank"
            info={{ kind: "tip", id: "bank" }}
            value={bank.left}
            coins={safeCoins(bank.left, bank.start)}
            label={`Bank: ${bank.left} coins left`}
          />
        </div>
        <div className="hud__risk">
          {/* design §7.5: honesty against the line, public. */}
          <HonestyMeter {...honesty} />
          {/* design §5.4: Wanted stars, public; at the bust line the heist is busted (§5.5). */}
          <div className="hud__stat hud__wanted">
            <WantedStars stars={wanted.stars} max={wanted.bust} />
            <span className="meta">
              Wanted <InfoTip info={{ kind: "term", id: "wanted" }} untitled />
            </span>
          </div>
        </div>
      </div>
      {/* design §13, §15.6: this round's event, public, in a strip along the bottom; a tap opens its line (§20.4). */}
      {event && (
        <div className="hud__event">
          <InfoTip info={{ kind: "event", id: event.id }}>
            <span className="hud__event-icon" aria-hidden="true">
              <EventCard />
            </span>
            <span>
              <b>Event:</b> {event.label}
            </span>
          </InfoTip>
        </div>
      )}
    </section>
  );
}

/** Wanted stars that make a bust. design §5.5 */
const bustOf = (view: PlayerView) => jobOf(view).alarm.bustStars;

/** The event strip's text: the card's name, and a Lockdown's closed room. */
const eventLabel = (view: PlayerView) => `${cardName(view.card!.id)}${view.card!.room ? ` · ${roomName(view.card!.room)} closed` : ""}`;

/**
 * The main board: the bank cut away (M2-9 art). While planning, tap a room to
 * pick it (drives the move panel); afterwards it shows the round as your view
 * knows it: you, who you saw in your room, and alibi claims as dashed ghosts.
 */
function BankBoard({ view, pick }: { view: PlayerView; pick: Pick | null }) {
  const scene = boardScene(view, pick?.room ?? null);
  const names = useMemo(() => Object.fromEntries(roomOptions(view).map((o) => [o.id, o.name])), [view]);
  const caption =
    scene.round === 0
      ? "The job hasn't started."
      : scene.mode === "pick"
        ? view.me.move
          ? `Round ${scene.round}: you're locked in to the ${names[view.me.move.room] ?? roomName(view.me.move.room)}.`
          : scene.selected
          ? `Round ${scene.round}: you're heading for the ${names[scene.selected] ?? roomName(scene.selected)}. Tap another room to change.`
          : `Round ${scene.round}: tap a room to pick it.`
        : `Round ${scene.round} as you saw it. Dashed figures are alibi claims, true or not.`;
  return (
    <SketchFrame as="section" seed="game-bank" radius={18} shadow={0.5} className="board" aria-labelledby="board-h">
      <div className="board__head">
        <h2 id="board-h" className="panel__title">
          <Underline seed="board">The bank</Underline>
        </h2>
        <p className="meta board__caption" aria-live="polite">
          {caption}
        </p>
      </div>
      <BankCutaway
        className="board__bank"
        rooms={view.rooms}
        names={names}
        time={scene.time}
        alarm={view.wanted / bustOf(view)}
        selected={scene.selected}
        closed={scene.closed}
        taped={scene.taped}
        bells={scene.bells}
        bulbs={jobOf(view).alarm.bulbs}
        pile={view.bank / bankTotal(view)}
        occupants={scene.occupants}
        title={scene.mode === "pick" ? "The bank: pick a room" : `The bank in round ${scene.round}`}
        {...(pick ? { onRoomSelect: (r: BankRoomId) => pick.setRoom(r) } : {})}
      />
    </SketchFrame>
  );
}

/**
 * The crew: who has locked in or posted an alibi in the window now (public, owner 2 and 18 Nov) and
 * each person's presence, online now or last seen; bots show as bots. design §5.1
 */
function Seats({ view, presence, offset }: { view: PlayerView; presence: Presence | null; offset: number }) {
  const seats = seatsOf(view);
  const looks = seatLooks(view);
  const now = useNow(30_000) + offset;
  return (
    <SketchFrame as="section" seed="game-crew" radius={16} shadow={0.4} className="crew" aria-labelledby="crew-h">
      <div className="crew__head">
        <h2 id="crew-h" className="crew__title">
          The crew
        </h2>
      </div>
      <ul className="crew__list">
        {seats.map((s) => {
          const here = presenceInfo(s, presence, now);
          return (
            <li key={s.id} className={s.you ? "crew-seat is-you" : "crew-seat"}>
              <CrookAvatar
                name={`${s.name}${s.you ? " (you)" : ""}`}
                look={looks.get(s.id)?.look ?? 0}
                tag={looks.get(s.id)?.tag}
                size={44}
                bot={s.isBot}
                status={s.done ? "ready" : undefined}
                presence={here.kind === "online" ? "online" : here.kind === "seen" || here.kind === "never" ? "offline" : undefined}
              />
              <span className="crew-seat__name">
                {s.you ? "You" : s.name}
                {s.done && <span className="crew-seat__mark">{s.done}</span>}
                {here.text && !s.you && <span className={`crew-seat__here crew-seat__here--${here.kind}`}>{here.text}</span>}
              </span>
            </li>
          );
        })}
      </ul>
    </SketchFrame>
  );
}

function Actions({ view, timers, offset, send, pick }: BoardProps & { pick: Pick }) {
  const p = view.phase;
  return p.kind === "planning" ? (
    <>
      <MovePanel key={p.round} view={view} round={p.round} timers={timers} offset={offset} send={send} pick={pick} />
      <RecapPanel view={view} folded />
      <LatestCard view={view} />
    </>
  ) : (
    <>
      <RecapPanel view={view} />
      <LatestCard view={view} />
    </>
  );
}

/** design §10: the alibi pop-up while the round's window is open and you haven't answered (also on arriving late). */
function AlibiAsk({ view, timers, offset, send }: { view: PlayerView; timers: readonly Timer[]; offset: number; send: BoardProps["send"] }) {
  const round = alibiDue(view);
  const left = useCountdownBar(timers, round === null ? null : `alibi:${round}`, offset);
  const grab = round === null ? null : ownGrab(view, round);
  return (
    <AlibiPopup
      round={round}
      rooms={roomOptions(view)}
      mine={grab && { room: grab.room, took: grab.took, putIn: grab.duffel }}
      left={left}
      onPost={async (r, room) => void (await send({ type: "postAlibi", round: r, room }, "Alibi posted."))}
    />
  );
}

/** design §10: the latest round's snapshot card, from its alibi window's close until the next one's, and its key. */
function LatestCard({ view }: { view: PlayerView }) {
  const round = snapshotRounds(view).at(-1);
  const snap = round === undefined ? null : snapshotOf(view, round);
  if (!snap) return null;
  return (
    <>
      <SnapshotCard snap={snap} crew={seatLooks(view)} me={view.me.id} bulbs={jobOf(view).alarm.bulbs} />
      <CardKey />
    </>
  );
}

/**
 * design §15.6: "This round" from a round's resolution until the next planning (and at game over): what the
 * round did, as short drawn lines. While the next round is planned it folds into a closed "Last round" under the move.
 */
function RecapPanel({ view, folded = false }: { view: PlayerView; folded?: boolean }) {
  const round = recapRound(view);
  const lines = useMemo(() => (round === null ? [] : recapOf(view, round)), [view, round]);
  const crew = useMemo(() => seatLooks(view), [view]);
  if (round === null) return null;
  const { bulbs, bustStars } = jobOf(view).alarm;
  const list = <RoundRecap round={round} lines={lines} crew={crew} bulbs={bulbs} bustStars={bustStars} />;
  if (folded)
    return (
      <SketchFrame seed="game-recap-last" radius={16} shadow={0.4} className="panel">
        <details className="recap-last">
          <summary>Last round · Round {round}</summary>
          {list}
        </details>
      </SketchFrame>
    );
  // design §10: what comes next, when the crew waits on it.
  const next = view.phase.kind === "alibi" ? "The crew is saying where they were." : null;
  return (
    <SketchFrame as="section" seed="game-recap" radius={16} shadow={0.4} className="panel" aria-labelledby="recap-h">
      <h2 id="recap-h" className="panel__title">
        <Underline seed="recap">Round {round}: what happened</Underline>
      </h2>
      {next && (
        <p className="meta" aria-live="polite">
          {next}
        </p>
      )}
      {list}
    </SketchFrame>
  );
}

function GameOver({ view }: { view: PlayerView }) {
  const outcome = outcomeOf(view)!;
  const name = namesOf(view);
  const seats = new Map(seatsOf(view).map((s) => [s.id, s]));
  const looks = seatLooks(view);
  const won = outcome.result === "success";
  const ending = endingText(outcome);
  const end = view.ledger.find((x) => x.event.type === "gameEnded");
  return (
    <SketchFrame as="section" seed="game-over" radius={20} shadow={0.55} tape className={won ? "panel over" : "panel over is-busted"} aria-labelledby="over-h" data-ending={won ? "success" : outcome.reason}>
      <p className={won ? "over__stamp" : "over__stamp is-busted"} aria-hidden="true">
        {won ? "JOB DONE" : "BUSTED"}
      </p>
      {won ? <JobDoneSpot className="over__spot" look={seatLooks(view).get(outcome.winners[0] ?? view.me.id)?.look ?? 0} /> : <BustedSpot className="over__spot" look={seatLooks(view).get(view.me.id)?.look ?? 1} />}
      <h2 id="over-h" className="over__title">
        {won ? "The crew got away with it" : "The heist failed"}
      </h2>
      <EndingNote outcome={outcome} name={(id) => (id === view.me.id ? "You" : name(id))} />
      {end && <p>{describeEvent(end.event, { me: view.me.id, name })}</p>}
      <ol className="ranking" aria-label={ending.loss ? "Final ranking, marked as a loss" : "Final ranking"}>
        {outcome.ranking.map((r, i) => {
          const seat = seats.get(r.player);
          const winner = outcome.winners.includes(r.player);
          return (
            <li key={r.player} className={["ranking__row", winner && "is-winner", !won && !winner && "is-void", seat?.you && "is-you"].filter(Boolean).join(" ")}>
              <span className="ranking__pos num">{i + 1}</span>
              <CrookAvatar name={name(r.player)} look={looks.get(r.player)?.look ?? 0} tag={looks.get(r.player)?.tag} size={44} bot={seat?.isBot ?? false} expression={winner ? "smug" : won ? "neutral" : "caught"} />
              <span className="ranking__who">
                <b>{seat?.you ? "You" : name(r.player)}</b>
                {winner && <span className="meta ranking__badge">{ending.badge}</span>}
              </span>
              <span className="ranking__score">
                <b className="num">{r.stash}</b>
                <span className="meta">stash</span>
              </span>
              {winner && <Chip on>Winner</Chip>}
              {!winner && ending.loss && <span className="meta ranking__loss">Loss</span>}
            </li>
          );
        })}
      </ol>
      <Button variant="secondary" seed="over-home" onClick={() => navigate("/")}>
        Back to the start
      </Button>
    </SketchFrame>
  );
}
