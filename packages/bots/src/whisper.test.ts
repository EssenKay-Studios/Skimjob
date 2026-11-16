// Bot-to-bot whispers (Talking bots 8/10, #352): what a bot whispers, true or a
// lie by its personality, and how the receiver weighs it by its personality and
// its trust in the sender. design §15.2, §19.3
import { describe, expect, it } from "vitest";
import { roomDef, viewFor, type GameState, type PlayerView } from "@skimjob/engine";
import { botRandom, chooseVote, createBot } from "./bot";
import { PERSONALITIES, type Personality } from "./personalities";
import { jobOf } from "./read";
import { SUSPICION_WEIGHTS } from "./suspicion";
import { closeResult, game, round } from "./testkit";
import { opinionOf, whisperFor, whisperText, type Heard, type Whisper } from "./whisper";

const exact = (base: Personality, change: Partial<Personality> = {}): Personality => ({ ...base, noise: 0, misread: 0, hunch: 0, ...change });
const W = SUSPICION_WEIGHTS;

/**
 * Planning round 3. Ben pockets in the Vault in front of Ana and claims the
 * Lobby, twice; Carl and Dee are in the Office both rounds.
 */
function liar(): GameState {
  let s = game(4);
  for (let r = 1; r <= 2; r++) s = round(s, { ana: { room: "vault" }, ben: { room: "vault", pocket: 3, alibi: "lobby" }, carl: { room: "office" }, dee: { room: "office" } });
  return closeResult(s);
}
const whispers = (view: PlayerView, p: Personality, to: string) =>
  Array.from({ length: 40 }, (_, i) => whisperFor(view, p, botRandom(`w${i}`), to)).filter((w): w is Whisper => w !== null);

describe("what a bot whispers (design §19.3)", () => {
  it("Honest tells the truth: what it saw, its top suspect, the quietest coin room", () => {
    const view = viewFor(liar(), "ana");
    const said = whispers(view, PERSONALITIES.honest, "carl");
    expect(new Set(said.map((w) => w.kind))).toEqual(new Set(["seen", "distrust", "room"]));
    for (const w of said) {
      expect(w.round).toBe(3);
      if (w.kind === "seen") expect(w).toMatchObject({ player: "ben", room: "vault" });
      if (w.kind === "distrust") expect(w.player).toBe("ben");
    }
    expect(new Set(said.flatMap((w) => (w.kind === "room" ? [w.room] : []))).size).toBe(1);
  });

  it("a liar with no team spirit names another room, a player it trusts, the riskiest bell", () => {
    const view = viewFor(liar(), "ana");
    const honestRoom = whispers(view, PERSONALITIES.honest, "carl").find((w) => w.kind === "room");
    const said = whispers(view, exact(PERSONALITIES.greedy, { lie: 1, teamSpirit: 0 }), "carl");
    for (const w of said) {
      if (w.kind === "seen") expect(w).toMatchObject({ player: "ben" }), expect(w.room).not.toBe("vault");
      if (w.kind === "distrust") expect(w.player).not.toBe("ben");
      if (w.kind === "room") expect(w.room).not.toBe(honestRoom?.kind === "room" ? honestRoom.room : null);
    }
    expect(said.some((w) => w.kind === "room")).toBe(true);
  });

  it("never names the player it whispers to, and says nothing outside planning", () => {
    const view = viewFor(liar(), "ana");
    for (const w of whispers(view, PERSONALITIES.honest, "ben")) expect("player" in w ? w.player : null).not.toBe("ben");
    const alibi = viewFor(game(4), "ana");
    expect(whisperFor({ ...alibi, phase: { kind: "alibi", round: 1 } }, PERSONALITIES.honest, botRandom("x"), "ben")).toBeNull();
  });

  it("reads as a plain line with names and room names", () => {
    const view = viewFor(liar(), "ana");
    const vault = roomDef(jobOf(view), "vault").name;
    expect(whisperText(view, { kind: "seen", round: 3, player: "ben", room: "vault" })).toBe(`Last round I saw ben in the ${vault}.`);
    expect(whisperText(view, { kind: "distrust", round: 3, player: "ben" })).toBe("Don't trust ben.");
    expect(whisperText(view, { kind: "room", round: 3, room: "vault" })).toBe(`Try the ${vault} this round.`);
  });
});

describe("how the receiver weighs a whisper (design §19.3)", () => {
  const distrust = (from: string, player: string, round = 1): Heard => ({ from, whisper: { kind: "distrust", round, player } });

  it("a warning raises suspicion by personality: Honest believes most, Greedy little, Random not at all", () => {
    const view = viewFor(game(4), "carl");
    const lift = (p: Personality) => opinionOf(view, p, [distrust("ana", "dee")]).suspicion.get("dee") ?? 0;
    expect(lift(PERSONALITIES.honest)).toBeCloseTo(W.whispered * 0.7);
    expect(lift(PERSONALITIES.greedy)).toBeLessThan(lift(PERSONALITIES.opportunist));
    expect(lift(PERSONALITIES.opportunist)).toBeLessThan(lift(PERSONALITIES.honest));
    expect(lift(PERSONALITIES.random)).toBe(0);
  });

  it("a suspect's word counts for less than a trusted player's", () => {
    const view = viewFor(liar(), "ana");
    const from = (sender: string) => opinionOf(view, PERSONALITIES.honest, [distrust(sender, "dee", 3)]).suspicion.get("dee")!;
    expect(from("ben")).toBeLessThan(from("carl"));
  });

  it("a sighting it knows is false is a lie caught: the sender's suspicion rises, whoever it is", () => {
    // Ana was in the Vault with Ben in round 2; Carl says he saw Ben in the Office.
    const view = viewFor(liar(), "ana");
    const lie: Heard = { from: "carl", whisper: { kind: "seen", round: 3, player: "ben", room: "office" } };
    expect(opinionOf(view, PERSONALITIES.random, [lie]).suspicion.get("carl")).toBe(W.lie);
    // About herself: Carl says he saw Ana in the Office.
    expect(opinionOf(view, PERSONALITIES.random, [{ from: "carl", whisper: { kind: "seen", round: 3, player: "ana", room: "office" } }]).suspicion.get("carl")).toBe(W.lie);
    // A true one changes nothing.
    expect(opinionOf(view, PERSONALITIES.honest, [{ from: "carl", whisper: { kind: "seen", round: 3, player: "ben", room: "vault" } }]).suspicion.size).toBe(0);
  });

  it("a sighting it can't check, against the named player's alibi, makes that player look like a liar", () => {
    // Dee was in the Office; Ana says she saw Ben in the Vault, where Ben claimed the Lobby.
    const view = viewFor(liar(), "dee");
    const tip: Heard = { from: "ana", whisper: { kind: "seen", round: 3, player: "ben", room: "vault" } };
    const honest = opinionOf(view, PERSONALITIES.honest, [tip]).suspicion.get("ben")!;
    expect(honest).toBeGreaterThan(0);
    expect(opinionOf(view, PERSONALITIES.greedy, [tip]).suspicion.get("ben")!).toBeLessThan(honest);
    // Matching the alibi: nothing.
    expect(opinionOf(view, PERSONALITIES.honest, [{ from: "ana", whisper: { kind: "seen", round: 3, player: "ben", room: "lobby" } }]).suspicion.size).toBe(0);
  });

  it("in a blacked-out room it can't check a sighting: it goes by the alibi instead (design §11.1)", () => {
    // Ana's round-2 room went dark: she saw nobody, so "Ben in the Vault" isn't a lie she can catch.
    const real = viewFor(liar(), "ana");
    const dark: PlayerView = {
      ...real,
      caseFile: real.caseFile.map((e) => (e.event.type === "roomSighting" && e.event.round === 2 ? { ...e, event: { ...e.event, others: [] } } : e)),
      ledger: [...real.ledger, { seq: 9999, event: { type: "powerCut", visibility: { kind: "public" }, round: 2, room: "vault" } }],
    };
    const tip: Heard = { from: "carl", whisper: { kind: "seen", round: 3, player: "ben", room: "vault" } };
    const out = opinionOf(dark, PERSONALITIES.honest, [tip]).suspicion;
    expect(out.get("carl")).toBeUndefined();
    expect(out.get("ben")).toBeGreaterThan(0);
  });

  it("a room suggestion counts only in the round it was sent for", () => {
    const view = viewFor(game(4), "carl");
    expect(opinionOf(view, PERSONALITIES.honest, [{ from: "ana", whisper: { kind: "room", round: 1, room: "lobby" } }]).room).toEqual({ room: "lobby", pull: 1 + 3 * 0.7 });
    expect(opinionOf(view, PERSONALITIES.honest, [{ from: "ana", whisper: { kind: "room", round: 0, room: "lobby" } }]).room).toBeNull();
    expect(opinionOf(view, PERSONALITIES.random, [{ from: "ana", whisper: { kind: "room", round: 1, room: "lobby" } }]).room?.pull).toBe(1);
  });
});

describe("a whisper changes the receiver's vote and move (design §19.3)", () => {
  it("two warnings carry Honest to a shakedown it wouldn't have called; Greedy still skips", () => {
    const view = viewFor(game(4), "carl");
    const heard: Heard[] = [
      { from: "ana", whisper: { kind: "distrust", round: 1, player: "dee" } },
      { from: "ben", whisper: { kind: "distrust", round: 1, player: "dee" } },
    ];
    const vote = (p: Personality, h: readonly Heard[]) => chooseVote(view, p, () => 0.5, "crew", opinionOf(view, p, h));
    expect(vote(exact(PERSONALITIES.honest), [])).toEqual({ kind: "skip" });
    expect(vote(exact(PERSONALITIES.honest), heard)).toEqual({ kind: "shakedown", target: "dee" });
    expect(vote(exact(PERSONALITIES.greedy), heard)).toEqual({ kind: "skip" });
  });

  it("a suggested room is picked more often, more so by the trusting", () => {
    const view = viewFor(game(4), "carl");
    const heard: Heard[] = [{ from: "ana", whisper: { kind: "room", round: 1, room: "lobby" } }];
    const lobby = (p: Personality, h: readonly Heard[]) =>
      Array.from({ length: 300 }, (_, i) => createBot({ player: "carl", personality: p, seed: `m${i}`, crewSeed: "crew", heard: h }).act(view))
        .flat()
        .filter((c) => c.type === "submitMove" && c.move.room === "lobby").length;
    const honest = exact(PERSONALITIES.honest);
    const greedy = exact(PERSONALITIES.greedy);
    expect(lobby(honest, heard)).toBeGreaterThan(lobby(honest, []) * 1.5);
    expect(lobby(honest, heard) - lobby(honest, [])).toBeGreaterThan(lobby(greedy, heard) - lobby(greedy, []));
  });
});
