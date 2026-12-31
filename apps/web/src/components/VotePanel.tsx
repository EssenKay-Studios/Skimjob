// The end of a round: the scoreboard (what each player put in, and their public total), the vote
// on who pocketed coins, and the ticks of who has acted. core §3.3, §3.4, §4
import type { PlayerId } from "@skimjob/engine";
import { useState } from "react";
import { CrookAvatar } from "../art/Crook";
import type { SeatLook } from "../game/board";
import { Button } from "./Button";
import { CountdownBar, type CountdownLeft } from "./Countdown";
import { Coin } from "./icons";
import { SketchFrame } from "./SketchFrame";
import { Underline } from "./Underline";
import "./alibi.css";

type Crew = ReadonlyMap<PlayerId, SeatLook>;

/** "3 of 5 locked in": a tick on each seat that has acted, never what they chose. */
export function SeatTicks({ crew, done, did }: { crew: Crew; done: readonly PlayerId[]; did: string }) {
  return (
    <div className="seat-ticks">
      <span className="seat-ticks__row">
        {[...crew].map(([p, s]) => (
          <CrookAvatar key={p} name={s.name} look={s.look} tag={s.tag} bot={s.bot} size={36} status={done.includes(p) ? "ready" : undefined} />
        ))}
      </span>
      <span className="meta">
        {done.length} of {crew.size} {did}
      </span>
    </div>
  );
}

export interface Score {
  readonly player: PlayerId;
  readonly putIn: number;
  readonly total: number;
  /** What the settled round did to the total. */
  readonly change?: number;
}

export function Scoreboard({ scores, crew, me }: { scores: readonly Score[]; crew: Crew; me: PlayerId }) {
  return (
    <SketchFrame as="section" seed="scores" radius={16} shadow={0.4} className="panel" aria-labelledby="scores-h">
      <h2 id="scores-h" className="panel__title">
        <Underline seed="scores">Scoreboard</Underline>
      </h2>
      <table className="scores">
        <thead className="meta">
          <tr>
            <th scope="col">Player</th>
            <th scope="col">Put in</th>
            <th scope="col">Total</th>
          </tr>
        </thead>
        <tbody>
          {scores.map(({ player, putIn, total, change }) => {
            const s = crew.get(player);
            return (
              <tr key={player}>
                <th scope="row">
                  <span className="scores__who">
                    <CrookAvatar name={s?.name ?? player} look={s?.look ?? 0} tag={s?.tag} bot={s?.bot ?? false} size={40} />
                    <b>{player === me ? "You" : s?.name}</b>
                  </span>
                </th>
                <td className="num">
                  <span className="scores__coins">
                    {putIn} <Coin />
                  </span>
                </td>
                <td className="num">
                  <b>{total}</b>
                  {!!change && <span className={change < 0 ? "scores__change is-down" : "scores__change"}>{change < 0 ? `−${-change}` : `+${change}`}</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </SketchFrame>
  );
}

export interface VotePanelProps {
  readonly crew: Crew;
  readonly me: PlayerId;
  /** What each player said and put in, under their name. */
  readonly notes: ReadonlyMap<PlayerId, string>;
  /** Who has voted or skipped. */
  readonly done: readonly PlayerId[];
  /** Coins a wrong vote costs you now. */
  readonly cost: number;
  readonly left: CountdownLeft;
  /** Null: skip. */
  readonly onVote: (target: PlayerId | null) => void;
}

export function VotePanel({ crew, me, notes, done, cost, left, onVote }: VotePanelProps) {
  const [pick, setPick] = useState<PlayerId | "skip" | null>(null);
  const tile = (id: PlayerId | "skip", s?: SeatLook) => (
    <button key={id} type="button" className="alibi__tile" aria-pressed={pick === id} onClick={() => setPick(id)}>
      <span className="alibi__name">
        {s && <CrookAvatar name={s.name} look={s.look} tag={s.tag} bot={s.bot} size={40} />}
        {s ? s.name : "Skip"}
      </span>
      <span className="alibi__note">{s ? notes.get(id) : "No vote, no cost"}</span>
    </button>
  );
  return (
    <SketchFrame as="section" seed="vote" radius={16} shadow={0.4} className="panel" aria-labelledby="vote-h">
      <h2 id="vote-h" className="panel__title">
        <Underline seed="vote">Who pocketed coins?</Underline>
      </h2>
      <CountdownBar left={left} label="vote closes in" />
      <div className="alibi__rooms" role="group" aria-label="Your vote">
        {[...crew].map(([p, s]) => p !== me && tile(p, s))}
        {tile("skip")}
      </div>
      <p>
        Right: you take the coins they pocketed. Wrong: you pay them{" "}
        <b className="num">
          {cost} {cost === 1 ? "coin" : "coins"}
        </b>
        .
      </p>
      <Button variant="primary" seed="vote-cast" disabled={pick === null} onClick={() => onVote(pick === "skip" ? null : pick)}>
        {pick === null ? "Pick a player" : pick === "skip" ? "Skip the vote" : `Vote for ${crew.get(pick)?.name}`}
      </Button>
      <SeatTicks crew={crew} done={done} did="voted" />
    </SketchFrame>
  );
}
