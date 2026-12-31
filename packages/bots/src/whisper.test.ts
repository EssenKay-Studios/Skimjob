// Bot-to-bot whispers during the vote, and how the receiver weighs them. core §3.4, §4
import { describe, expect, it } from "vitest";
import { viewFor } from "@skimjob/engine";
import { botRandom } from "./random";
import { game, reveal, type Turns } from "./testkit";
import { suspicionWith, whisperFor, whisperText, type Heard } from "./whisper";

/** Fay watches the Vault, where Carl skims; he claims the Office, where Ben was. */
const turns: Turns = { ana: { room: "vault" }, ben: { room: "office" }, carl: { room: "vault", pocket: 1, alibi: "office" }, dee: { room: "lobby" }, eve: { room: "serverRoom" }, fay: { room: "security", watch: "vault" } };
const state = reveal(game(6), turns);
const whispers = (viewer: string, to: string) => Array.from({ length: 40 }, (_, i) => whisperFor(viewFor(state, viewer), botRandom(`w${i}`), to));

describe("what a bot whispers", () => {
  it("what Security showed it and its top suspect, never the player it whispers to", () => {
    expect(new Set(whispers("fay", "ana").map((w) => JSON.stringify(w)))).toEqual(
      new Set([JSON.stringify({ kind: "seen", round: 1, player: "carl", room: "vault" }), JSON.stringify({ kind: "distrust", round: 1, player: "carl" })]),
    );
    for (const w of whispers("fay", "carl")) expect(w).toMatchObject({ kind: "seen", player: "ana" });
  });

  it("nothing with nothing to say, or outside the vote", () => {
    expect(new Set(whispers("carl", "ana"))).toEqual(new Set([null]));
    expect(whisperFor(viewFor(game(6), "ana"), botRandom("x"), "ben")).toBeNull();
  });

  it("reads as a plain line", () => {
    const view = viewFor(state, "fay");
    expect(whisperText(view, { kind: "seen", round: 1, player: "carl", room: "vault" })).toBe("I saw carl in the Vault.");
    expect(whisperText(view, { kind: "distrust", round: 1, player: "carl" })).toBe("Don't trust carl.");
  });
});

describe("how the receiver weighs it", () => {
  const view = viewFor(state, "ana");
  const score = (...heard: Heard[]) => suspicionWith(view, heard).get("carl");
  const seen = (from: string, room = "vault", round = 1): Heard => ({ from, whisper: { kind: "seen", round, player: "carl", room } });

  it("a sighting that does not fit the hand-in raises suspicion; one that does changes nothing", () => {
    expect(score()).toBe(0.5);
    expect(score(seen("fay"))).toBe(0.75);
    expect(score(seen("fay", "office"))).toBe(0.5);
  });

  it("a suspect's word counts for less, and an older round's for nothing", () => {
    expect(score(seen("ben"))).toBe(0.625);
    expect(score(seen("fay", "vault", 0))).toBe(0.5);
  });
});
