// The scripted guide of a ruleset that has one (Learn the game, design §14):
// which step is due. Pure over the player's own view; the guide comes from the
// game's ruleset in content (§19.2 seam 3), so nothing here knows its name.
import type { BotLine, GuideStep } from "@skimjob/content";
import type { PlayerView } from "@skimjob/engine";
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

/** The scripted bot lines whose moment has come, in order (design §14); none for a ruleset without any. */
export function dueBotLines(view: PlayerView): readonly BotLine[] {
  const bots = seatsOf(view).filter((s) => s.isBot);
  return rulesetOfView(view).botLines.filter((l) => bots[l.bot] !== undefined && isNow(view, l));
}

/** A scripted line as a crew chat message from its bot, stamped `at`. */
export function scriptedMessage(view: PlayerView, line: BotLine, at: string): ChatMessage {
  const bot = seatsOf(view).filter((s) => s.isBot)[line.bot];
  return { id: `script:${line.id}`, from: bot?.id ?? view.me.id, to: null, at, text: line.text, verified: false };
}
