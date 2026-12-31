// Bot-to-bot DMs: structured whispers with no LLM. During the vote a bot can
// pass on what Security showed it, or name its top suspect. What people type in
// crew chat reaches a bot as the same two notes (the server's reader).
import type { RoomId } from "@skimjob/content";
import { roomDef, type PlayerId, type PlayerView } from "@skimjob/engine";
import type { Random } from "./random";
import { coinsOf, jobOf, lastReveal, ofType } from "./read";
import { suspicion, topSuspects } from "./suspicion";

/** One whisper about `round`: its sender saw `player` in `room` from Security, or suspects them. */
export type Whisper =
  | { readonly kind: "seen"; readonly round: number; readonly player: PlayerId; readonly room: RoomId }
  | { readonly kind: "distrust"; readonly round: number; readonly player: PlayerId };

/** A whisper the bot received (or a person's crew message read as one), and who sent it. */
export interface Heard {
  readonly from: PlayerId;
  readonly whisper: Whisper;
}

/** How far a bot goes by the word of a player it does not suspect (bot setting). */
const BELIEF = 0.5;

/** What the bot whispers to `to` during the vote, or null if it has nothing to say. */
export function whisperFor(view: PlayerView, random: Random, to: PlayerId): Whisper | null {
  if (view.phase.kind !== "vote") return null;
  const { round } = view.phase;
  const watch = ofType(view.caseFile, "roomWatched").find((e) => e.round === round);
  const options: Whisper[] = [
    ...(watch?.seen ?? []).map((player) => ({ kind: "seen" as const, round, player, room: watch!.room })),
    ...topSuspects(suspicion(view)).players.map((player) => ({ kind: "distrust" as const, round, player })),
  ].filter((w) => w.player !== to);
  return options[Math.floor(random() * options.length)] ?? null;
}

/** The whisper as its two seats' chat shows it (plain text). */
export function whisperText(view: PlayerView, w: Whisper): string {
  const name = view.players.find((o) => o.id === w.player)?.name ?? w.player;
  return w.kind === "seen" ? `I saw ${name} in the ${roomDef(jobOf(view), w.room).name}.` : `Don't trust ${name}.`;
}

/**
 * The bot's suspicion with what it heard about the latest revealed round: a warning, or a sighting that does not
 * fit the named player's hand-in, raises that player's score, by less the more it suspects the sender.
 * What the bot is certain of stays as it is. Only its chat uses this: it votes on its own evidence.
 */
export function suspicionWith(view: PlayerView, heard: readonly Heard[]): Map<PlayerId, number> {
  const own = suspicion(view);
  const out = new Map(own);
  const reveal = lastReveal(view);
  const coins = coinsOf(view);
  for (const { from, whisper: w } of heard) {
    const score = out.get(w.player);
    if (reveal?.round !== w.round || score === undefined || score === 1) continue;
    if (w.kind === "seen" && coins(w.room) <= (reveal.handIns[w.player] ?? 0)) continue;
    out.set(w.player, score + (1 - score) * BELIEF * (1 - (own.get(from) ?? 0)));
  }
  return out;
}
