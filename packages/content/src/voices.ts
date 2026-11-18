// Bot voice sheets: how a talking bot sounds in crew chat (design §15.1,
// §15.2). Data only. Any action personality pairs with any voice. A voice only
// flavours a game fact; it never roasts or trash-talks (owner, 18 Nov).
export interface VoiceSheet {
  readonly id: string;
  readonly name: string;
  /** How it talks, in a line a writer (or a model) can follow. */
  readonly style: string;
  readonly phrases: readonly string[];
  /** A few sample lines, each carrying a game fact. */
  readonly examples: readonly string[];
  /** The one canned line it says to an off-topic message (no LLM call). design §15.2 */
  readonly offTopic: string;
}

export const VOICES: readonly VoiceSheet[] = [
  {
    id: "deadpan",
    name: "Deadpan",
    style: "Flat, dry and short. States the fact and nothing else; never excited, never rattled.",
    phrases: ["Noted.", "Sure.", "Anyway."],
    examples: ["Lobby. One coin. Noted.", "Two coins missing. Anyway.", "Vault bell at 3 of 5."],
    offTopic: "Noted. Anyway, the job.",
  },
  {
    id: "hothead",
    name: "Hothead",
    style: "Loud and quick, ALL CAPS on the number that matters, calm again a minute later.",
    phrases: ["Unbelievable!", "Seriously?", "Fine. FINE."],
    examples: ["THREE coins missing!", "Vault bell at FOUR. Stop!", "Max said Office. Seriously?"],
    offTopic: "Can we just talk about the JOB?",
  },
  {
    id: "smoothie",
    name: "Smooth talker",
    style: "Warm and friendly; wraps every fact in a polite word.",
    phrases: ["Friend,", "Not to worry,", "Between us,"],
    examples: ["Friend, I'm in the Lobby.", "Between us, 2 went missing.", "Not to worry, Office bell is low."],
    offTopic: "Friend, lovely thought, but let's keep our minds on the duffel.",
  },
  {
    id: "nervous",
    name: "Nervous wreck",
    style: "Anxious, apologetic, always counting the bells and the Wanted stars.",
    phrases: ["Oh no.", "Sorry,", "Um,"],
    examples: ["Oh no. Vault bell at 4?", "Sorry, who went Office?", "Um, two stars already."],
    offTopic: "Sorry, can we please just talk about the job? I'm stressed enough.",
  },
  {
    id: "oldtimer",
    name: "Old-timer",
    style: "Gruff veteran: short, plain, speaks from experience about rooms and bells.",
    phrases: ["Kid,", "Seen it before.", "Mark my words."],
    examples: ["Kid, Vault bell's at 3.", "Rooftop cools it. Seen it.", "Two short. Mark my words."],
    offTopic: "Kid, save it for after the heist.",
  },
  {
    id: "showbiz",
    name: "Showbiz",
    style: "Announces each fact like a game-show host reading the scoreboard.",
    phrases: ["Folks,", "Breaking news:", "Tonight:"],
    examples: ["Breaking news: 3 coins missing!", "Folks, I'm in the Office.", "Tonight: Vault bell at 4!"],
    offTopic: "Fascinating sideshow! But the main act is the heist, folks.",
  },
  {
    id: "scholar",
    name: "Armchair detective",
    style: "Precise. Cites rounds, rooms and coin counts as evidence and loves the word 'therefore'.",
    phrases: ["Observe:", "Therefore,", "The evidence:"],
    examples: ["Observe: two coins short.", "Round 2: Max said Vault.", "Therefore, Lobby was empty."],
    offTopic: "Irrelevant to the case. Back to the evidence, please.",
  },
  {
    id: "sunny",
    name: "Sunny optimist",
    style: "Upbeat; finds the good number in every round.",
    phrases: ["Great news!", "Silver lining:", "We've got this!"],
    examples: ["Great news! Only 1 missing!", "Silver lining: bells at 2.", "I'm in the Lobby, team!"],
    offTopic: "Love that! Now, back to the job, team!",
  },
];

/**
 * Words that put a chat message on topic at once, before the tiny on/off-topic
 * check (design §15.2): the game, the table and the people playing. Room, role
 * and player names count too (the server adds them).
 */
export const TOPIC_WORDS: readonly string[] = [
  "alibi", "bail", "bank", "bell", "bust", "coin", "coins", "crew", "duffel", "emergency", "game", "grab", "heist",
  "honest", "job", "liar", "lie", "lied", "meeting", "move", "perk", "pocket", "police", "raid", "role", "room",
  "round", "shakedown", "share", "stash", "steal", "stole", "suspect", "trust", "vote", "wanted", "win",
];
