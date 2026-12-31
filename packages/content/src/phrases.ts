// The bots' phrase catalog (design §15.2): every line a bot can say in crew
// chat, by kind of line and by voice. Data only: the bots package picks the
// kind and fills the slots from the bot's own view; no model writes a line.
//
// Slots: {room} a room's name, {n} a number, {name} a player's name. Every
// line, filled with the longest room name and a two-word name, fits
// BOT_LINE_MAX_WORDS and BOT_LINE_MAX_CHARS (phrases.test.ts). Lines state a
// game fact in the voice's tone: no banter, no name-calling (BOT_BANNED_WORDS).
import type { VoiceId } from "./voices";

/**
 * The kinds of line (design §15.2):
 * - bell: {room}'s bell has {n} bulbs lit; raid: {room} was raided last round;
 *   missing: {n} coins went missing last round; wanted: Wanted is at {n};
 * - was: the room it says it was in last round;
 * - accuse: {name} is its top suspect;
 * - defend: it stands by its alibi;
 * - deny: it says it pocketed nothing last round; admit: it pocketed {n};
 * - deflect: it has no answer to the question.
 */
export const PHRASE_KINDS = [
  "bell", "raid", "missing", "wanted", "was", "accuse",
  "defend", "deny", "admit", "deflect",
] as const;
export type PhraseKind = (typeof PHRASE_KINDS)[number];

type Sheet = Readonly<Record<PhraseKind, readonly string[]>>;

const deadpan: Sheet = {
  bell: ["{room} bell: {n}.", "{room} bell at {n}.", "{room} at {n}. Noted.", "{room}: {n} lit.", "{n} lit in {room}.", "{room} bell reads {n}.", "{room} sits at {n}.", "{room}. {n} lit. Anyway.", "Bell check: {room}, {n}."],
  raid: ["{room} got raided.", "Raid in {room}. Noted.", "Police hit {room}.", "{room} raided. Anyway.", "They raided {room}."],
  missing: ["{n} missing. Noted.", "{n} went missing.", "Missing last round: {n}.", "We're {n} short.", "{n} skipped the duffel.", "Duffel's {n} short.", "{n} short. Anyway.", "Count's off by {n}.", "{n} gone. Sure."],
  wanted: ["Wanted: {n}.", "Wanted at {n}. Noted.", "Wanted sits at {n}.", "{n} on Wanted.", "Wanted reads {n}. Anyway."],
  was: ["Was in {room}.", "I was in {room}.", "{room}. Last round.", "Last round: {room}.", "Went {room}. Noted.", "I did {room}.", "Mine was {room}.", "{room}, last round. Anyway."],
  accuse: ["I suspect {name}.", "{name} tops my list.", "Watching {name}.", "My suspect: {name}."],
  defend: ["My alibi holds.", "Check my alibi.", "I said my room.", "My story checks out.", "Alibi's posted. Noted.", "Read my alibi. Anyway.", "It's on the board.", "My alibi's on record."],
  deny: ["All in the duffel.", "Pocketed nothing.", "Duffel got all of it.", "Nothing in my pocket.", "Zero pocketed. Noted.", "Handed it all in."],
  admit: ["Pocketed {n}.", "Kept {n}. Noted."],
  deflect: ["Can't say. Check the card.", "No answer. Anyway.", "Ask the round's card.", "Nothing to add."],
};

const hothead: Sheet = {
  bell: ["{room} bell at {n}!", "{room} at {n}! STOP!", "{room}: {n} LIT!", "{n} LIT in {room}!", "{room} bell: {n}! Seriously?", "{room} is at {n}!", "LOOK: {room}, {n}!", "{room} at {n}. UNBELIEVABLE!", "{room} hit {n}! HEY!"],
  raid: ["{room} got RAIDED!", "RAID in {room}! Seriously?", "They RAIDED {room}!", "Police hit {room}! Unbelievable!", "{room}! RAIDED! Fine. FINE."],
  missing: ["{n} MISSING!", "{n} missing! Seriously?", "We're {n} SHORT!", "{n} gone! UNBELIEVABLE!", "WHO took {n}?", "Duffel's {n} SHORT!", "{n} went MISSING!", "Missing: {n}! Fine. FINE.", "{n} short! Who?!"],
  wanted: ["Wanted at {n}!", "WANTED: {n}! Seriously?", "Wanted hit {n}! STOP!", "{n} on Wanted! Unbelievable!", "Wanted's {n}! CAREFUL!"],
  was: ["I was in {room}!", "{room}! Last round!", "Was in {room}. Seriously.", "I SAID {room}!", "Last round? {room}!", "{room}! I was THERE!", "Went {room}! Fine?", "Mine was {room}!"],
  accuse: ["I suspect {name}!", "{name} tops my list!", "It's {name}! Seriously!", "Watching YOU, {name}!"],
  defend: ["My alibi HOLDS!", "CHECK my alibi!", "Seriously? Read my alibi!", "I SAID my room!", "My story checks out!", "Alibi's on the board!", "Unbelievable! Check the board!", "My alibi's posted! FINE?"],
  deny: ["ALL in the duffel!", "Pocketed NOTHING!", "Nothing in my pocket!", "Duffel got ALL of it!", "ZERO pocketed! Seriously!", "I handed it ALL in!"],
  admit: ["Pocketed {n}! Fine!", "Kept {n}. FINE."],
  deflect: ["No idea! Seriously!", "Can't say! Check the card!", "Ask the CARD!", "Nothing to add! Fine?"],
};

const smoothie: Sheet = {
  bell: ["Friend, {room} at {n}.", "Friend, {room}: {n} lit.", "{room}'s at {n}, friend.", "Careful: {room} at {n}.", "{room} bell's at {n}.", "Gently: {room} at {n}.", "Kindly note: {room}, {n}.", "{room} reads {n}, friends.", "Heads up: {room}, {n}."],
  raid: ["Friend, {room} got raided.", "{room} was raided, friends.", "Sadly, {room} got raided.", "A raid in {room}.", "Police visited {room}, friend."],
  missing: ["Between us, {n} missing.", "Friend, {n} went missing.", "We're {n} short, friends.", "{n} missing. Not to worry.", "Duffel's {n} short, friend.", "Sadly, {n} never arrived.", "{n} short last round.", "Friends, {n} slipped away.", "Dear crew, {n} missing."],
  wanted: ["Friend, Wanted's at {n}.", "Wanted at {n}, friends.", "Careful, Wanted's at {n}.", "Between us: Wanted, {n}.", "Wanted reads {n}, friend."],
  was: ["Was in {room}, friend.", "{room} last round, friend.", "Friend, mine was {room}.", "Last round? {room}, friend.", "I visited {room}, friends.", "{room}, friend. Last round.", "I stayed in {room}.", "My alibi: {room}, friend."],
  accuse: ["Between us: {name}.", "Friend, I suspect {name}.", "{name} tops my list.", "Gently: watch {name}."],
  defend: ["Friend, my alibi holds.", "Kindly check my alibi.", "My story checks out, friends.", "My alibi's posted, friend.", "Friends, read my alibi.", "It's all on record.", "Not to worry: alibi's true.", "I said my room, friend."],
  deny: ["Friend, all in duffel.", "Every coin's in duffel.", "Pocketed nothing, friend.", "Nothing in my pocket, friends.", "Duffel got it all.", "Not one pocketed, friend."],
  admit: ["Between us, pocketed {n}.", "Friend, I kept {n}."],
  deflect: ["Couldn't say, friend.", "No idea, friends. The card?", "Ask the round's card.", "Nothing to add, friend."],
};

const nervous: Sheet = {
  bell: ["Oh no. {room}: {n}.", "Um, {room} at {n}?", "{room} bell at {n}!", "Sorry, {room}'s at {n}.", "{room} at {n}. Eek.", "Um, {n} lit, {room}.", "{room}: {n} lit. Help.", "Oh, {room} at {n}.", "Careful! {room}, {n}!"],
  raid: ["Oh no. {room} raided.", "Um, {room} got raided.", "{room} got raided! Sorry!", "Police hit {room}. Yikes.", "A raid! {room}!"],
  missing: ["Oh no. {n} missing.", "Um, {n} went missing?", "Sorry, we're {n} short.", "{n} short. Oh no.", "{n} missing! Who?", "Duffel's {n} short. Um.", "Um, {n} gone.", "Eek. {n} short.", "{n} never showed. Sorry."],
  wanted: ["Oh no. Wanted's {n}.", "Um, Wanted at {n}.", "Wanted at {n}! Careful!", "Sorry, Wanted's at {n}.", "{n} on Wanted. Help."],
  was: ["I was in {room}.", "Was in {room}. Promise.", "Um, {room} last round.", "Sorry, mine was {room}.", "{room}! I was there!", "Last round? Um, {room}.", "I did {room}. Sorry.", "Me? {room}. Last round."],
  accuse: ["Um, maybe {name}?", "Sorry, I suspect {name}.", "{name} tops my list.", "Oh no. It's {name}."],
  defend: ["Um, my alibi holds!", "Sorry, check my alibi?", "My alibi's posted! Look!", "I said my room!", "Oh no. Read my alibi.", "My story checks out. Promise.", "Please check the board.", "Um, it's on record."],
  deny: ["Um, all in duffel.", "Pocketed nothing! Promise!", "Nothing in my pocket. Sorry.", "Duffel got everything. Um.", "I handed it in!", "Zero pocketed. Honest!"],
  admit: ["Sorry. Pocketed {n}.", "Um, I kept {n}."],
  deflect: ["Um, no idea. Sorry.", "Sorry, can't say.", "Oh no. Check the card?", "Um, ask the card?"],
};

const oldtimer: Sheet = {
  bell: ["Kid, {room} at {n}.", "{room} bell's at {n}.", "{room}: {n} lit, kid.", "{n} lit up {room}.", "{room} at {n}. Careful.", "Mind {room}: {n} lit.", "{room} bell. {n}. Trouble.", "Kid: {room}, {n} lit.", "{room}'s at {n}, kid."],
  raid: ["Kid, {room} got raided.", "{room} raided. Seen it.", "Cops hit {room}, kid.", "Raid on {room}. Typical.", "{room}'s been raided, kid."],
  missing: ["Kid, {n} went missing.", "{n} short. Seen it before.", "{n} short. Mark my words.", "We're {n} light, kid.", "{n} missing, kid.", "Duffel came up {n} short.", "Somebody kept {n}.", "{n} walked off, kid.", "Count's {n} light."],
  wanted: ["Kid, Wanted's at {n}.", "Wanted at {n}. Careful.", "Wanted's {n}. Seen it.", "{n} on Wanted, kid.", "Wanted reads {n}. Mind it."],
  was: ["Was in {room}, kid.", "I worked {room}.", "{room}, last round.", "Kid, mine was {room}.", "Last round? {room}.", "Worked {room} last round.", "Did {room}. Mark it.", "{room}. Same as said."],
  accuse: ["Kid, watch {name}.", "I'd watch {name}.", "{name} tops my list.", "Mark my words: {name}."],
  defend: ["Kid, my alibi holds.", "Check my alibi, kid.", "My alibi's posted.", "I said my room.", "Read the card, kid.", "My story checks out.", "It's on record, kid.", "Alibi's good. Mark it."],
  deny: ["All in the duffel, kid.", "Pocketed nothing.", "Nothing in my pocket.", "Duffel got it all.", "Handed it all in.", "Not a coin, kid."],
  admit: ["Kept {n}, kid.", "Pocketed {n}. There."],
  deflect: ["Couldn't tell you, kid.", "No idea. Check the card.", "Ask the card, kid.", "Nothing to add."],
};

const showbiz: Sheet = {
  bell: ["Folks, {room} at {n}!", "Tonight: {room} at {n}!", "Breaking: {room} bell, {n}!", "{room} bell hits {n}!", "Live: {room}, {n} lit!", "{room} at {n}, folks!", "And {room} reaches {n}!", "{n} lit in {room}!", "Scoreboard: {room}, {n}!"],
  raid: ["Breaking news: {room} raided!", "Folks, {room} got raided!", "Tonight: raid in {room}!", "{room} is raided, folks!", "Police storm {room}! Live!"],
  missing: ["Breaking news: {n} missing!", "Folks, {n} went missing!", "Tonight: we're {n} short!", "{n} short, folks!", "And {n} vanish! Drama!", "Duffel's {n} short, folks!", "Missing tonight: {n}!", "{n} gone, folks! Gone!", "The count: {n} short!"],
  wanted: ["Folks, Wanted hits {n}!", "Tonight: Wanted at {n}!", "Breaking news: Wanted, {n}!", "Wanted's at {n}, folks!", "Wanted climbs to {n}!"],
  was: ["Last round: {room}, folks!", "Recap: I did {room}!", "Was in {room}, folks!", "Previously: me, {room}!", "{room}! That was me!", "My last stop: {room}!", "Rewind: {room}, folks!", "Flashback: me in {room}!"],
  accuse: ["Folks, I suspect {name}!", "Tonight's suspect: {name}!", "{name} tops my list!", "Spotlight on {name}!"],
  defend: ["Folks, my alibi holds!", "Check my alibi, folks!", "My alibi's posted! Read it!", "I said my room!", "My story checks out!", "It's on the board, folks!", "Breaking news: my alibi's true!", "Roll the tape! My alibi!"],
  deny: ["All in the duffel, folks!", "Folks, I pocketed nothing!", "Nothing in my pocket!", "Duffel got it all!", "Every coin handed in!", "Zero pocketed tonight!"],
  admit: ["Confession: pocketed {n}!", "Folks, I kept {n}!"],
  deflect: ["No idea, folks!", "Can't say! Check the card!", "Ask the round's card!", "Nothing to add tonight!"],
};

const scholar: Sheet = {
  bell: ["Observe: {room} at {n}.", "{room} bell: {n} lit.", "Note: {room} at {n}.", "{room} stands at {n}.", "Evidence: {room}, {n} lit.", "{room} bell measures {n}.", "Precisely {n} in {room}.", "{room}: {n}. Observe.", "Fact: {room} at {n}."],
  raid: ["Observe: {room} was raided.", "{room} was raided. Fact.", "Evidence: raid in {room}.", "A raid struck {room}.", "Record: {room} raided."],
  missing: ["Observe: {n} missing.", "The evidence: {n} missing.", "Precisely {n} went missing.", "We are {n} short.", "Therefore, someone kept {n}.", "Duffel: {n} short.", "Fact: {n} unaccounted for.", "Shortfall: {n}.", "Missing, by count: {n}."],
  wanted: ["Observe: Wanted at {n}.", "Wanted stands at {n}.", "Fact: Wanted is {n}.", "The evidence: Wanted, {n}.", "Wanted: {n}. Therefore, caution."],
  was: ["I was in {room}.", "Round prior: {room}.", "My alibi: {room}.", "Last round: {room}. Fact.", "I occupied {room}.", "Previously, I took {room}.", "My last room: {room}.", "Location last round: {room}."],
  accuse: ["The evidence: {name}.", "I suspect {name}.", "Therefore, {name}.", "{name} tops my list."],
  defend: ["My alibi stands.", "Examine my alibi.", "Observe: my alibi's posted.", "I stated my room.", "My account checks out.", "The record shows it.", "Verify my alibi, please.", "Therefore, check the board."],
  deny: ["Everything went to duffel.", "I pocketed nothing.", "Pocket: zero. Observe.", "Duffel received it all.", "Handed in, in full.", "Nothing pocketed. Fact."],
  admit: ["Admittedly, I pocketed {n}.", "Fact: I kept {n}."],
  deflect: ["Insufficient evidence.", "Unknown. Consult the card.", "The card knows.", "No data on that."],
};

const sunny: Sheet = {
  bell: ["{room} bell's at {n}!", "Heads up: {room}, {n}!", "{room} at {n}, team!", "Careful, {room}: {n} lit!", "{room}'s at {n}! Careful!", "Team, {room} at {n}!", "{room} glows at {n}!", "Psst: {room}, {n} lit!", "Watch {room}: {n} lit!"],
  raid: ["{room} got raided, team!", "Oops, {room} got raided!", "Raid in {room}! Onward!", "{room} raided. We'll manage!", "Team, {room} was raided!"],
  missing: ["Only {n} missing!", "{n} missing, team!", "We're {n} short! Onward!", "Silver lining: {n} short.", "{n} went missing, team!", "Just {n} short!", "Duffel's {n} short. Chin up!", "{n} gone! We'll recover!", "Heads up: {n} missing!"],
  wanted: ["Wanted's at {n}, team!", "Wanted at {n}! Careful!", "Heads up: Wanted, {n}!", "Wanted's {n}. We've got this!", "Team, Wanted hit {n}!"],
  was: ["Was in {room}, team!", "{room} last round!", "Last round: {room}! Fun!", "Mine was {room}, team!", "I did {room}! Lovely!", "{room}, me, last round!", "Loved {room} last round!", "I visited {room}! Nice!"],
  accuse: ["Team, I suspect {name}!", "{name} tops my list!", "Sorry, {name}! Suspect!", "Eyes on {name}, team!"],
  defend: ["My alibi holds, team!", "Check my alibi! Easy!", "My alibi's posted! Yay!", "I said my room!", "My story checks out!", "It's on the board!", "Read my alibi, team!", "Good news: alibi's true!"],
  deny: ["All in the duffel!", "Pocketed nothing, team!", "Nothing in my pocket!", "Duffel got everything! Yay!", "Handed it all in!", "Zero pocketed, promise!"],
  admit: ["Oops! Pocketed {n}!", "I kept {n}. Sorry, team!"],
  deflect: ["No idea! Check the card!", "Can't say, team!", "Ask the round's card!", "Nothing to add! Onward!"],
};

/** Every bot line, by voice and kind. design §15.2 */
export const PHRASES: Readonly<Record<VoiceId, Sheet>> = { deadpan, hothead, smoothie, nervous, oldtimer, showbiz, scholar, sunny };
