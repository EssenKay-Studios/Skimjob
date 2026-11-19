// The role card at the start of a game (owner, 19 Nov; design §15.6): your role card opens by
// itself once per game on this device, before anything else, while Tips are on. Closed, it
// stays in the Crew panel as before.
import { useState } from "react";
import type { PlayerView } from "@skimjob/engine";
import type { Me } from "../api";
import { heldByMeeting, loadSeen, saveSeen } from "./teaching";

/** Where this device keeps that the role card of one game was shown to one player. */
export const roleIntroKey = (gameId: string, player: string) => `skimjob.roleIntro.${gameId}.${player}`;

/** The role card is due: Tips on, not shown yet in this game, the game running and no meeting owning the screen. */
export const roleIntroDue = (view: PlayerView, tips: boolean, shown: boolean): boolean =>
  tips && !shown && view.phase.kind !== "ended" && view.phase.kind !== "aborted" && !heldByMeeting(view);

export interface RoleIntro {
  readonly open: boolean;
  readonly close: () => void;
}

export function useRoleIntro(gameId: string, view: PlayerView | null, me: Me | null, held: boolean): RoleIntro {
  const key = view ? roleIntroKey(gameId, view.me.id) : null;
  const [closed, setClosed] = useState<string | null>(null);
  const shown = key === null || closed === key || loadSeen(key, ["shown"]).has("shown");
  return {
    open: view !== null && me !== null && !held && roleIntroDue(view, me.tips, shown),
    close: () => {
      if (!key) return;
      saveSeen(key, new Set(["shown"]));
      setClosed(key);
    },
  };
}
