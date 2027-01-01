// State is a fold over the event log. design §17.2, CLAUDE.md "Event-sourced"
//
// `applyEvent` is the only way state changes. Command handlers decide which
// events happen (drawing from `state.rng` where needed); folding those events
// rebuilds the same state, including the RNG, on replay.
import type { GameConfig, GameEvent, GameState, PlayerId, PlayerState } from "./types";
import { crewFor, jobFor } from "./overrides";
import { roomDef } from "./job";
import { seedRng } from "./rng";

/** Replace one player's state. Throws for players that weren't dealt in. */
function updatePlayer(state: GameState, id: PlayerId, change: (p: PlayerState) => Partial<PlayerState>): GameState {
  const player = state.players[id];
  if (!player) throw new Error(`unknown player ${id}`);
  return { ...state, players: { ...state.players, [id]: { ...player, ...change(player) } } };
}

function mapPlayers(state: GameState, change: (p: PlayerState) => Partial<PlayerState>): GameState {
  const players = Object.fromEntries(Object.entries(state.players).map(([id, p]) => [id, { ...p, ...change(p) }]));
  return { ...state, players };
}

/** State before any event: only the host's config is known. */
export function initialState(config: GameConfig): GameState {
  return {
    config,
    rng: { words: [] },
    phase: { kind: "setup" },
    round: 0,
    rooms: [],
    bank: 0,
    playerOrder: [],
    players: {},
    kitty: 0,
    lost: 0,
    honesty: { handedIn: 0, taken: 0 },
    bells: {},
    closed: {},
    wanted: 0,
    moves: {},
    alibis: {},
    votes: {},
    raided: [],
    log: [],
  };
}

function applyChange(state: GameState, event: GameEvent): GameState {
  switch (event.type) {
    case "gameCreated": {
      const { handsPerPlayer: hands } = crewFor(state.config);
      const players = Object.fromEntries(
        event.players.map((seat): [PlayerId, PlayerState] => [seat.id, { id: seat.id, name: seat.name, isBot: seat.isBot, total: 0, kept: 0, missStreak: 0, hands, arrested: 0, consecutiveMissedMoves: 0 }]),
      );
      return { ...state, playerOrder: event.players.map((p) => p.id), players };
    }
    case "rngSeeded":
      return { ...state, rng: seedRng(event.seed) };
    case "rngAdvanced":
      return { ...state, rng: { words: event.words } };
    case "roomsSet": {
      // core §5.1: every room but the Rooftop has a bell, dark at the start.
      const job = jobFor(state.config);
      return { ...state, rooms: event.rooms, bells: Object.fromEntries(event.rooms.filter((r) => !roomDef(job, r).lieLow).map((r) => [r, 0])) };
    }
    case "bankFilled":
      return { ...state, bank: event.coins };
    // ------------------------------------------------ a round's steps. core §3
    case "roundStarted": {
      const { handsPerPlayer } = crewFor(state.config);
      return {
        // core §8: hands arrested last round sit this one out.
        ...mapPlayers(state, (p) => ({ hands: handsPerPlayer - p.arrested, arrested: 0 })),
        phase: { kind: "move", round: event.round },
        round: event.round,
        closed: Object.fromEntries(Object.entries(state.closed).filter(([, through]) => through >= event.round)),
        moves: {},
        alibis: {},
        votes: {},
        raided: [],
      };
    }
    case "moveSubmitted":
      return updatePlayer({ ...state, moves: { ...state.moves, [event.player]: event.move } }, event.player, () => ({ consecutiveMissedMoves: 0 }));
    case "defaultMoveAssigned":
      return updatePlayer({ ...state, moves: { ...state.moves, [event.player]: event.move } }, event.player, (p) => ({
        consecutiveMissedMoves: p.consecutiveMissedMoves + 1,
      }));
    case "movesClosed":
      return { ...state, phase: { kind: "alibi", round: event.round } };
    case "alibiPosted":
      return { ...state, alibis: { ...state.alibis, [event.player]: event.room } };
    case "voteCast":
      return { ...state, votes: { ...state.votes, [event.player]: event.target } };
    // Public ticks: the private event that follows folds the choice. core §4
    case "moveLocked":
    case "alibiLocked":
    case "voteLocked":
    // Information only.
    case "coinsTaken":
    case "roomWatched":
      return state;
    // ------------------------------------------------ the reveal, raids and the settle. core §3.3 to §3.5, §5
    case "roundRevealed":
      return { ...state, phase: { kind: "vote", round: event.round }, bells: event.bells };
    case "roomRaided":
      return {
        ...state,
        bank: state.bank - event.lost,
        lost: state.lost + event.lost,
        bells: { ...state.bells, [event.room]: 0 },
        closed: { ...state.closed, [event.room]: event.closedThrough },
        wanted: event.wanted,
        raided: state.playerOrder.filter((id) => state.raided.includes(id) || event.players.includes(id)),
      };
    case "handsArrested":
      return updatePlayer(state, event.player, () => ({ arrested: event.count }));
    case "coinsCounted":
      return { ...state, bank: event.bank, honesty: event.honesty };
    case "votesRevealed":
      // core §3.4: a right vote resets the voter's misses; a skip leaves them. The coins move in `roundSettled`.
      return event.votes.reduce((s, v) => updatePlayer(s, v.voter, (p) => ({ missStreak: v.right ? 0 : p.missStreak + 1 })), state);
    case "roundSettled":
      return {
        ...mapPlayers(state, (p) => ({ total: p.total + event.cut + (event.payments[p.id] ?? 0) })),
        kitty: event.kitty,
      };
    case "pocketKept":
      return updatePlayer(state, event.player, () => ({ kept: event.kept }));
    case "bellsCooled":
      return { ...state, bells: event.bells };
    case "bankSplit":
      return { ...mapPlayers(state, (p) => ({ total: p.total + event.cut })), bank: 0, kitty: event.kitty };
    case "gameAborted":
      return { ...state, phase: { kind: "aborted" } };
    case "gameEnded":
      return { ...state, phase: { kind: "ended", outcome: event.outcome } };
    default: {
      const unknown: never = event;
      throw new Error(`applyEvent: unknown event ${JSON.stringify(unknown)}`);
    }
  }
}

/** Fold one event into state and append it to the log. */
export function applyEvent(state: GameState, event: GameEvent): GameState {
  const next = applyChange(state, event);
  return { ...next, log: [...state.log, event] };
}

/** Rebuild state from a config and a log. Same log, same state. */
export function replay(config: GameConfig, log: readonly GameEvent[]): GameState {
  return log.reduce(applyEvent, initialState(config));
}
