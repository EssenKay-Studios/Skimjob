// Bot-to-bot DMs (design §15.2, §19.3): structured whispers with no LLM. A bot
// sends one a round while planning, true or a lie by its personality; the
// receiver weighs it by its personality and its opinion of the sender, and
// checks what it can against its own view. What people type in crew chat
// reaches a bot as the same two notes (the server's reader, design §19.3).
import type { RoomId } from "@skimjob/content";
import { roomDef, type PlayerId, type PlayerView } from "@skimjob/engine";
import type { Random } from "./bot";
import type { Personality } from "./personalities";
import { jobOf, ofType, saidRooms } from "./read";
import { suspicion } from "./suspicion";

/**
 * One whisper, sent while planning `round`. A sighting is from the round before it. A plan is where its
 * sender says it is heading this round and the coins it says it grabs (null: a person who named no
 * number); a split offer is a person's "`coins` each in `room`" (design §19.3).
 */
export type Whisper =
  | { readonly kind: "seen"; readonly round: number; readonly player: PlayerId; readonly room: RoomId }
  | { readonly kind: "distrust"; readonly round: number; readonly player: PlayerId }
  | { readonly kind: "plan"; readonly round: number; readonly room: RoomId; readonly coins: number | null }
  | { readonly kind: "split"; readonly round: number; readonly room: RoomId; readonly coins: number };

/** A whisper the bot received (or a person's crew message read as one), and who sent it. */
export interface Heard {
  readonly from: PlayerId;
  readonly whisper: Whisper;
}

/** What the bot makes of what it heard: suspicion to add per player. */
export interface Opinion {
  readonly suspicion: ReadonlyMap<PlayerId, number>;
}

export const NO_OPINION: Opinion = { suspicion: new Map() };

/** What a whisper adds to suspicion, on the board's scale (design §15.4: one ⚠ is 1 point): a lie caught counts like a ⚠, a warning three quarters of one, at full belief (two from trusted senders carry Honest to a vote). */
export const WHISPER_WEIGHTS = { lie: 1, whispered: 0.75 } as const;

/** Its chance of lying in a whisper or a plan: liars with little team spirit (Honest and Cautious never do). */
export const lieChance = (p: Personality) => p.lie * (1 - p.teamSpirit);
/** How readily it believes a whisper from someone it fully trusts: team players believe; the cautious and the selfish less. */
const credulity = (p: Personality) => p.teamSpirit * (1 - p.caution / 2);

/**
 * What the bot whispers to `to` while planning (design §19.3), or null if it
 * has nothing to say: a sighting from last round or a warning about its top
 * suspect. A lie names another room or a player it trusts.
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
  return options.length === 0 ? null : options[Math.floor(random() * options.length)]!;
}

/** The whisper as its two seats' chat shows it (plain text). */
export function whisperText(view: PlayerView, w: Whisper): string {
  const name = (id: PlayerId) => view.players.find((o) => o.id === id)?.name ?? id;
  const room = (r: RoomId) => roomDef(jobOf(view), r).name;
  if (w.kind === "seen") return `Last round I saw ${name(w.player)} in the ${room(w.room)}.`;
  if (w.kind === "distrust") return `Don't trust ${name(w.player)}.`;
  if (w.kind === "split") return `${w.coins} each in the ${room(w.room)}?`;
  return w.coins ? `${room(w.room)} for me, ${w.coins} coins.` : `${room(w.room)} for me.`;
}

/**
 * What the bot makes of every whisper it got this game (design §19.3): each
 * counts by its credulity × its trust in the sender, so a suspect's word
 * counts for little. A sighting it can check against its own view is a lie
 * caught (the sender's suspicion rises, whatever its trust); one it can't, set
 * against the named player's alibi, makes that player look like a liar.
 */
export function opinionOf(view: PlayerView, p: Personality, heard: readonly Heard[]): Opinion {
  // Plans and offers go into its room budget (plan.ts), not its suspicion.
  if (!heard.some((h) => h.whisper.kind === "seen" || h.whisper.kind === "distrust")) return NO_OPINION;
  const w = WHISPER_WEIGHTS;
  const scores = suspicion(view);
  const me = view.me.id;
  const out = new Map<PlayerId, number>();
  const add = (id: PlayerId, n: number) => id !== me && out.set(id, (out.get(id) ?? 0) + n);
  for (const { from, whisper } of heard) {
    const trust = credulity(p) / (1 + Math.max(0, scores.get(from) ?? 0));
    if (whisper.kind === "distrust") add(whisper.player, w.whispered * trust);
    else if (whisper.kind === "seen") {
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
  return { suspicion: out };
}
