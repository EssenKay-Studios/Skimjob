// Rulesets (design §19.2 seam 3): a game names its ruleset, and a ruleset only
// selects content: the job's bank and any scripted guide. Engine and
// UI read these fields; they never branch on a ruleset's name. design §14, §19.2
import { BANK_JOB, type JobDef } from "./jobs";
import { lineWords } from "./text";

export type RulesetId = string;

/**
 * One scripted guide pop-up (design §14), shown once while planning: from `round`
 * on if set, and once you have locked in if `lockedIn`.
 */
export interface GuideStep {
  readonly id: string;
  readonly round?: number;
  readonly lockedIn?: true;
  readonly title: string;
  readonly lines: readonly string[];
}

/**
 * One scripted line a bot says in the crew chat (design §14): the `bot`-th bot seat
 * (0 = the first), once its moment has come, as a guide step's does. No LLM call.
 */
export interface BotLine {
  readonly id: string;
  readonly bot: number;
  readonly round?: number;
  readonly text: string;
}

export interface RulesetDef {
  readonly id: RulesetId;
  /** The job's bank under this ruleset; absent keeps the job's own. core §2 */
  readonly bank?: JobDef["bank"];
  /** Scripted guide pop-ups, in order; none in an ordinary game. design §14 */
  readonly guide: readonly GuideStep[];
  /** Scripted bot chat lines, in order; none in an ordinary game. design §14 */
  readonly botLines: readonly BotLine[];
  /**
   * No clock on the people at the table: a step has no timer until every person has acted. design §14, §17.3
   */
  readonly untimed?: boolean;
}

/** The ruleset of a game that names none. design §19.2 seam 3 */
export const DEFAULT_RULESET: RulesetId = "simplified";

/** Seats in a Learn the game crew: you plus 3 bots. design §14 */
export const LEARN_SEATS = 4;
const LEARN_BANK = { coinsPerPlayer: 10, lowCoinsPerPlayer: 3 } as const;
const line = lineWords(BANK_JOB.honestyLine);

/** The Learn the game guide, one pop-up per step of a round (design §14). */
const LEARN_GUIDE: readonly GuideStep[] = [
  {
    id: "welcome",
    round: 1,
    title: "Welcome to the crew",
    lines: [
      `You and ${LEARN_SEATS - 1} bots rob a small bank together.`,
      "Each round you pick a room, take its coins, and may slip some of them into your own pocket.",
      `The duffel is split equally; the pocket is yours. The highest total wins, but if the crew hands in less than ${line} of what it takes, nobody wins.`,
    ],
  },
  {
    id: "move",
    round: 1,
    title: "Your move",
    lines: [
      "Pick a room: it decides how many coins you take. They all go to the duffel unless you move some to your pocket.",
      "Place your hired hand too. It takes no coins, but it counts as a body, so nobody can be sure who was where.",
      "Every body lights a bulb on the room's bell. One body past the last bulb and the room is raided.",
    ],
  },
  {
    id: "alibi",
    round: 1,
    lockedIn: true,
    title: "Your alibi",
    lines: [
      "Once every move is in, say which room you were in: the truth or a lie. You can't change it.",
      "The alibis come out together with what everyone handed in and how many bodies each room had.",
    ],
  },
  {
    id: "vote",
    round: 2,
    title: "The vote",
    lines: [
      "After the reveal you may name one player you think pocketed coins this round, or skip.",
      `Be right and you take those coins. Be wrong and you pay them ${BANK_JOB.wrongVoteCosts[0]}, and more if you keep missing.`,
    ],
  },
  {
    id: "end",
    round: 4,
    title: "Nearly away",
    lines: ["The job ends when the bank runs low.", "Then the reveal shows where everyone really was, every hidden coin, and who won."],
  },
];

/** What the Learn the game bots say in the crew chat: free, the same every game (design §14). */
const LEARN_BOT_LINES: readonly BotLine[] = [
  { id: "hello", bot: 0, round: 2, text: "Round 1 done. I said where I was, so check it against what I handed in." },
  { id: "dm", bot: 1, round: 3, text: "In a game with friends, the DM button lets two of you talk privately. The crew only sees that you are talking." },
];

export const RULESETS: Readonly<Record<RulesetId, RulesetDef>> = {
  // The job's own numbers.
  simplified: { id: "simplified", guide: [], botLines: [] },
  // Learn the game: you plus 3 bots and a small bank [tunable]. design §14
  learn: { id: "learn", bank: LEARN_BANK, guide: LEARN_GUIDE, botLines: LEARN_BOT_LINES, untimed: true },
};
