// What one player may see: viewFor(state, playerId). core §4, design §17.2
//
// Clients and bots receive only this. It reads the viewer's own player state,
// the public parts of the game state, and the log filtered by `canSee`. Other
// players' rooms, pockets, kept coins and hired hands never reach it except
// through events the viewer may see. core §4
import type {
  CaseFileEvent,
  GameEvent,
  GameState,
  LoggedEvent,
  Outcome,
  PlayerId,
  PlayerState,
  PlayerView,
  PublicEvent,
} from "./types";
import { canSee } from "./types";
import { revealSummary } from "./reveal";
import { crewFor } from "./overrides";
import { lockedIn } from "./handle";

const isPublic = (event: GameEvent): event is PublicEvent => event.visibility.kind === "public";
const isCaseFile = (event: GameEvent): event is CaseFileEvent => event.visibility.kind !== "public";

/**
 * The events `viewer` can see, numbered by their position in that stream (not
 * the full log, whose gaps would count hidden events; see `LoggedEvent`).
 */
function visibleLog(log: readonly GameEvent[], viewer: PlayerId, gameOver: boolean): LoggedEvent[] {
  const out: LoggedEvent[] = [];
  for (const event of log) {
    if (canSee(event.visibility, viewer, gameOver)) out.push({ seq: out.length, event });
  }
  return out;
}

/**
 * Throws for a player who isn't in the game: the server only asks for seated players.
 *
 * The view is a deep copy: nothing in it is shared with the game state or its
 * log, so a client or bot that changes its view can't change the game
 * (task 8 review, docs/decisions.md).
 */
export function viewFor(state: GameState, playerId: PlayerId): PlayerView {
  return copyData(buildView(state, playerId));
}

/**
 * Deep copy of plain data (objects, arrays, primitives): all a view holds.
 * Much faster than structuredClone on views, which bots ask for constantly.
 */
function copyData<T>(value: T): T {
  if (typeof value !== "object" || value === null) return value;
  if (Array.isArray(value)) return value.map(copyData) as T;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value)) {
    const copy = copyData((value as Record<string, unknown>)[key]);
    // Plain assignment to "__proto__" would set the prototype and drop the entry.
    if (key === "__proto__") Object.defineProperty(out, key, { value: copy, enumerable: true, writable: true, configurable: true });
    else out[key] = copy;
  }
  return out as T;
}

function buildView(state: GameState, playerId: PlayerId): PlayerView {
  const me = Object.hasOwn(state.players, playerId) ? state.players[playerId] : undefined;
  if (!me) throw new Error(`viewFor: unknown player ${playerId}`);

  // During the game: public + own private. These stay the same after it ends.
  const seen = visibleLog(state.log, playerId, false);
  const ledger = seen.filter((e): e is LoggedEvent<PublicEvent> => isPublic(e.event));
  const caseFile = seen.filter((e): e is LoggedEvent<CaseFileEvent> => isCaseFile(e.event));
  const own = <T>(chosen: Readonly<Record<PlayerId, T>>): T | null => (Object.hasOwn(chosen, playerId) ? (chosen[playerId] as T) : null);
  const { bulbs, handsPerPlayer } = crewFor(state.config);

  return {
    me: {
      id: me.id,
      total: me.total,
      missStreak: me.missStreak,
      kept: me.kept,
      hands: me.hands,
      move: own(state.moves),
      alibi: own(state.alibis),
      vote: Object.hasOwn(state.votes, playerId) ? { target: own(state.votes) } : null,
    },
    players: state.config.players
      .filter((seat) => seat.id !== playerId)
      .map(({ id, name, isBot }) => {
        const { total, missStreak } = state.players[id] as PlayerState;
        return { id, name, isBot, total, missStreak };
      }),
    phase: state.phase,
    round: state.round,
    rooms: state.rooms,
    bank: state.bank,
    kitty: state.kitty,
    honesty: state.honesty,
    bulbs,
    bells: state.bells,
    closed: state.closed,
    wanted: state.wanted,
    handsPerPlayer,
    raided: state.raided,
    lockedIn: lockedIn(state),
    ledger,
    caseFile,
    // core §4: everything opens up at the end.
    reveal: state.phase.kind === "ended" ? revealOf(state, state.phase.outcome, visibleLog(state.log, playerId, true)) : null,
  };
}

/** core §4: the summary reads only the viewer's reveal log, so it can't leak more than that log. */
function revealOf(state: GameState, outcome: Outcome, log: readonly LoggedEvent[]): NonNullable<PlayerView["reveal"]> {
  const summary = revealSummary(
    log.map((e) => e.event),
    outcome,
  );
  return { outcome, log, summary };
}
