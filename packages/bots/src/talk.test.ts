// What a bot says in crew chat: the engine picks the kind of line and its slots from the bot's own
// view, and the lie, if any, is the one the mechanical bot already told. design §15.2, §19.3
import { describe, expect, it } from "vitest";
import { BOT_LINE_MAX_CHARS, BOT_LINE_MAX_WORDS, PHRASE_KINDS, PHRASES, VOICES } from "@skimjob/content";
import { createGame, handleCommand, isOver, viewFor, type GameState, type PlayerView } from "@skimjob/engine";
import { botRandom } from "./bot";
import { accused } from "./claims";
import { PERSONALITIES, type Personality, type PersonalityId } from "./personalities";
import { lastResolvedRound, ofType, saidRooms } from "./read";
import { createBots, deadlinesDue } from "./run";
import { lineFor, lineText, type Line, type TalkTrigger } from "./talk";
import { closeResult, config, emergencyMeeting, game, round, run } from "./testkit";

const exact = (base: Personality, change: Partial<Personality> = {}): Personality => ({ ...base, noise: 0, ...change });
const TRIGGERS: readonly TalkTrigger[] = [{ kind: "moment" }, { kind: "named" }, { kind: "asked", ask: "where" }, { kind: "asked", ask: "suspect" }, { kind: "asked", ask: "pocket" }, { kind: "asked", ask: "other" }];
/** Every line the bot may say on `trigger`, over many dice. */
const lines = (view: PlayerView, p: Personality, trigger: TalkTrigger) =>
  Array.from({ length: 40 }, (_, i) => lineFor(view, p, botRandom(`t${i}`), trigger)).filter((l): l is Line => l !== null);

/** Planning round 3. Ben pockets in the Vault in front of Ana and claims the Lobby, twice; Carl and Dee are in the Office. */
function liar(): GameState {
  let s = game(4);
  for (let r = 1; r <= 2; r++) s = round(s, { ana: { room: "vault" }, ben: { room: "vault", pocket: 3, alibi: "lobby" }, carl: { room: "office" }, dee: { room: "office" } });
  return closeResult(s);
}

describe("a bot's answers come from its own view (design §15.2)", () => {
  it("asked who it suspects: its board's top suspect, with the reason kind; nobody yet is a deflection", () => {
    expect(lines(viewFor(liar(), "ana"), PERSONALITIES.honest, { kind: "asked", ask: "suspect" })).toEqual(Array(40).fill({ kind: "accuseSeen", player: "ben" }));
    expect(lines(viewFor(game(4), "ana"), PERSONALITIES.honest, { kind: "asked", ask: "suspect" })).toEqual(Array(40).fill({ kind: "deflect" }));
  });

  it("no accusation before a round has resolved, even on a warning it believes: a question gets a deflection (owner)", () => {
    const heard = [{ from: "ana", whisper: { kind: "distrust" as const, round: 1, player: "dee" } }];
    const view = viewFor(game(4), "carl");
    expect(lineFor(view, PERSONALITIES.honest, botRandom("x"), { kind: "asked", ask: "suspect" }, heard)).toEqual({ kind: "deflect" });
    for (let i = 0; i < 40; i++) expect(lineFor(view, PERSONALITIES.honest, botRandom(`m${i}`), { kind: "moment" }, heard)?.kind ?? "none").not.toMatch(/^accuse/);
  });

  it("from the second round, a person's warning it believes makes a plain accusation, with no board evidence (design §19.3)", () => {
    const view = viewFor(round(game(4), { ana: { room: "lobby" }, ben: { room: "lobby" }, carl: { room: "office" }, dee: { room: "office" } }), "carl");
    const heard = [{ from: "ana", whisper: { kind: "distrust" as const, round: 1, player: "dee" } }];
    expect(lineFor(view, PERSONALITIES.honest, botRandom("x"), { kind: "asked", ask: "suspect" }, heard)).toEqual({ kind: "accuse", player: "dee" });
  });

  it("asked where it was: its alibi, so a liar's cover and never the room it hid", () => {
    expect(lines(viewFor(liar(), "ben"), PERSONALITIES.greedy, { kind: "asked", ask: "where" })).toEqual(Array(40).fill({ kind: "was", room: "lobby" }));
    expect(lines(viewFor(game(4), "ben"), PERSONALITIES.greedy, { kind: "asked", ask: "where" })).toEqual(Array(40).fill({ kind: "deflect" }));
  });

  it("asked where it is going: only a bot that never lies names its locked-in room; the rest say where they were", () => {
    const s = run(liar(), { type: "submitMove", player: "ana", move: { room: "office", duffel: 4, pocket: 0 } }, { type: "submitMove", player: "ben", move: { room: "office", duffel: 4, pocket: 0 } });
    expect(lineFor(viewFor(s, "ana"), PERSONALITIES.honest, botRandom("x"), { kind: "asked", ask: "where" })).toEqual({ kind: "going", room: "office" });
    for (const id of ["opportunist", "greedy", "cautious", "random"] as const) expect(lineFor(viewFor(s, "ben"), PERSONALITIES[id], botRandom("x"), { kind: "asked", ask: "where" })).toEqual({ kind: "was", room: "lobby" });
  });

  it("asked whether it pocketed: a liar denies, a bot that never lies owns up, a clean one says so", () => {
    const ask: TalkTrigger = { kind: "asked", ask: "pocket" };
    expect(lineFor(viewFor(liar(), "ben"), PERSONALITIES.greedy, botRandom("x"), ask)).toEqual({ kind: "deny" });
    expect(lineFor(viewFor(liar(), "ben"), PERSONALITIES.honest, botRandom("x"), ask)).toEqual({ kind: "admit", n: 3 });
    expect(lineFor(viewFor(liar(), "ana"), PERSONALITIES.honest, botRandom("x"), ask)).toEqual({ kind: "deny" });
    expect(lineFor(viewFor(game(4), "ana"), PERSONALITIES.honest, botRandom("x"), ask)).toEqual({ kind: "deflect" });
  });

  it("a question it has no answer to gets a deflection; named in a warning, it stands by its alibi", () => {
    expect(lineFor(viewFor(liar(), "ana"), PERSONALITIES.honest, botRandom("x"), { kind: "asked", ask: "other" })).toEqual({ kind: "deflect" });
    expect(lineFor(viewFor(liar(), "ben"), PERSONALITIES.greedy, botRandom("x"), { kind: "named" })).toEqual({ kind: "defend" });
    expect(lineFor(viewFor(game(4), "ben"), PERSONALITIES.greedy, botRandom("x"), { kind: "named" })).toBeNull();
  });
});

describe("what a bot volunteers at a moment (design §15.2)", () => {
  it("while planning: last round's missing coins, where it was, its suspect, a defence when the crew suspects it; about half the time nothing", () => {
    const view = viewFor(liar(), "ana");
    const said = lines(view, exact(PERSONALITIES.honest), { kind: "moment" });
    expect(said.length).toBeGreaterThan(8);
    expect(said.length).toBeLessThan(32);
    // Ana shared the Vault with the pocketing Ben, so the crew's public suspicion of the missing coins is on her too: she may defend her alibi.
    expect(accused(view)).toBe("suspected");
    for (const l of said) expect([{ kind: "missing", n: 3 }, { kind: "was", room: "vault" }, { kind: "accuseSeen", player: "ben" }, { kind: "trust", player: "carl" }, { kind: "defend" }]).toContainEqual(l);
    expect(new Set(said.map((l) => l.kind)).size).toBeGreaterThan(1);
  });

  it("at a meeting: its own ballot, its suspect, a defence when it is the crew's top suspect", () => {
    const open = emergencyMeeting(round(game(4), { ana: { room: "vault" }, ben: { room: "vault", pocket: 3, alibi: null }, carl: { room: "office" }, dee: { room: "office" } }), "ana");
    const s = run(open, { type: "castVote", player: "ana", vote: { kind: "shakedown", target: "ben" } }, { type: "castVote", player: "carl", vote: { kind: "skip" } });
    expect(lines(viewFor(s, "ana"), PERSONALITIES.honest, { kind: "moment" }).map((l) => l.kind)).toContain("vote");
    for (const l of lines(viewFor(s, "ana"), PERSONALITIES.honest, { kind: "moment" })) if (l.kind === "vote") expect(l.player).toBe("ben");
    expect(lines(viewFor(s, "carl"), PERSONALITIES.honest, { kind: "moment" }).map((l) => l.kind)).toContain("skip");
    expect(lines(viewFor(s, "dee"), PERSONALITIES.honest, { kind: "moment" }).some((l) => l.kind === "vote" || l.kind === "skip")).toBe(false);
  });

  it("says nothing at a moment outside planning and meetings, and is deterministic", () => {
    const alibi = { ...viewFor(liar(), "ana"), phase: { kind: "alibi" as const, round: 3 } };
    expect(lines(alibi, PERSONALITIES.honest, { kind: "moment" })).toEqual([]);
    const view = viewFor(liar(), "ana");
    for (const t of TRIGGERS) for (let i = 0; i < 10; i++) expect(lineFor(view, PERSONALITIES.greedy, botRandom(`d${i}`), t)).toEqual(lineFor(view, PERSONALITIES.greedy, botRandom(`d${i}`), t));
  });
});

describe("no line contradicts the bot's story, and Honest only says true things (design §15.2, §19.3)", () => {
  const IDS = Object.keys(PERSONALITIES) as PersonalityId[];
  for (const seed of ["talk-1", "talk-2", "talk-3"]) {
    it(`a whole bot game, one bot of each personality (${seed})`, { timeout: 30_000 }, () => {
      // The real job's numbers, so bells get hot and rooms are raided.
      const cfg = { ...config(5, seed), contentOverrides: {} };
      const agents = createBots(cfg.players, (_, i) => PERSONALITIES[IDS[i]!], seed);
      let state = createGame(cfg);
      const kinds = new Set<string>();
      for (let step = 0; step < 300 && !isOver(state.phase); step++) {
        for (const agent of agents) for (const command of agent.act(viewFor(state, agent.player))) {
          const r = handleCommand(state, command);
          if (r.ok) state = r.state;
        }
        if (isOver(state.phase)) break;
        cfg.players.forEach((seat, i) => {
          const p = PERSONALITIES[IDS[i]!];
          const view = viewFor(state, seat.id);
          const last = lastResolvedRound(view);
          const others = view.players.map((o) => o.id);
          const grab = ofType(view.caseFile, "coinsGrabbed").find((e) => e.round === last);
          const alibi = saidRooms(view).get(last)?.get(seat.id);
          for (const trigger of TRIGGERS) for (let n = 0; n < 6; n++) {
            const line = lineFor(view, p, botRandom(`${seed}/${step}/${n}`), trigger);
            if (!line) continue;
            kinds.add(line.kind);
            if (line.kind === "was") {
              if (alibi !== undefined) expect(line.room).toBe(alibi);
              if (p.lie === 0) expect(line.room).toBe(grab?.room);
            }
            if (line.kind === "going") expect([p.lie, line.room]).toEqual([0, view.me.move?.room]);
            if (line.kind === "deny" && p.lie === 0) expect(grab?.pocket).toBe(0);
            if (line.kind === "admit") expect([p.lie, line.n]).toEqual([0, grab?.pocket]);
            if (line.kind === "vote") expect(view.me.vote).toEqual({ kind: "shakedown", target: line.player });
            if (line.kind === "skip") expect(view.me.vote).toEqual({ kind: "skip" });
            if (line.kind === "missing") expect(line.n).toBe(ofType(view.ledger, "roundResolved").find((e) => e.round === last)?.missing);
            if (line.kind === "raid") expect(ofType(view.ledger, "roomRaided").some((e) => e.round === last && e.room === line.room)).toBe(true);
            if (line.kind === "bell") expect(line.n).toBe(view.bells[line.room!]);
            if (line.kind === "wanted") expect(line.n).toBe(view.wanted);
            if (line.player !== undefined) expect(others).toContain(line.player);
            for (const v of VOICES) {
              const text = lineText(view, line, v.id, botRandom(`${n}`), []);
              expect(text).not.toBeNull();
              expect(text).not.toMatch(/\{|undefined|null/);
            }
          }
        });
        for (const command of deadlinesDue(state)) {
          const r = handleCommand(state, command);
          if (r.ok) state = r.state;
        }
      }
      expect(isOver(state.phase)).toBe(true);
      for (const k of ["missing", "was", "going", "deny", "deflect"]) expect(kinds).toContain(k);
    });
  }
});

describe("a line's words (design §15.2, §16)", () => {
  const view = viewFor(liar(), "ana");

  it("come from the catalog in the bot's voice, with the view's names", () => {
    for (const v of VOICES) {
      const text = lineText(view, { kind: "accuseSeen", player: "ben" }, v.id, botRandom("x"), [])!;
      expect(PHRASES[v.id].accuseSeen.map((t) => t.replace("{name}", "ben"))).toContain(text);
    }
    expect(lineText(view, { kind: "bell", room: "vault", n: 3 }, "deadpan", () => 0, [])).toBe("Vault bell: 3.");
  });

  it("never repeat one of its last lines, case and punctuation aside; with none left it says nothing", () => {
    const all = PHRASES.deadpan.skip;
    const rest = all.slice(1).map((t) => t.toUpperCase().replace(/\./g, "!"));
    for (let i = 0; i < 20; i++) expect(lineText(view, { kind: "skip" }, "deadpan", botRandom(`r${i}`), rest)).toBe(all[0]);
    expect(lineText(view, { kind: "skip" }, "deadpan", botRandom("x"), all)).toBeNull();
  });

  it("drop a line a long nickname pushes over the limits, never cut it", () => {
    const long = { ...view, players: view.players.map((o) => (o.id === "ben" ? { ...o, name: "Ben of the Seven Hills" } : o)) };
    for (const v of VOICES) for (const kind of PHRASE_KINDS) {
      const line: Line = { kind, player: "ben", room: "vault", n: 2 };
      for (let i = 0; i < 5; i++) {
        const text = lineText(long, line, v.id, botRandom(`l${i}`), []);
        if (text === null) continue;
        expect(text.split(/\s+/).length).toBeLessThanOrEqual(BOT_LINE_MAX_WORDS);
        expect([...text].length).toBeLessThanOrEqual(BOT_LINE_MAX_CHARS);
      }
    }
    expect(lineText(long, { kind: "vote", player: "ben" }, "deadpan", botRandom("x"), [])).toBeNull();
  });
});
