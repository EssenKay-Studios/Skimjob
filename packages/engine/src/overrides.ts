// Content overrides: a game config may replace some of the job's numbers, for
// the simulator and playtests. design §17.4 "config overrides"
//
// Numbers only: an override can't add or remove rooms, so the rules code never
// meets a shape it doesn't know. Configs are untrusted JSON, so
// `validateOverrides` checks every field (own keys only, known keys only).
import { DEFAULT_RULESET, RULESETS, type CrewRules, type JobDef, type JobId, type RoomDef, type RulesetDef } from "@skimjob/content";
import type { ContentOverrides, GameConfig } from "./types";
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
function checkFields(raw: unknown, path: string, fields: Readonly<Record<string, Rule>>, errors: string[]): void {
  if (!isObject(raw)) {
    errors.push(`${path} must be an object`);
    return;
  }
  for (const key of Object.keys(raw)) {
    const rule = Object.hasOwn(fields, key) ? fields[key] : undefined;
    if (!rule) errors.push(`${path}.${key} is not an overridable field`);
    else if (!rule(raw[key])) errors.push(`${path}.${key} must be ${RULE_TEXT.get(rule)}`);
  }
}

// A coin room keeps at least 1 coin; Security and the Rooftop give none, so their 0 isn't overridable. core §2
const COIN_ROOM_FIELDS = { coins: positiveCount } as const;
const NO_COIN_ROOM_FIELDS = {} as const;

const SECTIONS: readonly string[] = ["rooms", "bank", "alarm", "handsPerPlayer", "wrongVoteCosts", "honestyLine"];

/**
 * Everything wrong with a content override for `job`, or `[]`. `null` and
 * `undefined` mean "no overrides". design §17.4
 */
export function validateOverrides(raw: unknown, job: JobDef): string[] {
  if (raw === undefined || raw === null) return [];
  if (!isObject(raw)) return ["contentOverrides must be an object"];
  const errors: string[] = [];
  for (const key of Object.keys(raw)) if (!SECTIONS.includes(key)) errors.push(`contentOverrides.${key} is not an overridable section`);

  if (raw.rooms !== undefined) {
    if (!isObject(raw.rooms)) errors.push("contentOverrides.rooms must be an object");
    else
      for (const [room, o] of Object.entries(raw.rooms)) {
        const path = `contentOverrides.rooms.${room}`;
        const def = Object.hasOwn(job.rooms, room) ? job.rooms[room] : undefined;
        if (!def) errors.push(`${path}: job ${job.id} has no such room`);
        else checkFields(o, path, def.coins > 0 ? COIN_ROOM_FIELDS : NO_COIN_ROOM_FIELDS, errors);
      }
  }
  if (raw.bank !== undefined) checkFields(raw.bank, "contentOverrides.bank", { coinsPerPlayer: positiveCount, lowCoinsPerPlayer: positiveCount }, errors);
  if (raw.alarm !== undefined) {
    const fields = { bulbs: positiveCount, closedRounds: positiveCount, bustStars: positiveCount, coolPerRound: count, coolPerRooftopBody: count };
    checkFields(raw.alarm, "contentOverrides.alarm", fields, errors);
  }
  if (raw.handsPerPlayer !== undefined && !count(raw.handsPerPlayer)) errors.push("contentOverrides.handsPerPlayer must be a whole number, 0 or more");
  const costs = raw.wrongVoteCosts;
  if (costs !== undefined && !(Array.isArray(costs) && costs.length > 0 && costs.every(count))) {
    errors.push("contentOverrides.wrongVoteCosts must be a list of 1 or more whole numbers, each 0 or more");
  }
  const line = raw.honestyLine;
  if (line !== undefined && !(typeof line === "number" && line >= 0 && line <= 1)) errors.push("contentOverrides.honestyLine must be a number from 0 to 1");
  return errors.length > 0 ? errors : bankErrors(overrideJob(job, raw));
}

/** core §6.1: the bank must cover a round of the biggest take whenever a round starts. */
export function bankErrors(job: JobDef): string[] {
  const most = Math.max(...Object.values(job.rooms).map((r) => r.coins));
  return (["coinsPerPlayer", "lowCoinsPerPlayer"] as const).flatMap((k) =>
    job.bank[k] < most ? [`bank.${k} must be at least ${most}, the most coins a room gives`] : [],
  );
}

/** `job` with the override's numbers. */
export function overrideJob(job: JobDef, overrides: ContentOverrides | null | undefined): JobDef {
  if (!overrides) return job;
  const rooms: Record<string, RoomDef> = { ...job.rooms };
  for (const [id, o] of Object.entries(overrides.rooms ?? {})) rooms[id] = { ...(job.rooms[id] as RoomDef), ...o };
  const { bulbs: _bulbs, ...alarm } = overrides.alarm ?? {}; // a bell size is the crew's: see `crewFor`
  return {
    ...job,
    rooms,
    bank: { ...job.bank, ...overrides.bank },
    alarm: { ...job.alarm, ...alarm },
    wrongVoteCosts: overrides.wrongVoteCosts ?? job.wrongVoteCosts,
    honestyLine: overrides.honestyLine ?? job.honestyLine,
  };
}

// One merge per config object: rules code asks for the job on every command.
const jobCache = new WeakMap<GameConfig, JobDef>();

/** The game's ruleset (absent: the default). Assumes `validateConfig` passed. design §19.2 seam 3 */
export const rulesetOf = (config: Pick<GameConfig, "ruleset">): RulesetDef => RULESETS[config.ruleset ?? DEFAULT_RULESET] as RulesetDef;

/** The job this game plays: the content job with its ruleset's bank, then the config's overrides. design §17.4, §19.2 seam 3 */
export function jobFor(config: Pick<GameConfig, "job" | "contentOverrides" | "ruleset">): JobDef {
  const { bank } = rulesetOf(config);
  if (!config.contentOverrides && !bank) return jobById(config.job as JobId);
  const cached = jobCache.get(config as GameConfig);
  if (cached) return cached;
  const job = overrideJob({ ...jobById(config.job), ...(bank && { bank }) }, config.contentOverrides);
  jobCache.set(config as GameConfig, job);
  return job;
}

/** This game's hired hands per player, and the bulbs on every bell: fixed for the whole game. core §2, §5.1, §8 */
export function crewFor(config: Pick<GameConfig, "job" | "contentOverrides" | "ruleset" | "players">): { readonly handsPerPlayer: number; readonly bulbs: number } {
  const size = config.players.length;
  const crew = jobFor(config).crews[size] as CrewRules;
  const handsPerPlayer = config.contentOverrides?.handsPerPlayer ?? crew.handsPerPlayer;
  const bodies = size * (1 + handsPerPlayer);
  return { handsPerPlayer, bulbs: config.contentOverrides?.alarm?.bulbs ?? bodies + crew.bulbsOverBodies };
}
