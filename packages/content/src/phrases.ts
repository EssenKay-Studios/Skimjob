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
 * - going: the room it says it is in this round; was: the room it says it was in last round;
 * - accuseSeen / accuseQuiet / accuseRole / accuse: {name} is its top suspect (their alibi
 *   against what it saw, a bell too quiet for their story, an over-claimed role, anything else);
 * - defend: it stands by its alibi; trust: {name} is who it trusts;
 * - vote: its ballot is a shakedown of {name}; skip: its ballot is Skip;
 * - deny: it says it pocketed nothing last round; admit: it pocketed {n};
 * - deflect: it has no answer to the question;
 * - plan: the room it is heading to this round and the {n} coins it says it grabs there (design §15.2);
 * - deal: it takes a person's split offer, {n} each in {room}; nodeal: the offer doesn't fit, {n} each in {room} does.
 */
export const PHRASE_KINDS = [
  "bell", "raid", "missing", "wanted", "going", "was", "accuseSeen", "accuseQuiet", "accuseRole", "accuse",
  "defend", "trust", "vote", "skip", "deny", "admit", "deflect", "plan", "deal", "nodeal",
] as const;
export type PhraseKind = (typeof PHRASE_KINDS)[number];

type Sheet = Readonly<Record<PhraseKind, readonly string[]>>;

const deadpan: Sheet = {
  bell: ["{room} bell: {n}.", "{room} bell at {n}.", "{room} at {n}. Noted.", "{room}: {n} lit.", "{n} lit in {room}.", "{room} bell reads {n}.", "{room} sits at {n}.", "{room}. {n} lit. Anyway.", "Bell check: {room}, {n}."],
  raid: ["{room} got raided.", "Raid in {room}. Noted.", "Police hit {room}.", "{room} raided. Anyway.", "They raided {room}."],
  missing: ["{n} missing. Noted.", "{n} went missing.", "Missing last round: {n}.", "We're {n} short.", "{n} skipped the duffel.", "Duffel's {n} short.", "{n} short. Anyway.", "Count's off by {n}.", "{n} gone. Sure."],
  wanted: ["Wanted: {n}.", "Wanted at {n}. Noted.", "Wanted sits at {n}.", "{n} on Wanted.", "Wanted reads {n}. Anyway."],
  going: ["{room} for me.", "Heading to {room}.", "I'm in {room}.", "Going {room}. Noted.", "{room}. That's me.", "Picked {room}.", "Mine's {room}.", "I'll take {room}."],
  was: ["Was in {room}.", "I was in {room}.", "{room}. Last round.", "Last round: {room}.", "Went {room}. Noted.", "I did {room}.", "Mine was {room}.", "{room}, last round. Anyway."],
  accuseSeen: ["{name}'s alibi is off.", "{name} wasn't there.", "{name}'s story doesn't match.", "{name} wasn't where claimed."],
  accuseQuiet: ["{name}'s room rang short.", "Bell doesn't fit {name}.", "{name}'s bell was quiet."],
  accuseRole: ["{name}'s role claim clashes.", "{name}'s claim is doubled.", "Doubt {name}'s role claim."],
  accuse: ["I suspect {name}.", "{name} tops my board.", "Watching {name}.", "My suspect: {name}."],
  defend: ["My alibi holds.", "Check my alibi.", "I said my room.", "My story checks out.", "Alibi's posted. Noted.", "Read my alibi. Anyway.", "It's on the board.", "My alibi's on record."],
  trust: ["I trust {name}.", "{name} checks out.", "{name}'s fine. Noted.", "{name}'s story holds.", "No flags on {name}."],
  vote: ["Voting {name}.", "My vote: {name}.", "I vote {name}.", "{name} gets my vote.", "Shakedown: {name}.", "I'm on {name}.", "Shake down {name}.", "{name}. Voted. Anyway."],
  skip: ["I'm skipping.", "Skip. Noted.", "No vote from me."],
  deny: ["All in the duffel.", "Pocketed nothing.", "Duffel got all of it.", "Nothing in my pocket.", "Zero pocketed. Noted.", "Handed it all in."],
  admit: ["Pocketed {n}.", "Kept {n}. Noted."],
  deflect: ["Can't say. Check Leads.", "No answer. Anyway.", "Ask the case board.", "Nothing to add."],
  plan: ["{room}, {n} for me.", "{room}: {n} coins.", "Me: {room}, {n}.", "{n} from {room}. Noted.", "Taking {n}, {room}.", "{room}. Grabbing {n}.", "Plan: {room}, {n}.", "{room} for {n}. Anyway."],
  deal: ["Deal. {room}, {n} each.", "{room}, {n} each. Noted.", "Fine. {n} each, {room}."],
  nodeal: ["{room} fits {n} each.", "No. {room}: {n} each.", "Only {n} each, {room}."],
};

const hothead: Sheet = {
  bell: ["{room} bell at {n}!", "{room} at {n}! STOP!", "{room}: {n} LIT!", "{n} LIT in {room}!", "{room} bell: {n}! Seriously?", "{room} is at {n}!", "LOOK: {room}, {n}!", "{room} at {n}. UNBELIEVABLE!", "{room} hit {n}! HEY!"],
  raid: ["{room} got RAIDED!", "RAID in {room}! Seriously?", "They RAIDED {room}!", "Police hit {room}! Unbelievable!", "{room}! RAIDED! Fine. FINE."],
  missing: ["{n} MISSING!", "{n} missing! Seriously?", "We're {n} SHORT!", "{n} gone! UNBELIEVABLE!", "WHO took {n}?", "Duffel's {n} SHORT!", "{n} went MISSING!", "Missing: {n}! Fine. FINE.", "{n} short! Who?!"],
  wanted: ["Wanted at {n}!", "WANTED: {n}! Seriously?", "Wanted hit {n}! STOP!", "{n} on Wanted! Unbelievable!", "Wanted's {n}! CAREFUL!"],
  going: ["I'm taking {room}!", "{room}! MINE!", "Heading to {room}! NOW!", "Going {room}. FINE.", "I'm in {room}!", "{room} for me!", "My room: {room}!", "{room}! That's me!"],
  was: ["I was in {room}!", "{room}! Last round!", "Was in {room}. Seriously.", "I SAID {room}!", "Last round? {room}!", "{room}! I was THERE!", "Went {room}! Fine?", "Mine was {room}!"],
  accuseSeen: ["{name}'s alibi is OFF!", "{name} wasn't THERE!", "{name}'s story? Doesn't match!", "Seriously, {name}? Wrong room!"],
  accuseQuiet: ["{name}'s bell rang SHORT!", "Bell's wrong, {name}!", "{name}'s room was QUIET!"],
  accuseRole: ["{name}'s role claim CLASHES!", "{name}'s claim? DOUBLED!", "{name}'s role? Over-claimed!"],
  accuse: ["I suspect {name}!", "{name} tops my board!", "It's {name}! Seriously!", "Watching YOU, {name}!"],
  defend: ["My alibi HOLDS!", "CHECK my alibi!", "Seriously? Read my alibi!", "I SAID my room!", "My story checks out!", "Alibi's on the board!", "Unbelievable! Check the board!", "My alibi's posted! FINE?"],
  trust: ["I trust {name}!", "{name} checks out!", "{name}'s fine! Seriously!", "No flags on {name}!", "{name}'s story HOLDS!"],
  vote: ["Voting {name}!", "My vote: {name}!", "{name} gets my vote!", "Shake down {name}!", "I'm ON {name}!", "{name}! Shakedown! NOW!", "I vote {name}! Fine?", "It's {name}! Voted!"],
  skip: ["I'm SKIPPING!", "Skip! Fine. FINE.", "No vote! Seriously!"],
  deny: ["ALL in the duffel!", "Pocketed NOTHING!", "Nothing in my pocket!", "Duffel got ALL of it!", "ZERO pocketed! Seriously!", "I handed it ALL in!"],
  admit: ["Pocketed {n}! Fine!", "Kept {n}. FINE."],
  deflect: ["No idea! Seriously!", "Can't say! Check Leads!", "Ask the case BOARD!", "Nothing to add! Fine?"],
  plan: ["{room}! {n} for ME!", "{room}! Taking {n}!", "{n} from {room}! MINE!", "Me! {room}! {n}!", "{room}, {n}. FINE.", "Grabbing {n}! {room}!", "{room}! {n}! NOW!", "{n} in {room}! Seriously!"],
  deal: ["DEAL! {room}, {n} each!", "Fine! {n} each, {room}!", "{room}, {n} each! DONE!"],
  nodeal: ["NO! {room} fits {n}!", "{room}? {n} each, MAX!", "Max {n} each, {room}!"],
};

const smoothie: Sheet = {
  bell: ["Friend, {room} at {n}.", "Friend, {room}: {n} lit.", "{room}'s at {n}, friend.", "Careful: {room} at {n}.", "{room} bell's at {n}.", "Gently: {room} at {n}.", "Kindly note: {room}, {n}.", "{room} reads {n}, friends.", "Heads up: {room}, {n}."],
  raid: ["Friend, {room} got raided.", "{room} was raided, friends.", "Sadly, {room} got raided.", "A raid in {room}.", "Police visited {room}, friend."],
  missing: ["Between us, {n} missing.", "Friend, {n} went missing.", "We're {n} short, friends.", "{n} missing. Not to worry.", "Duffel's {n} short, friend.", "Sadly, {n} never arrived.", "{n} short last round.", "Friends, {n} slipped away.", "Dear crew, {n} missing."],
  wanted: ["Friend, Wanted's at {n}.", "Wanted at {n}, friends.", "Careful, Wanted's at {n}.", "Between us: Wanted, {n}.", "Wanted reads {n}, friend."],
  going: ["Friend, I'm in {room}.", "I'll take {room}, friend.", "{room} for me, friends.", "Heading to {room}, friend.", "Between us: {room}.", "I'm off to {room}.", "My pick is {room}.", "{room} suits me, friend."],
  was: ["Was in {room}, friend.", "{room} last round, friend.", "Friend, mine was {room}.", "Last round? {room}, friend.", "I visited {room}, friends.", "{room}, friend. Last round.", "I stayed in {room}.", "My alibi: {room}, friend."],
  accuseSeen: ["Friend, {name}'s alibi slips.", "{name}'s alibi doesn't hold.", "Sorry, {name} wasn't there.", "{name}'s story won't match."],
  accuseQuiet: ["{name}'s bell rang short.", "Friend, {name}'s bell's off.", "{name}'s room stayed quiet."],
  accuseRole: ["{name}'s role claim clashes.", "Friend, {name}'s claim's doubled.", "{name}'s role doesn't fit."],
  accuse: ["Between us: {name}.", "Friend, I suspect {name}.", "{name} tops my board.", "Gently: watch {name}."],
  defend: ["Friend, my alibi holds.", "Kindly check my alibi.", "My story checks out, friends.", "My alibi's posted, friend.", "Friends, read my alibi.", "It's all on record.", "Not to worry: alibi's true.", "I said my room, friend."],
  trust: ["Friend, I trust {name}.", "{name} checks out, friends.", "{name}'s fine by me.", "No flags on {name}.", "{name}'s story holds, friend."],
  vote: ["Friend, I'm voting {name}.", "My vote's {name}, friends.", "{name} gets my vote.", "Sorry, {name}. Shakedown.", "I vote {name}, friend.", "Voting {name}, between us.", "Shakedown for {name}, friends.", "Kindly: I vote {name}."],
  skip: ["I'm skipping, friends.", "Friend, I skip.", "No vote from me."],
  deny: ["Friend, all in duffel.", "Every coin's in duffel.", "Pocketed nothing, friend.", "Nothing in my pocket, friends.", "Duffel got it all.", "Not one pocketed, friend."],
  admit: ["Between us, pocketed {n}.", "Friend, I kept {n}."],
  deflect: ["Couldn't say, friend.", "No idea, friends. Leads?", "Ask the case board.", "Nothing to add, friend."],
  plan: ["{room}, {n}, kindly.", "Friend: {room}, {n}.", "{n} from {room}, friends.", "Between us: {room}, {n}.", "Kindly: {room}, {n}.", "{room}, {n}, friend.", "Taking {n} in {room}.", "My plan: {room}, {n}."],
  deal: ["Deal: {room}, {n} each.", "Lovely: {n} each, {room}.", "Agreed, {room}: {n} each."],
  nodeal: ["Friend, {room} fits {n}.", "Sorry, {room}: {n} each.", "Gently: {n} each, {room}."],
};

const nervous: Sheet = {
  bell: ["Oh no. {room}: {n}.", "Um, {room} at {n}?", "{room} bell at {n}!", "Sorry, {room}'s at {n}.", "{room} at {n}. Eek.", "Um, {n} lit, {room}.", "{room}: {n} lit. Help.", "Oh, {room} at {n}.", "Careful! {room}, {n}!"],
  raid: ["Oh no. {room} raided.", "Um, {room} got raided.", "{room} got raided! Sorry!", "Police hit {room}. Yikes.", "A raid! {room}!"],
  missing: ["Oh no. {n} missing.", "Um, {n} went missing?", "Sorry, we're {n} short.", "{n} short. Oh no.", "{n} missing! Who?", "Duffel's {n} short. Um.", "Um, {n} gone.", "Eek. {n} short.", "{n} never showed. Sorry."],
  wanted: ["Oh no. Wanted's {n}.", "Um, Wanted at {n}.", "Wanted at {n}! Careful!", "Sorry, Wanted's at {n}.", "{n} on Wanted. Help."],
  going: ["Um, I'm in {room}.", "Sorry, I picked {room}.", "{room} for me. Okay?", "I'll try {room}. Um.", "Heading to {room}. Sorry.", "Um, {room}. Me.", "I'm doing {room}. Okay?", "{room}, I think. Yes."],
  was: ["I was in {room}.", "Was in {room}. Promise.", "Um, {room} last round.", "Sorry, mine was {room}.", "{room}! I was there!", "Last round? Um, {room}.", "I did {room}. Sorry.", "Me? {room}. Last round."],
  accuseSeen: ["Um, {name}'s alibi's off.", "Sorry, {name} wasn't there.", "{name}'s story doesn't match?", "Oh no, {name} lied."],
  accuseQuiet: ["Um, {name}'s bell's short.", "{name}'s room was quiet?", "Sorry, {name}. Bell's off."],
  accuseRole: ["Um, {name}'s role clashes.", "{name}'s claim's doubled. Sorry.", "Sorry, {name}'s role? Hmm."],
  accuse: ["Um, maybe {name}?", "Sorry, I suspect {name}.", "{name} tops my board.", "Oh no. It's {name}."],
  defend: ["Um, my alibi holds!", "Sorry, check my alibi?", "My alibi's posted! Look!", "I said my room!", "Oh no. Read my alibi.", "My story checks out. Promise.", "Please check the board.", "Um, it's on record."],
  trust: ["Um, I trust {name}.", "{name} checks out. Phew.", "{name}'s fine, I think.", "No flags, {name}. Phew.", "Sorry, I trust {name}."],
  vote: ["Um, voting {name}.", "Sorry, {name}. My vote.", "I vote {name}. Sorry.", "{name} gets my vote.", "Oh no. Voting {name}.", "My vote's {name}. Okay?", "Shakedown, {name}. Sorry!", "Um, {name}. Voted."],
  skip: ["Um, I'm skipping.", "Sorry, skip.", "No vote. Too scary."],
  deny: ["Um, all in duffel.", "Pocketed nothing! Promise!", "Nothing in my pocket. Sorry.", "Duffel got everything. Um.", "I handed it in!", "Zero pocketed. Honest!"],
  admit: ["Sorry. Pocketed {n}.", "Um, I kept {n}."],
  deflect: ["Um, no idea. Sorry.", "Sorry, can't say.", "Oh no. Check Leads?", "Um, ask the board?"],
  plan: ["Um, {room}, {n}.", "{room}, {n}? Okay?", "Sorry, {room}: {n}.", "Um, {n} in {room}.", "{n} from {room}. Okay?", "Me? {room}, {n}.", "I'll try {room}, {n}.", "{room}, {n}. Sorry."],
  deal: ["Okay! {room}, {n} each.", "Um, deal. {room}, {n}.", "Phew. {room}, {n} each."],
  nodeal: ["Um, {room} fits {n}.", "Sorry, {room}: {n} each.", "Um, {n} each? {room}."],
};

const oldtimer: Sheet = {
  bell: ["Kid, {room} at {n}.", "{room} bell's at {n}.", "{room}: {n} lit, kid.", "{n} lit up {room}.", "{room} at {n}. Careful.", "Mind {room}: {n} lit.", "{room} bell. {n}. Trouble.", "Kid: {room}, {n} lit.", "{room}'s at {n}, kid."],
  raid: ["Kid, {room} got raided.", "{room} raided. Seen it.", "Cops hit {room}, kid.", "Raid on {room}. Typical.", "{room}'s been raided, kid."],
  missing: ["Kid, {n} went missing.", "{n} short. Seen it before.", "{n} short. Mark my words.", "We're {n} light, kid.", "{n} missing, kid.", "Duffel came up {n} short.", "Somebody kept {n}.", "{n} walked off, kid.", "Count's {n} light."],
  wanted: ["Kid, Wanted's at {n}.", "Wanted at {n}. Careful.", "Wanted's {n}. Seen it.", "{n} on Wanted, kid.", "Wanted reads {n}. Mind it."],
  going: ["Kid, I'm in {room}.", "I'm working {room}.", "{room} for me, kid.", "Taking {room}. Old habit.", "Headed to {room}.", "{room}. My room, kid.", "I'll handle {room}.", "Mine's {room} tonight."],
  was: ["Was in {room}, kid.", "I worked {room}.", "{room}, last round.", "Kid, mine was {room}.", "Last round? {room}.", "Worked {room} last round.", "Did {room}. Mark it.", "{room}. Same as said."],
  accuseSeen: ["Kid, {name}'s alibi stinks.", "{name} wasn't there, kid.", "{name}'s story doesn't add.", "{name}'s alibi won't hold."],
  accuseQuiet: ["{name}'s bell came short.", "Bell's wrong for {name}.", "{name}'s room: too quiet."],
  accuseRole: ["{name}'s role claim's crowded.", "Kid, {name}'s claim's doubled.", "{name}'s role? Doesn't fit."],
  accuse: ["Kid, watch {name}.", "I'd watch {name}.", "{name} tops my list.", "Mark my words: {name}."],
  defend: ["Kid, my alibi holds.", "Check my alibi, kid.", "My alibi's posted.", "I said my room.", "Read the board, kid.", "My story checks out.", "It's on record, kid.", "Alibi's good. Mark it."],
  trust: ["Kid, {name}'s solid.", "I trust {name}.", "{name} checks out.", "No flags on {name}.", "{name}'s story holds, kid."],
  vote: ["Kid, I vote {name}.", "My vote: {name}.", "{name} gets my vote.", "Shake down {name}.", "Voting {name}. Mark it.", "I'm on {name}, kid.", "{name}. Shakedown. Done.", "It's {name}, kid."],
  skip: ["I'm skipping, kid.", "Skip. Seen it before.", "No vote from me."],
  deny: ["All in the duffel, kid.", "Pocketed nothing.", "Nothing in my pocket.", "Duffel got it all.", "Handed it all in.", "Not a coin, kid."],
  admit: ["Kept {n}, kid.", "Pocketed {n}. There."],
  deflect: ["Couldn't tell you, kid.", "No idea. Check Leads.", "Ask the board, kid.", "Nothing to add."],
  plan: ["Kid, {room}, {n}.", "{room}, {n} for me.", "Working {room}, {n}.", "{n} from {room}, kid.", "{room}. {n}. Old habit.", "Taking {n}, {room}.", "Me: {room}, {n} coins.", "{room}, {n}. Mark it."],
  deal: ["Deal, kid. {room}, {n}.", "{room}: {n} each. Done.", "Fair. {n} each, {room}."],
  nodeal: ["Kid, {room} fits {n}.", "{room} takes {n} each.", "No. {n} each, {room}."],
};

const showbiz: Sheet = {
  bell: ["Folks, {room} at {n}!", "Tonight: {room} at {n}!", "Breaking: {room} bell, {n}!", "{room} bell hits {n}!", "Live: {room}, {n} lit!", "{room} at {n}, folks!", "And {room} reaches {n}!", "{n} lit in {room}!", "Scoreboard: {room}, {n}!"],
  raid: ["Breaking news: {room} raided!", "Folks, {room} got raided!", "Tonight: raid in {room}!", "{room} is raided, folks!", "Police storm {room}! Live!"],
  missing: ["Breaking news: {n} missing!", "Folks, {n} went missing!", "Tonight: we're {n} short!", "{n} short, folks!", "And {n} vanish! Drama!", "Duffel's {n} short, folks!", "Missing tonight: {n}!", "{n} gone, folks! Gone!", "The count: {n} short!"],
  wanted: ["Folks, Wanted hits {n}!", "Tonight: Wanted at {n}!", "Breaking news: Wanted, {n}!", "Wanted's at {n}, folks!", "Wanted climbs to {n}!"],
  going: ["Folks, I'm in {room}!", "Tonight: me, {room}!", "I'm taking {room}, folks!", "Next stop: {room}!", "{room} for me tonight!", "Catch me in {room}!", "My pick: {room}!", "Heading to {room}, folks!"],
  was: ["Last round: {room}, folks!", "Recap: I did {room}!", "Was in {room}, folks!", "Previously: me, {room}!", "{room}! That was me!", "My last stop: {room}!", "Rewind: {room}, folks!", "Flashback: me in {room}!"],
  accuseSeen: ["Folks, {name}'s alibi flops!", "Breaking: {name} wasn't there!", "{name}'s story doesn't match!", "Plot twist: {name}'s alibi!"],
  accuseQuiet: ["{name}'s bell rang short!", "Folks, {name}'s bell's off!", "{name}'s room? Too quiet!"],
  accuseRole: ["{name}'s role claim clashes!", "Breaking: {name}'s claim's doubled!", "Folks, {name}'s role? Doubtful!"],
  accuse: ["Folks, I suspect {name}!", "Tonight's suspect: {name}!", "{name} tops my board!", "Spotlight on {name}!"],
  defend: ["Folks, my alibi holds!", "Check my alibi, folks!", "My alibi's posted! Read it!", "I said my room!", "My story checks out!", "It's on the board, folks!", "Breaking news: my alibi's true!", "Roll the tape! My alibi!"],
  trust: ["Folks, I trust {name}!", "{name} checks out, folks!", "{name}: no flags tonight!", "No flags on {name}!", "{name}'s story holds!"],
  vote: ["Folks, I vote {name}!", "My vote tonight: {name}!", "{name} gets my vote!", "Shakedown for {name}, folks!", "Voting {name}! Live!", "And it's {name}! Voted!", "Tonight's shakedown: {name}!", "I'm voting {name}, folks!"],
  skip: ["Folks, I'm skipping!", "Skip from me tonight!", "No vote this show!"],
  deny: ["All in the duffel, folks!", "Folks, I pocketed nothing!", "Nothing in my pocket!", "Duffel got it all!", "Every coin handed in!", "Zero pocketed tonight!"],
  admit: ["Confession: pocketed {n}!", "Folks, I kept {n}!"],
  deflect: ["No idea, folks!", "Can't say! Check Leads!", "Ask the case board!", "Nothing to add tonight!"],
  plan: ["Folks: {room}, {n}!", "{room}, {n} for me!", "Tonight: {room}, {n}!", "{n} from {room}, folks!", "Starring {room}: {n}!", "Me! {room}! {n} coins!", "{room}, {n}. Encore!", "Taking {n} in {room}!"],
  deal: ["Deal! {room}, {n} each!", "Bravo! {n} each, {room}!", "{room}, {n} each, folks!"],
  nodeal: ["Folks, {room} fits {n}!", "{room}? {n} each, tops!", "No! {n} each, {room}!"],
};

const scholar: Sheet = {
  bell: ["Observe: {room} at {n}.", "{room} bell: {n} lit.", "Note: {room} at {n}.", "{room} stands at {n}.", "Evidence: {room}, {n} lit.", "{room} bell measures {n}.", "Precisely {n} in {room}.", "{room}: {n}. Observe.", "Fact: {room} at {n}."],
  raid: ["Observe: {room} was raided.", "{room} was raided. Fact.", "Evidence: raid in {room}.", "A raid struck {room}.", "Record: {room} raided."],
  missing: ["Observe: {n} missing.", "The evidence: {n} missing.", "Precisely {n} went missing.", "We are {n} short.", "Therefore, someone kept {n}.", "Duffel: {n} short.", "Fact: {n} unaccounted for.", "Shortfall: {n}.", "Missing, by count: {n}."],
  wanted: ["Observe: Wanted at {n}.", "Wanted stands at {n}.", "Fact: Wanted is {n}.", "The evidence: Wanted, {n}.", "Wanted: {n}. Therefore, caution."],
  going: ["I am in {room}.", "My room: {room}.", "Observe: I chose {room}.", "I selected {room}.", "For the record: {room}.", "Destination: {room}.", "I shall take {room}.", "Note: I'm in {room}."],
  was: ["I was in {room}.", "Round prior: {room}.", "My alibi: {room}.", "Last round: {room}. Fact.", "I occupied {room}.", "Previously, I took {room}.", "My last room: {room}.", "Location last round: {room}."],
  accuseSeen: ["Observe: {name}'s alibi fails.", "{name}'s alibi contradicts sightings.", "Therefore, {name} wasn't there.", "{name}'s story lacks support."],
  accuseQuiet: ["{name}'s bell under-rang.", "Bell count contradicts {name}.", "{name}'s room: too quiet."],
  accuseRole: ["{name}'s role claim conflicts.", "Observe: {name}'s claim's doubled.", "{name}'s role is over-claimed."],
  accuse: ["The evidence: {name}.", "I suspect {name}.", "Therefore, {name}.", "{name} leads my board."],
  defend: ["My alibi stands.", "Examine my alibi.", "Observe: my alibi's posted.", "I stated my room.", "My account checks out.", "The record shows it.", "Verify my alibi, please.", "Therefore, check the board."],
  trust: ["I trust {name}.", "{name} checks out.", "No evidence against {name}.", "{name}'s account holds.", "Observe: {name}, no flags."],
  vote: ["I vote {name}.", "My vote: {name}.", "Therefore, I vote {name}.", "{name} receives my vote.", "Shakedown: {name}. Evidence.", "Voting {name}, on evidence.", "The evidence says {name}.", "Ballot cast: {name}."],
  skip: ["I'm skipping. Insufficient evidence.", "Therefore, I skip.", "No vote. Insufficient evidence."],
  deny: ["Everything went to duffel.", "I pocketed nothing.", "Pocket: zero. Observe.", "Duffel received it all.", "Handed in, in full.", "Nothing pocketed. Fact."],
  admit: ["Admittedly, I pocketed {n}.", "Fact: I kept {n}."],
  deflect: ["Insufficient evidence.", "Unknown. Consult the Leads.", "The case board knows.", "No data on that."],
  plan: ["Plan: {room}, {n}.", "Observe: {room}, {n}.", "{room}, {n}. Precisely.", "I take {n}, {room}.", "Note: {n} from {room}.", "Hypothesis: {room}, {n}.", "{room}: {n} coins.", "Recorded: {room}, {n}."],
  deal: ["Agreed: {room}, {n} each.", "Logical. {n} each, {room}.", "Accepted: {room}, {n} each."],
  nodeal: ["{room} fits {n} each.", "Math: {room}, {n} each.", "Incorrect. {n} each, {room}."],
};

const sunny: Sheet = {
  bell: ["{room} bell's at {n}!", "Heads up: {room}, {n}!", "{room} at {n}, team!", "Careful, {room}: {n} lit!", "{room}'s at {n}! Careful!", "Team, {room} at {n}!", "{room} glows at {n}!", "Psst: {room}, {n} lit!", "Watch {room}: {n} lit!"],
  raid: ["{room} got raided, team!", "Oops, {room} got raided!", "Raid in {room}! Onward!", "{room} raided. We'll manage!", "Team, {room} was raided!"],
  missing: ["Only {n} missing!", "{n} missing, team!", "We're {n} short! Onward!", "Silver lining: {n} short.", "{n} went missing, team!", "Just {n} short!", "Duffel's {n} short. Chin up!", "{n} gone! We'll recover!", "Heads up: {n} missing!"],
  wanted: ["Wanted's at {n}, team!", "Wanted at {n}! Careful!", "Heads up: Wanted, {n}!", "Wanted's {n}. We've got this!", "Team, Wanted hit {n}!"],
  going: ["I'm in {room}, team!", "Off to {room}! Yay!", "{room} for me, team!", "Taking {room}! Let's go!", "Heading to {room}! Woo!", "Happy pick: {room}!", "I'll take {room}! Fun!", "{room} today! Love it!"],
  was: ["Was in {room}, team!", "{room} last round!", "Last round: {room}! Fun!", "Mine was {room}, team!", "I did {room}! Lovely!", "{room}, me, last round!", "Loved {room} last round!", "I visited {room}! Nice!"],
  accuseSeen: ["Hmm, {name}'s alibi's off!", "{name} wasn't there, team!", "{name}'s story doesn't fit!", "Oops, {name}'s alibi slips!"],
  accuseQuiet: ["{name}'s bell rang low!", "Hmm, {name}'s bell's off!", "{name}'s room was quiet!"],
  accuseRole: ["{name}'s role claim overlaps!", "Oops, {name}'s claim's doubled!", "Hmm, {name}'s role? Odd!"],
  accuse: ["Team, I suspect {name}!", "{name} tops my board!", "Sorry, {name}! Suspect!", "Eyes on {name}, team!"],
  defend: ["My alibi holds, team!", "Check my alibi! Easy!", "My alibi's posted! Yay!", "I said my room!", "My story checks out!", "It's on the board!", "Read my alibi, team!", "Good news: alibi's true!"],
  trust: ["I trust {name}!", "{name} checks out! Yay!", "Great news! {name}'s fine!", "No flags on {name}!", "{name}'s story holds! Lovely!"],
  vote: ["Voting {name}, team!", "My vote: {name}!", "{name} gets my vote!", "I vote {name}! Sorry!", "Shakedown for {name}, team!", "It's {name} for me!", "Team, I'm voting {name}!", "{name}! My vote! Onward!"],
  skip: ["I'm skipping, team!", "Skip for me! Peace!", "No vote today!"],
  deny: ["All in the duffel!", "Pocketed nothing, team!", "Nothing in my pocket!", "Duffel got everything! Yay!", "Handed it all in!", "Zero pocketed, promise!"],
  admit: ["Oops! Pocketed {n}!", "I kept {n}. Sorry, team!"],
  deflect: ["No idea! Check Leads!", "Can't say, team!", "Ask the case board!", "Nothing to add! Onward!"],
  plan: ["{room}, {n} for me!", "Yay! {room}, {n}!", "{n} from {room}, team!", "Taking {n} in {room}!", "{room}! {n}! Fun!", "Me: {room}, {n}!", "{room}, {n}. Woo!", "Plan: {room}, {n}! Yay!"],
  deal: ["Deal! {room}, {n} each!", "Yay! {n} each, {room}!", "Great! {room}, {n} each!"],
  nodeal: ["Oops! {room} fits {n}!", "{room}: {n} each, team!", "Hmm! {n} each, {room}!"],
};

/** Every bot line, by voice and kind. design §15.2 */
export const PHRASES: Readonly<Record<VoiceId, Sheet>> = { deadpan, hothead, smoothie, nervous, oldtimer, showbiz, scholar, sunny };
