// viewFor(): one sample of every event type, every viewer, during and after the
// game; the viewer's own fields; per-viewer numbering. design §13, §17.2
import { isDeepStrictEqual } from "node:util";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { GameConfig, GameEvent, GameState, PlayerView, PrivateVisibility, PublicVisibility } from "./types";
import { REVEAL, privateTo } from "./types";
import { sampleEvents } from "./types/samples";
import { createGame, validateConfig } from "./setup";
import { handleCommand } from "./handle";
import { viewFor } from "./view";
import { fullGrab } from "./grab.testkit";

const config = (): GameConfig => ({
  seed: "view",
  players: [
    { id: "ana", name: "Ana", isBot: false },
    { id: "ben", name: "Ben", isBot: true },
    { id: "carl", name: "Carl", isBot: false },
  ],
  job: "bank",
  eventsEnabled: false,
});

const VIEWERS = ["ana", "ben", "carl"]; // carl owns no sample event
const ended = (s: GameState): GameState => ({ ...s, phase: { kind: "ended", outcome: sampleEvents.gameEnded.outcome } });
const withEvent = (s: GameState, event: GameEvent): GameState => ({ ...s, log: [...s.log, event] });
// Views are copies (never the state's own objects), so events are compared by value.
const has = (list: readonly { event: GameEvent }[], event: GameEvent) => list.some((e) => isDeepStrictEqual(e.event, event));

function run(state: GameState, ...commands: unknown[]): GameState {
  return commands.reduce<GameState>((s, c) => {
    const r = handleCommand(s, c);
    if (!r.ok) throw new Error(`rejected: ${r.reason}`);
    return r.state;
  }, state);
}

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

describe("ledger and case file are narrowed by type — design §13", () => {
  it("ledger events are public, case-file events private", () => {
    expectTypeOf<PlayerView["ledger"][number]["event"]["visibility"]>().toEqualTypeOf<PublicVisibility>();
    expectTypeOf<PlayerView["caseFile"][number]["event"]["visibility"]>().toEqualTypeOf<PrivateVisibility>();
    // A grab only in the case file.
    expectTypeOf<Extract<PlayerView["ledger"][number]["event"]["type"], "coinsGrabbed" | "rngSeeded">>().toBeNever();
    expectTypeOf<Extract<PlayerView["caseFile"][number]["event"]["type"], "gameCreated" | "rngSeeded">>().toBeNever();
  });
});

describe("viewFor — the viewer's own data and public state — design §13", () => {
  it("me: own stash and move; others: seat info only", () => {
    const s = run(createGame(config()), { type: "submitMove", player: "ana", move: fullGrab("office", 1) });
    const ana = viewFor(s, "ana");
    expect(ana.me).toEqual({ id: "ana", stash: 0, move: fullGrab("office", 1) });
    expect(ana.players).toEqual([
      { id: "ben", name: "Ben", isBot: true },
      { id: "carl", name: "Carl", isBot: false },
    ]);
    expect(viewFor(s, "ben").me.move).toBeNull();
  });

  it("public state: phase, round, rooms, the share, bells, tape, Wanted — design §13, §5.1, §5.3, §5.4", () => {
    const s = createGame(config());
    const fresh = viewFor(s, "ben");
    expect([fresh.phase, fresh.round, fresh.share, fresh.wanted, fresh.taped]).toEqual([{ kind: "planning", round: 1 }, 1, 0, 0, {}]);
    expect(fresh.bells).toEqual(Object.fromEntries(s.rooms.map((r) => [r, 0])));
    expect(fresh.rooms).toEqual(s.rooms);
  });

  it("who has posted an alibi in the open window is public, and the list empties when it closes — design §10.1", () => {
    let s = createGame(config());
    s = run(s, { type: "advance", deadline: { kind: "round", round: 1 } }, { type: "postAlibi", player: "carl", round: 1, room: "lobby" });
    for (const viewer of VIEWERS) expect(viewFor(s, viewer).alibisIn).toEqual(["carl"]);
    s = run(s, { type: "postAlibi", player: "ana", round: 1, room: "vault" });
    expect(viewFor(s, "ben").alibisIn).toEqual(["ana", "carl"]);
    s = run(s, { type: "advance", deadline: { kind: "alibi", round: 1 } });
    expect(viewFor(s, "ben").alibisIn).toEqual([]);
  });

  it("refuses a player who isn't seated", () => {
    expect(() => viewFor(createGame(config()), "dora")).toThrow(/unknown player/);
    expect(() => viewFor(createGame(config()), "__proto__")).toThrow(/unknown player/);
  });
});

describe("seq numbers count only what you can see — design §13, docs/decisions.md", () => {
  const merged = (v: PlayerView) => [...v.ledger, ...v.caseFile].map((e) => e.seq).sort((a, b) => a - b);

  it("ledger and case file share one gap-free numbering", () => {
    const s = createGame(config());
    for (const viewer of VIEWERS) {
      const seqs = merged(viewFor(s, viewer));
      expect(seqs).toEqual(seqs.map((_, i) => i));
    }
  });

  it("hidden events (e.g. another player's grab) don't shift your numbers", () => {
    const s = createGame(config());
    const hidden: GameEvent[] = [
      { ...sampleEvents.coinsGrabbed, visibility: privateTo("ben"), player: "ben" },
      { type: "rngAdvanced", visibility: REVEAL, words: [1, 2, 3, 4] },
    ];
    const extra = { ...s, log: [...s.log.slice(0, 3), ...hidden, ...s.log.slice(3)] };
    expect(viewFor(extra, "ana").ledger).toEqual(viewFor(s, "ana").ledger);
    expect(viewFor(extra, "ana").caseFile).toEqual(viewFor(s, "ana").caseFile);
  });

});

describe("views are copies — design §17.3 (bots only get viewFor), task 8 review", () => {
  it("changing every part of a view changes neither the game nor later views", () => {
    // A game with a Security watch, a resolved round, an alibi (design §10) and a pending move.
    let s = run(
      createGame(config()),
      { type: "submitMove", player: "ana", move: { ...fullGrab("security"), watch: "vault" } },
      { type: "advance", deadline: { kind: "round", round: 1 } },
      { type: "postAlibi", player: "ana", round: 1, room: "office" },
      { type: "advance", deadline: { kind: "alibi", round: 1 } },
      { type: "submitMove", player: "ana", move: fullGrab("office", 1) },
    );
    const before = JSON.stringify(s);
    const view = viewFor(s, "ana");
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
    expect(JSON.stringify(viewFor(s, "ana"))).toBe(fresh);
    // And the game still plays the same afterwards.
    s = run(s, { type: "advance", deadline: { kind: "round", round: 2 } });
    // The pocket; round 2's missed moves lie low and hand nothing in, so its cut is 0 (design §3.3, §7.6).
    expect(s.players.ana?.stash).toBe(1);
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
    const duffel = JSON.parse('{"__proto__": 2, "vault": 1}') as Record<string, number>;
    const audit: GameEvent = { ...sampleEvents.auditReport, duffel };
    const copied = viewFor(withEvent(createGame(config()), audit), "ana").ledger.at(-1)?.event;
    expect(copied?.type === "auditReport" && Object.keys(copied.duffel)).toEqual(["__proto__", "vault"]);
    expect(copied && Object.getPrototypeOf(copied.type === "auditReport" ? copied.duffel : null)).toBe(Object.prototype);
  });

  it("validateConfig refuses unsafe player ids", () => {
    const players = ["__proto__", "constructor", "prototype"].map((id) => ({ id, name: id, isBot: false }));
    expect(validateConfig({ ...config(), players })).toEqual([expect.stringMatching(/player ids must match/)]);
    expect(validateConfig(config())).toEqual([]);
  });
});
