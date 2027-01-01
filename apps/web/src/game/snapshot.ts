// The round's snapshot card (design §10): where everyone says they were, next to what
// everyone saw. Built from the public ledger: alibis, the window's "no alibi" facts, bells,
// raids, the event card and the missing coins; plus your own grab from your case file.
// Nothing is stored; a round has a card only once its alibi window has closed.
import type { EventId, RoomId } from "@skimjob/content";
import type { PlayerId, PlayerView, PublicEvent } from "@skimjob/engine";
import { bankLayout } from "../art/bankLayout";
import { roomName } from "@skimjob/engine";
import type { BellKind } from "../components/Bell";
import { bellKind } from "./board";
import { seatsOf } from "./hud";

/** One crook on the card: what they say (an alibi), or a fact (no alibi, shown in their real room). */
export interface SnapshotCrook {
  readonly player: PlayerId;
  readonly kind: "says" | "fact";
}

export interface SnapshotRoom {
  readonly id: RoomId;
  readonly name: string;
  /** Bodies inside this round, players and hired hands together (the old engine doesn't count them). core §3.3 */
  readonly inside?: number;
  /** Lit bulbs as the round rang them; null while taped off (no bell). */
  readonly bell: number | null;
  /** The room's bell kind: the Rooftop and Security show their icon, not bulbs. design §3.1, §5.6 */
  readonly kind: BellKind;
  /** Coins seized in a raid on this room this round, or null. */
  readonly raided: number | null;
  /** The round-only "doesn't add up" check: the room rang this round with nobody saying or shown there. */
  readonly quiet: boolean;
  readonly crooks: readonly SnapshotCrook[];
}

export interface Snapshot {
  readonly round: number;
  /** One row per floor of the bank, top down, each with its rooms in play. */
  readonly floors: readonly (readonly SnapshotRoom[])[];
  /** The round's event card, or null. */
  readonly card: EventId | null;
  /** Coins taken from the bank this round. */
  readonly taken: number;
  /** Coins that went missing this round. */
  readonly missing: number;
  /** Your own grab this round, private to you: the room, the coins taken and where they went, and your hired hands' rooms if you have any (core §8). */
  readonly mine: { readonly room: RoomId; readonly took: number; readonly duffel: number; readonly pocket: number; readonly seized: number; readonly hands?: readonly RoomId[] } | null;
}

const inRound = <T extends PublicEvent["type"]>(view: PlayerView, type: T, round: number) =>
  view.ledger.flatMap(({ event: e }) => (e.type === type && "round" in e && e.round === round ? [e as Extract<PublicEvent, { type: T }>] : []));

/** Your own grab in `round`, from your case file. */
export function ownGrab(view: PlayerView, round: number): Snapshot["mine"] {
  const grab = view.caseFile.find(({ event: e }) => e.type === "coinsGrabbed" && e.player === view.me.id && e.round === round)?.event;
  return grab?.type === "coinsGrabbed" ? { room: grab.room, took: grab.duffel + grab.pocket + grab.seized, duffel: grab.duffel, pocket: grab.pocket, seized: grab.seized } : null;
}

/** The rounds that have a card: their alibi window has closed. design §10 */
export const snapshotRounds = (view: PlayerView): number[] => view.ledger.flatMap(({ event: e }) => (e.type === "alibiWindowClosed" ? [e.round] : []));

/** design §10: `round`'s card, or null before its alibi window closes. */
export function snapshotOf(view: PlayerView, round: number): Snapshot | null {
  const closed = inRound(view, "alibiWindowClosed", round)[0];
  if (!closed) return null;
  const where = new Map<PlayerId, SnapshotCrook & { room: RoomId }>();
  for (const { event: e } of view.ledger) if (e.type === "said" && e.statement.kind === "alibi" && e.statement.round === round) where.set(e.statement.player, { player: e.statement.player, kind: "says", room: e.statement.room });
  for (const f of closed.noAlibi) where.set(f.player, { player: f.player, kind: "fact", room: f.room });
  const seats = seatsOf(view).map((s) => s.id);
  const rung = inRound(view, "bellsRung", round)[0];
  const before = inRound(view, "bellsCooled", round - 1)[0];
  const raids = new Map(inRound(view, "roomRaided", round).map((r) => [r.room, r.seized]));
  const room = (id: RoomId): SnapshotRoom => {
    const crooks = seats.flatMap((p) => (where.get(p)?.room === id ? [{ player: p, kind: where.get(p)!.kind }] : []));
    const lit = rung && Object.hasOwn(rung.bells, id) ? rung.bells[id]! : null;
    // It rang when its bulbs went up from where cooling left them.
    const rang = lit !== null && lit > (before?.bells[id] ?? 0);
    return { id, name: roomName(id), bell: lit, kind: bellKind(view, id), raided: raids.get(id) ?? null, quiet: rang && crooks.length === 0, crooks };
  };
  const floors = bankLayout(view.rooms, "wide").storeys.flatMap((s) => (s.rooms.length ? [s.rooms.map(room)] : []));
  const card = inRound(view, "eventFlipped", round)[0]?.card ?? null;
  const resolved = inRound(view, "roundResolved", round)[0];
  return { round, floors, card, taken: resolved?.taken ?? 0, missing: resolved?.missing ?? 0, mine: ownGrab(view, round) };
}
