// The choices layer, property-tested (design §19.3): across random games, at
// every step, every option `choicesFor` lists is accepted by `handleCommand`,
// and every command it doesn't list is refused. The games are played from the
// options themselves (a random seat sends a random listed command, or a
// deadline passes), leaning so that they reach meetings, shakedowns, Bail and the end.
//
// fast-check runs with a fixed seed, so CI is deterministic; FC_RUNS and
// FC_SEED explore more, as in invariants.prop.test.ts. The last check (every
// decision point reached) holds for the fixed seed and most others.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { BANK_JOB, MAX_SLOT_LENGTH, ROLES } from "@skimjob/content";
import type { AbilityUse, Command, GameConfig, GameEvent, GameState, Move, PerkUse, PlayerCommand, PlayerId, VoteChoice } from "./types";
import { setupEvents } from "./setup";
import { replay } from "./reduce";
import { handleCommand } from "./handle";
import { isOver } from "./end";
import { giveBail } from "./perks.testkit";
import { COMMAND_TEXT, choicesFor, isListed, type Choice } from "./choices";

const RUNS = Number(process.env.FC_RUNS ?? 12);
const SEED = Number(process.env.FC_SEED ?? 20261116);

const gameArb = fc.record({
  players: fc.integer({ min: 3, max: 12 }),
  vote: fc.constantFrom<GameConfig["voteVisibility"]>("hiddenThenRevealed", "open", "secret"),
  events: fc.boolean(),
  humans: fc.boolean(),
  bail: fc.boolean(),
  seed: fc.string({ minLength: 1, maxLength: 12 }),
});

type GameShape = typeof gameArb extends fc.Arbitrary<infer T> ? T : never;

/**
 * The game. In half of them Bail is on the black market and p1 and p2 start
 * holding one, so Bail choices come up (design §12). The bust is far off, so
 * games run long, and the Lookout watches up to 2 rooms, so its rooms' order matters.
 */
function start({ players, vote, events, humans, bail, seed }: GameShape): GameState {
  const config: GameConfig = {
    seed,
    players: Array.from({ length: players }, (_, i) => ({ id: `p${i + 1}`, name: `P${i + 1}`, isBot: !humans || i % 2 === 1 })),
    job: "bank",
    eventsEnabled: events,
    voteVisibility: vote,
    contentOverrides: { alarm: { bustStars: 9 }, roles: { lookout: { extraRooms: 2 } } },
  };
  const state = replay(
    config,
    setupEvents(config).map((e): GameEvent => (bail && e.type === "shopDealt" && !e.perks.includes("bail") ? { ...e, perks: [...e.perks.slice(1), "bail"] } : e)),
  );
  return bail ? giveBail(giveBail(state, "p1"), "p2") : state;
}

const tapeArb = fc.array(fc.nat({ max: 0xffff }), { minLength: 300, maxLength: 1500 });

class Tape {
  private i = 0;
  constructor(private readonly tape: readonly number[]) {}
  int(n: number): number {
    const v = this.tape[this.i++ % this.tape.length] ?? 0;
    return n <= 1 ? 0 : v % n;
  }
  pick<T>(items: readonly T[]): T {
    return items[this.int(items.length)] as T;
  }
}

/** The deadline that passes next, as runBotGame's stand-in scheduler picks it. */
function deadline(state: GameState): Command {
  const phase = state.phase;
  const advance = (d: Extract<Command, { type: "advance" }>["deadline"]): Command => ({ type: "advance", deadline: d });
  if (phase.kind === "meeting") return advance({ kind: "closeMeeting", meetingId: phase.meetingId });
  if (phase.kind === "shakedownPending") return advance({ kind: "resolveShakedown", meetingId: phase.meetingId });
  if (state.pendingEmergency) return advance({ kind: "openMeeting", meetingId: state.pendingEmergency.meetingId });
  if (phase.kind === "planning") return advance({ kind: "round", round: phase.round });
  if (phase.kind === "alibi" || phase.kind === "result") return advance({ kind: phase.kind, round: phase.round });
  if (phase.kind !== "awaitingMeeting") throw new Error(`no deadline in ${phase.kind}`);
  return state.scheduledMeeting
    ? advance({ kind: "openMeeting", meetingId: phase.meetingId })
    : { type: "scheduleMeeting", meetingId: phase.meetingId, slot: `server-${phase.meetingId}` };
}

type MoveChoice = Extract<Choice, { type: "submitMove" }>;

/** One move from the option: a room, a grab in its range split some way, its watch, maybe a power. */
function pickMove(choice: MoveChoice, t: Tape): Move {
  const room = t.pick(choice.rooms);
  const grab = room.minGrab + t.int(room.maxGrab - room.minGrab + 1);
  const pocket = t.int(grab + 1);
  const move: Move = { room: room.room, duffel: grab - pocket, pocket, ...(room.watch.length > 0 && { watch: t.pick(room.watch) }) };
  return choice.abilities.length > 0 && t.int(2) === 0 ? { ...move, ability: t.pick(choice.abilities) } : move;
}

/**
 * One option: a command type first (a vote or a Bail answer, when one is
 * open, half the time), then one of its options, leaning toward shaking down
 * p1 (p2 when p1 votes) and toward p1 and p2 buying Bail, so shakedowns pass
 * on Bail holders and they choose.
 */
function leaning(choices: readonly Choice[], t: Tape): Choice {
  const types = [...new Set(choices.map((c) => c.type))];
  const urgent = types.find((type) => type === "chooseBail" || type === "castVote");
  const type = urgent && t.int(2) === 0 ? urgent : t.pick(types);
  const ofType = choices.filter((c) => c.type === type);
  const lean = ofType.find(
    (c) =>
      (c.type === "buyPerk" && c.perk.kind === "bail" && ["p1", "p2"].includes(c.player)) ||
      (c.type === "castVote" && c.vote.kind === "shakedown" && c.vote.target === (c.player === "p1" ? "p2" : "p1")),
  );
  return lean && t.int(4) > 0 ? lean : t.pick(ofType);
}

/** A sendable command from one option. */
function pickCommand(choice: Choice, t: Tape, state: GameState): PlayerCommand {
  if (choice.type === "submitMove") return { type: "submitMove", player: choice.player, move: pickMove(choice, t) };
  if (choice.type === "proposeMeeting") return { type: "proposeMeeting", player: choice.player, slot: `slot-${state.log.length}` };
  return choice;
}

/** The concrete commands an option stands for, at the edges of its ranges. */
function expand(choice: Choice): PlayerCommand[] {
  if (choice.type === "proposeMeeting") return [{ type: "proposeMeeting", player: choice.player, slot: "x".repeat(MAX_SLOT_LENGTH) }];
  if (choice.type !== "submitMove") return [choice];
  const moves: Move[] = [];
  for (const r of choice.rooms) {
    for (const grab of [r.minGrab, r.maxGrab]) {
      for (const pocket of [0, grab]) {
        for (const watch of r.watch.length > 0 ? r.watch : [undefined]) moves.push({ room: r.room, duffel: grab - pocket, pocket, ...(watch !== undefined && { watch }) });
      }
    }
  }
  const base = moves[0] as Move;
  for (const ability of choice.abilities) {
    moves.push({ ...base, ability });
    if (ability.kind === "lookout") moves.push({ ...base, ability: { ...ability, rooms: [...ability.rooms].reverse() } });
  }
  return moves.map((move) => ({ type: "submitMove", player: choice.player, move }));
}

const ROOMS = [...Object.keys(BANK_JOB.rooms), "nowhere"];

/** Lookout room lists of 1 to 3 rooms, in every order. */
function lookoutSets(rooms: readonly string[]): string[][] {
  return rooms.flatMap((a) => [[a], ...rooms.map((b) => [a, b]), ...(a === rooms[0] ? rooms.flatMap((b) => rooms.map((c) => [a, b, c])) : [])]);
}

/**
 * A wide set of commands `player` might send, right and wrong: every room of
 * the job and one that isn't, every seat and one that isn't, rounds and
 * grabs past their edges. Each must be listed exactly when the engine accepts it.
 */
function universe(state: GameState, player: PlayerId): PlayerCommand[] {
  const players = [...state.playerOrder, "ghost"];
  const out: PlayerCommand[] = [];
  const listed = choicesFor(state, player).find((c): c is MoveChoice => c.type === "submitMove");
  const maxGrab = Math.max(...Object.values(BANK_JOB.rooms).map((r) => r.coins)) + 3;
  for (const room of ROOMS) {
    const watch = listed?.rooms.find((r) => r.room === room)?.watch[0];
    for (let grab = 0; grab <= maxGrab; grab++) {
      for (const pocket of [0, grab]) out.push({ type: "submitMove", player, move: { room, duffel: grab - pocket, pocket, ...(watch !== undefined && { watch }) } });
    }
    out.push({ type: "submitMove", player, move: { room, duffel: -1, pocket: 2 } });
    const grab = BANK_JOB.rooms[room]?.coins === 0 ? 0 : 1;
    for (const w of ROOMS) out.push({ type: "submitMove", player, move: { room, duffel: grab, pocket: 0, watch: w } });
  }
  const base = listed?.rooms[0];
  if (base) {
    const move: Move = { room: base.room, duffel: base.minGrab, pocket: 0, ...(base.watch[0] !== undefined && { watch: base.watch[0] }) };
    const abilities: AbilityUse[] = [
      ...lookoutSets([...state.rooms.slice(0, 4), "nowhere"]).map((rooms): AbilityUse => ({ kind: "lookout", rooms })),
      ...ROOMS.flatMap((room) => (["hide", "blackout", "ring", "reopen"] as const).map((kind): AbilityUse => ({ kind, room }))),
      ...players.map((target): AbilityUse => ({ kind: "absolve", target })),
    ];
    for (const ability of abilities) out.push({ type: "submitMove", player, move: { ...move, ability } });
  }
  for (const round of [state.round - 1, state.round, state.round + 1]) for (const room of ROOMS) out.push({ type: "postAlibi", player, round, room });
  for (let round = 0; round <= state.resolvedRound + 1; round++) {
    for (const target of players) {
      for (const mark of ["trusted", "liar", null, "maybe"]) out.push({ type: "markAlibi", player, round, target, mark } as PlayerCommand);
    }
  }
  for (const role of [...Object.keys(ROLES), "nobody"]) out.push({ type: "claimRole", player, role });
  for (const slot of ["", "x".repeat(MAX_SLOT_LENGTH + 1), "slot-1", "fresh", ...state.proposals.map((p) => p.slot)]) out.push({ type: "proposeMeeting", player, slot });
  for (const proposalId of ["nope", ...state.proposals.map((p) => p.id)]) out.push({ type: "acceptMeeting", player, proposalId });
  out.push({ type: "callEmergency", player });
  const votes: VoteChoice[] = [{ kind: "skip" }, ...players.map((target): VoteChoice => ({ kind: "shakedown", target }))];
  for (const vote of votes) out.push({ type: "castVote", player, vote }, { type: "sealVote", player, vote });
  for (const room of ROOMS) out.push({ type: "useAbility", player, ability: { kind: "audit", room } });
  for (const target of players) out.push({ type: "useAbility", player, ability: { kind: "detect", target } });
  const perks: PerkUse[] = [
    { kind: "softShoes" },
    { kind: "bail" },
    ...players.map((target): PerkUse => ({ kind: "ballot", target })),
    ...ROOMS.flatMap((room): PerkUse[] => [{ kind: "tail", room }, { kind: "blackout", room }, ...players.map((target): PerkUse => ({ kind: "plantEvidence", target, room }))]),
    { kind: "pickpocket" } as unknown as PerkUse,
  ];
  for (const perk of perks) out.push({ type: "buyPerk", player, perk });
  for (const use of [true, false]) out.push({ type: "chooseBail", player, use });
  return out;
}

/** Why the options and the engine disagree for `player` now, or null. */
function disagreement(state: GameState, player: PlayerId): string | null {
  const choices = choicesFor(state, player);
  for (const choice of choices) {
    for (const command of expand(choice)) {
      const r = handleCommand(state, command);
      if (!r.ok) return `listed but refused: ${JSON.stringify(command)}: ${r.reason}`;
      if (!isListed(choices, command)) return `expanded but not listed: ${JSON.stringify(command)}`;
    }
  }
  for (const command of universe(state, player)) {
    const listed = isListed(choices, command);
    if (handleCommand(state, command).ok !== listed) return `${listed ? "listed but refused" : "accepted but not listed"}: ${JSON.stringify(command)}`;
  }
  return null;
}

describe("the choices layer — design §19.3", () => {
  it("every listed option is accepted and every other command refused, at every step of random games", () => {
    const seen = new Set<string>();
    fc.assert(
      fc.property(gameArb, tapeArb, (game, raw) => {
        const t = new Tape(raw);
        let state = start(game);
        for (let step = 0; step < 400 && !isOver(state.phase); step++) {
          // A pending shakedown's target is the one with a Bail choice to make.
          const phase = state.phase;
          const player = phase.kind === "shakedownPending" && t.int(2) === 0 ? phase.target : t.pick(state.playerOrder);
          const bad = disagreement(state, player);
          if (bad) throw new Error(`step ${step}, ${player}, ${phase.kind}: ${bad}`);
          const choices = choicesFor(state, player);
          for (const c of choices) seen.add(c.type);
          // A meeting stays open longer, so enough of the crew votes for a shakedown to pass.
          const patience = phase.kind === "meeting" ? 12 : 3;
          const command = choices.length > 0 && t.int(patience) > 0 ? pickCommand(leaning(choices, t), t, state) : deadline(state);
          const r = handleCommand(state, command);
          if (!r.ok) throw new Error(`step ${step}: ${JSON.stringify(command)} refused: ${r.reason}`);
          state = r.state;
        }
      }),
      { numRuns: RUNS, seed: SEED, endOnFailure: true },
    );
    // design §19.3: the games reached every decision point.
    expect([...seen].sort()).toEqual(Object.keys(COMMAND_TEXT).sort());
  }, 120_000);
});
