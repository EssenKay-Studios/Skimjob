// Perks for bots: what a bot buys on the black market, and its Bail choice.
// Bot settings, not game rules. design §9.6, §12, §19.3
//
// A bot buys at most one perk a round, as it submits its move, with its
// personality's `shop` chance, when its stash covers the cost and it will use
// the perk's effect. A perk comes out of the stash (design §12), so the
// team-minded buy none while the whole crew is on course to win together (§8.2).
// - Tail: the richest open room, once coins have gone missing.
// - Check ballot: never (bots don't read others' ballots).
// - Soft shoes: when silence would let it take at least their price in coins its own rings forbid now.
// - Blackout: when it skims, the richest open room for next round, where it then goes (bot.ts).
// - Bail: when it holds none and would still hold more above the share than the Bail costs.
// - Plant evidence: when it skims, the crew's top public suspect into its own room's feeds, unless they are dark.
import type { PerkId } from "@skimjob/content";
import { roomDef, type Move, type PerkUse, type PlayerCommand, type PlayerView } from "@skimjob/engine";
import type { Personality } from "./personalities";
import type { Random } from "./bot";
import { ofType } from "./read";
import { publicSuspicion } from "./claims";
import { jobThisRound, openRooms, quietGrab, raids, richestOpen } from "./alarm";
import { crewWinOn } from "./forecast";

/** The use of `perk` (at `cost` coins) that fits `move`, or null when the bot doesn't want it. */
function wanted(view: PlayerView, perk: PerkId, cost: number, move: Move): PerkUse | null {
  const me = view.me.id;
  const job = jobThisRound(view);
  const room = richestOpen(view, job);
  switch (perk) {
    case "tail":
      // design §7.4: an extra sighting is worth a coin only once someone is skimming.
      return room !== undefined && view.honesty.reached < view.honesty.taken ? { kind: "tail", room } : null;
    case "ballot":
      return null;
    case "softShoes": {
      // design §5.2, §12: the coins its own rings keep it from taking in a room (all of them where even one would raid).
      // ponytail: read off this round's bells, though the shoes are worn next round, a bulb cooler; forecast the bells if this buys too often.
      const forbidden = (r: string) => roomDef(job, r).coins - (raids(view, job, r, 1) ? 0 : quietGrab(view, job, r, roomDef(job, r).coins));
      return openRooms(view).some((r) => forbidden(r) >= cost) ? { kind: "softShoes" } : null;
    }
    case "blackout":
      return move.pocket > 0 && room !== undefined ? { kind: "blackout", room } : null;
    case "bail":
      // design §9.6: it protects what the bot holds above the share; worth it when that is more than it costs.
      return !view.me.roleState.bail && view.me.stash - view.share - cost > cost ? { kind: "bail" } : null;
    case "plantEvidence": {
      // design §12: the planted player shows on the room's feeds, and a dark room has none.
      if (move.pocket === 0 || view.dark.includes(move.room)) return null;
      const top = [...publicSuspicion(view)].filter(([id]) => id !== me).sort((a, b) => b[1] - a[1])[0];
      return top === undefined ? null : { kind: "plantEvidence", target: top[0], room: move.room };
    }
  }
}

/** The perk to buy with this round's `move`: the dearest of this game's three it wants and can pay for. design §12 */
export function buyPerk(view: PlayerView, p: Personality, random: Random, move: Move): PlayerCommand[] {
  if (view.phase.kind !== "planning" || ofType(view.caseFile, "perkBought").some((e) => e.round === view.round)) return [];
  if (random() >= p.shop) return [];
  // design §8.2: a perk buyer ends below the share and out of the crew's joint win.
  if (crewWinOn(view) && random() < p.teamSpirit) return [];
  for (const { perk, cost } of [...view.shop].sort((a, b) => b.cost - a.cost)) {
    if (cost > view.me.stash) continue;
    const use = wanted(view, perk, cost, move);
    if (use) return [{ type: "buyPerk", player: view.me.id, perk: use }];
  }
  return [];
}

/**
 * design §9.6: the target of the shakedown waiting for its Bail choice, holding
 * Bail, uses it when the shakedown would take at least the personality's
 * `bailAt` coins; it answers once.
 */
export function bailChoice(view: PlayerView, p: Personality, random: Random): PlayerCommand[] {
  const phase = view.phase;
  if (phase.kind !== "shakedownPending" || phase.target !== view.me.id || !view.me.roleState.bail) return [];
  if (ofType(view.caseFile, "bailChosen").some((e) => e.meetingId === phase.meetingId)) return [];
  const loss = Math.max(0, view.me.stash - view.share);
  const use = random() < p.noise ? random() < 0.5 : loss >= p.bailAt;
  return [{ type: "chooseBail", player: view.me.id, use }];
}
