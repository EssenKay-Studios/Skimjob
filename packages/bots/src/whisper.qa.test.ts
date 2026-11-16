// QA for bot-to-bot whispers (Talking bots 8/10, #352; design §15.2, §19.3):
// player-count boundaries, determinism, who a whisper may name, whispers that
// don't apply, and that a bot that heard nothing plays exactly as before.
import { describe, expect, it } from "vitest";
import { viewFor, type GameState, type PlayerView } from "@skimjob/engine";
import { botRandom, createBot } from "./bot";
import { PERSONALITIES, type Personality } from "./personalities";
import { SUSPICION_WEIGHTS } from "./suspicion";
import { closeResult, game, round } from "./testkit";
import { opinionOf, whisperFor, whisperText, type Heard, type Whisper } from "./whisper";

const ALL = Object.values(PERSONALITIES) as Personality[];
const LIAR: Personality = { ...PERSONALITIES.greedy, lie: 1, teamSpirit: 0 };

/** Planning round 3 of an n-player game; everyone is in the Vault both rounds. */
function crowded(n: number): GameState {
  let s = game(n);
  const plan = Object.fromEntries(s.config.players.map((p) => [p.id, { room: "vault" }]));
  for (let r = 1; r <= 2; r++) s = round(s, plan);
  return closeResult(s);
}
const sample = (view: PlayerView, p: Personality, to: string) =>
  Array.from({ length: 60 }, (_, i) => whisperFor(view, p, botRandom(`qa${i}`), to)).filter((w): w is Whisper => w !== null);

describe("whisperFor at the player-count boundaries (design §19.3)", () => {
  for (const n of [3, 12]) {
    it(`${n} players: names only other seated players, never the sender or the receiver`, () => {
      const state = crowded(n);
      const ids = state.config.players.map((p) => p.id);
      const [me, to] = [ids[0]!, ids[n - 1]!];
      const view = viewFor(state, me);
      for (const p of [...ALL, LIAR]) {
        const said = sample(view, p, to);
        expect(said.some((w) => w.kind === "seen")).toBe(true);
        for (const w of said) {
          expect(w.round).toBe(3);
          if (w.kind !== "room") expect(ids.filter((id) => id !== me && id !== to)).toContain(w.player);
          if (w.kind !== "distrust") expect(view.rooms).toContain(w.room);
          expect(whisperText(view, w)).not.toMatch(/undefined|null/);
        }
      }
    });
  }

  it("3 players, the only one seen last round is the receiver: no sighting to pass on", () => {
    let s = game(3);
    for (let r = 1; r <= 2; r++) s = round(s, { ana: { room: "vault" }, ben: { room: "vault" }, carl: { room: "office" } });
    const view = viewFor(closeResult(s), "ana");
    const said = sample(view, PERSONALITIES.honest, "ben");
    expect(said.length).toBeGreaterThan(0);
    expect(said.some((w) => w.kind === "seen")).toBe(false);
  });

  it("round 1: nothing seen yet, so never a sighting", () => {
    const view = viewFor(game(4), "ana");
    for (const p of [...ALL, LIAR]) expect(sample(view, p, "ben").some((w) => w.kind === "seen")).toBe(false);
  });
});

describe("whispers are deterministic (engine rule: same seed, same game)", () => {
  it("the same view, personality and seed give the same whisper", () => {
    const view = viewFor(crowded(5), "ana");
    for (const p of ALL) {
      for (let i = 0; i < 10; i++) expect(whisperFor(view, p, botRandom(`d${i}`), "ben")).toEqual(whisperFor(view, p, botRandom(`d${i}`), "ben"));
    }
  });

  it("opinionOf is pure: the same input twice gives the same opinion", () => {
    const view = viewFor(crowded(5), "carl");
    const heard: Heard[] = [
      { from: "ana", whisper: { kind: "distrust", round: 3, player: "dee" } },
      { from: "ben", whisper: { kind: "seen", round: 3, player: "eve", room: "office" } },
      { from: "dee", whisper: { kind: "room", round: 3, room: "lobby" } },
    ];
    for (const p of ALL) expect(opinionOf(view, p, heard)).toEqual(opinionOf(view, p, heard));
  });
});

describe("whispers that don't apply change nothing (design §19.3)", () => {
  const view = viewFor(crowded(4), "carl");

  it("a warning about the receiver itself is ignored", () => {
    for (const p of ALL) expect(opinionOf(view, p, [{ from: "ana", whisper: { kind: "distrust", round: 3, player: "carl" } }]).suspicion.size).toBe(0);
  });

  it("a stale room suggestion leaves the bot's play exactly as with nothing heard", () => {
    const stale: Heard[] = [{ from: "ana", whisper: { kind: "room", round: 2, room: "lobby" } }];
    for (const p of ALL) {
      for (let i = 0; i < 20; i++) {
        const plain = createBot({ player: "carl", personality: p, seed: `s${i}`, crewSeed: "crew" }).act(view);
        expect(createBot({ player: "carl", personality: p, seed: `s${i}`, crewSeed: "crew", heard: [] }).act(view)).toEqual(plain);
        expect(createBot({ player: "carl", personality: p, seed: `s${i}`, crewSeed: "crew", heard: stale }).act(view)).toEqual(plain);
      }
    }
  });

  it("a caught lie counts in full however little the receiver trusts anyone", () => {
    // Carl was in the Vault with everyone in round 2: "Dee was in the Office" is a lie he can catch.
    const lie: Heard = { from: "ana", whisper: { kind: "seen", round: 3, player: "dee", room: "office" } };
    for (const p of ALL) expect(opinionOf(view, p, [lie]).suspicion.get("ana")).toBe(SUSPICION_WEIGHTS.lie);
  });

  it("warnings from several senders add up", () => {
    const one = opinionOf(view, PERSONALITIES.honest, [{ from: "ana", whisper: { kind: "distrust", round: 3, player: "dee" } }]).suspicion.get("dee")!;
    const two = opinionOf(view, PERSONALITIES.honest, [
      { from: "ana", whisper: { kind: "distrust", round: 3, player: "dee" } },
      { from: "ben", whisper: { kind: "distrust", round: 3, player: "dee" } },
    ]).suspicion.get("dee")!;
    expect(one).toBeGreaterThan(0);
    expect(two).toBeCloseTo(one * 2);
  });
});
