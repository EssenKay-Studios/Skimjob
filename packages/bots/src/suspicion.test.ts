// The bots' suspicion is the case board's liar score, over real (scripted)
// engine games read through viewFor only. design §15.4, §19.3
import { describe, expect, it } from "vitest";
import { caseData, liarOf, viewFor, type GameState, type PlayerId } from "@skimjob/engine";
import { mostSuspicious, suspicion } from "./suspicion";
import { closeAlibi, game, round, run } from "./testkit";

const scoresOf = (s: GameState, viewer: PlayerId) => suspicion(viewFor(s, viewer));

describe("suspicion is the board's liar score — design §15.4, §19.3", () => {
  it("starts at zero for everyone else", () => {
    expect([...scoresOf(game(3), "ana")].sort()).toEqual([
      ["ben", 0],
      ["carl", 0],
    ]);
  });

  it("an alibi that contradicts my own sighting is one ⚠, one point — design §15.4 Seen elsewhere", () => {
    // Ana and Ben were both in the Vault; Ben claims the Rooftop (a Lobby claim would show to all now: its bell stayed dark).
    const s = round(game(3), { ana: { room: "vault" }, ben: { room: "vault", pocket: 4, alibi: "rooftop" }, carl: { room: "office" } });
    const scores = scoresOf(s, "ana");
    expect(scores.get("ben")).toBeGreaterThanOrEqual(1);
    expect(scores.get("carl")).toBe(0);
    expect(mostSuspicious(scores)?.player).toBe("ben");
    // Carl saw nothing, so the same lie fools him.
    expect(scoresOf(s, "carl").get("ben")).toBe(0);
  });

  it("matches the board exactly: same points, same most likely liar", () => {
    const s = round(game(4), {
      ana: { room: "security", watch: "vault" },
      ben: { room: "vault", alibi: "office" },
      carl: { room: "lobby", alibi: "vault" },
      dee: { room: "office" },
    });
    const view = viewFor(s, "ana");
    const board = caseData(view);
    expect(Object.fromEntries(suspicion(view))).toEqual(Object.fromEntries(board.scores.map((x) => [x.player, x.points])));
    expect(mostSuspicious(suspicion(view))?.player).toBe(liarOf(board)?.player);
  });

  it("its own trust marks count: Liar +1, Trusted −1 — design §10.3, §15.4", () => {
    const s = closeAlibi(round(game(3), { ana: { room: "office" }, ben: { room: "vault" }, carl: { room: "lobby" } }));
    const marked = run(s, { type: "markAlibi", player: "ana", round: 1, target: "ben", mark: "liar" }, { type: "markAlibi", player: "ana", round: 1, target: "carl", mark: "trusted" });
    const scores = scoresOf(marked, "ana");
    expect([scores.get("ben"), scores.get("carl")]).toEqual([1, -1]);
    // Secret to the marker: nobody else's suspicion moves.
    expect(scoresOf(marked, "ben").get("carl")).toBe(0);
  });
});
