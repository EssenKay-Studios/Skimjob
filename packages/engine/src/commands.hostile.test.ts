// Hostile command values: every field of every command type (nested objects
// and lists as well as their leaves), replaced by values a JSON client can
// build to trip up lookups and reason strings — objects with no string form
// ({"toString":null}), prototype keys ("__proto__", "constructor", …), values
// of the wrong type, over-long strings, or left out. Each must be refused, never
// thrown, and leave the state as it was. design §17.2 (commands arrive as
// untrusted JSON; bad input is a rejection).
//
// Every mutation starts from a command the engine *accepts* in that state, so
// the hostile value is what gets it refused; the coverage check at the end
// makes sure every field was tried that way at least once.
import { describe, expect, it } from "vitest";
import type { GameConfig, GameState } from "./types";
import { createGame } from "./setup";
import { COMMAND_TYPES, handleCommand } from "./handle";
import { show } from "./check";
import { fullGrab } from "./grab.testkit";
import { PINNED_NUMBERS } from "./numbers.testkit";

// ---------------------------------------------------------------- states

function config(extra: Partial<GameConfig> = {}): GameConfig {
  return {
    seed: "hostile-seed",
    players: Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, isBot: false })),
    job: "bank",
    eventsEnabled: true,
    contentOverrides: PINNED_NUMBERS,
    ...extra,
  };
}

function run(state: GameState, ...commands: unknown[]): GameState {
  return commands.reduce<GameState>((s, c) => {
    const r = handleCommand(s, c);
    if (!r.ok) throw new Error(`script command refused: ${JSON.stringify(c)}: ${r.reason}`);
    return r.state;
  }, state);
}

const mv = (player: string, room: string) => ({ type: "submitMove", player, move: fullGrab(room) });
const round = (s: GameState) => ({ type: "advance", deadline: { kind: "round", round: s.round } });

/** States across the phases where each command can be accepted. */
function scenarioStates(): GameState[] {
  const out: GameState[] = [];
  const keep = (s: GameState): GameState => (out.push(s), s);
  let s = keep(createGame(config())); // planning round 1
  s = keep(run(s, ...s.playerOrder.map((id) => mv(id, "lobby"))));
  s = keep(run(s, round(s))); // round 1's alibi window (design §10)
  expect(s.phase.kind).toBe("alibi");
  s = keep(run(s, { type: "postAlibi", player: "p8", round: 1, room: "lobby" }));
  s = keep(run(s, { type: "advance", deadline: { kind: "alibi", round: 1 } })); // planning round 2
  expect(s.phase.kind).toBe("planning");
  const planning = out[0] as GameState; // nobody has locked in yet (a move is final, design §3.2)
  keep({ ...planning, card: { round: planning.round, id: "lockdown", room: "vault" } });
  const { office: _off, ...bells } = planning.bells;
  keep({ ...planning, bells, taped: { office: planning.round + 1 } });
  return out;
}

/** A command that is meant to be accepted in `s`, for every command type and every field it reads. */
function baseCommands(s: GameState): Record<string, unknown>[] {
  const room = s.rooms.find((r) => r !== "security") as string;
  const out: Record<string, unknown>[] = [{ type: "abortGame" }]; // no fields to mutate. design §6.2
  for (const player of s.playerOrder) {
    out.push(mv(player, room));
    if (s.rooms.includes("security")) out.push({ type: "submitMove", player, move: { ...fullGrab("security"), watch: room } });
    out.push({ type: "postAlibi", player, round: s.resolvedRound, room });
  }
  out.push({ type: "advance", deadline: { kind: "round", round: s.round } });
  out.push({ type: "advance", deadline: { kind: "alibi", round: s.resolvedRound } });
  return out;
}

// ---------------------------------------------------------------- hostile values

/** Stands for "the field is left out". */
const ABSENT = Symbol("absent");

const NO_STRING_FORM = JSON.parse('{"toString":null}') as unknown;
/** Hostile values of every JSON type; each is tried wherever the field holds another type, and all of them in place of objects and lists. */
const HOSTILE_VALUES: readonly unknown[] = [
  NO_STRING_FORM,
  JSON.parse('{"toString":null,"valueOf":null}'),
  JSON.parse('{"__proto__":{"toString":null}}'),
  Object.create(null),
  {},
  [],
  [NO_STRING_FORM],
  null,
  -1,
  1.5,
  Number.NaN,
  true,
  "__proto__",
];
const PROTOTYPE_KEYS: readonly string[] = ["__proto__", "constructor", "prototype", "toString", "valueOf", "hasOwnProperty", "isPrototypeOf", "", "x".repeat(12_000)];

type Path = readonly (string | number)[];

const isContainer = (v: unknown): boolean => typeof v === "object" && v !== null;

/** The hostile values to try in place of `value` at `path`. */
function hostileFor(path: Path, value: unknown): unknown[] {
  // A list item can't be left out in JSON (no holes), so only object fields are.
  const missing = typeof path[path.length - 1] === "number" ? [undefined] : [ABSENT, undefined];
  // Objects and lists are replaced by every hostile value, objects with no string form included.
  if (isContainer(value)) return [...HOSTILE_VALUES, ...missing];
  const others = HOSTILE_VALUES.filter((h) => typeof h !== typeof value);
  if (typeof value !== "string") return [...others, ...missing];
  return [...others, ...PROTOTYPE_KEYS, ...missing];
}

/** Every field of a command, nested objects and lists as well as their leaves, except its `type`. */
function fields(value: unknown, path: Path = []): Path[] {
  const self = path.length > 0 ? [path] : [];
  if (Array.isArray(value)) return [...self, ...value.flatMap((v, i) => fields(v, [...path, i]))];
  if (isContainer(value)) {
    return [...self, ...Object.entries(value as object).flatMap(([k, v]) => (path.length === 0 && k === "type" ? [] : fields(v, [...path, k])))];
  }
  return self;
}

function withValue(command: Record<string, unknown>, path: Path, value: unknown): unknown {
  const copy = structuredClone(command);
  let at: Record<string | number, unknown> = copy;
  for (const key of path.slice(0, -1)) at = at[key] as Record<string | number, unknown>;
  const last = path[path.length - 1] as string | number;
  if (value === ABSENT) delete at[last];
  else at[last] = value;
  return copy;
}

const get = (command: unknown, path: Path): unknown => path.reduce<unknown>((v, k) => (v as Record<string | number, unknown>)[k], command);

/** The command type and the deadline it names, plus the field: what coverage is counted by. */
function fieldKey(command: Record<string, unknown>, path: Path): string {
  const kind = (command.deadline as { kind?: unknown } | undefined)?.kind;
  return `${String(command.type)}${typeof kind === "string" ? `(${kind})` : ""}.${path.join(".")}`;
}

function deepFreeze<T>(value: T): T {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) return value;
  for (const v of Object.values(value)) deepFreeze(v);
  return Object.freeze(value);
}

const describeValue = (v: unknown): string => {
  if (v === ABSENT) return "(left out)";
  try {
    return JSON.stringify(v) ?? String(v);
  } catch {
    return "(unprintable)";
  }
};

describe("hostile command values are refused, never thrown — design §17.2", () => {
  it("every field of every command type, with every hostile value, against every phase", () => {
    const tried = new Set<string>();
    const types = new Set<string>();
    const covered = new Set<string>();
    const failures: string[] = [];
    let attempts = 0;
    for (const state of scenarioStates().map(deepFreeze)) {
      const before = JSON.stringify(state);
      for (const base of baseCommands(state)) {
        const accepted = handleCommand(state, base).ok;
        types.add(base.type as string);
        for (const path of fields(base)) {
          const key = fieldKey(base, path);
          tried.add(key);
          if (accepted) covered.add(key);
          for (const hostile of hostileFor(path, get(base, path))) {
            attempts++;
            const command = withValue(base, path, hostile);
            const where = `${key} = ${describeValue(hostile)} in phase ${state.phase.kind}`;
            try {
              const r = handleCommand(state, command);
              if (r.ok) failures.push(`accepted: ${where}`);
              else if (typeof r.reason !== "string" || r.reason === "") failures.push(`no reason: ${where}`);
            } catch (err) {
              failures.push(`threw ${err instanceof Error ? err.message : "?"}: ${where}`);
            }
          }
        }
      }
      // States are deep-frozen, so a mutation would have thrown above; this catches anything else.
      expect(JSON.stringify(state)).toBe(before);
    }
    expect(failures).toEqual([]);
    // Every field was mutated starting from a command that was accepted at least once.
    expect([...tried].filter((k) => !covered.has(k)).sort()).toEqual([]);
    // Every command type the engine handles is in baseCommands.
    expect([...types].sort()).toEqual([...COMMAND_TYPES].sort());
    expect(tried.size).toBeGreaterThan(10);
    expect(attempts).toBeGreaterThan(10_000);
  }, 60_000);

  it("show() prints any command value without throwing, and cuts long strings short", () => {
    expect([NO_STRING_FORM, Object.create(null), [NO_STRING_FORM], null, undefined, 3, true].map(show)).toEqual([
      "(an object)",
      "(an object)",
      "(a list)",
      "null",
      "undefined",
      "3",
      "true",
    ]);
    expect(show("p1")).toBe("p1");
    expect(show("x".repeat(12_000))).toBe(`${"x".repeat(40)}…`);
  });
});
