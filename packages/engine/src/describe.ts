// One plain line for every engine event: the ledger, the case file and the
// reveal timeline read through this. Pure; the switch is
// exhaustive, so a new event fails typecheck until it has a line here.
import { JOBS } from "@skimjob/content";
import type { RoomId } from "@skimjob/content";
import type { GameEvent, PlayerId } from "./types";

export interface DescribeContext {
  /** The viewer: their own events read "you". */
  readonly me: PlayerId;
  /** A player's display name (falls back to the id). */
  readonly name: (player: PlayerId) => string;
}

const ALL_ROOMS = Object.fromEntries(Object.values(JOBS).flatMap((j) => Object.values(j.rooms).map((r) => [r.id, r.name])));

/** A room's display name, e.g. "Server room". */
export const roomName = (room: RoomId): string => ALL_ROOMS[room] ?? room;
/** "the Vault", but "Security". */
export const the = (room: RoomId): string => (roomName(room) === "Security" ? "Security" : `the ${roomName(room)}`);

const list = (xs: readonly string[]) => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const coins = (n: number) => `${n} coin${n === 1 ? "" : "s"}`;
/** "Vault 3 bulbs and Office 1 bulb": the lit bells, or "all dark". core §5.1 */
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
    case "moveSubmitted": {
      const { room, pocket, watch, hands } = e.move;
      return `${verb(e.player, "picked", "picked")} ${the(room)} for round ${e.round}${pocket > 0 ? `, pocketing ${pocket}` : ""}${watch ? `, watching ${the(watch)}` : ""}${hands.length > 0 ? `, hired ${hands.length === 1 ? "hand" : "hands"} in ${list(hands.map(the))}` : ""}.`;
    }
    case "defaultMoveAssigned":
      return `${verb(e.player, "missed", "missed")} round ${e.round}'s move and sat on ${the(e.move.room)}.`;
    case "movesClosed":
      return `Every move for round ${e.round} is in. Time for the alibis.`;
    case "alibiLocked":
      return `${verb(e.player, "locked", "locked")} in an alibi for round ${e.round}.`;
    case "alibiPosted":
      return `${verb(e.player, "say", "says")} ${you(e.player) ? "you were" : "they were"} in ${the(e.room)} in round ${e.round}.`;
    case "roundRevealed": {
      const handIns = Object.entries(e.handIns).map(([p, n]) => `${who(p)} ${n}`);
      const heads = Object.entries(e.headCounts).map(([room, n]) => `${roomName(room)} ${n}`);
      return `Round ${e.round}: handed in: ${list(handIns)}. Bodies: ${list(heads)}.`;
    }
    case "coinsTaken":
      return e.lost > 0
        ? `Round ${e.round}, ${roomName(e.room)}: ${verb(e.player, "lost", "lost")} ${coins(e.lost)} to the raid.`
        : `Round ${e.round}, ${roomName(e.room)}: ${verb(e.player, "took", "took")} ${coins(e.duffel + e.pocket)}, ${e.duffel} to the duffel and ${e.pocket} pocketed.`;
    case "roomRaided":
      return `Raid! The police hit ${the(e.room)} in round ${e.round}, caught ${e.players.length === 0 ? "no player" : names(e.players)} and took ${coins(e.lost)}. It is closed through round ${e.closedThrough}. Wanted ${e.wanted}.`;
    case "handsArrested":
      return `${you(e.player) ? "Your" : `${ctx.name(e.player)}'s`} hired ${e.count === 1 ? "hand was" : `hands (${e.count}) were`} arrested in round ${e.round} and will sit out the next one.`;
    case "roomWatched":
      return `Round ${e.round}, on the cameras: ${e.seen.length === 0 ? "nobody" : names(e.seen)} in ${the(e.room)}${you(e.player) ? "" : ` (seen by ${ctx.name(e.player)})`}.`;
    case "coinsCounted":
      return `Round ${e.round}: ${coins(e.taken)} taken from the bank, ${e.handedIn} reached the duffel. ${coins(e.bank)} left in the bank.`;
    case "voteLocked":
      return `${verb(e.player, "locked", "locked")} in a vote for round ${e.round}.`;
    case "voteCast":
      return e.target === null ? `${verb(e.player, "skipped", "skipped")} round ${e.round}'s vote.` : `${verb(e.player, "voted", "voted")} for ${who(e.target)} in round ${e.round}.`;
    case "votesRevealed":
      return e.votes.length === 0
        ? `Round ${e.round}: nobody named anyone.`
        : `Round ${e.round} votes: ${list(e.votes.map((v) => `${verb(v.voter, "named", "named")} ${who(v.target)} (${v.right ? `right, won ${v.coins}` : `wrong, paid ${v.coins}`})`))}.`;
    case "roundSettled":
      return `Round ${e.round}: ${e.handedIn} handed in, ${e.cut} each. Kitty ${e.kitty}.`;
    case "pocketKept":
      return e.coins === 0
        ? `Round ${e.round}: the coins ${verb(e.player, "pocketed", "pocketed")} were caught.`
        : `Round ${e.round}: ${verb(e.player, "kept", "kept")} ${coins(e.coins)}, ${e.kept} in all.`;
    case "bellsCooled":
      return `After round ${e.round} the bells cooled: ${bells(e.bells)}.`;
    case "bankSplit":
      return `The bank ran low: its last ${coins(e.coins)} went to the duffel, ${e.cut} each.`;
    case "gameAborted":
      return "The host ended the game.";
    case "gameEnded": {
      const o = e.outcome;
      const winners = o.winners.length === 0 ? "nobody wins" : `${names(o.winners)} ${o.winners.length === 1 && !you(o.winners[0]!) ? "wins" : "win"}`;
      return o.result === "success"
        ? `Job done! The crew got away with it: ${winners}.`
        : o.reason === "bust"
          ? `Busted: Wanted hit the bust line and the heist failed; ${o.escapees.length === 0 ? "nobody was on the Rooftop" : `${names(o.escapees)} got away over the Rooftop`}; ${winners}.`
          : `The heist was sunk by theft: the crew handed in too little of what it took; ${winners}.`;
    }
    default: {
      const never: never = e;
      return String((never as { type: string }).type);
    }
  }
}
