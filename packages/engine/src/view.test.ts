// viewFor(): one sample of every event type, every viewer, during and after the
// game; the viewer's own fields; per-viewer numbering. core §4, design §17.2
import { isDeepStrictEqual } from "node:util";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { GameConfig, GameEvent, GameState, PlayerView, PrivateVisibility, PublicVisibility } from "./types";
import { REVEAL, privateTo } from "./types";
import { sampleEvents } from "./types/samples";
import { createGame, validateConfig } from "./setup";
import { viewFor } from "./view";
import { game, move, NO_RAIDS, play, reveal, run, timeout, vote } from "./play.testkit";

const config = (): GameConfig => ({
  seed: "view",
  players: [
    { id: "ana", name: "Ana", isBot: false },
    { id: "ben", name: "Ben", isBot: true },
    { id: "carl", name: "Carl", isBot: false },
  ],
  job: "bank",
});

const VIEWERS = ["ana", "ben", "carl"]; // carl owns no sample event
const ended = (s: GameState): GameState => ({ ...s, phase: { kind: "ended", outcome: sampleEvents.gameEnded.outcome } });
const withEvent = (s: GameState, event: GameEvent): GameState => ({ ...s, log: [...s.log, event] });
// Views are copies (never the state's own objects), so events are compared by value.
const has = (list: readonly { event: GameEvent }[], event: GameEvent) => list.some((e) => isDeepStrictEqual(e.event, event));

/** Every sample. */
const samples = Object.values(sampleEvents) as GameEvent[];

describe("viewFor over every event type — design §17.2, §13", () => {
  const base = createGame(config());

  it.each(samples.map((e) => [`${e.type} (${e.visibility.kind})`, e] as const))("%s", (_label, event) => {
    const v = event.visibility;
    for (const viewer of VIEWERS) {
      const owns = v.kind === "private" && v.player === viewer;

      // During the game: public → ledger; own private → case file; anything else nowhere.
      const during = viewFor(withEvent(base, event), viewer);
      expect(has(during.ledger, event), `${viewer} ledger`).toBe(v.kind === "public");
      expect(has(during.caseFile, event), `${viewer} case file`).toBe(owns);
      expect(during.reveal).toBeNull();

      // After: ledger and case file unchanged; the reveal opens all.
      const after = viewFor(ended(withEvent(base, event)), viewer);
      expect(has(after.ledger, event)).toBe(v.kind === "public");
      expect(has(after.caseFile, event)).toBe(owns);
      expect(has(after.reveal?.log ?? [], event), `${viewer} reveal`).toBe(true);
    }
  });

  it("covers every event type", () => {
    expect(new Set(samples.map((e) => e.type))).toEqual(new Set(Object.keys(sampleEvents)));
  });
});

describe("ledger and case file are narrowed by type — core §4", () => {
  it("ledger events are public, case-file events private", () => {
    expectTypeOf<PlayerView["ledger"][number]["event"]["visibility"]>().toEqualTypeOf<PublicVisibility>();
    expectTypeOf<PlayerView["caseFile"][number]["event"]["visibility"]>().toEqualTypeOf<PrivateVisibility>();
    // A take is only in the case file.
    expectTypeOf<Extract<PlayerView["ledger"][number]["event"]["type"], "coinsTaken" | "voteCast" | "alibiPosted" | "rngSeeded">>().toBeNever();
    expectTypeOf<Extract<PlayerView["caseFile"][number]["event"]["type"], "gameCreated" | "rngSeeded">>().toBeNever();
  });
});

describe("viewFor — the viewer's own data and the public table — core §4", () => {
  it("me: my total, kept coins, hands and this round's choices; others: their public part only", () => {
    let s = play(game(3, { ...NO_RAIDS, handsPerPlayer: 1 }), [["vault", 2, ["lobby"]], ["office", 0, ["lobby"]], ["rooftop", 0, ["rooftop"]]], { p1: "p2" });
    expect(viewFor(s, "p0").me).toEqual({ id: "p0", total: 1, missStreak: 0, kept: 2, hands: 1, move: null, alibi: null, vote: null });
    expect(viewFor(s, "p0").players).toEqual([
      { id: "p1", name: "P1", isBot: true, total: 0, missStreak: 1 },
      { id: "p2", name: "P2", isBot: false, total: 2, missStreak: 0 },
    ]);
    s = reveal(s, [["vault", 1, ["office"]], ["office", 0, ["lobby"]], ["rooftop", 0, ["rooftop"]]], { p0: "office" });
    s = run(s, { type: "castVote", player: "p0", round: 2, target: null });
    // My own choices stay until the next round.
    expect(viewFor(s, "p0").me).toMatchObject({ move: { room: "vault", pocket: 1, hands: ["office"] }, alibi: "office", vote: { target: null } });
    expect(viewFor(s, "p1").me.vote).toBeNull();
  });

  it("the table: phase, bank, kitty, honesty, bells and their size, closed rooms, Wanted, who was raided", () => {
    const s = createGame(config());
    expect(viewFor(s, "ben")).toMatchObject({
      phase: { kind: "move", round: 1 },
      round: 1,
      rooms: ["vault", "office", "lobby", "security", "rooftop"],
      bank: 48,
      kitty: 0,
      honesty: { handedIn: 0, taken: 0 },
      bulbs: 8,
      bells: { vault: 0, office: 0, lobby: 0, security: 0 },
      closed: {},
      wanted: 0,
      handsPerPlayer: 2,
      raided: [],
    });
    const raided = reveal(game(5, { alarm: { bulbs: 1 } }), ["vault", "vault", "lobby", "office", "rooftop"]);
    expect(viewFor(raided, "p4")).toMatchObject({ bank: 71, honesty: { handedIn: 3, taken: 3 }, closed: { vault: 3 }, wanted: 1, raided: ["p0", "p1"] });
  });

  it("the ticks of the open step are public, and start again with each step", () => {
    let s = run(game(3), move("p2", "vault"), move("p0", "lobby"));
    const ticks = () => viewFor(s, "p1").lockedIn;
    expect(ticks()).toEqual(["p0", "p2"]);
    s = timeout(s);
    expect(ticks()).toEqual([]);
    s = run(s, { type: "postAlibi", player: "p2", round: 1, room: "lobby" });
    expect(ticks()).toEqual(["p2"]);
    s = run(timeout(s), { type: "castVote", player: "p1", round: 1, target: null });
    expect(ticks()).toEqual(["p1"]);
    s = vote(s);
    expect(ticks()).toEqual([]);
  });

  it("refuses a player who isn't seated", () => {
    expect(() => viewFor(createGame(config()), "dora")).toThrow(/unknown player/);
    expect(() => viewFor(createGame(config()), "__proto__")).toThrow(/unknown player/);
  });
});

describe("seq numbers count only what you can see — core §4, docs/decisions.md", () => {
  const merged = (v: PlayerView) => [...v.ledger, ...v.caseFile].map((e) => e.seq).sort((a, b) => a - b);

  it("ledger and case file share one gap-free numbering", () => {
    const s = createGame(config());
    for (const viewer of VIEWERS) {
      const seqs = merged(viewFor(s, viewer));
      expect(seqs).toEqual(seqs.map((_, i) => i));
    }
  });

  it("hidden events (e.g. another player's take) don't shift your numbers", () => {
    const s = createGame(config());
    const hidden: GameEvent[] = [
      { ...sampleEvents.coinsTaken, visibility: privateTo("ben"), player: "ben" },
      { type: "rngAdvanced", visibility: REVEAL, words: [1, 2, 3, 4] },
    ];
    const extra = { ...s, log: [...s.log.slice(0, 3), ...hidden, ...s.log.slice(3)] };
    expect(viewFor(extra, "ana").ledger).toEqual(viewFor(s, "ana").ledger);
    expect(viewFor(extra, "ana").caseFile).toEqual(viewFor(s, "ana").caseFile);
  });

});

describe("views are copies — design §17.3 (bots only get viewFor), task 8 review", () => {
  it("changing every part of a view changes neither the game nor later views", () => {
    // A settled round with a Security watch, kept coins and a vote, then a pending move.
    const settled = play(game(3), [["security"], ["vault", 1], "office"], { p1: "p2" });
    const s = run(settled, move("p1", ["office", 1]));
    const before = JSON.stringify(s);
    const view = viewFor(s, "p1");
    const fresh = JSON.stringify(view);

    // Write through everything the view holds, nested objects included (casts get past `readonly`).
    const scribble = (value: unknown): void => {
      if (typeof value !== "object" || value === null) return;
      if (Array.isArray(value)) {
        value.forEach(scribble);
        value.push("junk");
        return;
      }
      const obj = value as Record<string, unknown>;
      for (const key of Object.keys(obj)) {
        scribble(obj[key]);
        if (typeof obj[key] !== "object" || obj[key] === null) obj[key] = "junk";
      }
      obj.extra = "junk";
    };
    scribble(view);

    expect(JSON.stringify(s)).toBe(before);
    expect(JSON.stringify(viewFor(s, "p1"))).toBe(fresh);
  });

  it("two views of the same state share nothing", () => {
    const s = createGame(config());
    const a = viewFor(s, "ana");
    const b = viewFor(s, "ana");
    expect(a).toEqual(b);
    expect(a.ledger[0]?.event).not.toBe(b.ledger[0]?.event);
    expect(a.rooms).not.toBe(s.rooms);
    expect(a.phase).not.toBe(s.phase);
    expect(a.ledger[0]?.event).not.toBe(s.log[0]);
  });
});

describe("view copies keep every key — PR #9 QA", () => {
  it("an entry keyed __proto__ survives the copy instead of becoming the prototype", () => {
    // Setup refuses such ids now; this guards the copy itself (QA's repro: a record keyed by a __proto__ room).
    const bells = JSON.parse('{"__proto__": 2, "vault": 1}') as Record<string, number>;
    const copied = viewFor(withEvent(createGame(config()), { ...sampleEvents.bellsCooled, bells }), "ana").ledger.at(-1)?.event;
    expect(copied?.type === "bellsCooled" && Object.keys(copied.bells)).toEqual(["__proto__", "vault"]);
    expect(copied && Object.getPrototypeOf(copied.type === "bellsCooled" ? copied.bells : null)).toBe(Object.prototype);
  });

  it("validateConfig refuses unsafe player ids", () => {
    const players = ["__proto__", "constructor", "prototype"].map((id) => ({ id, name: id, isBot: false }));
    expect(validateConfig({ ...config(), players })).toEqual([expect.stringMatching(/player ids must match/)]);
    expect(validateConfig(config())).toEqual([]);
  });
});
