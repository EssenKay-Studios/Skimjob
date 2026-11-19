// The case board (design §15.4): one player's own view in; the leads, their ⚠,
// the alibi grid, coins by round and the liar score out. The web board draws it
// and the bots read it (their suspicion and the LLM's case file), so a bot's
// "most likely liar" is the board's (design §19.3). It reads only what `viewFor`
// gave the player: the public ledger and their own case file (their trust marks
// included), never the end-of-game reveal: nothing hidden is revealed, only
// shown better. Ids are stable between views (a lead is its round and subject;
// a fact adds its seq in your view), so pins survive new events.
import type { RoleId, RoomId } from "@skimjob/content";
import { bellChecks, overClaimed, storyChecks, type CheckContext, type RoomRound, type RoundFacts } from "./caseChecks";
import { cardName, describeEvent, MEETING_TITLE, perkName, roomName, the } from "./describe";
import { eventsFor, jobFor } from "./overrides";
import { marksOf } from "./said";
import type { AlibiMark, CaseFileEvent, GameCreated, GameEvent, LoggedEvent, PlayerId, PlayerView, PublicEvent } from "./types";

/** Where a fact comes from (§15.4 trust levels), and your own trust marks on alibis (§10). */
export type Trust = "fact" | "seen" | "said" | "mark";

/** The ⚠ kinds (§15.4). */
export type WarningKind = "seenElsewhere" | "notSeen" | "tooQuiet" | "tooLoud" | "overClaimed";

export interface Fact {
  /** Unique across the board and stable between views. */
  readonly id: string;
  readonly text: string;
  readonly trust: Trust;
  /** Your case-file entry it came from (a "you saw" line), which you can share to crew chat (§15.2). */
  readonly seq?: number;
}

export interface Warning {
  readonly kind: WarningKind;
  /** One short line: what doesn't add up. */
  readonly text: string;
  /** The players it points at (none for "too loud"). */
  readonly names: readonly PlayerId[];
}

/** What a lead is about (§15.4). "end" is the game's last lead. */
export type LeadKind = "room" | "meeting" | "market" | "missing" | "wanted" | "round" | "crew" | "end";

export interface Lead {
  /** Unique and stable: what a pin remembers. */
  readonly id: string;
  readonly kind: LeadKind;
  readonly round: number;
  readonly title: string;
  /** The one line under the title, e.g. "rang 1 · seen Ben" or "10 taken · 8 reached the duffel". */
  readonly summary?: string;
  /** A bell rang in it (a room, a raid). */
  readonly bell: boolean;
  /** Empty: nothing contradicts. */
  readonly warnings: readonly Warning[];
  /** Players the lead mentions. */
  readonly names: readonly PlayerId[];
  readonly facts: readonly Fact[];
}

/** One line of a liar score: +1 for a ⚠ or your Liar mark, −1 for your Trusted mark. design §15.4 */
export interface ScoreReason {
  readonly round: number;
  readonly points: 1 | -1;
  readonly text: string;
}

export interface LiarScore {
  readonly player: PlayerId;
  readonly points: number;
  /** Newest first. */
  readonly reasons: readonly ScoreReason[];
}

/** Your own take in a round (private to you): where, how many coins and where they went, or sat out. design §10.2 */
export type OwnTake = { readonly room: RoomId; readonly took: number; readonly duffel: number; readonly pocket: number; readonly seized: number } | "satOut";

/** One player in one round, as the card shows them. design §10.2, §15.4 */
export interface GridCell {
  readonly round: number;
  /** Where they say they were ("says"), or where the game put them when they gave no alibi ("fact"); null: unknown. */
  readonly room: RoomId | null;
  readonly kind: "says" | "fact" | null;
  /** You saw them in your own room that round (your own sighting; never in a blacked-out room). */
  readonly withYou: boolean;
  /** A ⚠ that round names them. */
  readonly warned: boolean;
  /** Your trust mark on their alibi that round. */
  readonly mark: AlibiMark | null;
  /** Your own row only: what you took and where it went. */
  readonly take?: OwnTake;
}

export interface GridRow {
  readonly player: PlayerId;
  /** Rounds 1 to the latest played, in order. */
  readonly cells: readonly GridCell[];
}

/** One round's coins: taken from the bank, and how many reached the duffel (the rest never did). design §7.4 */
export interface CoinRound {
  readonly round: number;
  readonly taken: number;
  readonly reached: number;
}

export interface CaseData {
  readonly leads: readonly Lead[];
  /** Every other player's liar score, most likely liar first (ties: the newest reason, then seat order). */
  readonly scores: readonly LiarScore[];
  /** One row per player in seat order, you included. */
  readonly grid: readonly GridRow[];
  readonly coins: readonly CoinRound[];
  /** The bank's coins at the start and now. */
  readonly bank: { readonly start: number; readonly now: number };
  /** The round picker: the job's round cap, and the rounds resolved so far (design §10, §15.4). */
  readonly roundCap: number;
  readonly played: number;
}

/** The most likely liar: the top score, if it is above 0. Never you. design §15.4 */
export const liarOf = (data: Pick<CaseData, "scores">): LiarScore | null => (data.scores[0] && data.scores[0].points > 0 ? data.scores[0] : null);

interface Draft {
  readonly id: string;
  readonly kind: LeadKind;
  readonly round: number;
  title: string;
  summary: string[];
  bell: boolean;
  readonly names: Set<PlayerId>;
  readonly facts: Fact[];
  readonly warnings: Warning[];
}

interface MutableRoom {
  rings: number | null;
  /** The lit bulbs `rings` came to (for a bell whose start you never saw). */
  lit: number | null;
  hidden: boolean;
  raided: boolean;
  seized: number;
  dark: boolean;
  watched: boolean;
  seen: Map<PlayerId, "room" | "feed">;
  myCoins: number | null;
}

interface MutableRound {
  card: RoundFacts["card"];
  readonly rooms: Map<RoomId, MutableRoom>;
  readonly alibis: Map<PlayerId, RoomId>;
  readonly noAlibi: Map<PlayerId, RoomId>;
  bankEmptied: boolean;
}

/** Public or private, by where the event sits (design §15.4 trust levels): said, a game fact, or seen by you. */
const trustOf = (e: GameEvent): Trust => (e.visibility.kind === "public" ? (e.type === "said" ? "said" : "fact") : "seen");

/** The public setup event (first in every ledger). */
const setupOf = (view: PlayerView): GameCreated | null => {
  for (const { event } of view.ledger) if (event.type === "gameCreated") return event;
  return null;
};

/** Everyone in seat order, you included, with their names. */
const seatsOf = (view: PlayerView): readonly { readonly id: PlayerId; readonly name: string }[] =>
  setupOf(view)?.players ?? [...view.players, { id: view.me.id, name: view.me.id }];

/**
 * design §15.4: the case board for `view`'s seat. `slot` shows a meeting slot
 * to people (the engine's slots are opaque labels); bots read it as is.
 */
/**
 * The round a power's result belongs to (owner, 19 Nov): the round an Audit or a Detective looked at, the
 * round a blackout darkened (only once its power cut is announced: a game can end first), else the round
 * it was used. The case board and the round's card file it there.
 */
export function abilityRound(e: Extract<GameEvent, { type: "abilityResolved" }>, view: Pick<PlayerView, "ledger">): number {
  const a = e.ability;
  if (a.kind === "audit" || a.kind === "detect") return a.round;
  if (a.kind === "blackout" && view.ledger.some(({ event: p }) => p.type === "powerCut" && p.round === e.round + 1 && p.room === a.room)) return e.round + 1;
  return e.round;
}

export function caseData(view: PlayerView, slot: (s: string) => string = (x) => x): CaseData {
  const me = view.me.id;
  const seats = seatsOf(view);
  const names = new Map(seats.map((p) => [p.id, p.name]));
  const name = (p: PlayerId) => names.get(p) ?? p;
  const describe = (e: GameEvent) => describeEvent(e, { me, name, slot });
  const who = (p: PlayerId) => (p === me ? "you" : name(p));
  const setup = setupOf(view);
  const job = jobFor({ job: setup?.job ?? "bank", contentOverrides: setup?.contentOverrides ?? null, ...(setup && { ruleset: setup.ruleset }) });

  const drafts = new Map<string, Draft>();
  const lead = (kind: LeadKind, id: string, round: number, title: string): Draft => {
    let d = drafts.get(id);
    if (!d) drafts.set(id, (d = { id, kind, round, title, summary: [], bell: false, names: new Set(), facts: [], warnings: [] }));
    return d;
  };
  const fact = (d: Draft, id: string, text: string, trust: Trust, names: readonly PlayerId[] = [], seq?: number) => {
    d.facts.push({ id: `${d.id}:${id}`, text, trust, ...(seq !== undefined && { seq }) });
    for (const p of names) if (p !== me) d.names.add(p);
  };
  const roomLead = (round: number, room: RoomId) => lead("room", `r${round}.room.${room}`, round, roomName(room));
  // Owner, 19 Nov: your own power's line replaces the public line about the same thing (a hidden bell,
  // a power cut, a reopened room), so a lead never says it twice. Keys: "<kind>:<round>:<room>".
  const publicLine = new Map<string, string>();
  const mine = new Set<string>();
  const meetingLead = (round: number, meetingId: string) => lead("meeting", `m.${meetingId}`, round, "Meeting");
  const crewLead = (round: number) => lead("crew", `r${round}.crew`, round, "Crew");

  const rounds = new Map<number, MutableRound>();
  const roundOf = (r: number): MutableRound => {
    let x = rounds.get(r);
    if (!x) rounds.set(r, (x = { card: null, rooms: new Map(), alibis: new Map(), noAlibi: new Map(), bankEmptied: false }));
    return x;
  };
  const roomOf = (r: number, room: RoomId): MutableRoom => {
    const rr = roundOf(r).rooms;
    let x = rr.get(room);
    if (!x) rr.set(room, (x = { rings: null, lit: null, hidden: false, raided: false, seized: 0, dark: false, watched: false, seen: new Map(), myCoins: null }));
    return x;
  };
  /** Lit bulbs as last seen per room; a room missing has an unknown bell (hidden, or off). */
  let known = new Map<RoomId, number>(view.rooms.map((r) => [r, 0]));
  /** Rooms whose bell went off (a raid) or was reopened: back at 0 when they ring again. */
  const atZero = new Set<RoomId>();
  const sold = new Map<string, number>();
  const bought = new Map<string, number>();
  const count = (m: Map<string, number>, round: number, perk: string) => m.set(`${round}:${perk}`, (m.get(`${round}:${perk}`) ?? 0) + 1);
  const claims = new Map<PlayerId, { role: RoleId; round: number }>();
  /** Your own Plant evidence: "round:room" → the player you put on its feeds. You know that sighting is fake. */
  const myPlants = new Map<string, PlayerId>();
  let round = 0;
  let played = 0;
  let bankStart = view.bank;
  const coins: CoinRound[] = [];
  const takes = new Map<number, OwnTake>();
  /** Per round, who you saw in your own room (never in a blacked-out one: the engine shows nobody there). */
  const withYou = new Map<number, ReadonlySet<PlayerId>>();

  const all: LoggedEvent<PublicEvent | CaseFileEvent>[] = [...view.ledger, ...view.caseFile].sort((a, b) => a.seq - b.seq);
  for (const { seq, event: e } of all) {
    const trust = trustOf(e);
    const text = () => describe(e);
    switch (e.type) {
      case "roundStarted":
        round = e.round;
        break;
      case "eventFlipped": {
        roundOf(e.round).card = { round: e.round, id: e.card, room: e.room };
        const d = lead("round", `r${e.round}.event`, e.round, cardName(e.card));
        if (e.room) d.summary.push(`${roomName(e.room)} closed`);
        fact(d, `${seq}`, text(), trust);
        break;
      }
      case "auditReport":
      case "insideTip": {
        const d = e.type === "insideTip" ? crewLead(e.round) : lead("round", `r${e.round}.event`, e.round, "Audit");
        fact(d, `${seq}`, text(), trust, e.type === "insideTip" ? [e.subject] : []);
        break;
      }
      case "powerCut": {
        roomOf(e.round, e.room).dark = true;
        fact(roomLead(e.round, e.room), `${seq}`, text(), trust);
        publicLine.set(`blackout:${e.round}:${e.room}`, `${roomLead(e.round, e.room).id}:${seq}`);
        break;
      }
      case "coinsGrabbed": {
        roomOf(e.round, e.room).myCoins = e.duffel + e.pocket + e.seized;
        takes.set(e.round, { room: e.room, took: e.duffel + e.pocket + e.seized, duffel: e.duffel, pocket: e.pocket, seized: e.seized });
        fact(roomLead(e.round, e.room), `${seq}`, text(), trust);
        break;
      }
      case "defaultMoveAssigned":
        if (e.move === null) takes.set(e.round, "satOut");
        fact(lead("missing", `r${e.round}.haul`, e.round, "Haul"), `${seq}`, text(), trust);
        break;
      case "duffelSplit":
        fact(lead("missing", `r${e.round}.haul`, e.round, "Haul"), `${seq}`, text(), trust);
        break;
      case "roundResolved": {
        played = e.round;
        roundOf(e.round).bankEmptied = e.bank === 0;
        coins.push({ round: e.round, taken: e.taken, reached: e.taken - e.missing });
        const d = lead("missing", `r${e.round}.haul`, e.round, "Haul");
        if (e.missing > 0) {
          d.title = `${e.missing} ${e.missing === 1 ? "coin" : "coins"} went missing`;
          d.summary.push(`${e.taken} taken · ${e.taken - e.missing} reached the duffel`);
        } else d.summary.push(`${e.taken} taken · none missing`);
        fact(d, `${seq}`, text(), trust);
        break;
      }
      case "bellsRung": {
        for (const room of e.hidden) {
          const rr = roomOf(e.round, room);
          rr.hidden = true;
          fact(roomLead(e.round, room), `${seq}.hidden`, "The bell is hidden: it shows ?.", trust);
          publicLine.set(`hide:${e.round}:${room}`, `${roomLead(e.round, room).id}:${seq}.hidden`);
        }
        for (const [room, lit] of Object.entries(e.bells)) {
          const rr = roomOf(e.round, room);
          const before = known.get(room) ?? (atZero.has(room) ? 0 : undefined);
          atZero.delete(room);
          rr.lit = lit;
          rr.rings = before === undefined ? null : lit - before;
          if (rr.rings === 0) continue;
          const d = roomLead(e.round, room);
          d.bell = true;
          fact(d, `${seq}.bell`, rr.rings === null ? `The bell shows ${lit} lit.` : `The bell rang ${rr.rings === 1 ? "once" : `${rr.rings} times`} (${lit} lit).`, trust);
        }
        break;
      }
      case "roomRaided": {
        const rr = roomOf(e.round, e.room);
        rr.raided = true;
        rr.seized = e.seized;
        known.delete(e.room);
        atZero.add(e.room);
        const d = roomLead(e.round, e.room);
        d.bell = true;
        fact(d, `${seq}`, text(), trust);
        fact(lead("wanted", `r${e.round}.wanted`, e.round, "Wanted"), `${seq}`, `Wanted rose to ${e.wanted} of ${job.alarm.bustStars}.`, trust);
        break;
      }
      case "bellsCooled":
        known = new Map(Object.entries(e.bells));
        break;
      case "roomReopened":
        atZero.add(e.room);
        fact(roomLead(e.round, e.room), `${seq}`, text(), trust);
        publicLine.set(`reopen:${e.round}:${e.room}`, `${roomLead(e.round, e.room).id}:${seq}`);
        break;
      case "roomSighting": {
        const rr = roomOf(e.round, e.room);
        rr.watched ||= !rr.dark;
        for (const p of e.others) rr.seen.set(p, "room");
        if (e.player === me) withYou.set(e.round, new Set(e.others));
        fact(roomLead(e.round, e.room), `${seq}`, text(), trust, e.others, seq);
        break;
      }
      case "roomWatched": {
        const rr = roomOf(e.round, e.room);
        if (!e.offline) {
          rr.watched = true;
          for (const p of e.seen) if (!rr.seen.has(p)) rr.seen.set(p, "feed");
        }
        fact(roomLead(e.round, e.room), `${seq}`, text(), trust, e.seen, seq);
        break;
      }
      case "alibiWindowClosed":
        // design §10: each player with no alibi is shown in their real room, as a fact.
        for (const { player, room } of e.noAlibi) {
          roundOf(e.round).noAlibi.set(player, room);
          fact(roomLead(e.round, room), `${seq}.${player}`, `${player === me ? "You" : name(player)} had no alibi: in ${the(room)}, round ${e.round}`, trust, [player]);
        }
        break;
      case "alibiMarked":
        break; // your marks, latest of each, are added below (marksOf)
      case "said": {
        const s = e.statement;
        if (s.kind === "alibi") {
          roundOf(s.round).alibis.set(s.player, s.room);
          fact(roomLead(s.round, s.room), `${seq}`, text(), trust, [s.player]);
        } else {
          if (s.player !== me) claims.set(s.player, { role: s.role, round });
          fact(crewLead(round), `${seq}`, text(), trust, [s.player]);
        }
        break;
      }
      case "abilityResolved": {
        const a = e.ability;
        if (a.kind === "lookout") break; // its feeds are the roomWatched lines
        if (a.kind === "detect" || a.kind === "absolve") fact(crewLead(abilityRound(e, view)), `${seq}`, text(), trust, [a.target]);
        else {
          // A blackout darkens the next round: its line sits with that round's room (owner, 19 Nov).
          const at = abilityRound(e, view);
          fact(roomLead(at, a.room), `${seq}`, text(), trust);
          if (a.kind === "hide" || a.kind === "blackout" || a.kind === "reopen") mine.add(`${a.kind}:${at}:${a.room}`);
        }
        break;
      }
      case "abilityAlreadyDone":
      case "sinsAbsolved":
        fact(crewLead(e.round), `${seq}`, text(), trust);
        break;
      case "perkSold":
      case "perkBought": {
        const perk = e.type === "perkSold" ? e.perk : e.perk.kind;
        if (e.type === "perkBought" && e.perk.kind === "plantEvidence") myPlants.set(`${e.round}:${e.perk.room}`, e.perk.target);
        count(e.type === "perkSold" ? sold : bought, e.round, perk);
        const d = lead("market", `r${e.round}.market`, e.round, "Black market");
        if (e.type === "perkSold") d.summary.push(`Someone bought ${perkName(perk)} · ${e.cost}`);
        fact(d, `${seq}`, text(), trust);
        break;
      }
      case "voteSealed":
        fact(crewLead(round), `${seq}`, text(), trust);
        break;
      case "meetingScheduled":
      case "emergencyMeetingCalled":
      case "meetingOpened":
      case "voteCast":
      case "meetingClosed":
      case "shakedownPending":
      case "shakedownCancelled":
      case "shakedownResolved":
      case "bailChosen": {
        const d = meetingLead(round, e.meetingId);
        const names: PlayerId[] = [];
        if (e.type === "meetingOpened") d.title = MEETING_TITLE[e.kind];
        if (e.type === "emergencyMeetingCalled") {
          d.title = MEETING_TITLE.emergency;
          d.summary.push(`called by ${who(e.by)}`);
          names.push(e.by);
        }
        if (e.type === "meetingScheduled") d.summary.push(`set for ${slot(e.slot)}`);
        if (e.type === "voteCast") names.push(e.player);
        if (e.type === "meetingClosed") {
          const r = e.result;
          d.summary = [r.kind === "shakedown" ? `${who(r.target)} voted out` : r.kind === "skipped" ? "skipped" : "a tie"];
          if (r.kind === "shakedown") names.push(r.target);
        }
        if (e.type === "shakedownResolved") d.summary = [`${who(e.target)} shaken down · ${e.clean ? "clean" : `${e.taken} back`}`];
        if (e.type === "shakedownCancelled") d.summary = ["a shakedown fell through"];
        fact(d, `${seq}`, text(), trust, names);
        break;
      }
      case "gameEnded":
        fact(lead("end", "end", round, "The end"), `${seq}`, text(), trust, e.outcome.winners);
        break;
      // Housekeeping (setup, lock-ins, your own move edits, meeting-time proposals) lives on the seats and the panels.
      case "bankFilled":
        bankStart = e.coins;
        break;
      case "gameAborted":
      case "gameCreated":
      case "roomsSet":
      case "roleDealt":
      case "roleListShown":
      case "shopDealt":
      case "moveLocked":
      case "moveSubmitted":
      case "meetingProposed":
      case "meetingProposalAccepted":
        break;
      default: {
        const unknown: never = e;
        void unknown;
      }
    }
  }

  // design §12: a feed sighting you planted yourself isn't evidence (a real one from your own room stays).
  for (const [key, target] of myPlants) {
    const [r, room] = [Number(key.slice(0, key.indexOf(":"))), key.slice(key.indexOf(":") + 1)];
    const rr = rounds.get(r)?.rooms.get(room);
    if (rr?.seen.get(target) === "feed") rr.seen.delete(target);
  }

  // design §10: your own trust marks (secret to you), the latest of each, on the lead of the room the alibi named.
  const marks = marksOf(view.caseFile.map((l) => l.event), me);
  for (const [key, mark] of marks) {
    const [r, target] = [Number(key.slice(0, key.indexOf("/"))), key.slice(key.indexOf("/") + 1)];
    const at = rounds.get(r)?.alibis.get(target) ?? rounds.get(r)?.noAlibi.get(target);
    const where = at === undefined ? `round ${r}` : `${the(at)}, round ${r}`;
    const text = mark === "liar" ? `${name(target)} lied about ${where}` : `You trust ${name(target)}'s alibi: ${where}`;
    fact(at === undefined ? crewLead(r) : roomLead(r, at), `mark.${target}`, text, "mark", [target]);
  }

  // design §15.4: the ⚠ checks, each round as your view shows it.
  const ctx: CheckContext = {
    me,
    myRole: view.me.role,
    job,
    events: eventsFor({ contentOverrides: setup?.contentOverrides ?? null }),
    roleList: view.roleList,
    crewSize: view.players.length + 1,
  };
  const n = (m: Map<string, number>, r: number, perk: string) => m.get(`${r}:${perk}`) ?? 0;
  const found = [...rounds].flatMap(([r, x]) => {
    const facts: RoundFacts = {
      round: r,
      card: x.card,
      rooms: new Map<RoomId, RoomRound>(x.rooms),
      alibis: x.alibis,
      noAlibi: x.noAlibi,
      softShoes: n(sold, r - 1, "softShoes") - n(bought, r - 1, "softShoes"),
      planted: n(sold, r, "plantEvidence") - n(bought, r, "plantEvidence"),
      mySoftShoes: n(bought, r - 1, "softShoes") > 0,
      bankEmptied: x.bankEmptied,
    };
    return [...storyChecks(facts, me, name), ...bellChecks(facts, ctx, name)];
  });
  for (const f of [...found, ...overClaimed(claims, ctx, name)]) {
    const d = f.room === null ? crewLead(f.round) : roomLead(f.round, f.room);
    d.warnings.push(f.warning);
    for (const p of f.warning.names) d.names.add(p);
  }

  // Room summaries, from the round as gathered.
  for (const [r, x] of rounds)
    for (const [room, rr] of x.rooms) {
      const d = drafts.get(`r${r}.room.${room}`);
      if (!d) continue;
      const seen = [...rr.seen.keys()].map(who);
      const claimed = [...x.alibis].filter(([, at]) => at === room).map(([p]) => who(p));
      d.summary = [
        rr.raided ? `raid · ${rr.seized} seized` : rr.hidden ? "bell ?" : rr.rings ? `rang ${rr.rings === 1 ? "once" : rr.rings}` : null,
        // design §11.1, §18: the announcement's own form, never a bare "power cut" (the dropped R6 card's name).
        rr.dark ? `Power cut in the ${roomName(room)}` : null,
        seen.length ? `seen ${seen.join(", ")}` : null,
        claimed.length ? `claimed ${claimed.join(", ")}` : rr.rings ? "claimed nobody" : null,
      ].filter((s): s is string => s !== null);
    }

  const superseded = new Set([...publicLine].filter(([key]) => mine.has(key)).map(([, id]) => id));
  const leads: Lead[] = [...drafts.values()].map((d) => ({
    id: d.id,
    kind: d.kind,
    round: d.round,
    title: d.title,
    ...(d.summary.length ? { summary: d.summary.join(" · ") } : {}),
    bell: d.bell,
    warnings: d.warnings,
    names: [...d.names],
    facts: d.facts.filter((f) => !superseded.has(f.id)),
  }));

  // design §15.4 Who says where: every seat, every round played, as the card shows them.
  const order = seats.map((p) => p.id);
  const warned = new Set(leads.flatMap((l) => l.warnings.flatMap((w) => w.names.map((p) => `${l.round}/${p}`))));
  const grid: GridRow[] = order.map((player) => ({
    player,
    cells: Array.from({ length: played }, (_, i): GridCell => {
      const r = i + 1;
      const x = rounds.get(r);
      const said = x?.alibis.get(player);
      const real = x?.noAlibi.get(player);
      const take = player === me ? takes.get(r) : undefined;
      return {
        round: r,
        room: said ?? real ?? null,
        kind: said !== undefined ? "says" : real !== undefined ? "fact" : null,
        withYou: withYou.get(r)?.has(player) ?? false,
        warned: warned.has(`${r}/${player}`),
        mark: marks.get(`${r}/${player}`) ?? null,
        ...(take !== undefined && { take }),
      };
    }),
  }));

  const scores = liarScores(leads, marks, me, order, name);

  return {
    leads,
    scores,
    grid,
    coins,
    bank: { start: bankStart, now: view.bank },
    roundCap: job.roundCap,
    played,
  };
}

/**
 * design §15.4 Most likely liar: every other player's score, +1 per ⚠ that names
 * them, +1 for each Liar mark of yours and −1 for each Trusted one. Highest
 * first; ties go to the newest reason (the later round, then the later lead), then seat order.
 */
export function liarScores(
  leads: readonly Lead[],
  marks: ReadonlyMap<string, AlibiMark>,
  me: PlayerId,
  seats: readonly PlayerId[],
  name: (p: PlayerId) => string,
): LiarScore[] {
  const reasons = new Map<PlayerId, (ScoreReason & { at: number })[]>(seats.filter((p) => p !== me).map((p) => [p, []]));
  leads.forEach((l, i) =>
    l.warnings.forEach((w, j) => {
      for (const p of new Set(w.names)) reasons.get(p)?.push({ round: l.round, points: 1, text: w.text, at: i * 1000 + j });
    }),
  );
  for (const [key, mark] of marks) {
    const [r, target] = [Number(key.slice(0, key.indexOf("/"))), key.slice(key.indexOf("/") + 1)];
    const text = mark === "liar" ? `R${r}: you marked ${name(target)} Liar.` : `R${r}: you trust ${name(target)}'s alibi.`;
    reasons.get(target)?.push({ round: r, points: mark === "liar" ? 1 : -1, text, at: Number.MAX_SAFE_INTEGER });
  }
  const newest = (a: { round: number; at: number }, b: { round: number; at: number }) => b.round - a.round || b.at - a.at;
  return [...reasons]
    .map(([player, rs]) => ({ player, points: rs.reduce((n, x) => n + x.points, 0), sorted: rs.sort(newest) }))
    .sort((a, b) => b.points - a.points || (a.sorted[0] && b.sorted[0] ? newest(a.sorted[0], b.sorted[0]) : b.sorted.length - a.sorted.length) || seats.indexOf(a.player) - seats.indexOf(b.player))
    .map(({ player, points, sorted }) => ({ player, points, reasons: sorted.map(({ at: _, ...x }) => x) }));
}

/**
 * The board as plain text, for an LLM bot's case file (design §19.3): the liar
 * scores with their reasons (facts, not a verdict), who says where, coins by
 * round and the leads that don't add up. Only what `data` holds: the seat's own view.
 */
export function caseText(data: CaseData, view: PlayerView): string {
  const names = new Map(seatsOf(view).map((p) => [p.id, p.name]));
  const name = (p: PlayerId) => (p === view.me.id ? "You" : (names.get(p) ?? p));
  const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);
  const cell = (c: GridCell) => {
    const take = c.take === undefined ? "" : c.take === "satOut" ? " (sat out)" : ` (took ${c.take.took}: ${c.take.duffel} duffel, ${c.take.pocket} pocket)`;
    const flags = [c.kind === "fact" ? "no alibi" : null, c.withYou ? "was with you" : null, c.warned ? "⚠" : null, c.mark ? `marked ${c.mark}` : null].filter(Boolean);
    return `R${c.round} ${c.room === null ? "?" : roomName(c.room)}${take}${flags.length ? ` [${flags.join(", ")}]` : ""}`;
  };
  const scores = data.scores.filter((s) => s.reasons.length > 0);
  const warned = data.leads.filter((l) => l.warnings.length > 0);
  return [
    "Liar scores (+1 per ⚠ and per Liar mark, −1 per Trusted mark; evidence, not a verdict):",
    ...(scores.length ? scores.map((s) => `- ${name(s.player)}: ${signed(s.points)} (${s.reasons.map((r) => r.text).join("; ")})`) : ["- nobody yet"]),
    "Who says where:",
    ...data.grid.map((r) => `- ${name(r.player)}: ${r.cells.map(cell).join(" · ") || "no rounds yet"}`),
    `Coins by round (bank ${data.bank.start} → ${data.bank.now}):`,
    ...data.coins.map((c) => `- R${c.round}: ${c.taken} taken, ${c.reached} reached the duffel, ${c.taken - c.reached} missing`),
    "Doesn't add up:",
    ...(warned.length ? warned.flatMap((l) => l.warnings.map((w) => `- R${l.round} ${l.title}: ${w.text}`)) : ["- nothing yet"]),
  ].join("\n");
}
