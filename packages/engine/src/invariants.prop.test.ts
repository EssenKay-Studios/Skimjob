// Property / fuzz tests: random seeded configs driven by random valid and
// invalid command streams, with the engine's invariants checked after every
// step. A safety net for rule changes (docs/testing.md).
//
// fast-check runs with a fixed seed, so CI is deterministic. Fuzz harder
// locally with FC_RUNS=500 (and FC_SEED=<n> to explore other streams); a
// failure prints the seed and a shrunk counterexample to replay.
//
// Invariants (spec section in brackets):
//  - handleCommand never throws, and a rejection leaves the state untouched
//    (states are deep-frozen, so any mutation throws). [design §17.2]
//  - a command for a seat that isn't in the game is always refused. [design §17.2]
//  - every coin of the starting bank is in the bank, a public total, a kept
//    total or the kitty, or was lost to a raid. [core §7]
//  - every room but the Rooftop has a bell, from 0 to its size, at 0 while the room
//    is closed; Wanted counts the raids, and the game is over at the bust line. [core §5]
//  - each player acts at most once a step, only in that step, and raided
//    players neither vote nor are voted for. [core §3]
//  - a step always waits for somebody, its deadline is always accepted, and every game ends. [core §3, §6.1]
//  - replay(config, log) rebuilds the state; same seed + commands = same log. [design §17.2]
//  - viewFor never leaks: the ledger/case file are exactly what canSee allows,
//    and changing anything hidden from a player leaves their view identical. [core §4]
//  - the final ranking matches the final totals and kept coins; the winners are
//    everyone tied at the top (success), nobody (theft), or the best of the Rooftop (bust). [core §6.2]
import { isDeepStrictEqual } from "node:util";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { BANK_JOB } from "@skimjob/content";
import type { Command, GameConfig, GameState, PlayerId, PlayerState } from "./types";
import { canSee } from "./types";
import { createGame } from "./setup";
import { handleCommand } from "./handle";
import { replay } from "./reduce";
import { viewFor } from "./view";
import { crewFor, jobFor } from "./overrides";
import { coinsInGame } from "./play.testkit";
import { scrub } from "./scrub.testkit";
import { honesty } from "./shares";

const RUNS = Number(process.env.FC_RUNS ?? 90);
// Coverage of the endings and event types below is statistical, so 90 runs.
const SEED = Number(process.env.FC_SEED ?? 20261102);
const TIMEOUT = 60_000 + RUNS * 1_000;

// ---------------------------------------------------------------- configs

const TUNINGS = {
  shipped: null,
  loud: { alarm: { bulbs: 3 } },
  raids: { alarm: { bulbs: 3, bustStars: 99 } },
  short: { bank: { coinsPerPlayer: 6 } },
} as const;

const configArb = fc
  .record({
    players: fc.integer({ min: 3, max: 14 }),
    // Random streams rarely fill the shipped bells, so some games have small ones, which reach the bust line;
    // some have them without a bust, and some a small bank, so games end by the bank too.
    tuning: fc.constantFrom<keyof typeof TUNINGS>("shipped", "loud", "raids", "short"),
    seed: fc.string({ minLength: 1, maxLength: 12 }),
  })
  .map(({ players, tuning, seed }): GameConfig => ({
    seed,
    players: Array.from({ length: players }, (_, i) => ({ id: `p${i + 1}`, name: `P${i + 1}`, isBot: i % 2 === 1 })),
    job: "bank",
    contentOverrides: TUNINGS[tuning],
  }));
/** The command stream: each step reads a few numbers from this tape; when it runs out, only deadlines pass. */
const tapeArb = fc.array(fc.nat({ max: 0xffff }), { minLength: 400, maxLength: 4000, size: "max" });

// ---------------------------------------------------------------- the scheduler's deadlines

/** The one deadline that is pending, as the scheduler sends it. core §3 */
function nextDeadline({ phase }: GameState): Command {
  if (phase.kind !== "move" && phase.kind !== "alibi" && phase.kind !== "vote") throw new Failure(`no step is open in phase ${phase.kind}`);
  return { type: "advance", deadline: { kind: phase.kind, round: phase.round } };
}

// ---------------------------------------------------------------- command generators

class Tape {
  private i = 0;
  constructor(private readonly tape: readonly number[]) {}
  get done(): boolean {
    return this.i >= this.tape.length;
  }
  /** 0..n-1 (0 once the tape has run out). */
  int(n: number): number {
    const v = this.tape[this.i++] ?? 0;
    return n <= 1 ? 0 : v % n;
  }
  pick<T>(items: readonly T[]): T {
    return items[this.int(items.length)] as T;
  }
  chance(percent: number): boolean {
    return this.int(100) < percent;
  }
}

const BOGUS_PLAYERS: readonly unknown[] = ["p99", "__proto__", "constructor", "", 3, null, undefined, "P1"];

/** Per game: how the crew plays. Hot crews court raids and busts; careful ones hand in and spread out. */
type Style = "mixed" | "hot" | "careful" | "greedy";

/** A command a client could plausibly send: mostly valid, sometimes refused by the rules. */
function playerCommand(state: GameState, t: Tape, style: Style): { command: Record<string, unknown>; seated: boolean } {
  const seated = t.chance(92);
  // Mostly someone who hasn't acted in the open step, so steps complete by themselves too.
  const acted = { move: state.moves, alibi: state.alibis, vote: state.votes, setup: {}, ended: {}, aborted: {} }[state.phase.kind];
  const waiting = state.playerOrder.filter((id) => !Object.hasOwn(acted, id) && !(state.phase.kind === "vote" && state.raided.includes(id)));
  const player = !seated ? t.pick(BOGUS_PLAYERS) : t.chance(85) ? t.pick(waiting) : t.pick(state.playerOrder);
  const room = (): string => {
    if (style === "hot" && t.chance(75)) return t.pick(["vault", "office"]);
    if (style === "careful" && t.chance(40)) return t.pick(["office", "lobby", "rooftop"]);
    return t.chance(95) ? t.pick(state.rooms) : t.pick(["nowhere", "__proto__", "depositBoxes"]);
  };
  const round = t.chance(95) ? state.round : t.int(state.round + 2);
  const step = t.chance(85) ? state.phase.kind : t.pick(["move", "alibi", "vote"]);
  if (step === "alibi") return { command: { type: "postAlibi", player, round, room: room() }, seated };
  if (step === "vote") return { command: { type: "castVote", player, round, target: t.chance(30) ? null : t.pick([...state.playerOrder, "p99"]) }, seated };
  const r = room();
  const coins = BANK_JOB.rooms[r]?.coins ?? 0;
  // Greedy crews pocket most of what they take, so some heists are sunk by theft (core §6.2).
  const pocket = t.chance(3) ? t.int(6) : style === "greedy" ? (t.chance(80) ? coins : 0) : t.chance(style === "careful" ? 90 : 60) ? 0 : t.int(coins + 1);
  const hands = seated ? (state.players[player as PlayerId]?.hands ?? 0) : 0;
  const move: Record<string, unknown> = { room: r, pocket, hands: Array.from({ length: t.chance(97) ? hands : t.int(4) }, room) };
  if (r === "security" || t.chance(2)) move.watch = t.chance(90) ? t.pick(["vault", "office", "lobby"]) : room();
  return { command: { type: "submitMove", player, move }, seated };
}

/** Malformed or hostile input: wrong shapes, types, numbers and ids. */
function garbageCommand(state: GameState, t: Tape): unknown {
  const player = t.pick(state.playerOrder);
  const bad: readonly unknown[] = [
    null,
    undefined,
    42,
    "submitMove",
    [],
    {},
    { type: 7 },
    { type: "toString" },
    { type: "__proto__" },
    { type: "constructor", player },
    { type: "submitMove", player },
    { type: "submitMove", player, move: null },
    ...[-1, 1.5, Number.NaN, "1", 1e9].map((pocket) => ({ type: "submitMove", player, move: { room: "lobby", pocket, hands: [] } })),
    ...[null, "lobby", { length: 2 }, Array(3), [3, 4]].map((hands) => ({ type: "submitMove", player, move: { room: "lobby", pocket: 0, hands } })),
    { type: "submitMove", player, move: { room: "lobby", pocket: 0, watch: "vault" } },
    { type: "submitMove", player, move: { room: "security", pocket: 0 } },
    { type: "postAlibi", player, room: 3 },
    { type: "castVote", player, round: state.round },
    { type: "castVote", player, round: state.round, target: player },
    // Wrong or malformed deadlines.
    { type: "advance" },
    { type: "advance", deadline: null },
    { type: "advance", deadline: { kind: "nap", round: state.round } },
    ...["move", "alibi", "vote"].flatMap((kind) => [String(state.round), state.round + 1, state.round - 1].map((round) => ({ type: "advance", deadline: { kind, round } }))),
  ];
  return t.pick(bad);
}

// ---------------------------------------------------------------- invariants

function deepFreeze<T>(value: T): T {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) return value;
  for (const v of Object.values(value)) deepFreeze(v);
  return Object.freeze(value);
}

const isCount = (n: number): boolean => Number.isInteger(n) && n >= 0;

class Failure extends Error {}
function check(ok: boolean, what: string, detail?: unknown): void {
  if (!ok) throw new Failure(`${what}${detail === undefined ? "" : `: ${JSON.stringify(detail)}`}`);
}

/** Invariants on one state. */
function checkState(state: GameState): void {
  const { alarm, bank } = jobFor(state.config);
  const { bulbs, handsPerPlayer } = crewFor(state.config);
  const start = bank.coinsPerPlayer * state.playerOrder.length;
  // core §7
  check(coinsInGame(state) === start, "every coin is in exactly one place", { now: coinsInGame(state), start });
  check([state.bank, state.kitty, state.lost].every(isCount), "the bank, the kitty and lost coins are whole numbers ≥ 0", state);
  for (const p of Object.values(state.players)) {
    check(isCount(p.kept) && Number.isInteger(p.total) && isCount(p.missStreak), "kept coins ≥ 0, whole totals", p);
    check(isCount(p.hands) && isCount(p.arrested) && p.hands <= handsPerPlayer && p.arrested <= p.hands, "hired hands in play and arrested (core §8)", p);
  }
  // core §5.1, §5.2
  check(isDeepStrictEqual(Object.keys(state.bells), state.rooms.filter((r) => r !== "rooftop")), "a bell in every room but the Rooftop", state.bells);
  check(Object.values(state.bells).every((lit) => isCount(lit) && lit <= bulbs), "0 up to all bulbs lit", state.bells);
  for (const [room, through] of Object.entries(state.closed)) check(state.bells[room] === 0 && through >= state.round, "a closed room's bell is dark", state);
  const raids = state.log.filter((e) => e.type === "roomRaided").length;
  check(state.wanted === raids, "Wanted = raids so far", { wanted: state.wanted, raids });
  if (state.wanted >= alarm.bustStars) check(state.phase.kind === "ended", "the game is over at the bust line (core §5.3)", state.phase);
  // core §6.1: a round starts only while the bank covers it.
  if (state.phase.kind === "move") check(state.bank >= bank.lowCoinsPerPlayer * state.playerOrder.length, "no round starts on a low bank", state.bank);
  // core §6.2
  check(isCount(state.honesty.handedIn) && state.honesty.handedIn <= state.honesty.taken, "handed in ≤ taken", state.honesty);

  // core §3: walk the log's steps.
  let step = null as string | null;
  let round = 0;
  let acted = new Set<PlayerId>();
  let raided = new Set<PlayerId>();
  const act = (kind: string, e: { player: PlayerId; round: number }): void => {
    check(step === kind && e.round === round && !acted.has(e.player), "one act per player, in its own step", e);
    acted.add(e.player);
  };
  const open = (next: string): void => {
    step = next;
    acted = new Set();
  };
  for (const e of state.log) {
    if (e.type === "roundStarted") {
      check(e.round === round + 1, "rounds count up", e);
      round = e.round;
      raided = new Set();
      open("move");
    } else if (e.type === "movesClosed") {
      check(acted.size === state.playerOrder.length, "every player has a move", e);
      open("alibi");
    } else if (e.type === "roundRevealed") {
      const bodies = Object.values(e.headCounts).reduce((a, b) => a + b, 0);
      check(bodies >= state.playerOrder.length && bodies <= state.playerOrder.length * (1 + handsPerPlayer), "the head-counts hold every body (core §8)", e);
      open("vote");
    } else if (e.type === "roomRaided") e.players.forEach((id) => raided.add(id));
    else if (e.type === "moveSubmitted" || e.type === "defaultMoveAssigned") act("move", e);
    else if (e.type === "alibiPosted") act("alibi", e);
    else if (e.type === "voteCast") {
      act("vote", e);
      check(!raided.has(e.player) && !(e.target !== null && raided.has(e.target)) && e.target !== e.player, "raided players are out of the vote (core §3.4)", e);
    } else if (e.type === "roundSettled") step = null;
  }
  if (state.phase.kind === "move" || state.phase.kind === "alibi" || state.phase.kind === "vote") {
    check(state.phase.kind === step && state.phase.round === round && state.round === round, "the phase is the log's open step", state.phase);
    const waiting = state.playerOrder.filter((id) => !acted.has(id) && !(step === "vote" && raided.has(id)));
    check(waiting.length > 0, "an open step waits for somebody", state.phase);
  }
}

/** core §4: what `viewer` gets is exactly what canSee allows. `deep` adds the scrub check. */
function checkView(state: GameState, viewer: PlayerId, deep: boolean): void {
  const over = state.phase.kind === "ended";
  const view = viewFor(state, viewer);
  check(view.ledger.every(({ event }) => event.visibility.kind === "public"), "ledger is public only");
  check(
    view.caseFile.every(({ event }) => event.visibility.kind === "private" && event.visibility.player === viewer),
    "case file is the viewer's own",
  );
  const seen = state.log.filter((e) => canSee(e.visibility, viewer, false));
  const merged = [...view.ledger, ...view.caseFile].sort((a, b) => a.seq - b.seq);
  check(merged.length === seen.length && merged.every((e, i) => e.seq === i), "ledger + case file = canSee, numbered without gaps");
  check(view.players.every((o) => Object.keys(o).sort().join() === "id,isBot,missStreak,name,total"), "others show public fields only");
  if (!over) check(view.reveal === null, "no reveal before the end");
  else check(view.reveal !== null && view.reveal.log.every(({ event }) => canSee(event.visibility, viewer, true)), "reveal = canSee after the game");
  if (!deep) return;
  const text = JSON.stringify(view);
  if (!over && state.config.seed.length >= 6) check(!text.includes(JSON.stringify(state.config.seed)), "the seed is reveal-only");
  check(text === JSON.stringify(viewFor(scrub(state, viewer), viewer)), `changing what ${viewer} can't see changes ${viewer}'s view (a leak)`);
}

/** core §6.2 */
function checkEnd(state: GameState): void {
  check(state.phase.kind === "ended", "the game ended", state.phase);
  if (state.phase.kind !== "ended") return;
  const { outcome } = state.phase;
  const job = jobFor(state.config);
  const round = state.log.filter((e) => "round" in e && e.round === state.round);
  if (outcome.endedBy === "bust") check(state.wanted >= job.alarm.bustStars, "a bust is at the bust line");
  else {
    check(outcome.result === (honesty(state.honesty) >= job.honestyLine ? "success" : "failed"), "success at or above the honesty line", state.honesty);
    if (outcome.endedBy === "bankLow") check(state.bank === 0, "the last coins were split", state.bank);
    else check(round.every((e) => e.type !== "coinsTaken" || e.duffel + e.pocket + e.lost === 0), "nobody took a coin", round);
  }
  check(outcome.ranking.length === state.playerOrder.length, "everyone is ranked");
  for (const r of outcome.ranking) {
    const p = state.players[r.player] as PlayerState;
    check(r.publicTotal === p.total && r.kept === p.kept && r.total === p.total + p.kept, "the ranking matches the final totals", { r, p });
  }
  check(outcome.ranking.every((r, i, all) => i === 0 || r.total <= (all[i - 1]?.total ?? 0)), "highest total first", outcome.ranking);
  const onRooftop = round.flatMap((e) => (e.type === "coinsTaken" && e.room === "rooftop" ? [e.player] : []));
  const eligible = outcome.ranking.filter((r) => (outcome.endedBy === "bust" ? onRooftop.includes(r.player) : outcome.result === "success"));
  const best = Math.max(...eligible.map((r) => r.total));
  check(isDeepStrictEqual([...outcome.winners].sort(), eligible.filter((r) => r.total === best).map((r) => r.player).sort()), "winners = everyone tied at the eligible top", outcome);
}

// ---------------------------------------------------------------- the driver

interface Played {
  readonly state: GameState;
  readonly commands: readonly unknown[];
  readonly accepted: number;
  readonly rejected: number;
}

/** Plays one fuzzed game, checking every invariant after every step. */
function play(config: GameConfig, tapeNumbers: readonly number[], checks = true): Played {
  const t = new Tape(tapeNumbers);
  const style = t.pick<Style>(["mixed", "hot", "careful", "greedy"]);
  let state = deepFreeze(createGame(config));
  let accepted = 0;
  let rejected = 0;
  const commands: unknown[] = [];
  if (checks) checkState(state);
  const apply = (command: unknown, mustAccept: boolean, seated = true): void => {
    commands.push(command);
    const before = state;
    const r = handleCommand(state, command);
    if (!r.ok) {
      rejected++;
      if (checks) check(typeof r.reason === "string" && r.reason.length > 0, "a rejection has a reason");
      if (mustAccept) throw new Failure(`scheduler deadline refused: ${JSON.stringify(command)}: ${r.reason}`);
      return;
    }
    if (checks) check(seated, "a command for an unseated player is refused", command);
    accepted++;
    check(r.state.log.length === before.log.length + r.events.length, "events are appended to the log");
    state = deepFreeze(r.state);
  };

  let steps = 0;
  let lastPhase = state.phase.kind;
  while (state.phase.kind !== "ended") {
    if (++steps > 2000) throw new Failure("game did not end in 2000 steps");
    const deadline = nextDeadline(state);
    if (checks) check(handleCommand(state, deadline).ok, "the open step's deadline is accepted", state.phase); // never stuck
    if (t.done) {
      // Out of tape: only deadlines pass.
      apply(deadline, true);
    } else {
      const kind = t.int(100);
      if (kind < 86) {
        const { command, seated } = playerCommand(state, t, style);
        apply(command, false, seated);
      } else if (kind < 93) {
        apply(garbageCommand(state, t), false);
      } else {
        apply(deadline, true);
      }
    }
    if (!checks) continue;
    checkState(state);
    // One viewer gets the full leak check every step; everyone at phase changes.
    checkView(state, t.pick(state.playerOrder), true);
    if (state.phase.kind !== lastPhase) for (const id of state.playerOrder) checkView(state, id, false);
    lastPhase = state.phase.kind;
    if (steps % 40 === 0) check(isDeepStrictEqual(replay(state.config, state.log), state), "replay(log) = state mid-game (design §17.2)");
  }
  if (checks) {
    checkEnd(state);
    check(isDeepStrictEqual(replay(state.config, state.log), state), "replay(log) = state at the end (design §17.2)");
    for (const id of state.playerOrder) checkView(state, id, true);
  }
  return { state, commands, accepted, rejected };
}

/** Plays a recorded command list (no generator). */
function rerun(config: GameConfig, commands: readonly unknown[]): GameState {
  let state = createGame(config);
  for (const c of commands) {
    const r = handleCommand(state, c);
    if (r.ok) state = r.state;
  }
  return state;
}

/**
 * Objects that can't be turned into a string, which JSON.parse makes from
 * `{"toString":null}`, used to make handleCommand throw (refusal reasons
 * interpolated the raw value). Refused now; commands.hostile.test.ts covers
 * every field of every command.
 */
const HOSTILE = JSON.parse('{"toString":null}') as unknown;
const hostileCommands = (player: PlayerId): unknown[] => [
  { type: "submitMove", player, move: { room: HOSTILE, pocket: 0 } },
  { type: "submitMove", player: HOSTILE, move: { room: "lobby", pocket: 0 } },
  { type: "advance", deadline: { kind: "alibi", round: HOSTILE } },
];

const threeSeats: GameConfig = {
  seed: "x",
  players: [
    { id: "p1", name: "P1", isBot: false },
    { id: "p2", name: "P2", isBot: false },
    { id: "p3", name: "P3", isBot: false },
  ],
  job: "bank",
};

const params = { numRuns: RUNS, seed: SEED, endOnFailure: true } as const;

/**
 * fc.assert with a short report: the broken invariant, the config, and how to
 * replay it (the tape is thousands of numbers, so it is not printed; no shrinking).
 * Replay: FC_SEED=<seed> and `path` in fc params, or log `tape` in the property.
 */
function assertProperty<T extends [GameConfig, number[]]>(property: fc.IProperty<T>, options: fc.Parameters<T>): void {
  const details = fc.check(property, options);
  if (!details.failed) return;
  const [config] = details.counterexample ?? [];
  const error = details.errorInstance instanceof Error ? details.errorInstance : new Error(String(details.errorInstance));
  error.message = `${error.message}\n  seed ${details.seed}, path ${details.counterexamplePath}\n  config ${JSON.stringify(config)}`;
  throw error;
}

describe("engine invariants under fuzzing — design §17.2", () => {
  it("random configs and command streams keep every invariant, and every game ends", () => {
    const stats = { games: 0, accepted: 0, rejected: 0, players: new Set<number>(), outcomes: new Set<string>(), endedBy: new Set<string>(), types: new Set<string>(), tape: 0 };
    assertProperty(
      fc.property(configArb, tapeArb, (config, tape) => {
        const { state, accepted, rejected } = play(config, tape);
        stats.games++;
        stats.tape += tape.length;
        stats.accepted += accepted;
        stats.rejected += rejected;
        stats.players.add(config.players.length);
        for (const e of state.log) stats.types.add(e.type);
        if (state.phase.kind !== "ended") return;
        const { outcome } = state.phase;
        stats.endedBy.add(outcome.endedBy);
        stats.outcomes.add(outcome.result === "success" ? "success" : outcome.reason);
      }),
      params,
    );
    if (process.env.FC_STATS) console.log(JSON.stringify({ ...stats, players: [...stats.players], outcomes: [...stats.outcomes], endedBy: [...stats.endedBy], types: [...stats.types].sort() }));
    // The streams really exercise both paths and several crew sizes and endings.
    expect(stats.accepted).toBeGreaterThan(stats.games * 10);
    expect(stats.rejected).toBeGreaterThan(stats.games * 5);
    expect(stats.players.size).toBeGreaterThanOrEqual(8);
    expect([...stats.outcomes].sort()).toEqual(["bust", "success", "theft"]);
    expect([...stats.endedBy].sort()).toEqual(["bankLow", "bust", "nobodyTook"]);
    for (const t of ["roomRaided", "handsArrested", "roomWatched", "votesRevealed", "pocketKept", "bankSplit"]) {
      expect(stats.types, t).toContain(t);
    }
  }, TIMEOUT);

  it("same seed + same commands = identical log; replaying the commands rebuilds the game", () => {
    assertProperty(
      fc.property(configArb, tapeArb, (config, tape) => {
        const a = play(config, tape, false);
        const b = play(config, tape, false);
        check(JSON.stringify(a.state.log) === JSON.stringify(b.state.log), "same seed + commands, same log");
        check(isDeepStrictEqual(rerun(config, a.commands), a.state), "re-running the recorded commands gives the same state");
      }),
      { ...params, numRuns: Math.max(5, Math.floor(RUNS / 4)) },
    );
  }, TIMEOUT);

  it("a value with no string form ({\"toString\":null}) is refused, not thrown — see HOSTILE", () => {
    const state = createGame({ ...threeSeats, seed: "hostile" });
    for (const c of hostileCommands("p1")) expect(handleCommand(state, c).ok).toBe(false);
  });

  it("garbage never throws, never changes the state, at any phase", () => {
    // Every garbage command against every state of a few fuzzed games.
    assertProperty(
      fc.property(configArb, tapeArb, (config, tape) => {
        const { commands } = play(config, tape, false);
        let state = deepFreeze(createGame(config));
        for (const [i, c] of commands.entries()) {
          const g = garbageCommand(state, new Tape([i * 7 + 3]));
          const before = JSON.stringify(state);
          const r = handleCommand(state, g);
          if (!r.ok) check(JSON.stringify(state) === before, "a rejection leaves the state as it was");
          const next = handleCommand(state, c);
          if (next.ok) state = deepFreeze(next.state);
        }
      }),
      { ...params, numRuns: Math.max(3, Math.floor(RUNS / 10)) },
    );
  }, TIMEOUT);
});
