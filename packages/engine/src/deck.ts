// The events deck: from round 2, a 4-in-10 chance that a card flips as the
// round starts (a card that can't apply is redrawn), and the card's effects. design §13
//
// Cards are data in @skimjob/content; each kind of effect is one small
// function here. All draws go through the command's `Draw`.
import { EVENTS, EVENT_CHANCE, EVENTS_FROM_ROUND, type EventDef, type EventId, type EventEffect, type JobDef, type RoomId } from "@skimjob/content";
import type { ActiveCard, GameConfig, GameEvent, GameState } from "./types";
import { PUBLIC } from "./types";
import type { Draw } from "./handle";
import { eventsFor, jobFor, rulesetOf, type EventTable } from "./overrides";
import { applyEvent } from "./reduce";
import { isTaped } from "./bells";

/** The ruleset's deck (seam 3): events are on unless the host turns them off or the deck is empty. design §13, §14, §16 */
const deckOf = (config: GameConfig): readonly EventId[] => (config.eventsEnabled ? rulesetOf(config).events : []);

/** The card's definition. Throws for ids the content doesn't have (the log only holds drawn ones). */
function cardDef(id: string, events: EventTable = EVENTS): EventDef {
  const def = Object.hasOwn(events, id) ? events[id] : undefined;
  if (!def) throw new Error(`unknown event card ${id}`);
  return def;
}

/** This round's card effect, or null if no card was flipped. */
const cardEffect = (state: GameState): EventEffect | null => (state.card ? cardDef(state.card.id, eventsFor(state.config)).effect : null);

/** The rooms Lockdown may close in a round that has just started: open ones, never one it spares (the Lobby), the missed-move room or the Rooftop. design §13 */
function closable(started: GameState, spares: readonly RoomId[]): RoomId[] {
  const job = jobFor(started.config);
  return started.rooms.filter((r) => !isTaped(started, r) && !spares.includes(r) && r !== job.defaultRoom && !job.rooms[r]?.lieLow);
}

/** Whether `card` can apply in a round that has just started: Lockdown needs a closable room, Shift change its room open. design §13 */
function applies(started: GameState, card: string): boolean {
  const effect = cardDef(card, eventsFor(started.config)).effect;
  if (effect.kind === "lockdown") return closable(started, effect.spares).length > 0;
  if (effect.kind === "roomSurge") return started.rooms.includes(effect.room) && !isTaped(started, effect.room);
  return true;
}

/**
 * The flip of `card` in a round that has just started (`started`). Lockdown
 * names one closable room. design §13
 */
function flip(started: GameState, round: number, card: string, draw: Draw): GameEvent {
  const effect = cardDef(card, eventsFor(started.config)).effect;
  const room = effect.kind === "lockdown" ? draw.pick(closable(started, effect.spares)) : null;
  return { type: "eventFlipped", visibility: PUBLIC, round, card, room };
}

/**
 * `roundStarted`, then from round 2 (events on) a 4-in-10 chance of a card,
 * drawn at random from the whole deck, so cards can repeat (owner, 6 Nov). A
 * card that can't apply is redrawn from the cards that can, so a flip always
 * lands a card (owner, 8 Nov; Audit always applies). design §13
 */
export function startRound(state: GameState, round: number, draw: Draw): GameEvent[] {
  const started: GameEvent = { type: "roundStarted", visibility: PUBLIC, round };
  const events: GameEvent[] = [started];
  const deck = deckOf(state.config);
  if (deck.length > 0 && round >= EVENTS_FROM_ROUND) {
    const drawn = draw.int(EVENT_CHANCE.of) < EVENT_CHANCE.in ? draw.pick(deck) : null;
    if (drawn !== null) {
      const now = applyEvent(state, started);
      const card = applies(now, drawn) ? drawn : draw.pick(deck.filter((c) => applies(now, c)));
      events.push(flip(now, round, card, draw));
    }
  }
  return events;
}

/** The job as this round's card changes it: Shift change lets one room's visitors grab extra coins. design §13 */
export function roundJob(job: JobDef, card: ActiveCard | null, events: EventTable): JobDef {
  const effect = card ? cardDef(card.id, events).effect : null;
  if (effect?.kind !== "roomSurge" || !Object.hasOwn(job.rooms, effect.room)) return job;
  const def = job.rooms[effect.room] as JobDef["rooms"][string];
  return { ...job, rooms: { ...job.rooms, [effect.room]: { ...def, coins: def.coins + effect.extraCoins } } };
}

/** The room Lockdown closes this round, or null. design §13 */
export const closedRoom = (state: GameState): RoomId | null => (cardEffect(state)?.kind === "lockdown" ? (state.card?.room ?? null) : null);

/** Audit: every room shows how many coins reached the duffel from it this round. design §13 */
export const isAudit = (state: GameState): boolean => cardEffect(state)?.kind === "audit";
