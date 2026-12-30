// One plain line for every engine event: the ledger, the case file, the case
// board (web and bots alike) and the reveal timeline read through this. Pure; the switch is
// exhaustive, so a new event fails typecheck until it has a line here. design §13
import { BANK_JOB, EVENTS, JOBS, lineWords } from "@skimjob/content";
import type { RoomId } from "@skimjob/content";
import type { GameEvent, PlayerId } from "./types";

export interface DescribeContext {
  /** The viewer: their own events read "you". */
  readonly me: PlayerId;
  /** A player's display name (falls back to the id). */
  readonly name: (player: PlayerId) => string;
}

const ALL_ROOMS = Object.fromEntries(Object.values(JOBS).flatMap((j) => Object.values(j.rooms).map((r) => [r.id, r.name])));

/** A room's display name, e.g. "Deposit boxes". */
export const roomName = (room: RoomId): string => ALL_ROOMS[room] ?? room;
/** "the Vault", but "Security". */
export const the = (room: RoomId): string => (roomName(room) === "Security" ? "Security" : `the ${roomName(room)}`);
/** An event card's display name, e.g. "Shift change". */
export const cardName = (card: string): string => EVENTS[card]?.name ?? card;

const list = (xs: readonly string[]) => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** "Vault 3 bulbs and Office 1 bulb": the lit bells, or "all dark". design §5.1 */
const bells = (lit: Readonly<Record<RoomId, number>>) => {
  const on = Object.entries(lit).filter(([, n]) => n > 0);
  return on.length === 0 ? "all dark" : list(on.map(([room, n]) => `${roomName(room)} ${n} bulb${n === 1 ? "" : "s"}`));
};
export function describeEvent(event: GameEvent, ctx: DescribeContext): string {
  return cap(line(event, ctx));
}

function line(e: GameEvent, ctx: DescribeContext): string {
  const you = (p: PlayerId) => p === ctx.me;
  /** "you" or the player's name, as a sentence subject or object. */
  const who = (p: PlayerId) => (you(p) ? "you" : ctx.name(p));
  /** Picks the verb form for the subject: "you claim" / "Dez claims". */
  const verb = (p: PlayerId, second: string, third: string) => `${who(p)} ${you(p) ? second : third}`;
  const names = (ps: readonly PlayerId[]) => list(ps.map(who));

  switch (e.type) {
    case "gameCreated":
      return `${e.players.length} players set out to rob ${JOBS[e.job]?.name ?? e.job}.`;
    case "rngSeeded":
      return `The deck was shuffled with seed ${e.seed}.`;
    case "roomsSet":
      return `Rooms in play: ${list(e.rooms.map(roomName))}.`;
    case "bankFilled":
      return `The bank holds ${e.coins} coins.`;
    case "rngAdvanced":
      return "The dice rolled.";
    case "roundStarted":
      return `Round ${e.round} begins.`;
    case "moveLocked":
      return `${verb(e.player, "locked", "locked")} in a move for round ${e.round}.`;
    case "moveSubmitted":
      return `${verb(e.player, "picked", "picked")} the ${roomName(e.move.room)} for round ${e.round}${e.move.pocket > 0 ? `, pocketing ${e.move.pocket} of ${e.move.duffel + e.move.pocket}` : ", handing everything in"}${e.move.watch ? `, watching the ${roomName(e.move.watch)}` : ""}.`;
    case "defaultMoveAssigned":
      // design §3.3 (owner, 19 Nov): a missed move lies low on the Rooftop.
      return `${verb(e.player, "missed", "missed")} round ${e.round}'s deadline: ${you(e.player) ? "you lay" : "they lay"} low on the ${roomName(e.move.room)}, grabbing nothing.`;
    case "coinsGrabbed":
      // design §5.3: in a raided room the police seized the whole grab.
      return e.seized > 0
        ? `Round ${e.round}, ${roomName(e.room)}: ${verb(e.player, "grabbed", "grabbed")} ${e.seized} coins, and the police seized them all.`
        : `Round ${e.round}, ${roomName(e.room)}: ${verb(e.player, "grabbed", "grabbed")} ${e.duffel + e.pocket} coins, ${e.duffel} to the duffel and ${e.pocket} pocketed.`;
    case "roomSighting":
      return e.others.length === 0
        ? `Round ${e.round}: ${verb(e.player, "were", "was")} alone in the ${roomName(e.room)}.`
        : `Round ${e.round}: in the ${roomName(e.room)}, ${verb(e.player, "saw", "saw")} ${names(e.others)}.`;
    case "roomWatched":
      // design §3.1 (owner, 19 Nov): Security's cameras also count the coins taken there.
      return `Round ${e.round}, on the cameras: ${e.seen.length === 0 ? "nobody" : names(e.seen)} in the ${roomName(e.room)}, ${e.taken} ${e.taken === 1 ? "coin" : "coins"} taken${you(e.player) ? "" : ` (seen by ${ctx.name(e.player)})`}.`;
    case "roundResolved":
      return `Round ${e.round}: ${e.taken} taken, ${e.missing} ${e.missing === 1 ? "coin" : "coins"} went missing, ${e.bank} coins left in the bank.`;
    case "duffelSplit":
      return `Round ${e.round}: the duffel split ${e.cut} each (share now ${e.share}, kitty ${e.kitty}).`;
    case "bellsRung":
      return `Round ${e.round} bells: ${bells(e.bells)}.`;
    case "roomRaided":
      return `Raid! The police hit the ${roomName(e.room)} in round ${e.round} and seized ${e.seized} coin${e.seized === 1 ? "" : "s"}. It is taped off through round ${e.closedThrough}. Wanted ${e.wanted}.`;
    case "bellsCooled":
      return `After round ${e.round} the bells cooled: ${bells(e.bells)}.`;
    case "eventFlipped":
      return `Round ${e.round} event: ${cardName(e.card)}${e.room ? ` (the ${roomName(e.room)} is closed)` : ""}.`;
    case "auditReport": {
      // design §13: how many coins reached the duffel from each room.
      const handedIn = Object.entries(e.duffel).filter(([, n]) => n > 0);
      return handedIn.length === 0
        ? `Audit of round ${e.round}: no coins reached the duffel.`
        : `Audit of round ${e.round}: ${list(handedIn.map(([room, n]) => `${roomName(room)} ${n}`))} reached the duffel.`;
    }
    case "said": {
      // design §10: what people said.
      const s = e.statement;
      return `${verb(s.player, "say", "says")} ${you(s.player) ? "you were" : "they were"} in the ${roomName(s.room)} in round ${s.round}.`;
    }
    case "alibiWindowClosed":
      // design §10: the round's card is out; who posted no alibi is a fact.
      return `Round ${e.round}'s alibis are in.`;
    case "gameAborted":
      return "The host ended the game.";
    case "gameEnded": {
      const o = e.outcome;
      const winners = o.winners.length === 0 ? "nobody wins" : `${names(o.winners)} ${o.winners.length === 1 && !you(o.winners[0]!) ? "wins" : "win"}`;
      return o.result === "success"
        ? `Job done! The crew got away with it: ${winners}.`
        : o.reason === "bust"
          ? `Busted: Wanted hit the bust line and the heist failed; ${o.escapees.length === 0 ? "nobody was on the Rooftop" : `${names(o.escapees)} got away over the Rooftop`}; ${winners}.`
          : `The heist was sunk by theft: under ${lineWords(BANK_JOB.honestyLine)} of the coins taken reached the crew; ${winners}.`;
    }
    default: {
      const never: never = e;
      return String((never as { type: string }).type);
    }
  }
}
