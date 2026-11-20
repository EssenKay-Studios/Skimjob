// "This round"'s recap (design §15.6): what one resolved round did, as very short lines, from the
// player's own view only (design §18). Public lines first (raids, Wanted, Rooftop cooling, the public
// marks of powers, anonymous purchases), the same for everyone and never naming who; then the
// "Only you" lines from your own case file (your cameras, your power, your perks). Where your own line
// and a public line are about the same thing, only yours shows (design §11.1 "Seeing powers used").
// Room, role and perk names come from the engine's text helpers; longer detail stays on the case board.
import type { InfoRef, PerkId, RecapTipId, RoleId, RoomId } from "@skimjob/content";
import { perkName, powerOf, roleName, roomName, the, type CaseFileEvent, type PerkUse, type PlayerId, type PlayerView, type PublicEvent } from "@skimjob/engine";
import { jobOf, namesOf, setupOf } from "./hud";

/** The little scene a line carries (art/RecapArt.tsx): a room's own interior for the room kinds, else the perk's, role's or event's drawing. */
export type RecapArt = "raid" | "wanted" | "cool" | "cut" | "reopen" | "hidden" | "perk" | "camera" | "offline" | "tip" | "role";

/** Whose "Only you" line it is: your cameras, your role's power, your perk, or something said only to you. */
export type RecapOnly = "cameras" | "power" | "perk" | "you";

export interface RecapLine {
  /** Stable within the round (a React key). */
  readonly id: string;
  /** A few words. */
  readonly text: string;
  readonly art: RecapArt;
  /** art "role": the role whose icon it is; art "camera": a Lookout's feed shows its binoculars. */
  readonly role?: RoleId;
  /** art "perk": the perk whose drawing it is. */
  readonly perk?: PerkId;
  /** The room the scene shows (raid, cut, reopen, hidden, cool, camera, offline; behind a power's card, the room it acted on). */
  readonly room?: RoomId;
  /** Before → after: Wanted's stars (art "wanted"), or a cooled bell's lit bulbs (art "cool"). */
  readonly from?: number;
  readonly to?: number;
  /** art "camera" from Security: the coins taken in the watched room. */
  readonly taken?: number;
  /** Players the line names, drawn as small avatars (in the camera's frame for the camera kinds). */
  readonly players?: readonly PlayerId[];
  /** Why it happened: the rule behind it, for the line's InfoTip (design §15.6 "Info on everything"). Never who. */
  readonly info: InfoRef;
  /** Private to you (the "Only you" band); absent on a public line. */
  readonly only?: RecapOnly;
}

/** The one quiet line of a round with nothing to list. */
export const QUIET_ROUND = "A quiet round: nothing to report.";

/** The latest round resolved, or null before the first. */
export function recapRound(view: PlayerView): number | null {
  let round: number | null = null;
  for (const { event: e } of view.ledger) if (e.type === "roundResolved") round = e.round;
  return round;
}

const coins = (n: number) => `${n} ${n === 1 ? "coin" : "coins"}`;
const list = (xs: readonly string[]) => (xs.length === 0 ? "nobody" : xs.join(", "));
const times = (n: number) => (n === 1 ? "" : n === 2 ? " twice" : n === 3 ? " three times" : ` ${n} times`);

/** design §15.6: `round`'s recap lines for `view`'s seat; empty when nothing happened (show `QUIET_ROUND`). */
export function recapOf(view: PlayerView, round: number): RecapLine[] {
  const me = view.me.id;
  const name = namesOf(view);
  const pub = view.ledger.map((l) => l.event);
  const at = <T extends PublicEvent["type"]>(type: T, r = round) => pub.flatMap((e) => (e.type === type && "round" in e && e.round === r ? [e as Extract<PublicEvent, { type: T }>] : []));
  // Your own case file only (it never holds another player's private event; the filter keeps it so).
  const mine = view.caseFile.flatMap(({ event: e }) => ("player" in e && e.player === me ? [e] : []));
  const own = <T extends CaseFileEvent["type"]>(type: T, r = round) => mine.flatMap((e) => (e.type === type && "round" in e && e.round === r ? [e as Extract<CaseFileEvent, { type: T }>] : []));
  const abilities = own("abilityResolved").map((e) => e.ability);
  const bought = own("perkBought").map((e) => e.perk);
  const boughtBefore = own("perkBought", round - 1).map((e) => e.perk);
  const used = (kind: string, room: RoomId) => abilities.some((a) => a.kind === kind && "room" in a && a.room === room);
  const out: RecapLine[] = [];
  const mineOut: RecapLine[] = [];
  const { alarm } = jobOf(view);
  const why = (id: RecapTipId): InfoRef => ({ kind: "recap", id, alarm });
  const role = view.me.role;

  // design §5.3, §5.4: raids, then Wanted after them.
  const raids = at("roomRaided");
  for (const r of raids) out.push({ id: `raid.${r.room}`, art: "raid", room: r.room, info: why("raid"), text: `${roomName(r.room)} raided: ${coins(r.seized)} seized` });
  const [first, last] = [raids[0], raids.at(-1)];
  if (first && last) out.push({ id: "wanted", art: "wanted", info: why("wanted"), from: first.wanted - 1, to: last.wanted, text: `Wanted up to ${last.wanted}` });

  // design §5.6: every open bell drops 1 bulb (never below 0); a room that dropped further was cooled from the
  // Rooftop. Only rooms whose bell is public both times: a raided room (its bell is off) and a hidden bell are
  // left out, and nothing is said when there was nothing to cool. No cooling after a bust (no bellsCooled).
  const rung = at("bellsRung")[0];
  const cooled = at("bellsCooled")[0];
  if (rung && cooled)
    for (const [room, after] of Object.entries(cooled.bells)) {
      const before = rung.bells[room];
      if (before === undefined) continue;
      const by = Math.max(0, before - 1) - after;
      if (by > 0) out.push({ id: `cool.${room}`, art: "cool", room, info: why("cool"), from: before, to: after, text: `Rooftop cooled ${the(room)}${times(by)}` });
    }

  // design §11.1 "Where a power shows": a power cut, a hidden bell and a reopened room are public, never who.
  // Your own cut (an Electrician's, or your Blackout perk, set last round) replaces the public line.
  for (const { room } of at("powerCut")) {
    const byPower = own("abilityResolved", round - 1).some((e) => e.ability.kind === "blackout" && e.ability.room === room);
    const byPerk = boughtBefore.some((p) => p.kind === "blackout" && p.room === room);
    if (byPower) mineOut.push({ id: `cut.${room}`, art: "cut", room, only: "power", info: { kind: "role", id: role }, text: `Your power cut in ${the(room)}` });
    else if (byPerk) mineOut.push({ id: `cut.${room}`, art: "cut", room, only: "perk", info: { kind: "perk", id: "blackout" }, text: `Your blackout in ${the(room)}` });
    else out.push({ id: `cut.${room}`, art: "cut", room, info: why("cut"), text: `Power cut in ${the(room)}` });
  }
  for (const room of rung?.hidden ?? []) if (!used("hide", room)) out.push({ id: `hidden.${room}`, art: "hidden", room, info: why("hidden"), text: `Bell hidden in ${the(room)}` });
  for (const { room } of at("roomReopened")) if (!used("reopen", room)) out.push({ id: `reopen.${room}`, art: "reopen", room, info: why("reopen"), text: `${roomName(room)} reopens next round` });

  // design §12: purchases are logged without a name; your own purchase shows as your line instead.
  const yours = new Set(bought.map((p) => p.kind));
  at("perkSold").forEach((s, i) => {
    if (yours.delete(s.perk)) return;
    out.push({ id: `sold.${i}`, art: "perk", perk: s.perk, info: { kind: "perk", id: s.perk }, text: `Someone bought ${perkName(s.perk)}` });
  });

  // Only you. design §3.4: your cameras (who was there and the coins taken), or offline.
  for (const w of own("roomWatched")) {
    const only: RecapOnly = w.source === "security" ? "cameras" : w.source === "lookout" ? "power" : "perk";
    const info: InfoRef = w.source === "security" ? why("security") : w.source === "lookout" ? { kind: "role", id: "lookout" } : { kind: "perk", id: "tail" };
    const base = { id: `watch.${w.source}.${w.room}`, room: w.room, only, info, ...(w.source === "lookout" && { role: "lookout" as RoleId }) };
    // design §11.1 Lookout, §12 Tail: one more room's feed; offline when it was dark.
    const who = w.source === "security" ? "Cameras" : w.source === "lookout" ? "Lookout" : "Tail";
    if (w.offline) mineOut.push({ ...base, art: "offline", text: w.source === "security" ? `Cameras offline in ${the(w.room)}` : `${who}: ${the(w.room)} was dark` });
    else
      mineOut.push({
        ...base,
        art: "camera",
        players: w.seen,
        ...(w.taken !== undefined && { taken: w.taken }),
        text: `${who}: ${list(w.seen.map(name))} in ${the(w.room)}${w.taken === undefined ? "" : `, ${w.taken} taken`}`,
      });
  }

  // design §11.1: your role's power, the round it acted or answered.
  const power = (id: string, text: string, more: Partial<RecapLine> = {}): RecapLine => ({ id, art: "role", role, only: "power", info: { kind: "role", id: role }, text, ...more });
  for (const a of abilities) {
    if (a.kind === "lookout") continue; // its feeds are the lines above
    if (a.kind === "hide") mineOut.push(power(`hide.${a.room}`, a.bulbs === null ? `You hid ${the(a.room)}'s bell; it was raided` : `You hid ${the(a.room)}'s bell: really ${a.bulbs} lit`, { room: a.room }));
    if (a.kind === "blackout") mineOut.push(power(`blackout.${a.room}`, `Cutting the power in ${the(a.room)} next round`, { room: a.room }));
    if (a.kind === "absolve") mineOut.push(power(`absolve.${a.target}`, a.taken === null ? `You absolved ${name(a.target)}: the bust came first` : `You absolved ${name(a.target)}: ${coins(a.taken)} set aside`, { players: [a.target] }));
    if (a.kind === "ring") mineOut.push(power(`ring.${a.room}`, `Your tip-off rang ${the(a.room)}`, { room: a.room }));
    if (a.kind === "reopen") mineOut.push(power(`reopen.${a.room}`, `You tore the tape off ${the(a.room)}`, { room: a.room }));
    if (a.kind === "audit") mineOut.push(power(`audit.${a.room}`, `Audit: ${coins(a.duffel)} to the duffel from ${the(a.room)}, round ${a.round}`, { room: a.room }));
    if (a.kind === "detect") mineOut.push(power(`detect.${a.target}`, `${name(a.target)} grabbed ${coins(a.grabbed)} in round ${a.round}`, { players: [a.target] }));
  }
  // design §11.4: another copy did it first; the use isn't spent.
  own("abilityAlreadyDone").forEach((_, i) => mineOut.push(power(`done.${i}`, "Already done by another copy: not spent", { info: why("alreadyDone") })));

  // design §5.2, §12: what made your own grab quieter (Soft shoes, bought last round, ring nothing; else the Locksmith's muffle).
  const grab = own("coinsGrabbed")[0];
  const took = grab ? grab.duffel + grab.pocket + grab.seized : 0;
  const muffle = powerOf({ contentOverrides: setupOf(view)?.contentOverrides ?? null }, role);
  if (took > 0 && boughtBefore.some((p) => p.kind === "softShoes")) mineOut.push({ id: "shoes", art: "perk", perk: "softShoes", only: "perk", info: { kind: "perk", id: "softShoes" }, text: "Soft shoes: your grab rang nothing" });
  else if (took > 0 && muffle?.kind === "muffle") mineOut.push(power("muffle", `Your grab rang ${muffle.fewerRings} fewer`));

  // design §12: the perk you bought this round, and what it is set to do.
  for (const p of bought) mineOut.push(perkLine(p, name));

  // design §11.1 Priest, §13 Inside tip: told only to you.
  for (const s of own("sinsAbsolved")) mineOut.push({ id: "absolved", art: "role", role: "priest", only: "you", info: why("absolved"), text: `Your sins were absolved: ${coins(s.taken)} taken` });
  for (const t of own("insideTip")) mineOut.push({ id: `tip.${t.subject}`, art: "tip", only: "you", players: [t.subject], info: why("insideTip"), text: `Inside tip: ${name(t.subject)} is the ${roleName(t.role)}` });

  return [...out, ...mineOut];
}

function perkLine(p: PerkUse, name: (p: PlayerId) => string): RecapLine {
  const line = (text: string, extra: Partial<RecapLine> = {}): RecapLine => ({ id: `perk.${p.kind}`, art: "perk", perk: p.kind, only: "perk", info: { kind: "perk", id: p.kind }, text, ...extra });
  switch (p.kind) {
    case "tail":
      return line(`Tail on ${the(p.room)} next round`);
    case "ballot":
      return line(`You'll see ${name(p.target)}'s next vote`, { players: [p.target] });
    case "softShoes":
      return line("Soft shoes on for next round");
    case "blackout":
      return line(`Blackout: ${the(p.room)} dark next round`);
    case "bail":
      return line("Bail held for a shakedown");
    case "plantEvidence":
      // On the watched room's feeds: the scene is that room's camera, with the planted player in it.
      return line(`Planted ${name(p.target)} on ${the(p.room)}'s feeds`, { art: "camera", room: p.room, players: [p.target] });
    default: {
      const never: never = p;
      return never;
    }
  }
}
