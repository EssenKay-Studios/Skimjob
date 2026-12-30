// The one-line texts the UI, the rulebook and the InfoTips read, so they never
// drift: rooms, events, the Terms glossary and the other tips.
// Plain, short and friendly. Data only. design §20
import { EVENTS } from "./events";
import type { RoomId } from "./index";
import { BANK_JOB, type JobDef } from "./jobs";

const { bulbs, bustStars } = BANK_JOB.alarm;

/** 0 to 10 in words, for the lines that start a sentence with a count. */
const WORDS = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"] as const;
const word = (n: number): string => WORDS[n] ?? String(n);

/** "4th": the count as an ordinal. */
export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  return `${n}${teen ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
}

/** The honesty line as the rulebook writes it: ⅔ for two-thirds, else a percentage. */
export function lineText(line: number): string {
  return Math.abs(line - 2 / 3) < 1e-9 ? "⅔" : `${Math.round(line * 100)}%`;
}

/** The honesty line in a sentence: "two-thirds", else a percentage. */
export function lineWords(line: number): string {
  return Math.abs(line - 2 / 3) < 1e-9 ? "two-thirds" : `${Math.round(line * 100)}%`;
}

/** What an InfoTip shows: a short name and one line. */
export interface InfoText {
  readonly name: string;
  readonly text: string;
}

/** Room text by room id (the name is the room's own). design §20.1 */
export const ROOM_TEXT: Readonly<Record<RoomId, string>> = {
  lobby: "1 coin. It rings the bell once: the safe choice, not a silent one.",
  office: "Up to 2 coins. Each coin rings the bell once.",
  depositBoxes: "Up to 2 coins. Each coin rings the bell once.",
  managersOffice: "Up to 2 coins. Each coin rings the bell once.",
  serverRoom: "Up to 2 coins. Each coin rings the bell once.",
  vault: "Up to 3 coins, and they ring the bell. Big money, big noise.",
  security: "No coins, but you watch one room's cameras: who was there and how many coins were taken.",
  rooftop: "No coins. Lie low, cool the hottest bell, and it's the only way out of a bust.",
};

/** Event card text by event id (the name is the card's own). design §20.4 */
export const EVENT_TEXT: Readonly<Record<string, string>> = {
  lockdown: "One room is closed this round.",
  shiftChange: "Vault visitors can grab 1 extra coin this round.",
  audit: "This round, every room shows how many coins reached the duffel from it.",
};

/** The glossary for a job's numbers (a game may override them); each line is also the InfoTip wherever its word appears. design §20.5 */
export const termsFor = ({ alarm, honestyLine, roundCap }: Pick<JobDef, "alarm" | "honestyLine" | "roundCap">) => ({
  duffel: { name: "Duffel", text: "The crew bag. Split equally every round." },
  share: { name: "Share", text: "Your equal cut of every round so far, the same for everyone." },
  pocket: { name: "Pocket", text: "What you stole from the crew." },
  stash: { name: "Stash", text: "Your private total: share + pocket. The biggest wins." },
  kitty: { name: "Kitty", text: "Leftover change, carried into the next split." },
  wanted: { name: "Wanted", text: `One star per raid. ${word(alarm.bustStars)} is a bust.` },
  raid: { name: "Raid", text: `A ring past the ${ordinal(alarm.bulbs)} bulb: grabs there are seized.` },
  bust: { name: "Bust", text: `Wanted ${alarm.bustStars}. Only the Rooftop gets away.` },
  honesty: { name: "Honesty", text: `Coins that reached the duffel ÷ coins taken. Line: ${lineText(honestyLine)}.` },
  endings: {
    name: "Endings",
    text: `The bank empties or round ${roundCap} ends: under ${lineText(honestyLine)} honesty nobody wins, otherwise everyone tied for the biggest stash wins. A bust (Wanted ${alarm.bustStars}) ends it at once: only the Rooftop gets away, and the biggest stash there wins.`,
  },
}) as const satisfies Record<string, InfoText>;

/** The rulebook's opening: what the game is about and how you win or lose (the honesty line may be overridden). design §1, §6, §8, §15.6 */
export const aboutFor = ({ honestyLine }: Pick<JobDef, "honestyLine">) => ({
  title: "The game",
  about: "Your crew robs one bank together. Every round, each of you secretly picks a room, grabs coins and drops each one in the crew duffel or your own pocket. Steal from your crew — just don't sink the job.",
  win: `If at least ${lineWords(honestyLine)} of the coins taken reached the duffel, the biggest stash wins (everyone tied for it, or the whole crew if all stashes are equal). When it ends: see Endings in Terms.`,
  lose: "The crew loses two ways: pocket too much and the heist fails, so nobody wins; or get busted, and only the Rooftop gets away.",
}) as const;

/** The glossary at content's own numbers. */
export const TERMS = termsFor(BANK_JOB);

/** The InfoTips that are not glossary words. design §20.5 */
export const TIPS = {
  bell: { name: "Bell", text: `Every coin lights a bulb. All ${word(bulbs).toLowerCase()} lit is still safe; one ring more and the police raid the room.` },
  bank: { name: "Bank", text: "Coins left to steal. The game ends when it's empty, or after the last round." },
  moveDuffel: { name: "Duffel", text: "Coins here are shared equally by the whole crew." },
  movePocket: { name: "Pocket", text: "Coins here are yours alone. Nobody sees them." },
  missing: { name: "Missing", text: "Coins taken this round that never reached the duffel. Nobody knows whose." },
  tapedOff: { name: "Taped off", text: "A raided room stays closed for a couple of rounds. The sign counts down." },
  alibiPopup: { name: "Where were you?", text: "After each round, say which room you were in, true or a lie. One alibi a round, and you can't change it." },
  snapshot: { name: "Snapshot card", text: "Where everyone says they were this round, with what everyone saw: bells, raids, the event and missing coins." },
  cardKey: { name: "How to read the card", text: "A dashed ring is what someone says. A solid ring is a fact: they gave no alibi, so the game shows where they really were. A room that rang with nobody saying they were there doesn't add up." },
} as const satisfies Record<string, InfoText>;

/**
 * Why a line of "This round"'s recap happened, in one short sentence (at most 20 words): the cause, never who
 * (design §15.6, §18), with the job's numbers (a game may override them).
 */
export const recapTipsFor = ({ alarm }: Pick<JobDef, "alarm">) => ({
  raid: { name: "Raid", text: `The bell rang past its ${ordinal(alarm.bulbs)} bulb: grabs there were seized and it's taped off ${alarm.tapedRounds} rounds.` },
  wanted: { name: "Wanted", text: `Every raid adds a Wanted star; ${word(alarm.bustStars).toLowerCase()} stars bust the crew.` },
  cool: { name: "Rooftop cooling", text: "Each player on the Rooftop cools the hottest bell by one more bulb." },
  security: { name: "Security cameras", text: "From Security you see who was in the room and every coin taken there, seized ones too." },
}) as const satisfies Record<string, InfoText>;

export type RecapTipId = keyof ReturnType<typeof recapTipsFor>;

/** The teaching pop-ups, shown once per player the first time each thing happens (design §15.6, §20.6). */
export interface Lesson {
  readonly title: string;
  readonly happened: string;
  readonly means: string;
  readonly canDo: string;
}

/** Teaching pop-up text by lesson id. design §20.6 */
export const LESSONS = {
  bell: {
    title: "A bell rang",
    happened: "Someone's coin lit a bulb on a room's bell.",
    means: TIPS.bell.text,
    canDo: "Take fewer coins or spread out. The Rooftop cools the hottest bell.",
  },
  raid: {
    title: "Raid!",
    happened: `A room was rung past its ${ordinal(bulbs)} bulb and the police raided it.`,
    means: "Every grab there was seized, the room is taped off for a couple of rounds, and Wanted went up by one star.",
    canDo: `Go somewhere else while the tape is up. ${word(bustStars)} stars is a bust.`,
  },
  oneStar: {
    title: "One star from a bust",
    happened: `Wanted is at ${bustStars - 1} of ${bustStars}.`,
    means: "One more raid is a bust, and on a bust only the Rooftop gets away.",
    canDo: "Keep the bells low, or hide on the Rooftop.",
  },
  missing: {
    title: "Coins went missing",
    happened: "The round's result shows coins that were taken but never handed in.",
    means: TIPS.missing.text,
    canDo: `Watch the honesty meter: under ${lineWords(BANK_JOB.honestyLine)} and the heist fails for everyone. Talk it over with the crew.`,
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
  | { readonly kind: "event"; readonly id: string }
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
    case "event": {
      const event = EVENTS[ref.id];
      const text = EVENT_TEXT[ref.id];
      return event && text ? { name: event.name, text } : undefined;
    }
    case "recap":
      return recapTipsFor({ alarm: ref.alarm })[ref.id];
  }
}
