// Content overrides: a game config may replace some of the job's and event cards'
// numbers, for the simulator and playtests. design §17.4 "config overrides"
//
// Numbers only: an override can't add or remove rooms or cards, so the
// rules code never meets a shape it doesn't know. Configs are untrusted JSON,
// so `validateOverrides` checks every field (own keys only, known keys only,
// whole numbers: the engine counts coins, rounds, bulbs and stars).
import { DEFAULT_RULESET, EVENTS, RULESETS, type RulesetDef, type EventDef, type EventEffect, type JobDef, type JobId, type RoomDef } from "@skimjob/content";
import type { ContentOverrides, EventOverride, GameConfig, RoomOverride } from "./types";
import { isObject } from "./check";
import { jobById } from "./job";

type Rule = (v: unknown) => boolean;
const count: Rule = (v) => typeof v === "number" && Number.isInteger(v) && v >= 0;
const positiveCount: Rule = (v) => count(v) && (v as number) >= 1;

const RULE_TEXT = new Map<Rule, string>([
  [count, "a whole number, 0 or more"],
  [positiveCount, "a whole number, 1 or more"],
]);

/** Check `raw` holds only `fields`, each passing its rule. Pushes errors prefixed with `path`. */
function checkFields(raw: unknown, path: string, fields: Readonly<Record<string, Rule>>, errors: string[]): raw is Record<string, unknown> {
  if (!isObject(raw)) {
    errors.push(`${path} must be an object`);
    return false;
  }
  for (const key of Object.keys(raw)) {
    const rule = Object.hasOwn(fields, key) ? fields[key] : undefined;
    if (!rule) errors.push(`${path}.${key} is not an overridable field`);
    else if (!rule(raw[key])) errors.push(`${path}.${key} must be ${RULE_TEXT.get(rule)}`);
  }
  return true;
}

// A coin room keeps at least 1 coin, so a move there can always grab one (design §3.2, §3.3);
// Security and the Rooftop grab nothing, so their 0 (and their noise) isn't overridable.
const COIN_ROOM_FIELDS = { coins: positiveCount, quietCoins: count } as const;
const NO_COIN_ROOM_FIELDS = {} as const;

/** The numbers each event effect may have overridden: its own only. design §13 */
const EFFECT_FIELDS: { readonly [K in EventEffect["kind"]]: Readonly<Record<string, Rule>> } = {
  roomSurge: { extraCoins: count },
  lockdown: {},
  audit: {},
};

export type EventTable = Readonly<Record<string, EventDef>>;

/**
 * Everything wrong with a content override for `job`, or `[]`. `null` and
 * `undefined` mean "no overrides". design §17.4
 */
export function validateOverrides(raw: unknown, job: JobDef): string[] {
  if (raw === undefined || raw === null) return [];
  const errors: string[] = [];
  if (!isObject(raw)) return ["contentOverrides must be an object"];
  const known = ["rooms", "bank", "alarm", "roundCap", "events"];
  for (const key of Object.keys(raw)) if (!known.includes(key)) errors.push(`contentOverrides.${key} is not an overridable section`);

  if (raw.rooms !== undefined) {
    if (!isObject(raw.rooms)) errors.push("contentOverrides.rooms must be an object");
    else
      for (const [room, o] of Object.entries(raw.rooms)) {
        const path = `contentOverrides.rooms.${room}`;
        const def = Object.hasOwn(job.rooms, room) ? job.rooms[room] : undefined;
        if (!def) {
          errors.push(`${path}: job ${job.id} has no such room`);
          continue;
        }
        checkFields(o, path, def.coins > 0 ? COIN_ROOM_FIELDS : NO_COIN_ROOM_FIELDS, errors);
      }
  }
  if (raw.bank !== undefined) {
    checkFields(raw.bank, "contentOverrides.bank", { coinsPerPlayer: positiveCount }, errors);
  }
  if (raw.alarm !== undefined) {
    checkFields(raw.alarm, "contentOverrides.alarm", { bulbs: positiveCount, tapedRounds: positiveCount, bustStars: positiveCount }, errors);
  }
  if (raw.roundCap !== undefined && !positiveCount(raw.roundCap)) errors.push("contentOverrides.roundCap must be a whole number, 1 or more");
  if (raw.events !== undefined) {
    if (!isObject(raw.events)) errors.push("contentOverrides.events must be an object");
    else
      for (const [card, o] of Object.entries(raw.events)) {
        const path = `contentOverrides.events.${card}`;
        const def = Object.hasOwn(EVENTS, card) ? EVENTS[card] : undefined;
        if (!def) errors.push(`${path}: no such event card`);
        else checkFields(o, path, EFFECT_FIELDS[def.effect.kind], errors);
      }
  }
  return errors;
}

/** `events` with the override's numbers. Assumes `validateOverrides` passed. design §13 */
export function overrideEvents(events: EventTable, overrides: ContentOverrides | null | undefined): EventTable {
  if (!overrides?.events) return events;
  const out: Record<string, EventDef> = { ...events };
  for (const [id, o] of Object.entries(overrides.events) as [string, EventOverride][]) {
    const def = events[id] as EventDef;
    out[id] = { ...def, effect: { ...def.effect, ...o } as EventEffect };
  }
  return out;
}

const eventCache = new WeakMap<GameConfig, EventTable>();

/** The event cards this game plays: the content cards with the config's overrides. design §13, §17.4 */
export function eventsFor(config: Pick<GameConfig, "contentOverrides">): EventTable {
  if (!config.contentOverrides?.events) return EVENTS;
  const cached = eventCache.get(config as GameConfig);
  if (cached) return cached;
  const events = overrideEvents(EVENTS, config.contentOverrides);
  eventCache.set(config as GameConfig, events);
  return events;
}

/** `job` with the override's numbers. Assumes `validateOverrides` passed. */
export function overrideJob(job: JobDef, overrides: ContentOverrides | null | undefined): JobDef {
  if (!overrides) return job;
  const rooms: Record<string, RoomDef> = { ...job.rooms };
  for (const [id, o] of Object.entries(overrides.rooms ?? {}) as [string, RoomOverride][]) {
    const def = job.rooms[id] as RoomDef;
    rooms[id] = {
      ...def,
      ...(o.coins !== undefined && { coins: o.coins }),
      ...(o.quietCoins !== undefined && { quietCoins: o.quietCoins }),
    };
  }
  return {
    ...job,
    rooms,
    bank: { ...job.bank, ...overrides.bank },
    alarm: { ...job.alarm, ...overrides.alarm },
    roundCap: overrides.roundCap ?? job.roundCap,
  };
}

// One merge per config object: rules code asks for the job on every command.
const jobCache = new WeakMap<GameConfig, JobDef>();

/** The game's ruleset (absent: the default). Assumes `validateConfig` passed. design §19.2 seam 3 */
export const rulesetOf = (config: Pick<GameConfig, "ruleset">): RulesetDef => RULESETS[config.ruleset ?? DEFAULT_RULESET] as RulesetDef;

/** The job this game plays: the content job with its ruleset's numbers, then the config's overrides. design §17.4, §19.2 seam 3 */
export function jobFor(config: Pick<GameConfig, "job" | "contentOverrides" | "ruleset">): JobDef {
  const { bank, roundCap } = rulesetOf(config);
  if (!config.contentOverrides && !bank && roundCap === undefined) return jobById(config.job as JobId);
  const cached = jobCache.get(config as GameConfig);
  if (cached) return cached;
  const job = overrideJob({ ...jobById(config.job), ...(bank && { bank }), ...(roundCap !== undefined && { roundCap }) }, config.contentOverrides);
  jobCache.set(config as GameConfig, job);
  return job;
}

