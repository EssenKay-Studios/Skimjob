// What a bot says in crew chat (design §15.2, §19.3): the engine decides
// whether it speaks and what, a kind of line plus its slot values, from the
// bot's own view; the words come from the phrase catalog in its voice. No
// model writes a line.
//
// Every line is a game fact from the bot's own view, except its story: the
// room it says it was in is its alibi (which `chooseAlibi` may have made a
// lie), and a bot that lies denies what it pocketed. A line never contradicts
// that story, and a bot that never lies (Honest) only says true things.
import { BOT_LINE_MAX_CHARS, BOT_LINE_MAX_WORDS, PHRASES, type PhraseKind, type RoomId, type VoiceId } from "@skimjob/content";
import { roomDef, type PlayerId, type PlayerView } from "@skimjob/engine";
import { openRooms, ringsLeft } from "./alarm";
import { weighted, type Random } from "./bot";
import type { Personality } from "./personalities";
import { jobOf, lastResolvedRound, ofType, saidRooms } from "./read";
import { offerFits, toldPlan, type Offer, type Plan } from "./plan";
import { mostSuspicious, suspicion } from "./suspicion";
import { opinionOf, type Heard } from "./whisper";

/** What a person asked (the server's reader, design §19.3); `other` is a question it has no answer to. */
export type Ask = "where" | "suspect" | "pocket" | "other";

/** Why the bot may speak now: a new round's planning, a question put to it, or a person's warning that named it. */
export type TalkTrigger = { readonly kind: "moment" } | { readonly kind: "asked"; readonly ask: Ask } | { readonly kind: "named" };

/** A line to say: its kind and the values of its slots. */
export interface Line {
  readonly kind: PhraseKind;
  readonly room?: RoomId;
  readonly n?: number;
  readonly player?: PlayerId;
}

/** Chance a bot says something at a new round's planning (bot setting). */
const SPEAK_CHANCE = 0.5;
/** A bell is hot once it can take this many more rings or fewer before a raid (bot setting). design §5.3 */
const HOT_RINGS_LEFT = 2;

/** The room the bot says it was in last round: its alibi, else the room the closed window showed for it (design §10.1). */
function storyRoom(view: PlayerView, round: number): RoomId | null {
  const me = view.me.id;
  const said = saidRooms(view).get(round)?.get(me);
  if (said !== undefined) return said;
  return ofType(view.ledger, "alibiWindowClosed").find((e) => e.round === round)?.noAlibi.find((a) => a.player === me)?.room ?? null;
}

/**
 * What the bot says now, or null to stay silent (design §15.2). At a moment it
 * speaks half the time, picking among the facts its view holds; a question it
 * always answers, with a deflection when it has no answer; named in a person's warning,
 * it stands by its alibi if it posted one. `heard`: the whispers and people's
 * notes it weighs (design §19.3).
 */
export function lineFor(view: PlayerView, p: Personality, random: Random, trigger: TalkTrigger, heard: readonly Heard[] = []): Line | null {
  const phase = view.phase.kind;
  const me = view.me.id;
  const job = jobOf(view);
  const last = lastResolvedRound(view);
  const was = last > 0 ? storyRoom(view, last) : null;
  const hasAlibi = [...saidRooms(view).values()].some((r) => r.has(me));
  // design §10, §19.3: the room it told while planning is its story; else only a bot that never lies names its room before its alibi is in.
  const told = phase === "planning" ? toldPlan(view, heard) : null;
  const going = told ? told.room : phase === "planning" && view.me.move && p.lie === 0 ? view.me.move.room : null;

  // Suspicion with what it heard in whispers added. design §19.3
  const scores = suspicion(view);
  for (const [id, n] of opinionOf(view, p, heard).suspicion) if (scores.has(id)) scores.set(id, scores.get(id)! + n);
  const top = mostSuspicious(scores);
  const accuse = (): Line | null => {
    // design §15.2 (owner): nobody is accused out loud before a round has resolved; from then on hearsay is enough.
    if (last === 0 || !top || top.score <= 0) return null;
    return { kind: "accuse", player: top.player };
  };

  if (trigger.kind === "named") return hasAlibi ? { kind: "defend" } : null;
  if (trigger.kind === "asked") {
    const deflect: Line = { kind: "deflect" };
    if (trigger.ask === "where") return going ? { kind: "going", room: going } : was ? { kind: "was", room: was } : deflect;
    if (trigger.ask === "suspect") return accuse() ?? deflect;
    if (trigger.ask === "pocket") {
      const grab = ofType(view.caseFile, "coinsGrabbed").find((e) => e.round === last && e.player === me);
      if (!grab) return deflect;
      // The lie is the engine's: a bot that lies denies what it pocketed; one that never lies owns up.
      return grab.pocket === 0 || p.lie > 0 ? { kind: "deny" } : { kind: "admit", n: grab.pocket };
    }
    return deflect;
  }

  if (phase !== "planning" || random() >= SPEAK_CHANCE) return null;
  const options: (readonly [Line, number])[] = [];
  const blame = accuse();
  const low = Math.min(...scores.values());
  const trusted = [...scores].find(([, s]) => s === low)?.[0];
  if (trusted !== undefined && top && top.score > low) options.push([{ kind: "trust", player: trusted }, 1]);
  const raid = ofType(view.ledger, "roomRaided").find((e) => e.round === last);
  if (raid) options.push([{ kind: "raid", room: raid.room }, 3]);
  const missing = ofType(view.ledger, "roundResolved").find((e) => e.round === last)?.missing ?? 0;
  if (missing > 0) options.push([{ kind: "missing", n: missing }, 3]);
  const hottest = openRooms(view).filter((r) => roomDef(job, r).coins > 0).sort((a, b) => (view.bells[b] ?? 0) - (view.bells[a] ?? 0))[0];
  if (hottest !== undefined && (view.bells[hottest] ?? 0) > 0 && ringsLeft(view, job, hottest) <= HOT_RINGS_LEFT) options.push([{ kind: "bell", room: hottest, n: view.bells[hottest]! }, 2]);
  if (view.wanted > 0 && view.wanted >= job.alarm.bustStars - 1) options.push([{ kind: "wanted", n: view.wanted }, 2]);
  if (blame && top && top.score >= 1) options.push([blame, 1]);
  if (was) options.push([{ kind: "was", room: was }, 1]);
  // A told plan has its own line (`planLine`), so the moment doesn't say it again.
  if (going && !told) options.push([{ kind: "going", room: going }, 1]);
  return weighted(options, random) ?? null;
}

/** The line that tells the crew a plan (design §15.2): the room and its coins, or just the room for one with none. */
export const planLine = (plan: Plan): Line => (plan.coins > 0 ? { kind: "plan", room: plan.room, n: plan.coins } : { kind: "going", room: plan.room });

/**
 * A bot's answer to a person's split offer (design §19.3), or null when it isn't planning that room:
 * a deal when it fits the room's bell, else what does fit, each.
 */
export function offerAnswer(view: PlayerView, offer: Offer, heard: readonly Heard[]): Line | null {
  if (toldPlan(view, heard)?.room !== offer.room) return null;
  const { fits, each } = offerFits(view, offer, heard);
  return fits ? { kind: "deal", room: offer.room, n: offer.coins } : { kind: "nodeal", room: offer.room, n: each };
}

/** A line without case, punctuation or spacing, to compare repeats. */
const normal = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/**
 * The line's words in `voice`: one of the catalog's variants for its kind, slots filled with the
 * view's names. Never one of `recent` (the bot's last lines, case and punctuation ignored) and never
 * over the bot line limits (a long nickname can push a line over: dropped, not cut); null if none is left. design §16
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
