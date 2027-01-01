// /dev/gallery/round: the new round (docs/core-loop.md), step by step, from the game's own components
// on one sample round of 5 players. No server and no engine. `?step=1..5` opens a step, `&open` its
// phone sheet (`&open=crew`: the scoreboard).
import type { RoomId } from "@skimjob/content";
import type { PlayerId, RevealSummary } from "@skimjob/engine";
import { useState, type ReactNode } from "react";
import { BankCutaway, type BankOccupant, type RoomBell } from "../art/BankCutaway";
import { BANK_ROOM_NAMES, type BankRoomId } from "../art/bankLayout";
import { GREY_LOOK } from "../art/crookLooks";
import { AlibiPopup } from "../components/AlibiPopup";
import { Button } from "../components/Button";
import { BagArt } from "../components/CoinBags";
import { CountdownBar } from "../components/Countdown";
import { GameShell, type ShellPanel } from "../components/GameShell";
import { Bubble, Clock, CoolBulb, Lock, Star } from "../components/icons";
import { Reveal } from "../components/Reveal";
import { SketchFrame } from "../components/SketchFrame";
import { overclaimed, SnapshotCard } from "../components/SnapshotCard";
import { Underline } from "../components/Underline";
import { Scoreboard, SeatTicks, VoteLines, VotePanel } from "../components/VotePanel";
import type { SeatLook } from "../game/board";
import { bagsOf } from "../game/move";
import type { Snapshot, SnapshotRoom } from "../game/snapshot";
import { Hud } from "./Game";
import { HiredHands, MoveForm } from "./MovePanel";
import { TopBar } from "./TopBar";
import "./game.css";

const BULBS = 9; // 10 bodies minus 1
const COINS: readonly [BankRoomId, number][] = [["lobby", 1], ["office", 2], ["serverRoom", 2], ["vault", 3], ["depositBoxes", 2], ["security", 0], ["rooftop", 0]];
const ROOMS = COINS.map(([id, coins]) => ({ id, coins, name: BANK_ROOM_NAMES[id] }));
const CREW = new Map<PlayerId, SeatLook>(["Sam", "Asha", "Ben", "Chloe", "Dev"].map((name, i) => [`p${i + 1}`, { name, look: i, bot: false, tag: name.slice(0, 2) }]));
const HAND: BankOccupant = { id: "hand", name: "Your hired hand", look: GREY_LOOK, tag: "HH" };
const crook = (p: PlayerId): BankOccupant => ({ id: p, ...CREW.get(p)! });

/** Round 4's bells: before it, with its 10 bodies in, and cooled by 1 plus the Rooftop's 4. core §5 */
const bells = (lit: Partial<Record<BankRoomId, number>>): Record<string, RoomBell> => ({
  ...Object.fromEntries(ROOMS.map((r) => [r.id, { lit: lit[r.id] ?? 0 }])),
  rooftop: { lit: 0, quiet: "cools" },
});
const BEFORE = { vault: 2, office: 1 };
const AFTER = { vault: 4, office: 3, lobby: 1, security: 1 };

const said = (id: BankRoomId, inside: number, ...players: PlayerId[]): SnapshotRoom => ({ id, name: BANK_ROOM_NAMES[id], inside, bell: null, kind: "rings", raided: null, quiet: false, crooks: players.map((player) => ({ player, kind: "says" })) });
const SNAP: Snapshot = {
  round: 4,
  floors: [[said("rooftop", 4, "p5")], [said("security", 1), said("office", 2, "p1"), said("serverRoom", 0)], [said("lobby", 1, "p4")], [said("vault", 2, "p2"), said("depositBoxes", 0, "p3")]],
  card: null,
  taken: 9,
  missing: 1,
  mine: { room: "vault", took: 3, duffel: 2, pocket: 1, seized: 0, hands: ["office"] },
};
const SCORES = [
  { player: "p1", share: 5 },
  { player: "p2", share: 6 },
  { player: "p3", share: 5 },
  { player: "p4", share: 6 },
  { player: "p5", share: 4 },
];
/** The split is 1 each; you pay Ben, who also takes your pocketed coin; Asha pays Chloe. */
const CHANGE = [0, 0, 3, 2, 1];
const SETTLED = SCORES.map((s, i) => ({ ...s, share: s.share + CHANGE[i]!, change: CHANGE[i]! }));
const VOTES = [
  { voter: "p1", target: "p3", right: false },
  { voter: "p2", target: "p4", right: false },
  { voter: "p3", target: "p1", right: true },
];

/** The end: 80 coins = 68 in public totals, 9 kept and 3 left in the kitty. */
const FINAL = [["p1", 13, 5], ["p3", 14, 3], ["p4", 14, 1], ["p2", 14, 0], ["p5", 13, 0]] as const;
/** Each player: their room, coins in the duffel and the pocket, and the room they claim. */
const TRUTH: readonly [PlayerId, BankRoomId, number, number, BankRoomId][] = [
  ["p1", "vault", 2, 1, "office"],
  ["p2", "vault", 3, 0, "vault"],
  ["p3", "office", 2, 0, "depositBoxes"],
  ["p4", "lobby", 1, 0, "lobby"],
  ["p5", "rooftop", 0, 0, "rooftop"],
];
const CLAIMS = new Map(TRUTH.map(([p, , coins, , room]) => [p, { room, coins }]));
const SUMMARY: RevealSummary = {
  ending: { result: "success", reason: null, topGroup: ["p1"], winners: ["p1"], why: "success" },
  seats: FINAL.map(([player, total, kept], i) => ({ player, place: i + 1, stash: total + kept, topGroup: i === 0, winner: i === 0 })),
  // Only the sample round is in the timeline.
  rounds: [{ round: 4, card: null, resolved: { taken: 9, missing: 1 }, split: null, items: [], stashes: { p1: 6, p2: 6, p3: 10, p4: 8, p5: 5 }, moves: TRUTH.map(([player, room, duffel, pocket, alibi]) => ({ player, room, duffel, pocket, alibi, missed: false })) }],
};

const STEPS = ["Your move", "Alibis", "Results and vote", "Votes revealed", "Job done"] as const;

export function RoundDemo() {
  const query = new URLSearchParams(location.search);
  const [step, setStep] = useState(Math.min(5, Math.max(1, Number(query.get("step")) || 1)));
  const [open, setOpen] = useState<string | null>(query.has("open") ? query.get("open") || "round" : null);
  const [room, setRoom] = useState<BankRoomId | null>("vault");
  const [hand, setHand] = useState<RoomId | null>("office");
  const [pocket, setPocket] = useState(1);
  const go = (n: number) => {
    setStep(n);
    if (n === 2) setOpen(null);
  };
  const picked = ROOMS.find((r) => r.id === room) ?? null;
  const moving = step === 1;
  const at = moving ? room : "vault";
  const handAt = moving ? hand : "office";
  const ended = step === 5;

  // Who the board draws: you and your hired hand until the reveal; then the same for every player (it may go
  // on a shared screen): each crook in the room they claim, a grey "?" for every other body counted there, and nothing private. core §4
  const occupants: Record<string, BankOccupant[]> = {};
  const put = (r: string, o: BankOccupant) => (occupants[r] ??= []).push(o);
  if (step < 3) {
    if (at) put(at, crook("p1"));
    if (handAt) put(handAt, HAND);
  } else if (!ended)
    for (const r of SNAP.floors.flat()) {
      for (const c of r.crooks) put(r.id, crook(c.player));
      for (let n = r.crooks.length; n < r.inside!; n++) put(r.id, { id: `${r.id}-${n}`, name: "Somebody", look: GREY_LOOK, tag: "?" });
    }
  const lit = step === 1 ? bells(BEFORE) : step < 4 ? bells(step === 2 ? BEFORE : AFTER) : bells({});
  if (moving && picked && picked.id !== "rooftop") lit[picked.id] = { ...lit[picked.id]!, preview: hand === picked.id ? 2 : 1 };

  const content: ReactNode[] = [
    <MoveForm
      round={4}
      room={picked}
      locksIn="1:24"
      bags={bagsOf(picked?.coins ?? 0, pocket)}
      onBags={(b) => setPocket(b.pocket)}
      bell={picked && picked.id !== "rooftop" ? { bulbs: BULBS, ...lit[picked.id]! } : null}
      canLock={picked !== null && hand !== null}
      onLock={() => go(2)}
      final="Your move is final once you lock it in. Miss the deadline and you lie low on the Rooftop, taking nothing."
    >
      <HiredHands rooms={ROOMS} hands={[hand]} onPlace={(_, r) => setHand(r)} />
      {picked && picked.coins > 0 && <p className="meta">The crew sees what you put in the duffel, never your room or your pocket.</p>}
      <SeatTicks crew={CREW} done={["p2", "p4", "p5"]} did="locked in" />
    </MoveForm>,
    <Card id="alibis" title="Round 4: alibis">
      <p>Every move is in. The crew is saying where they were.</p>
      <SeatTicks crew={CREW} done={["p2", "p5"]} did="answered" />
    </Card>,
    <>
      <VotePanel crew={CREW} me="p1" claims={CLAIMS} done={["p2", "p3", "p5"]} cost={1} left={{ text: "0:38", share: 0.63 }} onVote={() => go(4)} />
      <SnapshotCard snap={SNAP} crew={CREW} me="p1" bulbs={BULBS} />
    </>,
    <>
      <Card id="votes" title="Round 4: the votes">
        <VoteLines crew={CREW} me="p1" votes={VOTES} />
        <p className="snap__mine">
          <span className="snap__coin" aria-hidden="true">
            <Lock />
          </span>
          <span>
            <b>You:</b> Ben took the coin you pocketed. Your Pocket stays at <b className="num">1</b>.
          </span>
        </p>
      </Card>
      <Card id="split" title="The split">
        <p className="snap__duffel">
          <BagArt bag="duffel" />
          <span>
            8 coins and 1 from the kitty: <b className="num">1</b> each, 4 stay in the kitty
          </span>
        </p>
        <p className="snap__coins">
          <span className="snap__coin" aria-hidden="true">
            <CoolBulb />
          </span>
          <span>
            4 on the Rooftop: every bell cools by <b className="num">5</b>
          </span>
        </p>
      </Card>
      <CountdownBar left={{ text: "0:08", share: 0.8 }} label="round 5 starts in" />
    </>,
    <Reveal
      summary={SUMMARY}
      ctx={{ me: "p1", name: (p) => CREW.get(p)?.name ?? p }}
      looks={CREW}
      cards={new Map([[4, SNAP]])}
      bulbs={BULBS}
      kept={new Map(FINAL.map(([p, , kept]) => [p, kept]))}
      honesty={{ reached: 55, taken: 67, line: 0.5 }}
    />,
  ];
  const dock = [
    <DockAct label={picked?.name ?? "No room picked"} act={picked ? "Split the coins" : "Pick a room"} onAct={() => setOpen("round")} />,
    <DockWait label="Alibis" wait="closes in" text="0:14" />,
    <DockAct label="The results are in" act="See and vote" onAct={() => setOpen("round")} />,
    <DockAct label="The votes are in" act="See the votes" onAct={() => setOpen("round")} />,
    <DockAct label="Job done" act="The reveal" onAct={() => setOpen("round")} />,
  ];
  const shown = step > 2; // the results: the bank and honesty count this round; shares wait for it to settle
  const settled = step > 3;
  const later = <p className="meta">As in the game today.</p>;
  const panels: readonly ShellPanel[] = [
    { id: "round", title: ended ? "The result" : "This round", place: "right", tab: { icon: <Clock /> }, node: <div key={step} className="round">{content[step - 1]}</div> },
    { id: "chat", title: "Chat", place: "left", tab: { icon: <Bubble /> }, node: later },
    { id: "crew", title: "Crew", place: "left", tab: { icon: <Star /> }, node: <Scoreboard scores={ended ? FINAL.map(([player, share]) => ({ player, share })) : settled ? SETTLED : SCORES} crew={CREW} me="p1" /> },
  ];
  return (
    <div className="page">
      <TopBar>
        <Button variant="small" seed="round-prev" aria-label="Previous step" disabled={step === 1} onClick={() => go(step - 1)}>
          ‹
        </Button>
        <Button variant="small" seed="round-next" aria-label="Next step" disabled={ended} onClick={() => go(step + 1)}>
          ›
        </Button>
      </TopBar>
      <GameShell
        status={
          <Hud
            kicker={ended ? "Round 7" : "Round 4"}
            title={moving ? "Planning: pick a room" : STEPS[step - 1]!}
            countdown={[{ label: "locks in", text: "1:24" }, { label: "closes in", text: "0:14" }, { label: "vote closes in", text: "0:38" }, { label: "round 5 starts in", text: "0:08" }][step - 1] ?? null}
            pocket={ended ? 5 : 1}
            share={ended ? 13 : 5}
            bank={{ left: ended ? 0 : shown ? 41 : 50, start: 80 }}
            honesty={ended ? { reached: 55, taken: 67, line: 0.5 } : shown ? { reached: 34, taken: 39, line: 0.5 } : { reached: 26, taken: 30, line: 0.5 }}
            wanted={{ stars: 0, bust: 3 }}
          />
        }
        board={
          <SketchFrame as="section" seed="game-bank" radius={18} shadow={0.5} className="board" aria-labelledby="board-h">
            <div className="board__head">
              <h2 id="board-h" className="panel__title">
                <Underline seed="board">The bank</Underline>
              </h2>
              <p className="meta board__caption">
                {moving
                  ? picked
                    ? `Round 4: you're heading for the ${picked.name}. Tap another room to change.`
                    : "Round 4: tap a room to pick it."
                  : ended
                    ? "The job is over."
                    : step === 2
                      ? "Round 4: you and your hired hand. Only you see this."
                      : "Round 4: everyone stands where they say they were. A grey ? was inside too, but nobody says so."}
              </p>
            </div>
            <BankCutaway
              className="board__bank"
              rooms={ROOMS.map((r) => r.id)}
              time={ended ? "night" : "dusk"}
              selected={step < 3 ? at : null}
              bells={lit}
              bulbs={BULBS}
              doubtful={step === 3 || step === 4 ? SNAP.floors.flat().filter(overclaimed).map((r) => r.id) : []}
              pile={ended ? 0 : shown ? 41 / 80 : 50 / 80}
              occupants={occupants}
              {...(moving && { onRoomSelect: setRoom })}
            />
          </SketchFrame>
        }
        dock={dock[step - 1]}
        panels={panels}
        open={open}
        onOpen={setOpen}
      />
      <AlibiPopup round={step === 2 ? 4 : null} rooms={ROOMS} mine={{ room: "vault", took: 3, putIn: 2 }} left={{ text: "0:14", share: 0.7 }} onPost={async () => go(3)} />
    </div>
  );
}

function Card({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <SketchFrame as="section" seed={`round-${id}`} radius={16} shadow={0.4} className="panel" aria-labelledby={`round-${id}`}>
      <h2 id={`round-${id}`} className="panel__title">
        <Underline seed={id}>{title}</Underline>
      </h2>
      {children}
    </SketchFrame>
  );
}

function DockAct({ label, act, onAct }: { label: string; act: string; onAct: () => void }) {
  return (
    <>
      <span className="hand shell__dock-label">{label}</span>
      <span className="shell__fill" />
      <Button variant="primary" seed="dock-round" onClick={onAct}>
        {act}
      </Button>
    </>
  );
}

function DockWait({ label, wait, text }: { label: string; wait: string; text: string }) {
  return (
    <>
      <span className="hand shell__dock-label">{label}</span>
      <CountdownBar left={{ text, share: 0.7 }} label={wait} className="shell__dock-countdown" />
    </>
  );
}
