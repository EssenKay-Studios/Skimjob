// The case board's UI helpers (design §15.4). The board itself (leads, ⚠, the
// alibi grid, coins by round and the liar score) comes from the engine's
// `caseData`, the same board the bots read; this is only how the web shows it
// and the seat's private pins.
import { BANK_JOB } from "@skimjob/content";
import type { CaseData, DescribeContext, Lead, LeadKind, PlayerId } from "@skimjob/engine";
import { cardText, type ChatMessage } from "./chat";

export const LEAD_KIND_NAMES: Readonly<Record<LeadKind, string>> = {
  room: "Room",
  meeting: "Meeting",
  market: "Black market",
  missing: "Missing coins",
  wanted: "Wanted rising",
  round: "The round",
  crew: "The crew",
  end: "The end",
};

/** No leads and nothing played: a game with nothing on the board yet. */
export const NO_LEADS: CaseData = { leads: [], scores: [], grid: [], coins: [], bank: { start: 0, now: 0 }, roundCap: BANK_JOB.roundCap, played: 0 };

/** Newest first: the later round first, and within a round the board's order. */
export const newestFirst = (leads: readonly Lead[]): Lead[] => leads.map((l, i) => ({ l, i })).sort((a, b) => b.l.round - a.l.round || a.i - b.i).map((x) => x.l);

/**
 * A pin (design §15.4): a lead pinned to a player, or to nobody yet. Saved as
 * "<lead id>" or "<lead id>:<player>" (lead ids never hold a colon). One pin per lead.
 */
const leadOf = (pin: string) => (pin.includes(":") ? pin.slice(0, pin.indexOf(":")) : pin);
const onOf = (pin: string): PlayerId | null => (pin.includes(":") ? pin.slice(pin.indexOf(":") + 1) : null);

/** Who `lead` is pinned on: a player, null for nobody yet, undefined when it isn't pinned. */
export const pinOn = (pins: readonly string[], lead: string): PlayerId | null | undefined => {
  const pin = pins.find((p) => leadOf(p) === lead);
  return pin === undefined ? undefined : onOf(pin);
};

/** The pin list with `lead` pinned on `on` (a player, or null for nobody yet), or unpinned (undefined). */
export const setPin = (pins: readonly string[], lead: string, on: PlayerId | null | undefined): string[] => {
  const rest = pins.filter((p) => leadOf(p) !== lead);
  return on === undefined ? rest : [...rest, on === null ? lead : `${lead}:${on}`];
};

/** Pinned leads grouped by who they're on (seat order, then "nobody yet"), newest first in each. Pins on gone leads or players are dropped. */
export function pinnedGroups(leads: readonly Lead[], pins: readonly string[], seats: readonly PlayerId[]): { readonly on: PlayerId | null; readonly leads: Lead[] }[] {
  const sorted = newestFirst(leads);
  return [...seats, null].flatMap((on) => {
    const mine = sorted.filter((l) => pinOn(pins, l.id) === on);
    return mine.length > 0 ? [{ on, leads: mine }] : [];
  });
}

/** What a player chip shows (design §15.4): the ⚠ that name them, and your ✓ / ✗ marks on them. */
export interface PlayerStat {
  readonly warnings: number;
  readonly trusted: number;
  readonly liar: number;
}

export function playerStat(data: CaseData, id: PlayerId): PlayerStat {
  const cells = data.grid.find((r) => r.player === id)?.cells ?? [];
  return {
    warnings: data.leads.reduce((n, l) => n + l.warnings.filter((w) => w.names.includes(id)).length, 0),
    trusted: cells.filter((c) => c.mark === "trusted").length,
    liar: cells.filter((c) => c.mark === "liar").length,
  };
}

/**
 * Evidence shared to you in chat (crew chat or a DM) joins the case board (owner, 19 Nov; design §15.4):
 * one "Shared evidence" lead a round, each card a fact naming who shared it. The server copied the card
 * from the sharer's own case file, so it is what they saw, as they saw it ("seen"). Your own shares are
 * already your facts.
 */
export function withSharedEvidence(data: CaseData, messages: readonly ChatMessage[], me: PlayerId, ctx: DescribeContext): CaseData {
  const shared = messages.filter((m): m is Extract<ChatMessage, { verified: true }> => m.verified && m.from !== me);
  if (shared.length === 0) return data;
  const byRound = new Map<number, { facts: Lead["facts"][number][]; names: PlayerId[] }>();
  for (const m of shared) {
    const r = m.card.payload.round;
    const round = typeof r === "number" && Number.isInteger(r) && r > 0 ? r : Math.max(1, data.played);
    const lead = byRound.get(round) ?? { facts: [], names: [] };
    lead.facts.push({ id: `shared.${m.id}`, text: `${ctx.name(m.from)} shared: ${cardText(m.card, m.from, ctx)}`, trust: "seen" });
    if (!lead.names.includes(m.from)) lead.names.push(m.from);
    byRound.set(round, lead);
  }
  const leads: Lead[] = [...byRound].map(([round, { facts, names }]) => ({
    id: `r${round}.shared`,
    kind: "crew",
    round,
    title: "Shared evidence",
    summary: `shared by ${names.map((p) => ctx.name(p)).join(", ")}`,
    bell: false,
    warnings: [],
    names,
    facts,
  }));
  return { ...data, leads: [...data.leads, ...leads] };
}
