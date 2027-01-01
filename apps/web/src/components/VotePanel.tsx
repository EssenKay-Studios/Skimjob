// The end of a round: the vote on who pocketed coins, who voted for whom once it closes, the
// scoreboard, and the ticks of who has acted. core §3.3, §3.4, §4
import type { PlayerId } from "@skimjob/engine";
import { useState } from "react";
import { ClaimTag } from "../art/BankCutaway";
import type { BankRoomId } from "../art/bankLayout";
import { CrookAvatar } from "../art/Crook";
import type { SeatLook } from "../game/board";
import { Button } from "./Button";
import { CountdownBar, type CountdownLeft } from "./Countdown";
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
  /** Their public total. */
  readonly share: number;
  /** What the round did to their share; absent until it has settled. */
  readonly change?: number;
}

/** Highest share first; ties keep the order given (the seats'). */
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
            <th scope="col">This round</th>
            <th scope="col">Share</th>
          </tr>
        </thead>
        <tbody>
          {[...scores].sort((a, b) => b.share - a.share).map(({ player, share, change }) => {
            const s = crew.get(player);
            return (
              <tr key={player}>
                <th scope="row">
                  <span className="scores__who">
                    <CrookAvatar name={s?.name ?? player} look={s?.look ?? 0} tag={s?.tag} bot={s?.bot ?? false} size={36} />
                    <b>{player === me ? "You" : s?.name}</b>
                  </span>
                </th>
                <td className="num">{change === undefined ? "–" : change < 0 ? `−${-change}` : change > 0 ? `+${change}` : 0}</td>
                <td className="num">
                  <b>{share}</b>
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
  /** The room each player says they were in, and the coins they put in the duffel. */
  readonly claims: ReadonlyMap<PlayerId, { readonly room: BankRoomId; readonly coins: number }>;
  /** Who has voted or skipped. */
  readonly done: readonly PlayerId[];
  /** Coins a wrong vote costs you now. */
  readonly cost: number;
  readonly left: CountdownLeft;
  /** Null: skip. */
  readonly onVote: (target: PlayerId | null) => void;
}

export function VotePanel({ crew, me, claims, done, cost, left, onVote }: VotePanelProps) {
  const [pick, setPick] = useState<PlayerId | "skip" | null>(null);
  const tile = (id: PlayerId | "skip", s?: SeatLook) => (
    <button key={id} type="button" className={s ? "alibi__tile vote-tile" : "alibi__tile vote-tile is-skip"} aria-pressed={pick === id} onClick={() => setPick(id)}>
      {s && <CrookAvatar name={s.name} look={s.look} tag={s.tag} bot={s.bot} size={40} />}
      <span className="alibi__name">{s ? s.name : "Skip"}</span>
      {claims.has(id) ? <ClaimTag {...claims.get(id)!} /> : <span className="alibi__note">{!s && "No cost"}</span>}
    </button>
  );
  return (
    <SketchFrame as="section" seed="vote" radius={16} shadow={0.4} className="panel panel--act" aria-labelledby="vote-h">
      <h2 id="vote-h" className="panel__title">
        <Underline seed="vote">Who pocketed coins?</Underline>
      </h2>
      <CountdownBar left={left} label="vote closes in" />
      <div className="vote-rule">
        <p>
          <b className="is-right">Right:</b> you take what they pocketed.
        </p>
        <p>
          <b className="is-wrong">Wrong:</b> you pay them {cost} {cost === 1 ? "coin" : "coins"}.
        </p>
      </div>
      <div className="alibi__rooms" role="group" aria-label="Your vote">
        {[...crew].map(([p, s]) => p !== me && tile(p, s))}
        {tile("skip")}
      </div>
      <div className="panel__act">
        <Button variant="primary" block seed="vote-cast" disabled={pick === null} onClick={() => onVote(pick === "skip" ? null : pick)}>
          {pick === null ? "Pick a player" : pick === "skip" ? "Skip the vote" : `Vote for ${crew.get(pick)?.name}`}
        </Button>
      </div>
      <SeatTicks crew={crew} done={done} did="voted" />
    </SketchFrame>
  );
}

/** A revealed vote; a player who skipped has none. */
export interface CastVote {
  readonly voter: PlayerId;
  readonly target: PlayerId;
  readonly right: boolean;
}

/** A tick on a right vote, a cross on a wrong one. */
const VoteMark = ({ right }: { right: boolean }) => (
  <svg className={right ? "vote-mark" : "vote-mark is-wrong"} viewBox="0 0 20 20" aria-hidden="true">
    <path d={right ? "M3.6 10.6C5.6 12 7 13.6 8.2 15.8 10.2 11 13 7.2 16.8 4" : "M4.6 4.4C8.4 8 12 11.8 15.6 15.8M15.4 4.2C11.8 8 8.2 11.8 4.4 15.6"} fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** Who voted for whom: the crew down both sides in one order, a line from each voter to the player they named. core §3.4 */
export function VoteLines({ crew, me, votes }: { crew: Crew; me: PlayerId; votes: readonly CastVote[] }) {
  const ids = [...crew.keys()];
  const name = (p: PlayerId) => (p === me ? "You" : crew.get(p)?.name);
  const y = (p: PlayerId) => ids.indexOf(p) * 10 + 5;
  const who = ([p, s]: [PlayerId, SeatLook]) => (
    <span className="votes__who">
      <CrookAvatar name={s.name} look={s.look} tag={s.tag} bot={s.bot} size={36} />
      <span>{name(p)}</span>
    </span>
  );
  return (
    <>
      <div className="votes">
        <span className="meta">Voter</span>
        <span />
        <span className="meta">Voted for</span>
        <ul>
          {[...crew].map((seat) => {
            const v = votes.find((x) => x.voter === seat[0]);
            return (
              <li key={seat[0]}>
                {who(seat)}
                {v ? <VoteMark right={v.right} /> : <span className="meta">skip</span>}
                {v && <span className="visually-hidden">{`voted for ${name(v.target)}: ${v.right ? "right" : "wrong"}`}</span>}
              </li>
            );
          })}
        </ul>
        <svg className="votes__lines" viewBox={`0 0 100 ${ids.length * 10}`} preserveAspectRatio="none" aria-hidden="true">
          {votes.map((v) => (
            <path key={v.voter} d={`M0 ${y(v.voter)}C34 ${y(v.voter) + 1.2} 62 ${y(v.target) - 1.2} 100 ${y(v.target)}`} fill="none" stroke={v.right ? "var(--good)" : "var(--bad)"} strokeWidth="2.8" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          ))}
        </svg>
        <ul aria-hidden="true">
          {[...crew].map((seat) => (
            <li key={seat[0]}>{who(seat)}</li>
          ))}
        </ul>
      </div>
      <p className="meta votes__legend">
        <span>
          <VoteMark right /> Right: they pocketed coins
        </span>
        <span>
          <VoteMark right={false} /> Wrong: they didn't
        </span>
      </p>
    </>
  );
}
