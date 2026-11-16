// The scripted guide of a ruleset that has one (Learn the game, design §14):
// which step is due. Pure over the player's own view; the guide comes from the
// game's ruleset in content (§19.2 seam 3), so nothing here knows its name.
import type { BotLine, GuideStep } from "@skimjob/content";
import type { PlayerId, PlayerView } from "@skimjob/engine";
import type { ChatMessage } from "./chat";
import { rulesetOfView, seatsOf } from "./hud";

/** This game's guide steps, in order; none for a ruleset without a guide. */
export const guideOf = (view: PlayerView): readonly GuideStep[] => rulesetOfView(view).guide;

/**
 * Whether `step`'s moment has come: from its round on (a planning taken up by a meeting's
 * card doesn't lose it), once you lock in and after its event, as it asks.
 */
const isNow = (view: PlayerView, step: Pick<GuideStep, "round" | "lockedIn" | "after">): boolean =>
  (step.round === undefined || view.round >= step.round) &&
  (!step.lockedIn || view.lockedIn.includes(view.me.id)) &&
  (step.after === undefined || view.ledger.some((x) => x.event.type === step.after));

/**
 * The first step not yet seen whose moment is now, or null. Only while planning: the alibi
 * pop-up, a meeting and the reveal own the screen at the other times.
 */
export function dueStep(view: PlayerView, guide: readonly GuideStep[], seen: ReadonlySet<string>): GuideStep | null {
  if (view.phase.kind !== "planning") return null;
  return guide.find((step) => !seen.has(step.id) && isNow(view, step)) ?? null;
}

/** Where a player's seen steps of one game's guide are kept. */
export const guideKey = (gameId: string, player: string) => `skimjob.guide.${gameId}.${player}`;

/** The scripted bot lines whose moment has come, in order, each with its bot seat's id (design §14); none for a ruleset without any. */
export function dueBotLines(view: PlayerView): readonly (BotLine & { from: PlayerId })[] {
  const bots = seatsOf(view).filter((s) => s.isBot);
  return rulesetOfView(view).botLines.flatMap((l) => {
    const bot = bots[l.bot];
    return bot && isNow(view, l) ? [{ ...l, from: bot.id }] : [];
  });
}

/** Where a player's first-show stamps of one game's bot lines are kept, so a reload keeps their order and read state. */
export const botLinesKey = (gameId: string, player: string) => `skimjob.botlines.${gameId}.${player}`;

export function loadStamps(key: string): Record<string, string> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? "{}");
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw).filter((e): e is [string, string] => typeof e[1] === "string"));
  } catch {
    return {};
  }
}

export function saveStamps(key: string, stamps: Readonly<Record<string, string>>): void {
  try {
    localStorage.setItem(key, JSON.stringify(stamps));
  } catch {
    // Storage blocked: the lines are stamped afresh next visit, which is harmless.
  }
}

/** `stamps` (line id → time) plus a stamp `now` for every due line that has none yet. */
export function stampDueLines(view: PlayerView, stamps: Readonly<Record<string, string>>, now: string): Record<string, string> {
  const out = { ...stamps };
  for (const l of dueBotLines(view)) out[l.id] ??= now;
  return out;
}

/** A scripted line as a crew chat message from its bot, stamped `at`. */
export function scriptedMessage(line: BotLine & { from: PlayerId }, at: string): ChatMessage {
  return { id: `script:${line.id}`, from: line.from, to: null, at, text: line.text, verified: false };
}
