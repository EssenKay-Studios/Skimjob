// Bot voices: how a bot sounds in crew chat (design §15.2). Data only. Any
// action personality pairs with any voice. A voice only flavours a game fact;
// its lines are the phrase catalog's (phrases.ts).
export const VOICES = [
  { id: "deadpan", name: "Deadpan" },
  { id: "hothead", name: "Hothead" },
  { id: "smoothie", name: "Smooth talker" },
  { id: "nervous", name: "Nervous wreck" },
  { id: "oldtimer", name: "Old-timer" },
  { id: "showbiz", name: "Showbiz" },
  { id: "scholar", name: "Armchair detective" },
  { id: "sunny", name: "Sunny optimist" },
] as const;

export type VoiceId = (typeof VOICES)[number]["id"];
