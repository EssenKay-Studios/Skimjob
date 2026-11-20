// /game/:id: the game screen, mounted in the GameShell (design §15.6). HUD, seats,
// move panel, the alibi pop-up and the round's snapshot card (design §10), ledger and case file, and the game-over ranking, all
// from the player's own view over the live channel, and the chat (M2-8b,
// GameChat.tsx), meetings and votes (M2-7, Meetings.tsx) and the bank board
// (M2-9 art, figures from the view only: game/board.ts), and (M2-10) the
// ledger / case file sheet, the "While you were away" recap and the private
// notes and pins (game/notes.ts), the host strip (M2-13, GameHost.tsx) and
// (M2-11) the end-of-game reveal (components/Reveal.tsx, from `view.reveal.summary`).
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { caseData, MEETING_TITLE, type CaseData, type PlayerView, type RoomId } from "@skimjob/engine";
import { Button } from "../components/Button";
import { Chip } from "../components/Chip";
import { WantedStars } from "../components/Bell";
import { HonestyMeter } from "../components/HonestyMeter";
import { bagCoins, MoneyBag, safeCoins } from "../components/MoneyBag";
import { GameShell, type ShellPanel } from "../components/GameShell";
import { Bubble, Clock, EventCard, Evidence, Star } from "../components/icons";
import { InfoTip, MoreInGame } from "../components/InfoTip";
import { BankCutaway } from "../art/BankCutaway";
import type { BankRoomId } from "../art/bankLayout";
import { CrookAvatar } from "../art/Crook";
import { AlibiPopup } from "../components/AlibiPopup";
import { CardKey, SnapshotCard } from "../components/SnapshotCard";
import { myMarks, snapshotOf, snapshotRounds } from "../game/snapshot";
import { EndingNote, Reveal } from "../components/Reveal";
import { RulebookSheet } from "../components/Rulebook";
import { AwayRecap } from "../components/AwayRecap";
import { CaseBoard } from "../components/CaseBoard";
import { useAwayRecap, usePins, useSeatNotes, type NotesLoad } from "../game/notes";
import type { DescribeContext } from "@skimjob/engine";
import { BustedSpot, JobDoneSpot } from "../art/Spots";
import { SketchFrame } from "../components/SketchFrame";
import { useToast } from "../components/Toast";
import { Underline } from "../components/Underline";
import { boardScene, seatLooks } from "../game/board";
import { recapOf, recapRound } from "../game/recap";
import { RoundRecap } from "../components/RoundRecap";
import { cardName, describeEvent, roleName, roomName } from "@skimjob/engine";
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
import { shareableEntries } from "../game/chat";
import { withSharedEvidence } from "../game/caseBoard";
import { openMeetingOf, slotText } from "../game/meeting";
import { nextStep, type NextStep } from "../game/nextStep";
import { CountdownBar } from "../components/Countdown";
import { SkipButton } from "../components/SkipButton";
import { ClaimRole, DecidingPanel, MeetingNow, MeetingsPanel, ResultDialog, resultCardOf, RoleCard, type VoteDialog } from "./Meetings";
import { useCountdown, useCountdownBar, useGame, useNow, type ClientCommand, type Connection, type GameChannel, type Reply } from "../game/useGame";
import { api, ApiError, sentence, UNREACHABLE, type LobbyView } from "../api";
import { navigate } from "../router";
import { useGameChat } from "./GameChat";
import { MovePanel, type MoveDraft } from "./MovePanel";
import { GameHost, HostMenu } from "./GameHost";
import { GameMenu } from "../components/GameMenu";
import { GuidePopup, TeachingPopups } from "../components/TeachingPopup";
import { useGuide } from "../game/useGuide";
import { type RoleIntro, useRoleIntro } from "../game/useRoleIntro";
import { RoleCardDialog } from "../components/RoleCard";
import { useTips, type TipsState } from "../game/useTips";
import { TopBar } from "./TopBar";
import "./game.css";

type Access = { kind: "checking" } | { kind: "ok"; autoMeetings: boolean; dmNotices: boolean; game: LobbyView } | { kind: "lobby" } | { kind: "error"; title: string; text: string };

/** Before opening the socket: is this a started game you sit in? (The upgrade's own 401/404 can't be read by a browser.) */
function useAccess(id: string): Access {
  const [access, setAccess] = useState<Access>({ kind: "checking" });
  useEffect(() => {
    let live = true;
    api<LobbyView>("GET", `/games/${encodeURIComponent(id)}`).then(
      (game) =>
        live &&
        setAccess(game.status === "lobby" ? { kind: "lobby" } : { kind: "ok", autoMeetings: game.autoMeetings !== false, dmNotices: game.settings.dmNotices !== false, game }),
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
  // The meeting result card you closed; the card and the teaching pop-ups (one sheet at a time, §20.6) both read it.
  const [cardDismissed, setCardDismissed] = useState<string | null>(null);
  const access = useAccess(id);
  const channel = useGame(id, access.kind === "ok");
  const toast = useToast();
  const tips = useTips();
  // Another sheet owns the screen: a meeting's result card or the alibi pop-up (one sheet at a time, §20.6).
  const sheetOpen = channel.view !== null && (resultCardOf(channel.view, cardDismissed) !== null || alibiDue(channel.view) !== null);
  // Your role card opens first at the start of a game (owner, 19 Nov), then the guide's steps and the teaching pop-ups.
  const roleIntro = useRoleIntro(id, channel.view, tips.me, sheetOpen);
  const guide = useGuide(id, channel.view, sheetOpen || roleIntro.open);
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
        {tips.me && <TeachingPopups view={view} me={tips.me} saving={tips.saving} held={sheetOpen || roleIntro.open || guide.step !== null} onTipsOff={() => tips.change(false)} />}
        <Board
          view={view}
          timers={channel.timers}
          offset={channel.offset}
          send={send}
          autoMeetings={access.kind === "ok" ? access.autoMeetings : true}
          gameId={id}
          channel={channel}
          dmNotices={access.kind === "ok" && access.dmNotices}
          host={access.kind === "ok" ? access.game : null}
          cardDismissed={cardDismissed}
          onCardDismiss={setCardDismissed}
          roleIntro={roleIntro}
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
  /** Meetings open by themselves when due (no slot proposals). design §9.4 */
  readonly autoMeetings: boolean;
}

/** The room tapped on the bank for the round being planned, not yet locked in, and the move's draft (MovePanel). */
interface Pick {
  readonly room: RoomId | null;
  readonly setRoom: (room: RoomId) => void;
  readonly draft: MoveDraft;
  readonly setDraft: (patch: Partial<MoveDraft>) => void;
}

const NO_DRAFT: MoveDraft = { wanted: 0, pocket: 0, watch: null, powerRooms: [], powerPlayer: null };

function Board({ view, timers, offset, send, autoMeetings, gameId, channel, dmNotices, host, cardDismissed, onCardDismiss, roleIntro }: BoardProps & { gameId: string; channel: GameChannel; dmNotices: boolean; host: LobbyView | null; cardDismissed: string | null; onCardDismiss: (meetingId: string) => void; roleIntro: RoleIntro }) {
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
  const ctx = useMemo(() => ({ me: view.me.id, name: namesOf(view), slot: slotText }), [view]);
  // design §15.3: your private pins, kept per seat on the server (the recap lives in `Away`).
  // One GET /notes per game page, shared by the recap and the pins.
  const notes = useSeatNotes(gameId);
  const pins = usePins(gameId, notes);
  // design §15.4: the case board, worked out by the engine from your own view (the bots read the same board).
  // Owner, 19 Nov: evidence shared to you in chat joins the board as its own lead.
  const caseBoard = useMemo(() => withSharedEvidence(caseData(view, slotText), channel.chat.messages, view.me.id, ctx), [view, channel.chat.messages, ctx]);
  const shareable = useMemo(() => new Set(shareableEntries(view).map((e) => e.seq)), [view]);
  const sendChat = channel.sendChat;
  const share = useCallback(async (seq: number) => {
    const r = await sendChat({ to: null, evidence: seq });
    return r.ok ? null : r.reason;
  }, [sendChat]);
  // Every tip ends with "More in This game", which opens the rulebook; so does the Rules button.
  const [rules, setRules] = useState(false);
  const chat = useGameChat({ gameId, view, channel, dmNotices });
  const [open, setOpen] = useState<string | null>(null);
  // design §15.6: nothing opens by itself; the vote dialog opens from a "Vote now" button (the meeting it was opened for).
  const [voteFor, setVoteFor] = useState<string | null>(null);
  const vote = { open: voteFor !== null && voteFor === openMeetingOf(view)?.meetingId, show: () => setVoteFor(openMeetingOf(view)?.meetingId ?? null), hide: () => setVoteFor(null) };
  // design §11.1: a move power is used in your move, so the role card's "Use power" brings up This round at the move panel (on phones that sheet replaces Crew).
  const [toMove, setToMove] = useState(0);
  useEffect(() => {
    if (toMove) document.getElementById("move-h")?.scrollIntoView({ block: "center" });
  }, [toMove]);
  const toMovePanel = () => {
    setOpen("round");
    setToMove((n) => n + 1);
  };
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
            <Actions view={view} timers={timers} offset={offset} send={send} autoMeetings={autoMeetings} pick={pick} vote={vote} />
          )}
          {view.reveal && <Reveal summary={view.reveal.summary} ctx={ctx} looks={seatLooks(view)} marks={myMarks(view)} cards={new Map(snapshotRounds(view).map((r) => [r, snapshotOf(view, r)!]))} bulbs={jobOf(view).alarm.bulbs} />}
        </div>
      ),
    },
    { id: "case", title: "Case", place: "left", tab: { icon: <Evidence /> }, node: (
        <CaseBoard
          data={caseBoard}
          me={view.me.id}
          crew={seatLooks(view)}
          pins={pins}
          shareable={shareable}
          share={share}
          honesty={{ ...view.honesty, line: jobOf(view).honestyLine }}
          card={(r) => (
            <>
              <RoundCard view={view} send={send} round={r} title={`Round ${r}`} board={caseBoard} />
              <CardKey />
            </>
          )}
        />
      ),
    },
    { id: "chat", title: "Chat", place: "left", tab: { icon: <Bubble />, badge: chat.unread }, node: chat.node },
    {
      id: "crew",
      title: "Crew",
      place: "left",
      tab: { icon: <Star /> },
      // The crew, then your role section (design §11, §15.6).
      node: (
        <div className="crew-panel">
          <Seats view={view} presence={channel.presence} offset={offset} />
          <RoleCard view={view} send={send} toMove={toMovePanel} />
        </div>
      ),
    },
  ];
  return (
    <MoreInGame.Provider value={() => setRules(true)}>
      <div className="game-away">
        <Away gameId={gameId} view={view} ctx={ctx} notes={notes} />
      </div>
      <GameShell
        status={<Hud view={view} timers={timers} offset={offset} hostPaused={channel.control.pausedAt !== null} skip={skip} />}
        sheetAction={skip}
        board={<BankBoard view={view} pick={planning !== null && !view.me.move ? pick : null} />}
        dock={
          outcome ? undefined : (
            <Dock
              step={nextStep(view, pick.room)}
              timers={timers}
              offset={offset}
              onAct={(opens) => {
                setOpen("round");
                if (opens === "vote") vote.show();
              }}
            />
          )
        }
        panels={panels}
        open={open}
        onOpen={setOpen}
      />
      {/* design §10: the alibi pop-up, over whichever panel is open. */}
      <AlibiAsk view={view} timers={timers} offset={offset} send={send} />
      {/* design §9.6: the meeting's result card is a dialog of its own, so it shows whichever panel is open. */}
      <ResultDialog view={view} pins={pins} dismissed={cardDismissed} onDismiss={onCardDismiss} />
      <RulebookSheet open={rules} onClose={() => setRules(false)} view={view} />
      {/* Owner, 19 Nov: your role card opens by itself at the start of the game. */}
      <RoleCardDialog view={view} open={roleIntro.open} onClose={roleIntro.close} toMove={toMovePanel} send={send} claim={<ClaimRole view={view} send={send} />} />
    </MoreInGame.Provider>
  );
}

/** The bottom bar on phones and tablets: the step's label, then its action button or, once done, its countdown. design §15.6 */
function Dock({ step, timers, offset, onAct }: { step: NextStep; timers: readonly Timer[]; offset: number; onAct: (opens: "round" | "vote") => void }) {
  const left = useCountdownBar(timers, step.action ? null : (step.timer?.key ?? null), offset);
  return (
    <>
      <span className="hand shell__dock-label">{step.label}</span>
      {step.action ? (
        <>
          <span className="shell__fill" />
          <Button variant="primary" seed="dock-round" onClick={() => onAct(step.action!.opens)}>
            {step.action.text}
          </Button>
        </>
      ) : left ? (
        <CountdownBar left={left} label={step.timer!.label} className="shell__dock-countdown" />
      ) : null}
    </>
  );
}

/** design §13: the recap on return. Its own component, so following the view never re-renders the whole screen. */
function Away({ gameId, view, ctx, notes }: { gameId: string; view: PlayerView; ctx: DescribeContext; notes: NotesLoad }) {
  const away = useAwayRecap(gameId, view, ctx, notes);
  return <AwayRecap lines={away.lines} onDismiss={away.dismiss} />;
}

function Hud({ view, timers, offset, hostPaused, skip }: { view: PlayerView; timers: readonly Timer[]; offset: number; hostPaused: boolean; skip: ReactNode }) {
  const phase = phaseInfo(view);
  const countdown = useCountdown(timers, phase.timerKey, offset);
  const emergency = view.pendingEmergency;
  const emergencyIn = useCountdown(timers, emergency ? `openMeeting:${emergency.meetingId}` : null, offset);
  const bust = bustOf(view);
  const { roundCap, honestyLine } = jobOf(view); // design §6.2, §7.5
  return (
    <section className="hud" aria-label="Heist status">
      <div className="hud__phase">
        <p className="kicker hud__kicker">
          {view.round > 0 ? `Round ${view.round} of ${roundCap}` : "Setting up"}
        </p>
        <h1 className="hud__title">{phase.title}</h1>
        {countdown && (
          <p className="hud__timer">
            <span className="hud__clock" aria-hidden="true">
              <Clock />
            </span>
            <span className="hud__countdown">
              {phase.timerLabel} <b className="num">{countdown.text}</b>
              {countdown.paused && (hostPaused ? " (the host paused the game)" : " (paused for the meeting)")}
            </span>
            {/* design §17.3: every person taps to skip the rest of this window. */}
            {skip}
          </p>
        )}
        {emergency && emergencyIn && (
          <p className="hud__alert">
            Emergency meeting in <b className="num">{emergencyIn.text}</b>
          </p>
        )}
      </div>
      <div className="hud__stats">
        <div className="hud__bags">
          {/* design §7: your pocket (your stash above the share) is private, so this is only ever yours (owner, 19 Nov). */}
          <MoneyBag
            className="hud__pocket"
            kind="pouch"
            name="Pocket"
            info={{ kind: "term", id: "pocket" }}
            value={pocketOf(view)}
            coins={bagCoins(pocketOf(view))}
            label={`Your pocket: ${pocketOf(view)} coins`}
          />
          {/* design §7.3: the share is public. */}
          <MoneyBag
            className="hud__share"
            kind="duffel"
            name="Share"
            info={{ kind: "term", id: "share" }}
            value={view.share}
            coins={bagCoins(view.share)}
            label={`Share: ${view.share} coins`}
          />
          {/* design §6.1: the bank's coins left, public; the safe empties as a share of the starting bank. */}
          <MoneyBag
            className="hud__bank"
            kind="safe"
            name="Bank"
            info={{ kind: "tip", id: "bank" }}
            value={view.bank}
            coins={safeCoins(view.bank, bankTotal(view))}
            label={`Bank: ${view.bank} coins left`}
          />
        </div>
        <div className="hud__risk">
          {/* design §7.5: honesty against the line, public. */}
          <HonestyMeter reached={view.honesty.reached} taken={view.honesty.taken} line={honestyLine} />
          {/* design §5.4: Wanted stars, public; at the bust line the heist is busted (§5.5). */}
          <div className="hud__stat hud__wanted">
            <WantedStars stars={view.wanted} max={bust} />
            <span className="meta">
              Wanted <InfoTip info={{ kind: "term", id: "wanted" }} />
            </span>
          </div>
        </div>
      </div>
      {/* design §13, §15.6: this round's event, public, in a strip along the bottom; a tap opens its line (§20.4). */}
      {view.card && view.card.round === view.round && (
        <div className="hud__event">
          <InfoTip info={{ kind: "event", id: view.card.id }}>
            <span className="hud__event-icon" aria-hidden="true">
              <EventCard />
            </span>
            <span>
              <b>Event:</b> {eventLabel(view)}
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
        dark={scene.dark}
        reopened={scene.reopened}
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
 * The crew: who has locked in, posted an alibi or voted in the window now (public, owner 2 and 18 Nov) and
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

function Actions({ view, timers, offset, send, autoMeetings, pick, vote }: BoardProps & { pick: Pick; vote: VoteDialog }) {
  const p = view.phase;
  const voting = p.kind === "meeting" || p.kind === "shakedownPending";
  return (
    <>
      {p.kind === "meeting" && <MeetingNow view={view} timers={timers} offset={offset} send={send} vote={vote} />}
      {p.kind === "shakedownPending" && <DecidingPanel view={view} timers={timers} offset={offset} send={send} />}
      {/* design §10.2: the latest round's card is in This round only while the crew votes or decides a shakedown. */}
      {voting && <LatestCard view={view} send={send} />}
      {p.kind === "planning" ? (
        <>
          <MovePanel key={p.round} view={view} round={p.round} timers={timers} offset={offset} send={send} pick={pick} />
          <RecapPanel view={view} folded />
        </>
      ) : (
        <RecapPanel view={view} />
      )}
      {!voting && <MeetingsPanel view={view} timers={timers} offset={offset} send={send} autoMeetings={autoMeetings} />}
    </>
  );
}

/** design §10: the alibi pop-up while the round's window is open and you haven't answered (also on arriving late). */
function AlibiAsk({ view, timers, offset, send }: { view: PlayerView; timers: readonly Timer[]; offset: number; send: BoardProps["send"] }) {
  const round = alibiDue(view);
  const left = useCountdownBar(timers, round === null ? null : `alibi:${round}`, offset);
  return (
    <AlibiPopup
      round={round}
      rooms={roomOptions(view)}
      left={left}
      onPost={async (r, room) => void (await send({ type: "postAlibi", round: r, room }, "Alibi posted."))}
    />
  );
}

/** design §10: the latest round's snapshot card, from its alibi window's close until the next one's, and its key. */
function LatestCard({ view, send }: { view: PlayerView; send: BoardProps["send"] }) {
  const round = snapshotRounds(view).at(-1);
  const board = useMemo(() => caseData(view), [view]);
  if (round === undefined) return null;
  return (
    <>
      <RoundCard view={view} send={send} round={round} board={board} />
      <CardKey />
    </>
  );
}

/** design §10: `round`'s snapshot card, once its alibi window has closed (This round and the case board). */
function RoundCard({ view, send, round, title, board }: { view: PlayerView; send: BoardProps["send"]; round: number; title?: string; board: CaseData }) {
  const snap = snapshotOf(view, round);
  const cells = new Map(board.grid.flatMap((r) => (r.cells[round - 1] ? [[r.player, r.cells[round - 1]!] as const] : [])));
  return (
    snap && (
      <SnapshotCard
        snap={snap}
        title={title}
        crew={seatLooks(view)}
        me={view.me.id}
        marks={myMarks(view)}
        cells={cells}
        bulbs={jobOf(view).alarm.bulbs}
        onMark={(r, target, mark) => void send({ type: "markAlibi", round: r, target, mark })}
      />
    )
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
  const p = view.phase;
  // design §9.1–§9.3: what comes next, when the crew waits on it.
  const next =
    p.kind === "alibi"
      ? "The crew is saying where they were."
      : p.kind === "awaitingMeeting"
        ? `${MEETING_TITLE[p.meeting]} opens next.`
        : p.kind === "result" && view.emergencies > 0
          ? "Anyone can call an emergency meeting before the next round."
          : null;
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

export function GameOver({ view }: { view: PlayerView }) {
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
                <span className="meta">{roleName(r.role)}</span>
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
