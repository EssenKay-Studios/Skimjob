// The case board (design §15.4): the most likely liar with its reasons, the
// player chips (tap one for their alibis and your case on them), Who says where,
// your pins grouped by player, a round picker with that round's card, its key and
// Coins by round, and one Leads list, newest first. It only draws the board the
// engine worked out from your own view (`caseData`, the same board the bots read);
// pins are private to the seat (design §15.3). In the expanded laptop panel
// (`PanelExpanded`) it flows into two columns. Few words, "i" InfoTips.
import { useContext, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { liarOf, type CaseData, type Fact, type Lead, type LeadKind, type PlayerId } from "@skimjob/engine";
import { CrookAvatar } from "../art/Crook";
import type { SeatLook } from "../game/board";
import { LEAD_KIND_NAMES, newestFirst, pinnedGroups, pinOn, playerStat } from "../game/caseBoard";
import type { PinsChannel } from "../game/notes";
import { FLAGS } from "../flags";
import { AlibiGrid } from "./AlibiGrid";
import { Avatar } from "./Avatar";
import { CoinsByRound } from "./CoinsByRound";
import { PanelExpanded } from "./GameShell";
import { InfoTip } from "./InfoTip";
import { Bubble, Chevron, Close, Eye, Lock, Pin, Share, Tick, Warn } from "./icons";
import { Underline } from "./Underline";
import "./caseboard.css";

const NONE: ReadonlySet<number> = new Set();

export interface CaseBoardProps {
  readonly data: CaseData;
  readonly me: PlayerId;
  /** Everyone's seat look (game/board.ts `seatLooks`), you included. */
  readonly crew: ReadonlyMap<PlayerId, SeatLook>;
  readonly pins: PinsChannel;
  /** The picked round's snapshot card and its key, drawn above its leads. */
  readonly card?: (round: number) => ReactNode;
  /** Case-file entries you may share (game/chat.ts `shareableEntries`), by seq. */
  readonly shareable?: ReadonlySet<number>;
  /** Posts a case-file entry to crew chat as a verified evidence card (design §15.2); resolves with the refusal, if any. */
  readonly share?: (seq: number) => Promise<string | null>;
  /** Honesty so far and the line (design §7.5), for Coins by round. */
  readonly honesty: { readonly reached: number; readonly taken: number; readonly line: number };
  readonly seed?: string;
}

export function CaseBoard({ data, me, crew, pins, card, shareable = NONE, share, honesty, seed = "case" }: CaseBoardProps) {
  // The expanded laptop panel: two columns, nothing scrolls sideways.
  const wide = useContext(PanelExpanded);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [who, setWho] = useState<PlayerId | null>(null);
  // design §15.4: null follows the latest round played (none before round 1 resolves); "all" is every round.
  const [pick, setPick] = useState<number | "all" | null>(null);
  const round = pick === "all" ? null : (pick ?? (data.played || null));
  const rowRef = useRef<HTMLDivElement>(null);
  // While following the latest round, keep it in view at the row's end, with the next button peeking past the fade.
  useEffect(() => {
    const row = rowRef.current;
    const latest = row?.querySelector<HTMLElement>("[data-latest]");
    if (pick === null && row && latest && !wide) row.scrollLeft = latest.offsetLeft + latest.offsetWidth - row.clientWidth + 30;
  }, [pick, data.played, wide]);
  const toggleOpen = (id: string) =>
    setOpen((o) => {
      const next = new Set(o);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const name = (p: PlayerId) => (p === me ? "You" : (crew.get(p)?.name ?? p));
  const others = useMemo(() => [...crew.keys()].filter((p) => p !== me), [crew, me]);
  const leads = useMemo(() => {
    const all = newestFirst(data.leads);
    return round === null ? all : all.filter((l) => l.round === round);
  }, [data.leads, round]);
  const groups = useMemo(() => pinnedGroups(data.leads, pins.pins, others), [data.leads, pins.pins, others]);
  const liar = liarOf(data);
  const row: RowProps = { open, onOpen: toggleOpen, pins, name, others, crew, shareable, share };
  const avatar = (p: PlayerId, size: number, expression?: "nervous") => {
    const look = crew.get(p);
    return <CrookAvatar name={look?.name ?? p} look={look?.look ?? 0} tag={look?.tag} size={size} bot={look?.bot ?? false} {...(expression && { expression })} />;
  };
  const selected = who !== null && crew.has(who) ? who : null;
  const selectedRow = data.grid.find((r) => r.player === selected);
  const onSelected = groups.find((g) => g.on === selected)?.leads ?? [];
  const stat = selected ? playerStat(data, selected) : null;
  const next = data.scores.filter((s) => s.player !== liar?.player && s.points !== 0);

  const liarCard = (
    <div className="cb__card" aria-label="Most likely liar">
      <div className="cb__kicker">
        <span className="cb__icon" aria-hidden="true">
          <Warn />
        </span>
        <span className="cb__kicker-text">Most likely liar · from all leads and your marks</span>
        <InfoTip info={{ kind: "tip", id: "suspect" }} />
      </div>
      {liar ? (
        <>
          <div className="cb__suspect">
            {avatar(liar.player, 44, "nervous")}
            <div>
              <p className="cb__who">
                {name(liar.player)} · {liar.points} {liar.points === 1 ? "point" : "points"}
              </p>
              <p>{liar.reasons.find((r) => r.points > 0)?.text}</p>
            </div>
          </div>
          <ul className="cb__why" aria-label={`Why ${name(liar.player)}`}>
            {liar.reasons.map((r, i) => (
              <li key={i}>
                <span className={r.points > 0 ? "cb__pts" : "cb__pts is-minus"}>{r.points > 0 ? "+1" : "−1"}</span>
                {r.text}
              </li>
            ))}
          </ul>
          {next.length > 0 && <p className="meta cb__next">Next: {next.map((s) => `${name(s.player)} ${s.points > 0 ? s.points : `−${-s.points}`}`).join(" · ")}</p>}
        </>
      ) : (
        <p className="meta">Nobody yet.</p>
      )}
    </div>
  );

  const players = (
    <div>
      <h3 className="cb__h">Players</h3>
      <ul className="cb__players" aria-label="Players">
        {others.map((p) => {
          const s = playerStat(data, p);
          return (
            <li key={p}>
              <button
                type="button"
                className="cb__player"
                aria-pressed={selected === p}
                aria-label={`${name(p)}, ${s.warnings} warnings, marked Liar ${s.liar}, Trusted ${s.trusted}`}
                onClick={() => setWho(selected === p ? null : p)}
              >
                {avatar(p, 36)}
                {s.warnings > 0 && (
                  <span className="cb__badge cb__warn" aria-hidden="true">
                    <Warn />
                    {s.warnings}
                  </span>
                )}
                {(s.liar > 0 || s.trusted > 0) && (
                  <span className="cb__marks" aria-hidden="true">
                    {s.liar > 0 && (
                      <span className="cb__badge cb__liar">
                        <Close />
                        {s.liar}
                      </span>
                    )}
                    {s.trusted > 0 && (
                      <span className="cb__badge cb__trusted">
                        <Tick />
                        {s.trusted}
                      </span>
                    )}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );

  const playerPanel = selected && stat && (
    <div className="cb__about" role="group" aria-label={`About ${name(selected)}`}>
      <div className="cb__card">
        <p className="cb__kicker cb__kicker-text">
          {name(selected)}'s alibis · your marks ✗{stat.liar} ✓{stat.trusted} · ⚠ {stat.warnings}
        </p>
        {selectedRow && <AlibiGrid rows={[selectedRow]} me={me} crew={crew} roundCap={data.played} latest={data.played} onPick={setPick} label={`${name(selected)}'s alibis`} bare />}
      </div>
      <h3 className="cb__h">
        Your case on {name(selected)}
        <Private />
      </h3>
      {onSelected.length === 0 ? (
        <p className="meta">No pins on {name(selected)} yet. Pin a lead on them from its pin.</p>
      ) : (
        <ul className="cb__list">
          {onSelected.map((l) => (
            <LeadRow key={l.id} lead={l} {...row} />
          ))}
        </ul>
      )}
    </div>
  );

  const grid = FLAGS.whoSaysWhere && (
    <div className="cb__group" role="group" aria-label="Who says where">
      <h3 className="cb__h">
        Who says where
        <InfoTip info={{ kind: "tip", id: "alibiGrid" }} />
      </h3>
      {data.played === 0 ? <p className="meta">Nothing yet.</p> : <AlibiGrid rows={data.grid} me={me} crew={crew} roundCap={data.roundCap} latest={data.played} picked={round} onPick={setPick} fit={wide} label="Who says where" />}
    </div>
  );

  const pinned = groups.length > 0 && (
    <div className="cb__group" role="group" aria-label="Pinned">
      <h3 className="cb__h">
        Pinned
        <InfoTip info={{ kind: "tip", id: "pins" }} />
        <Private />
      </h3>
      {groups.map((g) => (
        <div key={g.on ?? "nobody"} className="cb__pingroup">
          <p className="cb__on">
            {g.on ? <Avatar name={name(g.on)} initials={crew.get(g.on)?.tag} seat={crew.get(g.on)?.look} size={24} /> : <span className="cb__nobody" aria-hidden="true" />}
            {g.on ? `On ${name(g.on)}` : "Not on anyone yet"} · {g.leads.length}
          </p>
          <ul className="cb__list">
            {g.leads.map((l) => (
              <LeadRow key={l.id} lead={l} {...row} />
            ))}
          </ul>
        </div>
      ))}
    </div>
  );

  const picker = (
    <div className="cb__picker" role="group" aria-label="Round">
      <span className="cb__h">Round:</span>
      <button type="button" className="cb__rbtn cb__all" aria-pressed={pick === "all"} onClick={() => setPick("all")}>
        All
      </button>
      <div ref={rowRef} className="cb__rounds">
        {Array.from({ length: data.roundCap }, (_, i) => i + 1).map((r) => (
          <button
            key={r}
            type="button"
            className="cb__rbtn num"
            aria-pressed={round === r}
            disabled={r > data.played}
            data-latest={r === data.played ? "" : undefined}
            onClick={() => setPick(r === data.played ? null : r)}
          >
            {r}
            {r === data.played && <span className="cb__latest"> latest</span>}
          </button>
        ))}
      </div>
    </div>
  );

  const leadList = (
    <div className="cb__group" role="group" aria-label="Leads">
      <h3 className="cb__h">
        Leads
        <InfoTip info={{ kind: "tip", id: "leads" }} />
      </h3>
      {leads.length === 0 ? (
        <p className="meta">{round !== null ? `Nothing in round ${round}.` : "Nothing yet."}</p>
      ) : (
        <ul className="cb__list">
          {leads.map((l) => (
            <LeadRow key={l.id} lead={l} {...row} />
          ))}
        </ul>
      )}
    </div>
  );

  const pinError = pins.error && (
    <p className="cb__error" role="alert">
      {pins.error}
    </p>
  );
  const coins = data.coins.length > 0 && <CoinsByRound coins={data.coins} bank={data.bank} honesty={honesty} latest={round ?? data.played} />;

  return (
    // #344: the board sits on its manila with no frame around it, to free space.
    <section className={wide ? "panel cb is-wide" : "panel cb"} aria-label="Case board">
      <h2 className="cb__heading">
        <Underline seed={`${seed}-heading`}>Case board</Underline>
      </h2>
      {wide ? (
        // Full screen (owner, 19 Nov): the players and the leads on the left, the rounds on the right.
        <div className="cb__cols">
          <div className="cb__col">
            {liarCard}
            {players}
            {playerPanel}
            {pinError}
            {pinned}
            {leadList}
          </div>
          <div className="cb__col">
            {picker}
            {round !== null && card?.(round)}
            {coins}
            {grid}
          </div>
        </div>
      ) : (
        <div className="cb__cols">
          <div className="cb__col">
            {liarCard}
            {players}
            {playerPanel}
          </div>
          <div className="cb__col">
            {pinError}
            {pinned}
            {picker}
            {round !== null && card?.(round)}
            {coins}
            {grid}
            {leadList}
          </div>
        </div>
      )}
    </section>
  );
}

function Private() {
  return (
    <span className="meta cb__private">
      <span className="cb__lock" aria-hidden="true">
        <Lock />
      </span>
      Only you
    </span>
  );
}

interface RowProps {
  readonly open: ReadonlySet<string>;
  readonly onOpen: (id: string) => void;
  readonly pins: PinsChannel;
  readonly name: (p: PlayerId) => string;
  /** Everyone but you, in seat order: who a lead can be pinned on. */
  readonly others: readonly PlayerId[];
  readonly crew: ReadonlyMap<PlayerId, SeatLook>;
  readonly shareable: ReadonlySet<number>;
  readonly share: CaseBoardProps["share"];
}

/** design §15.4: one evidence row, the same in Leads and Pinned: round chip, title with its ⚠, a summary, open arrow and one pin. */
function LeadRow({ lead, open, onOpen, pins, name, others, crew, shareable, share }: RowProps & { lead: Lead }) {
  const isOpen = open.has(lead.id);
  // A lead can show in Leads, Pinned and Your case at once, and the board twice: each row's panel gets its own id.
  const panel = `${useId()}-facts`;
  return (
    <li className="cb__lead">
      <div className="cb__lead-head">
        <button type="button" className="cb__lead-btn" aria-expanded={isOpen} aria-controls={panel} onClick={() => onOpen(lead.id)}>
          <span className="cb__round num">R{lead.round}</span>
          <span className="cb__lead-text">
            <span className="cb__line">
              <span className="cb__dot" style={kindStyle(lead.kind)} role="img" aria-label={LEAD_KIND_NAMES[lead.kind]} />
              <span className="cb__title">{lead.title}</span>
              {lead.warnings.length > 0 && (
                <span className="cb__icon" role="img" aria-label="Doesn't add up">
                  <Warn />
                </span>
              )}
            </span>
            {lead.summary && <span className="cb__summary">{lead.summary}</span>}
          </span>
          <span className={isOpen ? "cb__chev is-open" : "cb__chev"} aria-hidden="true">
            <Chevron />
          </span>
        </button>
        <PinButton lead={lead} pins={pins} name={name} others={others} crew={crew} />
      </div>
      {isOpen && (
        <div id={panel} className="cb__open">
          {lead.warnings.map((w, i) => (
            <p key={`${w.kind}-${i}`} className="cb__note">
              <span className="cb__icon" aria-hidden="true">
                <Warn />
              </span>
              {w.text}
            </p>
          ))}
          <ul className="cb__facts">
            {lead.facts.map((f) => (
              <FactRow key={f.id} fact={f} canShare={f.trust === "seen" && f.seq !== undefined && shareable.has(f.seq) && share !== undefined} share={share} />
            ))}
          </ul>
        </div>
      )}
    </li>
  );
}

const FACT_ICON: Readonly<Record<Fact["trust"], { icon: () => ReactNode; label: string }>> = {
  seen: { icon: Eye, label: "Seen by you" },
  said: { icon: Bubble, label: "Said" },
  fact: { icon: Tick, label: "Fact" },
  mark: { icon: () => <Pin on />, label: "Your mark" },
};

function FactRow({ fact, canShare, share }: { fact: Fact; canShare: boolean; share: CaseBoardProps["share"] }) {
  const [state, setState] = useState<"idle" | "sending" | "sent" | string>("idle");
  const { icon: Icon, label } = FACT_ICON[fact.trust];
  return (
    <li className={`cb__fact cb__fact--${fact.trust}`}>
      <span className="cb__ficon" aria-hidden="true">
        <Icon />
      </span>
      <p>
        <span className="visually-hidden">{label} </span>
        {fact.text}
      </p>
      {canShare && (
        <button
          type="button"
          className="cb__share"
          disabled={state === "sending" || state === "sent"}
          onClick={async () => {
            setState("sending");
            setState((await share!(fact.seq!)) ?? "sent");
          }}
        >
          <Share />
          {state === "sent" ? "Shared" : "Share"}
        </button>
      )}
      {state !== "idle" && state !== "sending" && state !== "sent" && (
        <span className="cb__error" role="alert">
          {state}
        </span>
      )}
    </li>
  );
}

const MARGIN = 8;

/** design §15.4: one pin per lead, on a player or on nobody yet. A native popover lists who to pin it on. */
function PinButton({ lead, pins, name, others, crew }: { lead: Lead; pins: PinsChannel; name: (p: PlayerId) => string; others: readonly PlayerId[]; crew: ReadonlyMap<PlayerId, SeatLook> }) {
  const on = pinOn(pins.pins, lead.id);
  const pinned = on !== undefined;
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const id = `${useId()}-pin`;
  const place = () => {
    const el = pop.current;
    const r = btn.current?.getBoundingClientRect();
    if (!el || !r) return;
    el.style.left = `${Math.min(Math.max(r.right - el.offsetWidth, MARGIN), window.innerWidth - el.offsetWidth - MARGIN)}px`;
    el.style.top = `${Math.max(MARGIN, Math.min(r.bottom, window.innerHeight - el.offsetHeight - MARGIN))}px`;
  };
  const choose = (p: PlayerId | null | undefined) => {
    pins.set(lead.id, p);
    pop.current?.hidePopover();
  };
  // The lead's own players first, then everyone else in seat order.
  const order = [...lead.names.filter((p) => others.includes(p)), ...others.filter((p) => !lead.names.includes(p))];
  return (
    <>
      <button
        ref={btn}
        type="button"
        className={pinned ? "cb__pin is-on" : "cb__pin"}
        aria-pressed={pinned}
        aria-label={pinned ? `Pinned on ${on === null ? "nobody yet" : name(on)}: ${lead.title}` : `Pin: ${lead.title}`}
        popoverTarget={id}
        disabled={!pins.ready}
      >
        <Pin on={pinned} />
      </button>
      <div ref={pop} id={id} className="pinpop" popover="auto" role="group" aria-label={`Pin ${lead.title} on`} onToggle={(e) => (e as unknown as ToggleEvent).newState === "open" && place()}>
        <span className="pinpop__h">Pin on</span>
        {order.map((p) => (
          <button key={p} type="button" className="pinpop__opt" aria-pressed={on === p} onClick={() => choose(p)}>
            <span aria-hidden="true">
              <Avatar name={name(p)} initials={crew.get(p)?.tag} seat={crew.get(p)?.look} size={24} />
            </span>
            {name(p)}
          </button>
        ))}
        <button type="button" className="pinpop__opt" aria-pressed={on === null} onClick={() => choose(null)}>
          <span className="cb__nobody" aria-hidden="true" />
          Nobody yet
        </button>
        {pinned && (
          <button type="button" className="pinpop__opt pinpop__off" onClick={() => choose(undefined)}>
            Unpin
          </button>
        )}
      </div>
    </>
  );
}

/** A lead kind's colours as `--lk` (strong) and `--lk-l` (tint), from the `--lead-*` tokens. */
export const kindStyle = (kind: LeadKind) => ({ "--lk": `var(--lead-${kind})`, "--lk-l": `var(--lead-${kind}-l)` }) as CSSProperties;
