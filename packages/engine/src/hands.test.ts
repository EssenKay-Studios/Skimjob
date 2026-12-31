// Hired hands. core §8
import { describe, expect, it } from "vitest";
import { createGame } from "./setup";
import { all, coinsInGame, config, last, move, play, refusal, reveal, run, timeout, vote } from "./play.testkit";
import type { ContentOverrides } from "./types";

const crew = (players: number, o?: ContentOverrides) => createGame(config(players, o));

describe("hired hands — core §8", () => {
  it("2 each with 3 players, 1 with 4 or 5, none from 6 (core §2)", () => {
    expect([3, 4, 5, 6, 14].map((n) => crew(n).players.p0?.hands)).toEqual([2, 1, 1, 0, 0]);
  });

  it("every one is placed in an open room, the player's own room too", () => {
    const s = crew(3);
    expect(refusal(s, move("p0", ["vault", 0, ["vault"]]))).toMatch(/each of your 2 hired hands/);
    expect(refusal(s, move("p0", ["vault", 0, ["vault", "vault", "vault"]]))).toMatch(/each of your 2/);
    expect(refusal(s, move("p0", ["vault", 0, ["vault", "nowhere"]]))).toMatch(/not in this game/);
    expect(run(s, move("p0", ["vault", 0, ["vault", "rooftop"]])).moves.p0?.hands).toEqual(["vault", "rooftop"]);
    // With none to place, `hands` may be left out.
    expect(run(crew(6), { type: "submitMove", player: "p0", move: { room: "vault", pocket: 0 } }).moves.p0?.hands).toEqual([]);
  });

  it("a hand is a body: it counts and lights a bulb, but takes no coins and isn't told apart", () => {
    const s = reveal(crew(3), [["lobby", 0, ["vault", "vault"]], ["office", 0, ["vault", "rooftop"]], ["security", 0, ["lobby", "rooftop"]]]);
    const shown = last(s, "roundRevealed");
    expect(shown.headCounts).toEqual({ vault: 3, office: 1, lobby: 2, security: 1, rooftop: 2 });
    expect(shown.bells).toEqual({ vault: 3, office: 1, lobby: 2, security: 1 });
    expect(Object.keys(shown.alibis)).toEqual(["p0", "p1", "p2"]);
    expect(shown.handIns).toEqual({ p0: 1, p1: 2, p2: 0 });
    // Security's cameras don't show them. core §4
    expect(last(s, "roomWatched")).toMatchObject({ room: "vault", seen: [] });
    // Two on the Rooftop cool every bell by 1 + 2. core §5.4
    expect(vote(s).bells).toEqual({ vault: 0, office: 0, lobby: 0, security: 0 });
  });

  it("a missed move puts them on the Rooftop too", () => {
    const s = timeout(run(crew(3), move("p0", ["vault", 0, ["office", "office"]])));
    expect(s.moves.p1).toEqual({ room: "rooftop", pocket: 0, hands: ["rooftop", "rooftop"] });
  });

  it("arrested in a raid, one sits out the next round, then returns; only its player is told", () => {
    // 2 bulbs: p0's two hands and p1's one raid the Lobby.
    let s = play(crew(3, { alarm: { bulbs: 2, coolPerRound: 9, bustStars: 9 } }), [
      ["office", 0, ["lobby", "lobby"]],
      ["vault", 0, ["lobby", "rooftop"]],
      ["rooftop", 0, ["rooftop", "rooftop"]],
    ]);
    expect(last(s, "roomRaided")).toMatchObject({ room: "lobby", players: [], lost: 0, wanted: 1 });
    expect(all(s, "handsArrested").map((e) => [e.visibility, e.count])).toEqual([
      [{ kind: "private", player: "p0" }, 2],
      [{ kind: "private", player: "p1" }, 1],
    ]);
    const hands = () => ["p0", "p1", "p2"].map((id) => s.players[id]?.hands);
    expect([s.round, hands()]).toEqual([2, [0, 1, 2]]);
    s = play(s, ["office", ["vault", 0, ["rooftop"]], ["rooftop", 0, ["rooftop", "rooftop"]]]);
    expect([s.round, hands()]).toEqual([3, [2, 2, 2]]);
    expect(coinsInGame(s)).toBe(48);
  });
});
