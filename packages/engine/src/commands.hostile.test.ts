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
import type { GameState } from "./types";
import { COMMAND_TYPES, handleCommand } from "./handle";
import { show } from "./check";
import { game, move, play, reveal, timeout } from "./play.testkit";

// ---------------------------------------------------------------- states

/** States across the steps where each command can be accepted: with hired hands, without, and after a raid. */
function scenarioStates(): GameState[] {
  const start = game(4, { handsPerPlayer: 2 });
  const rooftop = ["rooftop", 0, ["lobby", "office"]] as const;
  const revealed = reveal(start, [["vault", 1, ["vault", "lobby"]], rooftop, rooftop, rooftop]);
  const raided = reveal(game(4, { alarm: { bulbs: 1 } }), ["office", "office", "lobby", "rooftop"]);
  expect([start, timeout(start), revealed, raided].map((s) => s.phase.kind)).toEqual(["move", "alibi", "vote", "vote"]);
  return [start, timeout(start), revealed, raided, play(game(12), Array.from({ length: 12 }, (_, i) => (i % 2 ? "vault" : "lobby")))];
}

/** A command that is meant to be accepted in `s`, for every command type and every field it reads. */
function baseCommands(s: GameState): Record<string, unknown>[] {
  const { round } = s;
  const out: Record<string, unknown>[] = [{ type: "abortGame" }]; // no fields to mutate
  for (const player of s.playerOrder) {
    const hands = Array.from({ length: s.players[player]?.hands ?? 0 }, () => "lobby");
    for (const room of ["vault", "security"]) out.push(move(player, [room, 0, hands]) as Record<string, unknown>);
    out.push({ type: "postAlibi", player, round, room: "vault" });
    out.push({ type: "castVote", player, round, target: s.playerOrder.find((id) => id !== player && !s.raided.includes(id)) });
  }
  for (const kind of ["move", "alibi", "vote"]) out.push({ type: "advance", deadline: { kind, round } });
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

const isNone = (hostile: unknown): boolean => hostile === ABSENT || hostile === undefined || (Array.isArray(hostile) && hostile.length === 0);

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
            const where = `${key} = ${describeValue(hostile)} in the ${state.phase.kind} step`;
            try {
              const r = handleCommand(state, command);
              // A skip is a real vote (core §3.4), and with no hired hands `hands` may be left out or empty (core §8).
              if (r.ok && ((key === "castVote.target" && hostile === null) || (key === "submitMove.move.hands" && state.players.p0?.hands === 0 && isNone(hostile)))) continue;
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
