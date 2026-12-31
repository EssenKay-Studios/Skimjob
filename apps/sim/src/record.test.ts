// Flattening a finished game for the measures. core §3.4, §6
import { describe, expect, it } from "vitest";
import { createGame, handleCommand, type ContentOverrides, type GameState } from "@skimjob/engine";
import { recordGame } from "./record";
import { runOne } from "./run";
import { parseSimArgs } from "./args";

const IDS = ["p0", "p1", "p2", "p3", "p4", "p5"];
type Turn = { room: string; pocket?: number; alibi?: string; vote?: string };

/** A 6-player game (no hired hands), one entry a round; whoever is left out hands in the Lobby's coin. */
function play(rounds: readonly Readonly<Record<string, Turn>>[], contentOverrides: ContentOverrides): GameState {
  let s = createGame({ seed: "record", players: IDS.map((id) => ({ id, name: id, isBot: true })), job: "bank", contentOverrides });
  const send = (command: unknown) => {
    const r = handleCommand(s, command);
    if (!r.ok) throw new Error(r.reason);
    s = r.state;
  };
  for (const turns of rounds) {
    const { round } = s;
    const turn = (id: string): Turn => turns[id] ?? { room: "lobby" };
    for (const player of IDS) send({ type: "submitMove", player, move: { room: turn(player).room, pocket: turn(player).pocket ?? 0 } });
    for (const player of IDS) send({ type: "postAlibi", player, round, room: turn(player).alibi ?? turn(player).room });
    if (s.phase.kind === "vote") for (const player of IDS.filter((id) => !s.raided.includes(id))) send({ type: "castVote", player, round, target: turn(player).vote ?? null });
  }
  return s;
}
const crew = ["greedy", "light", "careful", "careful", "careful", "careful"] as const;

describe("recordGame — a scripted game", () => {
  // Round 1: p0 skims 2 in the Vault and gets away; p1 votes wrongly. Round 2: p0 skims 2 and p1 catches it. Round 3: nobody takes a coin.
  const skim: Turn = { room: "vault", pocket: 2, alibi: "lobby" };
  const idle = Object.fromEntries(IDS.map((id) => [id, { room: "rooftop" }]));
  const state = play([{ p0: skim, p1: { room: "lobby", vote: "p2" } }, { p0: skim, p1: { room: "lobby", vote: "p0" } }, idle], { alarm: { bulbs: 20 } });
  const rec = recordGame(state, crew);

  it("records the ending, the votes and honesty", () => {
    expect(rec).toMatchObject({ seed: "record", players: 6, endedBy: "nobodyTook", rounds: 3, raids: 0, votes: 2, wrongVotes: 1, belowLine: false, winners: ["p0"] });
    expect(rec.honesty).toBe(12 / 16);
  });

  it("records what each seat pocketed and what it kept", () => {
    expect(rec.playerRecords[0]).toMatchObject({ id: "p0", style: "greedy", pocketed: 4, kept: 2, total: 4, winner: true });
    expect(rec.playerRecords[1]).toMatchObject({ style: "light", pocketed: 0, kept: 0, total: 3, winner: false });
  });

  it("refuses a game that isn't over", () => {
    expect(() => recordGame(play([{}], { alarm: { bulbs: 20 } }), crew)).toThrow(/isn't over/);
  });
});

describe("recordGame — other endings", () => {
  it("a bust with nobody on the Rooftop: no winner, and its coins count as neither taken nor pocketed — core §5.3", () => {
    const rec = recordGame(play([{ p0: { room: "vault", pocket: 3, alibi: "security" } }], { alarm: { bulbs: 2, bustStars: 1 } }), crew);
    expect(rec).toMatchObject({ endedBy: "bust", raids: 1, honesty: 1, winners: [] });
    expect(rec.playerRecords[0]).toMatchObject({ pocketed: 0, kept: 0 });
  });

  it("honesty below the game's own line — core §6.2", () => {
    const skims = Object.fromEntries(IDS.map((id) => [id, { room: "lobby", pocket: 1, alibi: "rooftop" }]));
    const idle = Object.fromEntries(IDS.map((id) => [id, { room: "rooftop" }]));
    expect(recordGame(play([skims, idle], { alarm: { bulbs: 20 } }), crew)).toMatchObject({ honesty: 0, belowLine: true, winners: [] });
    expect(recordGame(play([skims, idle], { alarm: { bulbs: 20 }, honestyLine: 0 }), crew).belowLine).toBe(false);
  });
});

describe("recordGame — bot games", () => {
  it("the seats' pocketed coins are the coins honesty is short of", () => {
    const o = parseSimArgs([]);
    if (o.kind !== "run") throw new Error("bad args");
    for (const n of [3, 5, 9, 14]) {
      const rec = runOne(o.options, n, 0);
      expect(rec.rejections).toBe(0);
      expect(rec.playerRecords).toHaveLength(n);
      const pocketed = rec.playerRecords.reduce((sum, p) => sum + p.pocketed, 0);
      expect(pocketed > 0).toBe(rec.honesty < 1);
      for (const p of rec.playerRecords) expect(p.kept).toBeLessThanOrEqual(p.pocketed);
    }
  });
});
