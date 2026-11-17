// Bot-to-bot DMs (Talking bots 8/10, #352; design §15.2, §19.3): structured
// whispers with no LLM. A bot sends one a round while planning, true or a lie
// by its personality; the receiver weighs it by its personality and its
// opinion of the sender, and checks what it can against its own view.
import type { RoomId } from "@skimjob/content";
import { roomDef, type PlayerId, type PlayerView } from "@skimjob/engine";
import type { Random } from "./bot";
import type { Personality } from "./personalities";
import { jobOf, ofType, saidRooms } from "./read";
import { jobThisRound, openRooms, raidRisk } from "./alarm";
import { suspicion } from "./suspicion";

/** One whisper, sent while planning `round`. A sighting is from the round before it. */
export type Whisper =
  | { readonly kind: "seen"; readonly round: number; readonly player: PlayerId; readonly room: RoomId }
  | { readonly kind: "distrust"; readonly round: number; readonly player: PlayerId }
  | { readonly kind: "room"; readonly round: number; readonly room: RoomId };

/** A whisper the bot received, and who sent it. */
export interface Heard {
  readonly from: PlayerId;
  readonly whisper: Whisper;
}

/** What the bot makes of what it heard: suspicion to add per player, and a room it was steered to this round. */
export interface Opinion {
  readonly suspicion: ReadonlyMap<PlayerId, number>;
  /** The room suggested this round, and how much more likely it makes it (1 = not at all). */
  readonly room: { readonly room: RoomId; readonly pull: number } | null;
}

export const NO_OPINION: Opinion = { suspicion: new Map(), room: null };

/** What a whisper adds to suspicion, on the board's scale (design §15.4: one ⚠ is 1 point): a lie caught counts like a ⚠, a warning three quarters of one, at full belief (two from trusted senders carry Honest to a vote). */
export const WHISPER_WEIGHTS = { lie: 1, whispered: 0.75 } as const;

/** How far a trusted sender's room suggestion multiplies that room's weight, at full belief (bot setting). */
const ROOM_PULL = 3;

/** Its chance of lying in a whisper: liars with little team spirit (Honest and Cautious never do). */
const lieChance = (p: Personality) => p.lie * (1 - p.teamSpirit);
/** How readily it believes a whisper from someone it fully trusts: team players believe; the cautious and the selfish less. */
const credulity = (p: Personality) => p.teamSpirit * (1 - p.caution / 2);

/**
 * What the bot whispers to `to` while planning (design §19.3), or null if it
 * has nothing to say: a sighting from last round, a warning about its top
 * suspect, or a room to try. A lie names another room, a player it trusts, or
 * the riskiest bell.
 */
export function whisperFor(view: PlayerView, p: Personality, random: Random, to: PlayerId): Whisper | null {
  if (view.phase.kind !== "planning") return null;
  const round = view.round;
  const lie = random() < lieChance(p);
  const options: Whisper[] = [];
  const sighting = ofType(view.caseFile, "roomSighting").find((e) => e.round === round - 1);
  const seen = sighting?.others.filter((o) => o !== to) ?? [];
  if (sighting && seen.length > 0) {
    const elsewhere = view.rooms.filter((r) => r !== sighting.room);
    const room = lie && elsewhere.length > 0 ? elsewhere[Math.floor(random() * elsewhere.length)]! : sighting.room;
    options.push({ kind: "seen", round, player: seen[Math.floor(random() * seen.length)]!, room });
  }
  const scores = [...suspicion(view)].filter(([id]) => id !== to).sort((a, b) => b[1] - a[1]);
  const named = lie ? scores.at(-1) : scores[0];
  if (named && (lie || named[1] > 0)) options.push({ kind: "distrust", round, player: named[0] });
  const job = jobThisRound(view);
  const byRisk = openRooms(view)
    .filter((r) => roomDef(job, r).coins > 0)
    .map((r) => [r, raidRisk(view, job, r, roomDef(job, r).coins)] as const)
    .sort((a, b) => a[1] - b[1]);
  const room = lie ? byRisk.at(-1) : byRisk[0];
  if (room) options.push({ kind: "room", round, room: room[0] });
  return options.length === 0 ? null : options[Math.floor(random() * options.length)]!;
}

/** The whisper as its two seats' chat shows it (plain text). */
export function whisperText(view: PlayerView, w: Whisper): string {
  const name = (id: PlayerId) => view.players.find((o) => o.id === id)?.name ?? id;
  const room = (r: RoomId) => roomDef(jobOf(view), r).name;
  if (w.kind === "seen") return `Last round I saw ${name(w.player)} in the ${room(w.room)}.`;
  if (w.kind === "distrust") return `Don't trust ${name(w.player)}.`;
  return `Try the ${room(w.room)} this round.`;
}

/**
 * What the bot makes of every whisper it got this game (design §19.3): each
 * counts by its credulity × its trust in the sender, so a suspect's word
 * counts for little. A sighting it can check against its own view is a lie
 * caught (the sender's suspicion rises, whatever its trust); one it can't, set
 * against the named player's alibi, makes that player look like a liar.
 */
export function opinionOf(view: PlayerView, p: Personality, heard: readonly Heard[]): Opinion {
  if (heard.length === 0) return NO_OPINION;
  const w = WHISPER_WEIGHTS;
  const scores = suspicion(view);
  const me = view.me.id;
  const out = new Map<PlayerId, number>();
  const add = (id: PlayerId, n: number) => id !== me && out.set(id, (out.get(id) ?? 0) + n);
  let room: Opinion["room"] = null;
  for (const { from, whisper } of heard) {
    const trust = credulity(p) / (1 + Math.max(0, scores.get(from) ?? 0));
    if (whisper.kind === "distrust") add(whisper.player, w.whispered * trust);
    else if (whisper.kind === "room") {
      if (whisper.round === view.round) room = { room: whisper.room, pull: 1 + ROOM_PULL * trust };
    } else {
      const round = whisper.round - 1;
      const mine = ofType(view.caseFile, "roomSighting").find((e) => e.round === round);
      // design §11.1: nobody is seen in a blacked-out room, so it can't check a sighting there.
      const blind = ofType(view.ledger, "powerCut").some((e) => e.round === round && e.room === mine?.room);
      const known = whisper.player === me || (!blind && (mine?.room === whisper.room || mine?.others.includes(whisper.player)));
      if (known) {
        const really = whisper.player === me ? mine?.room : mine?.others.includes(whisper.player) ? mine.room : null;
        if (really !== whisper.room) add(from, w.lie);
        continue;
      }
      const said = saidRooms(view).get(round)?.get(whisper.player);
      if (said !== undefined && said !== whisper.room) add(whisper.player, w.lie * trust);
    }
  }
  return { suspicion: out, room };
}
