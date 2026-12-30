// Plain lines for the end-of-game reveal (design §15.5): who won and why, the
// worked-out timeline items, and each round's lies. Pure; the switches are
// exhaustive. design §8
import { BANK_JOB, lineWords, type RoomId } from "@skimjob/content";
import type { PlayerId, RevealEnding, RevealItem, RevealRound, RevealSummary } from "@skimjob/engine";
import { describeEvent, the, type DescribeContext } from "@skimjob/engine";

const list = (xs: readonly string[]) => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

/** design §5.5: what a bust leaves. */
const BUSTED = "Busted. Only the Rooftop gets away.";

/** Who won, and why. */
export function whyText(ending: RevealEnding, ctx: DescribeContext): string {
  const who = (p: string) => (p === ctx.me ? "you" : ctx.name(p));
  const top = list(ending.topGroup.map(who));
  if (ending.reason === "bust") {
    return ending.winners.length > 0
      ? `${BUSTED} The biggest stash up there wins: ${list(ending.winners.map(who))}.`
      : `${BUSTED} Nobody was on the Rooftop, so nobody wins: the ranking is a loss.`;
  }
  if (ending.reason === "theft") return `The heist failed (sunk by theft: under ${lineWords(BANK_JOB.honestyLine)} of the coins taken reached the crew), so nobody wins: the ranking is a loss.`;
  return `Job done, so the top of the ranking wins: ${top}.`;
}

/** One timeline line. */
export const itemText = (item: RevealItem, ctx: DescribeContext): string => describeEvent(item.event, ctx);

/** Whether an item is one the game hid until now (to mark it in the timeline). */
export const isHidden = (item: RevealItem): boolean => item.event.visibility.kind !== "public";

/** A round's label: "Setup" or "Round 3". */
export const roundLabel = (r: Pick<RevealRound, "round">): string => (r.round === 0 ? "Setup" : `Round ${r.round}`);

/** One player's stash after each round of the timeline (safe included). */
export const stashTrend = (summary: RevealSummary, player: string): number[] => summary.rounds.map((r) => r.stashes[player] ?? 0);

type Ending = ({ readonly result: "success" } | { readonly result: "failed"; readonly reason: "bust" | "theft" }) & { readonly winners: readonly string[] };

/**
 * How the game ended, in one line, and why each winner won. A failed heist's
 * ranking is a loss only when nobody won it (design §8.3, §8.6).
 */
export function endingText(outcome: Ending): { title: string; badge: string; loss: boolean } {
  if (outcome.result === "success") return { title: "Job done: honest enough, and no bust", badge: "Biggest stash", loss: false };
  // design §5.5: a bust is a loss only when nobody was on the Rooftop; a heist sunk by theft has no winner (§8.4).
  if (outcome.reason === "bust") return { title: BUSTED.replace(/\.$/, ""), badge: "Wins over the Rooftop", loss: outcome.winners.length === 0 };
  return { title: "Sunk by theft: too many coins went missing", badge: "", loss: true };
}

/** A lie in a round: an alibi for a room the player wasn't in. */
export interface Lie {
  readonly player: PlayerId;
  readonly said: RoomId;
  readonly real: RoomId;
}

/** design §15.5, §18 board 5: `round`'s lies, in seat order. */
export const roundLies = (round: RevealRound): Lie[] => round.moves.flatMap((m) => (m.alibi !== null && m.alibi !== m.room ? [{ player: m.player, said: m.alibi, real: m.room }] : []));

/** "Ben said the Vault; really the Office." */
export function lieText(lie: Lie, ctx: DescribeContext): string {
  return `${lie.player === ctx.me ? "You" : ctx.name(lie.player)} said ${the(lie.said)}; really ${the(lie.real)}.`;
}
