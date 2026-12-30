// State is a fold over the event log. design §17.2, CLAUDE.md "Event-sourced"
//
// `applyEvent` is the only way state changes. Command handlers decide which
// events happen (drawing from `state.rng` where needed); folding those events
// rebuilds the same state, including the RNG, on replay.
import type { GameConfig, GameEvent, GameState, PlayerId, PlayerState } from "./types";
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

/** The taped-off rooms for which `open` holds reopen, each with its bell back at 0. design §5.3 */
function reopen(state: GameState, open: (room: string) => boolean): GameState {
  const rooms = Object.keys(state.taped).filter(open);
  if (rooms.length === 0) return state;
  const taped = Object.fromEntries(Object.entries(state.taped).filter(([room]) => !rooms.includes(room)));
  return { ...state, taped, bells: { ...state.bells, ...Object.fromEntries(rooms.map((r) => [r, 0])) } };
}

/** State before any event: only the host's config is known. */
export function initialState(config: GameConfig): GameState {
  return {
    config,
    rng: { words: [] },
    phase: { kind: "setup" },
    round: 0,
    resolvedRound: 0,
    rooms: [],
    bank: 0,
    bankStart: 0,
    playerOrder: [],
    players: {},
    share: 0,
    kitty: 0,
    reached: 0,
    bells: {},
    taped: {},
    wanted: 0,
    seized: 0,
    card: null,
    moves: {},
    log: [],
  };
}

function applyChange(state: GameState, event: GameEvent): GameState {
  switch (event.type) {
    case "gameCreated": {
      const players = Object.fromEntries(
        event.players.map((seat): [PlayerId, PlayerState] => [seat.id, { id: seat.id, name: seat.name, isBot: seat.isBot, stash: 0, consecutiveMissedMoves: 0 }]),
      );
      return { ...state, playerOrder: event.players.map((p) => p.id), players };
    }
    case "rngSeeded":
      return { ...state, rng: seedRng(event.seed) };
    case "rngAdvanced":
      return { ...state, rng: { words: event.words } };
    case "roomsSet":
      // design §5.1: every bell starts dark.
      return { ...state, rooms: event.rooms, bells: Object.fromEntries(event.rooms.map((r) => [r, 0])) };
    case "bankFilled":
      return { ...state, bank: event.coins, bankStart: event.coins };
    // ------------------------------------------------ round loop. design §5
    case "roundStarted":
      // design §5.3: a room whose tape has run out reopens with its bell at 0.
      return {
        ...reopen(state, (room) => (state.taped[room] as number) < event.round),
        phase: { kind: "planning", round: event.round },
        round: event.round,
        moves: {},
        card: null,
      };
    case "moveLocked":
      // Public mark only: the move itself is folded by the `moveSubmitted` that follows. design §5.1
      return state;
    case "moveSubmitted":
      return updatePlayer({ ...state, moves: { ...state.moves, [event.player]: event.move } }, event.player, () => ({
        consecutiveMissedMoves: 0,
      }));
    case "defaultMoveAssigned":
      return updatePlayer({ ...state, moves: { ...state.moves, [event.player]: event.move } }, event.player, (p) => ({
        consecutiveMissedMoves: p.consecutiveMissedMoves + 1,
      }));
    case "coinsGrabbed":
      return updatePlayer(state, event.player, (p) => ({ stash: p.stash + event.pocket }));
    case "roomSighting":
    case "roomWatched":
      // Information only; no state changes.
      return state;
    // ------------------------------------------------ bells, raids and Wanted. design §5
    case "bellsRung":
    case "bellsCooled":
      return { ...state, bells: event.bells };
    case "roomRaided": {
      // design §5.3: the grabs are seized, the room is taped off and its bell goes off; Wanted +1 (§5.4).
      const bells = Object.fromEntries(Object.entries(state.bells).filter(([room]) => room !== event.room));
      return {
        ...state,
        bells,
        taped: { ...state.taped, [event.room]: event.closedThrough },
        wanted: event.wanted,
        seized: state.seized + event.seized,
      };
    }
    case "duffelSplit":
      // design §7.1–§7.3, §7.6: every stash gets this round's cut; the change is the kitty. Hand-ins reach the
      // duffel here and count toward honesty once (§7.5); kitty coins never count again.
      return {
        ...mapPlayers(state, (p) => ({ stash: p.stash + event.cut })),
        share: event.share,
        kitty: event.kitty,
        reached: state.reached + event.handedIn,
      };
    case "roundResolved":
      // The bank is a public total. The alibi window opens (§4.1, §10).
      return {
        ...state,
        bank: event.bank,
        moves: {},
        card: null,
        resolvedRound: event.round,
        phase: { kind: "alibi", round: event.round },
      };
    case "alibiWindowClosed":
      // design §10: the next round's `roundStarted` follows.
      return state;
    case "gameAborted":
      return { ...state, phase: { kind: "aborted" } };
    case "gameEnded":
      return { ...state, phase: { kind: "ended", outcome: event.outcome } };
    // ------------------------------------------------ events deck. design §13
    case "eventFlipped":
      return { ...state, card: { round: event.round, id: event.card, room: event.room } };
    case "auditReport":
      return state;
    // design §19.2 seam 5: talk only; handlers read earlier statements from the log.
    case "said":
      return state;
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
