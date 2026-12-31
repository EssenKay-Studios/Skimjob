// What a bot says in crew chat: the bot decides whether it speaks and what, a
// kind of line plus its slot values, from its own view; the words come from the
// phrase catalog in its voice. No model writes a line.
//
// Every line is a game fact from the bot's own view, except its story: the room
// it says it was in is its alibi, true or not, and it denies pocketing until a
// vote has shown it did.
import { BOT_LINE_MAX_CHARS, BOT_LINE_MAX_WORDS, PHRASES, type RoomId, type VoiceId } from "@skimjob/content";
import { roomDef, type PlayerId, type PlayerView } from "@skimjob/engine";
import { weighted, type Random } from "./random";
import { jobOf, lastReveal, ofType } from "./read";
import { topSuspects } from "./suspicion";
import { suspicionWith, type Heard } from "./whisper";

/** What a person asked (the server's reader); `other` is a question it has no answer to. */
export type Ask = "where" | "suspect" | "pocket" | "other";

/** Why the bot may speak now: a new move or vote step, a question put to it, or a person's warning that named it. */
export type TalkTrigger = { readonly kind: "moment" } | { readonly kind: "asked"; readonly ask: Ask } | { readonly kind: "named" };

/** A line to say: its kind and the values of its slots. */
export interface Line {
  readonly kind: "bell" | "raid" | "missing" | "wanted" | "was" | "accuse" | "defend" | "deny" | "admit" | "deflect";
  readonly room?: RoomId;
  readonly n?: number;
  readonly player?: PlayerId;
}

/** Chance a bot says something at a moment (bot setting). */
const SPEAK_CHANCE = 0.5;
/** A bell is hot once this many more bodies or fewer would fill it (bot setting). core §5.1 */
const HOT_BULBS_LEFT = 2;

/** Coins pocketed in the latest settled round: the honesty meter's move. core §6.2 */
function missingLastRound(view: PlayerView): number {
  const [last, before] = ofType(view.ledger, "roundSettled").reverse();
  if (!last) return 0;
  const gap = (e: typeof before) => (e ? e.honesty.taken - e.honesty.handedIn : 0);
  return gap(last) - gap(before);
}

/**
 * What the bot says now, or null to stay silent. At a moment it speaks half the
 * time: in the move step about the table, in the vote step about the round just
 * revealed. A question it always answers, with a deflection when it has no
 * answer; named in a person's warning, it stands by its alibi if it has one.
 */
export function lineFor(view: PlayerView, random: Random, trigger: TalkTrigger, heard: readonly Heard[] = []): Line | null {
  const me = view.me.id;
  const reveal = lastReveal(view);
  const story: Line | null = reveal ? { kind: "was", room: reveal.alibis[me] as RoomId } : null;
  const suspect = topSuspects(suspicionWith(view, heard)).players[0];
  const accuse: Line | null = suspect === undefined ? null : { kind: "accuse", player: suspect };
  const deflect: Line = { kind: "deflect" };

  if (trigger.kind === "named") return story ? { kind: "defend" } : null;
  if (trigger.kind === "asked") {
    if (trigger.ask === "where") return story ?? deflect;
    if (trigger.ask === "suspect") return accuse ?? deflect;
    if (trigger.ask === "pocket" && reveal) {
      const caught = ofType(view.ledger, "votesRevealed").find((e) => e.round === reveal.round)?.caught.find((c) => c.player === me);
      return caught ? { kind: "admit", n: caught.coins } : { kind: "deny" };
    }
    return deflect;
  }

  const phase = view.phase.kind;
  if ((phase !== "move" && phase !== "vote") || random() >= SPEAK_CHANCE) return null;
  const options: (readonly [Line, number])[] = [];
  const raid = ofType(view.ledger, "roomRaided").filter((e) => e.round === reveal?.round).at(-1);
  if (raid) options.push([{ kind: "raid", room: raid.room }, 3]);
  if (story) options.push([story, 1]);
  if (phase === "vote") {
    if (accuse) options.push([accuse, 3]);
    return weighted(options, random) ?? null;
  }
  const missing = missingLastRound(view);
  if (missing > 0) options.push([{ kind: "missing", n: missing }, 3]);
  const [hottest, lit] = Object.entries(view.bells).sort((a, b) => b[1] - a[1])[0] ?? [];
  if (hottest !== undefined && lit !== undefined && lit > 0 && view.bulbs - lit <= HOT_BULBS_LEFT) options.push([{ kind: "bell", room: hottest, n: lit }, 2]);
  if (view.wanted >= jobOf(view).alarm.bustStars - 1) options.push([{ kind: "wanted", n: view.wanted }, 2]);
  return weighted(options, random) ?? null;
}

/** A line without case, punctuation or spacing, to compare repeats. */
const normal = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/**
 * The line's words in `voice`: one of the catalog's variants for its kind, slots filled with the
 * view's names. Never one of `recent` (the bot's last lines, case and punctuation ignored) and never
 * over the bot line limits (a long nickname can push a line over: dropped, not cut); null if none is left.
 */
export function lineText(view: PlayerView, line: Line, voice: VoiceId, random: Random, recent: readonly string[]): string | null {
  const name = line.player === undefined ? "" : (view.players.find((o) => o.id === line.player)?.name ?? line.player);
  const room = line.room === undefined ? "" : roomDef(jobOf(view), line.room).name;
  const said = new Set(recent.map(normal));
  const fresh = PHRASES[voice][line.kind]
    // Function replacements: a nickname's `$&` stays literal.
    .map((t) => t.replace("{room}", () => room).replace("{n}", () => String(line.n ?? "")).replace("{name}", () => name))
    .filter((t) => t.split(/\s+/).length <= BOT_LINE_MAX_WORDS && [...t].length <= BOT_LINE_MAX_CHARS && !said.has(normal(t)));
  return fresh.length === 0 ? null : fresh[Math.floor(random() * fresh.length)]!;
}
