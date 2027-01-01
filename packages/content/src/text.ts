// The one-line texts the UI, the rulebook and the InfoTips read, so they never
// drift: rooms, the Terms glossary and the other tips.
// Plain, short and friendly. Data only. design §20
import type { RoomId } from "./index";
import { BANK_JOB, type JobDef } from "./jobs";

/** 0 to 10 in words, for the lines that write a count out. */
const WORDS = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"] as const;
const word = (n: number): string => WORDS[n] ?? String(n);
const bulbs = (n: number): string => `${n} bulb${n === 1 ? "" : "s"}`;

/** The honesty line as a percentage: "50%". */
export const lineText = (line: number): string => `${Math.round(line * 100)}%`;

/** The honesty line in a sentence: "half", else a percentage. */
export const lineWords = (line: number): string => (line === 0.5 ? "half" : lineText(line));

/** "1 coin, then 2, then 3": what wrong votes in a row cost. core §3.4 */
const costs = (steps: readonly number[]): string => steps.map((n, i) => (i === 0 ? `${n} coin${n === 1 ? "" : "s"}` : `then ${n}`)).join(", ");

/** What an InfoTip shows: a short name and one line. */
export interface InfoText {
  readonly name: string;
  readonly text: string;
}

/** Room text by room id (the name is the room's own). core §2, §4, §5 */
export const ROOM_TEXT: Readonly<Record<RoomId, string>> = {
  lobby: "1 coin. A small take, so a small hand-in looks normal here.",
  office: "2 coins for everyone who goes in.",
  depositBoxes: "2 coins for everyone who goes in.",
  serverRoom: "2 coins for everyone who goes in.",
  managersOffice: "2 coins for everyone who goes in.",
  vault: "3 coins for everyone who goes in. The biggest take.",
  security: "No coins, but you watch one coin room and learn which players were in it.",
  rooftop: "No coins and no bell. Every body here cools every bell, and it's the only way out of a bust.",
};

/** The glossary for a job's numbers (a game may override them); each line is also the InfoTip wherever its word appears. design §20.5 */
export const termsFor = ({ alarm, bank, honestyLine, wrongVoteCosts }: Pick<JobDef, "alarm" | "bank" | "honestyLine" | "wrongVoteCosts">) => ({
  duffel: { name: "Duffel", text: "The crew bag. Split equally every round." },
  pocket: { name: "Pocket", text: "The coins you hold back from the duffel this round. A right vote takes them." },
  kept: { name: "Kept coins", text: "Pocketed coins that were not caught. Yours for good, and hidden until the end." },
  total: { name: "Total", text: "Your shares plus what votes won or cost you: everyone sees it. Your kept coins join it at the end." },
  kitty: { name: "Kitty", text: "Leftover change, carried into the next split." },
  handIn: { name: "Hand-in", text: "The coins a player put in the duffel this round. Everyone sees it." },
  alibi: { name: "Alibi", text: "The room a player says they were in. It may be a lie." },
  vote: { name: "Vote", text: `Name a player who pocketed coins this round and you take them. Miss and you pay them: ${costs(wrongVoteCosts)}.` },
  hiredHand: { name: "Hired hand", text: "A body you place in any open room. It takes no coins, but it counts in the head-count and lights a bulb." },
  wanted: { name: "Wanted", text: `One star per raid. ${word(alarm.bustStars)} is a bust.` },
  raid: { name: "Raid", text: "One body past a room's last bulb: everyone in it loses the round's coins, is named, and can't vote." },
  bust: { name: "Bust", text: `Wanted ${alarm.bustStars}. Only the Rooftop gets away.` },
  honesty: { name: "Honesty", text: `Coins handed in ÷ coins taken. Line: ${lineText(honestyLine)}.` },
  endings: {
    name: "Endings",
    text: `The bank falls below ${bank.lowCoinsPerPlayer} coins per player, or nobody takes a coin: under ${lineText(honestyLine)} honesty nobody wins, otherwise the highest total wins. A bust (Wanted ${alarm.bustStars}) ends it at once: the highest total on the Rooftop wins.`,
  },
}) as const satisfies Record<string, InfoText>;

/** The rulebook's opening: what the game is about and how you win or lose (the honesty line may be overridden). core §1, §6 */
export const aboutFor = ({ honestyLine }: Pick<JobDef, "honestyLine">) => ({
  title: "The game",
  about: "Your crew robs one bank together. Every round, each of you secretly picks a room and takes its coins, for the crew duffel or your own pocket. Then you say where you were, see what everyone handed in, and vote on who held back. Steal from your crew — just don't sink the job.",
  win: `If the crew handed in at least ${lineWords(honestyLine)} of the coins it took, the highest total wins, hidden coins included, and everyone tied at the top wins. When it ends: see Endings in Terms.`,
  lose: "The crew loses two ways: pocket too much and the heist fails, so nobody wins; or get busted, and only the Rooftop gets away.",
}) as const;

/** The glossary at content's own numbers. */
export const TERMS = termsFor(BANK_JOB);

/** The InfoTips that are not glossary words. design §20.5 */
export const TIPS = {
  bell: { name: "Bell", text: "Every body in the room lights a bulb. All lit is still safe; one body more and the police raid the room." },
  bank: { name: "Bank", text: "Coins left to steal. The game ends when it runs low." },
  moveDuffel: { name: "Duffel", text: "Coins here are shared equally by the whole crew." },
  movePocket: { name: "Pocket", text: "Coins here are yours alone, unless a vote catches you this round." },
  headCount: { name: "Head-count", text: "How many bodies were in the room: players and hired hands together. Never who." },
  closedRoom: { name: "Closed", text: "A raided room stays closed for a couple of rounds. The sign counts down." },
  alibiPopup: { name: "Where were you?", text: "Say which room you were in, true or a lie, before anything is revealed. You can't change it." },
} as const satisfies Record<string, InfoText>;

/**
 * Why a line of "This round"'s recap happened, in one short sentence (at most 20 words): the cause, never who
 * (design §15.6, §18), with the job's numbers (a game may override them).
 */
export const recapTipsFor = ({ alarm }: Pick<JobDef, "alarm">) => ({
  raid: { name: "Raid", text: `One body too many for the bell: coins there are lost and it's closed for ${alarm.closedRounds} rounds.` },
  wanted: { name: "Wanted", text: `Every raid adds a Wanted star; ${word(alarm.bustStars).toLowerCase()} stars bust the crew.` },
  cool: { name: "Cooling", text: `Every bell loses ${bulbs(alarm.coolPerRound)} a round, and ${alarm.coolPerRooftopBody} more for each body on the Rooftop.` },
  security: { name: "Security cameras", text: "From Security you see which players were in the coin room you watched. Hired hands don't show." },
}) as const satisfies Record<string, InfoText>;

export type RecapTipId = keyof ReturnType<typeof recapTipsFor>;

/** The teaching pop-ups, shown once per player the first time each thing happens (design §15.6, §20.6). */
export interface Lesson {
  readonly title: string;
  readonly happened: string;
  readonly means: string;
  readonly canDo: string;
}

const { bustStars } = BANK_JOB.alarm;

/** Teaching pop-up text by lesson id. design §20.6 */
export const LESSONS = {
  bell: {
    title: "A bell rang",
    happened: "The bodies in a room lit bulbs on its bell.",
    means: TIPS.bell.text,
    canDo: "Spread out. Every body on the Rooftop cools every bell.",
  },
  raid: {
    title: "Raid!",
    happened: "A room had one body too many for its bell and the police raided it.",
    means: "The players in it lost this round's coins and can't vote, the room is closed for a couple of rounds, and Wanted went up by one star.",
    canDo: `Go somewhere else while it's closed. ${word(bustStars)} stars is a bust.`,
  },
  oneStar: {
    title: "One star from a bust",
    happened: `Wanted is at ${bustStars - 1} of ${bustStars}.`,
    means: "One more raid is a bust, and on a bust only the Rooftop gets away.",
    canDo: "Keep the bells low, or hide on the Rooftop.",
  },
  caught: {
    title: "Caught in the act",
    happened: "A vote named a player who had pocketed coins this round.",
    means: "The players who named them split those coins.",
    canDo: "Compare a player's alibi with their hand-in. If the room gives more coins than they handed in, ask why.",
  },
} as const satisfies Record<string, Lesson>;

export type LessonId = keyof typeof LESSONS;

export type TermId = keyof typeof TERMS;
export type TipId = keyof typeof TIPS;

/** Anything an InfoTip can explain. */
export type InfoRef =
  | { readonly kind: "term"; readonly id: TermId }
  | { readonly kind: "tip"; readonly id: TipId }
  | { readonly kind: "room"; readonly id: RoomId }
  /** Why a recap line happened, at the game's own numbers. */
  | { readonly kind: "recap"; readonly id: RecapTipId; readonly alarm: JobDef["alarm"] };

/** The name and line to show for `ref`; undefined when content has none for that id. */
export function infoText(ref: InfoRef): InfoText | undefined {
  switch (ref.kind) {
    case "term":
      return TERMS[ref.id];
    case "tip":
      return TIPS[ref.id];
    case "room": {
      const room = BANK_JOB.rooms[ref.id];
      const text = ROOM_TEXT[ref.id];
      return room && text ? { name: room.name, text } : undefined;
    }
    case "recap":
      return recapTipsFor({ alarm: ref.alarm })[ref.id];
  }
}
