// What a bot says in crew chat: the kind of line and its slots come from the bot's own view,
// and the lie, if any, is the one its alibi already told.
import { describe, expect, it } from "vitest";
import { BOT_LINE_MAX_CHARS, BOT_LINE_MAX_WORDS, PHRASES, VOICES } from "@skimjob/content";
import { viewFor, type PlayerView } from "@skimjob/engine";
import { botRandom } from "./random";
import { lineFor, lineText, type Line, type TalkTrigger } from "./talk";
import { game, reveal, round, type Turns } from "./testkit";

/** Every line the bot may say on `trigger`, over many dice. */
const lines = (view: PlayerView, trigger: TalkTrigger) =>
  Array.from({ length: 80 }, (_, i) => lineFor(view, botRandom(`t${i}`), trigger)).filter((l): l is Line => l !== null);
const ask = (ask: "where" | "suspect" | "pocket" | "other"): TalkTrigger => ({ kind: "asked", ask });
const distinct = (ls: readonly Line[]) => [...new Set(ls.map((l) => JSON.stringify(l)))].map((l) => JSON.parse(l) as Line);

/** Carl skims the Vault and claims the Office, where Ben alone was. */
const turns: Turns = { ana: { room: "vault" }, ben: { room: "office" }, carl: { room: "vault", pocket: 1, alibi: "office" }, dee: { room: "lobby" }, eve: { room: "serverRoom" }, fay: { room: "rooftop" } };
const voting = reveal(game(6), turns);
const settled = round(game(6), turns);
const caught = round(game(6), { ...turns, ben: { room: "office", vote: "carl" } });

describe("a bot's answers come from its own view", () => {
  it("asked who it suspects: its top suspect; nobody yet is a deflection", () => {
    expect(distinct(lines(viewFor(voting, "ben"), ask("suspect")))).toEqual([{ kind: "accuse", player: "carl" }]);
    expect(distinct(lines(viewFor(game(6), "ben"), ask("suspect")))).toEqual([{ kind: "deflect" }]);
  });

  it("a warning it believes makes an accusation with no evidence of its own", () => {
    const heard = [{ from: "ben", whisper: { kind: "distrust" as const, round: 1, player: "dee" } }];
    expect(lineFor(viewFor(voting, "ben"), botRandom("x"), ask("suspect"), heard)).toEqual({ kind: "accuse", player: "carl" });
    expect(lineFor(viewFor(voting, "carl"), botRandom("x"), ask("suspect"), heard)).toEqual({ kind: "accuse", player: "dee" });
  });

  it("asked where it was: its alibi, so a liar's cover and never the room it hid", () => {
    expect(distinct(lines(viewFor(voting, "carl"), ask("where")))).toEqual([{ kind: "was", room: "office" }]);
    expect(distinct(lines(viewFor(game(6), "carl"), ask("where")))).toEqual([{ kind: "deflect" }]);
  });

  it("asked whether it pocketed: it denies until a vote has caught it", () => {
    expect(lineFor(viewFor(settled, "carl"), botRandom("x"), ask("pocket"))).toEqual({ kind: "deny" });
    expect(lineFor(viewFor(caught, "carl"), botRandom("x"), ask("pocket"))).toEqual({ kind: "admit", n: 1 });
    expect(lineFor(viewFor(game(6), "carl"), botRandom("x"), ask("pocket"))).toEqual({ kind: "deflect" });
  });

  it("a question it has no answer to gets a deflection; named in a warning, it stands by its alibi", () => {
    expect(lineFor(viewFor(voting, "ana"), botRandom("x"), ask("other"))).toEqual({ kind: "deflect" });
    expect(lineFor(viewFor(voting, "carl"), botRandom("x"), { kind: "named" })).toEqual({ kind: "defend" });
    expect(lineFor(viewFor(game(6), "carl"), botRandom("x"), { kind: "named" })).toBeNull();
  });
});

describe("what a bot volunteers at a moment", () => {
  it("in the vote step: its alibi and its suspect; about half the time nothing", () => {
    const said = lines(viewFor(voting, "ben"), { kind: "moment" });
    expect(said.length).toBeGreaterThan(20);
    expect(said.length).toBeLessThan(60);
    expect(distinct(said)).toHaveLength(2);
    expect(distinct(said)).toEqual(expect.arrayContaining([{ kind: "was", room: "office" }, { kind: "accuse", player: "carl" }]));
  });

  it("in the move step: the missing coins, a hot bell, Wanted and a raid", () => {
    const view = viewFor(settled, "ana");
    const hot = { ...view, wanted: 2, bells: { ...view.bells, vault: view.bulbs - 1 } };
    expect(distinct(lines(hot, { kind: "moment" }))).toEqual(
      expect.arrayContaining([{ kind: "missing", n: 1 }, { kind: "bell", room: "vault", n: view.bulbs - 1 }, { kind: "wanted", n: 2 }, { kind: "was", room: "vault" }]),
    );
    const raided = viewFor(round(game(6, "raid", { alarm: { bulbs: 1 } }), turns), "dee");
    expect(distinct(lines(raided, { kind: "moment" }))).toContainEqual({ kind: "raid", room: "vault" });
  });

  it("nothing in the alibi step", () => {
    expect(lines({ ...viewFor(settled, "ana"), phase: { kind: "alibi", round: 2 } }, { kind: "moment" })).toEqual([]);
  });
});

describe("a line's words", () => {
  const KINDS: readonly Line["kind"][] = ["bell", "raid", "missing", "wanted", "was", "accuse", "defend", "deny", "admit", "deflect"];
  const view = viewFor(voting, "ana");

  it("come from the catalog in the bot's voice, with the view's names", () => {
    for (const v of VOICES) {
      const text = lineText(view, { kind: "accuse", player: "ben" }, v.id, botRandom("x"), [])!;
      expect(PHRASES[v.id].accuse.map((t) => t.replace("{name}", "ben"))).toContain(text);
    }
    expect(lineText(view, { kind: "bell", room: "vault", n: 3 }, "deadpan", () => 0, [])).toBe("Vault bell: 3.");
  });

  it("never repeat one of its last lines, case and punctuation aside; with none left it says nothing", () => {
    const all = PHRASES.deadpan.defend;
    const rest = all.slice(1).map((t) => t.toUpperCase().replace(/\./g, "!"));
    for (let i = 0; i < 20; i++) expect(lineText(view, { kind: "defend" }, "deadpan", botRandom(`r${i}`), rest)).toBe(all[0]);
    expect(lineText(view, { kind: "defend" }, "deadpan", botRandom("x"), all)).toBeNull();
  });

  it("drop a line a long nickname pushes over the limits, never cut it", () => {
    const long = { ...view, players: view.players.map((o) => (o.id === "ben" ? { ...o, name: "Ben of the Seven Hills" } : o)) };
    for (const v of VOICES) for (const kind of KINDS) {
      const line: Line = { kind, player: "ben", room: "vault", n: 2 };
      for (let i = 0; i < 5; i++) {
        const text = lineText(long, line, v.id, botRandom(`l${i}`), []);
        if (text === null) continue;
        expect(text.split(/\s+/).length).toBeLessThanOrEqual(BOT_LINE_MAX_WORDS);
        expect([...text].length).toBeLessThanOrEqual(BOT_LINE_MAX_CHARS);
      }
    }
  });
});
