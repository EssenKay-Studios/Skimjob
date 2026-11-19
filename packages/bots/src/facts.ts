// Plain facts for a decision, worked out by today's bot code from the seat's
// own view: what a bot's brain (later an LLM) reads next to the engine's list
// of options (`choicesFor`). Facts, not a ranking: nothing here says which
// option is best. design §19.3, §18
import type { RoomId } from "@skimjob/content";
import { caseData, caseText, jobFor, roomDef, type PlayerId, type PlayerView } from "@skimjob/engine";
import { createdOf, ofType } from "./read";
import { bustDanger, jobThisRound, openRooms, quietGrab, raidRisk, ringsLeft } from "./alarm";

/** One open room this round. design §3.2, §5.2, §5.3 */
export interface RoomFacts {
  /** The most coins you can grab there this round. */
  readonly coins: number;
  /** How close grabbing all of them brings its bell to a raid on your coins alone: 1 or more is a raid. Others' coins ring too. */
  readonly raidRisk: number;
  /** The most coins whose rings keep its bell below a raid (all of them if even 1 would raid). */
  readonly quietGrab: number;
  /**
   * The rings its bell can still take this round before a raid, from everyone in the room together
   * (each coin rings once, a quiet room's coins none): anyone else heading there shares this with you.
   */
  readonly ringsLeft: number;
}

export interface Facts {
  /** Each room open this round. */
  readonly rooms: Readonly<Record<RoomId, RoomFacts>>;
  /** Wanted against the bust line: 1 is one raid from a bust. design §5.4, §5.5 */
  readonly bustDanger: number;
  /** Each other player's liar score on your case board (higher is more suspicious): evidence, not a verdict. design §15.4, §19.3 */
  readonly suspicion: Readonly<Record<PlayerId, number>>;
  /** Your case board as text: the liar scores with their reasons, who says where, coins by round, what doesn't add up. design §15.4, §19.3 */
  readonly board: string;
  /** Coins in your stash. design §7.6 */
  readonly stash: number;
  /** Coins left in the bank. design §6.1 */
  readonly bank: number;
  /** Rounds still to start before the round cap, this one excluded. design §6.2 */
  readonly roundsLeft: number;
  readonly nextMeeting: {
    /** A meeting the last round called, waiting to open. design §9.1, §9.2 */
    readonly due: "regular" | "briefing" | null;
    /** Its locked-in slot, if any. design §9.4 */
    readonly slot: string | null;
    /** An emergency has been called and opens after its notice. design §9.3 */
    readonly emergency: boolean;
    /** Emergencies left in the crew's pool. design §9.3 */
    readonly emergenciesLeft: number;
    /** Coins still to leave the bank before the next third calls a regular meeting; null once both have. design §9.1 */
    readonly bankToRegular: number | null;
  };
}

/** Coins to go before the next third of the bank is gone (design §9.1: at two-thirds and one-third left), or null. */
function toNextThird(view: PlayerView): number | null {
  const start = ofType(view.ledger, "bankFilled")[0]?.coins ?? view.bank;
  const line = [Math.floor((start * 2) / 3), Math.floor(start / 3)].find((left) => view.bank > left);
  return line === undefined ? null : view.bank - line;
}

/** The facts for `view`'s seat, from its view alone. */
export function factsFor(view: PlayerView): Facts {
  const job = jobThisRound(view);
  const rooms: Record<RoomId, RoomFacts> = {};
  for (const room of openRooms(view)) {
    const coins = roomDef(job, room).coins;
    rooms[room] = { coins, raidRisk: raidRisk(view, job, room, coins), quietGrab: quietGrab(view, job, room, coins), ringsLeft: ringsLeft(view, job, room) };
  }
  const phase = view.phase;
  const board = caseData(view);
  return {
    rooms,
    bustDanger: bustDanger(view),
    suspicion: Object.fromEntries(board.scores.map((x) => [x.player, x.points])),
    board: caseText(board, view),
    stash: view.me.stash,
    bank: view.bank,
    // The round cap as the game plays it: its ruleset's numbers, then its overrides (Learn the game has its own).
    roundsLeft: Math.max(0, jobFor(createdOf(view)).roundCap - view.round),
    nextMeeting: {
      due: phase.kind === "awaitingMeeting" ? phase.meeting : null,
      slot: view.scheduledMeeting?.slot ?? null,
      emergency: view.pendingEmergency !== null,
      emergenciesLeft: view.emergencies,
      bankToRegular: toNextThird(view),
    },
  };
}
