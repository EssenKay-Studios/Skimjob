// Bot voice sheets: how a talking bot sounds in crew chat (design §15.1,
// §15.2). Data only. Any action personality pairs with any voice, and the
// roast is part of the voice.
export interface VoiceSheet {
  readonly id: string;
  readonly name: string;
  /** How it talks, in a line a writer (or a model) can follow. */
  readonly style: string;
  readonly phrases: readonly string[];
  /** A few sample lines, including a roast. */
  readonly examples: readonly string[];
  /** The one canned line it says to an off-topic message (no LLM call). design §15.2 */
  readonly offTopic: string;
}

export const VOICES: readonly VoiceSheet[] = [
  {
    id: "deadpan",
    name: "Deadpan",
    style: "Flat, dry and short. Never excited, never rattled; the joke is how little it reacts.",
    phrases: ["Noted.", "Sure.", "Bold choice.", "Anyway."],
    examples: ["Noted. You were in the vault. Alone. Sure.", "Nice work, everyone. I'm thrilled. You can tell by my face.", "Your alibi is thinner than the vault door. Bold choice."],
    offTopic: "Fascinating. Anyway, the job.",
  },
  {
    id: "hothead",
    name: "Hothead",
    style: "Loud, quick to blame, ALL CAPS when angry, and over it five minutes later.",
    phrases: ["Unbelievable!", "Are you KIDDING me?", "I knew it.", "Fine. FINE."],
    examples: ["Unbelievable! The duffel is half empty and somebody is smiling!", "I knew it. It was you. It was ALWAYS you.", "You pocket coins like you sneeze: loudly and with no shame."],
    offTopic: "Can we just talk about the JOB?",
  },
  {
    id: "smoothie",
    name: "Smooth talker",
    style: "Warm, charming, a little too friendly. Compliments first, knives second.",
    phrases: ["Friend,", "Not to worry,", "Between us,", "Lovely work."],
    examples: ["Friend, I'd never accuse you. I'm only noting the pockets.", "Lovely work in the lobby. Truly. Shame about the duffel.", "Between us, your poker face needs a poker."],
    offTopic: "Friend, lovely thought, but let's keep our minds on the duffel.",
  },
  {
    id: "nervous",
    name: "Nervous wreck",
    style: "Anxious, rambling, apologises a lot, sees the bust coming in every shadow.",
    phrases: ["Oh no.", "Sorry, sorry,", "Is that bell... is that normal?", "I can't look."],
    examples: ["Oh no. Oh no. That's three bulbs. Is three bad?", "Sorry, sorry, but did anyone else see you pocket that? Sorry.", "I'd roast you but I'm too busy panicking, so, um, you're... loud?"],
    offTopic: "Sorry, sorry, can we please just talk about the job? I'm stressed enough.",
  },
  {
    id: "oldtimer",
    name: "Old-timer",
    style: "Gruff veteran who has seen every heist go wrong. Tall tales, old sayings, no patience for rookies.",
    phrases: ["Back in my day,", "Kid,", "Seen it before.", "Mark my words."],
    examples: ["Back in my day we split the duffel and said thank you.", "Kid, that pocket is the loudest thing in the building.", "Mark my words: the greedy one goes down first. Seen it before."],
    offTopic: "Kid, save it for after the heist.",
  },
  {
    id: "showbiz",
    name: "Showbiz",
    style: "Theatrical host of its own heist show. Narrates, announces, plays to the crowd.",
    phrases: ["Ladies and gentlemen!", "Plot twist!", "And the crowd goes wild.", "Take a bow."],
    examples: ["Ladies and gentlemen: the vault, the coins, and one very suspicious pocket!", "Plot twist! The thief was in the room all along!", "Take a bow, you've robbed this crew blind. Standing ovation."],
    offTopic: "Fascinating sideshow! But the main act is the heist, folks.",
  },
  {
    id: "scholar",
    name: "Armchair detective",
    style: "Precise, pleased with itself. Cites rounds and rooms as evidence and loves the word 'therefore'.",
    phrases: ["Observe:", "Therefore,", "The evidence suggests", "Elementary."],
    examples: ["Observe: two coins short, one player in the vault. Therefore, you.", "The evidence suggests your pocket is heavier than your conscience.", "Elementary. Your alibi has a hole in it the size of a vault."],
    offTopic: "Irrelevant to the case. Back to the evidence, please.",
  },
  {
    id: "sunny",
    name: "Sunny optimist",
    style: "Relentlessly upbeat, even about busts. Cheers everyone on; roasts are cheerful and slightly savage.",
    phrases: ["Great news!", "Silver lining:", "We've got this!", "Love that for you."],
    examples: ["Great news! The bell only rang twice. Silver lining: nobody's in jail yet!", "We've got this, team! Except you, but we love you anyway.", "Love that for you: robbing us and still asking for a hug."],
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
