// "This round"'s recap, from real engine views (design §15.6). Every line comes from the seat's own
// view: public lines are the same for everyone and never name who; "Only you" lines never reach
// another seat (design §18).
import { BANK_JOB, infoText, recapTipsFor } from "@skimjob/content";
import { createGame, handleCommand, viewFor, type GameConfig, type GameState, type Move, type PlayerCommand, type PlayerId, type SystemCommand } from "@skimjob/engine";
import { describe, expect, it } from "vitest";
import { recapOf, recapRound, type RecapLine } from "./recap";

const NAMES = ["Ana", "Ben", "Cy", "Dee", "Eve", "Fin"];
const config = (players: number, seed = "recap-test"): GameConfig => ({
  seed,
  players: NAMES.slice(0, players).map((name, i) => ({ id: `p${i + 1}`, name, isBot: false })),
  job: "bank",
  eventsEnabled: false,
});

function run(state: GameState, ...commands: (PlayerCommand | SystemCommand)[]): GameState {
  for (const c of commands) {
    const r = handleCommand(state, c);
    if (!r.ok) throw new Error(`${c.type}: ${r.reason}`);
    state = r.state;
  }
  return state;
}

const game = (players: number, seed?: string): GameState => createGame(config(players, seed));

const grab = (room: string, duffel: number, extra: Partial<Move> = {}): Move => ({ room, duffel, pocket: 0, ...extra });
const ROOF = grab("rooftop", 0);

/** Every seat's move (missing seats lie low on the Rooftop), then the round's deadline. */
function play(state: GameState, moves: Record<PlayerId, Move>): GameState {
  for (const id of state.playerOrder) state = run(state, { type: "submitMove", player: id, move: moves[id] ?? ROOF });
  return run(state, { type: "advance", deadline: { kind: "round", round: state.round } });
}

/** Past the alibi window, to the next planning. */
function next(state: GameState): GameState {
  const p = state.phase;
  return p.kind === "alibi" ? run(state, { type: "advance", deadline: { kind: "alibi", round: p.round } }) : state;
}

/** Every line any test reads; each must have a "why" its InfoTip can show (design §15.6 "Info on everything"). */
const kinds = new Set<string>();
const lines = (s: GameState, player: PlayerId, round?: number): RecapLine[] => {
  const v = viewFor(s, player);
  const out = recapOf(v, round ?? recapRound(v)!);
  for (const l of out) {
    // Owner: one short sentence, the cause only.
    expect(infoText(l.info)?.text.split(/\s+/).length ?? 99, `${l.text}: its "i"`).toBeLessThanOrEqual(20);
    kinds.add(`${l.art}/${l.only ?? "public"}/${l.info.kind}`);
  }
  return out;
};
const texts = (ls: readonly RecapLine[]) => ls.map((l) => l.text);
const mine = (ls: readonly RecapLine[]) => texts(ls.filter((l) => l.only));
const shared = (ls: readonly RecapLine[]) => texts(ls.filter((l) => !l.only));

/** design §18: none of `player`'s private lines shows for anyone else, and every seat shares the public lines. */
function privateTo(s: GameState, player: PlayerId, round?: number) {
  const own = lines(s, player, round);
  for (const other of s.playerOrder.filter((p) => p !== player)) {
    const theirs = lines(s, other, round);
    for (const t of mine(own)) expect(texts(theirs), `${other} sees "${t}"`).not.toContain(t);
  }
  return own;
}

/** design §18: every seat but `player` has no line of this kind at all (not only not the same words). */
function othersLack(s: GameState, player: PlayerId, kind: (l: RecapLine) => boolean) {
  for (const other of s.playerOrder.filter((p) => p !== player)) expect(lines(s, other).filter(kind), `${other}'s recap`).toEqual([]);
}

describe("the round recap (design §15.6)", () => {
  it("is the latest resolved round, or nothing before the first", () => {
    const s = game(4);
    expect(recapRound(viewFor(s, "p1"))).toBeNull();
    expect(recapRound(viewFor(play(s, {}), "p1"))).toBe(1);
  });

  it("a round with nothing to say has no lines (the panel shows one quiet line)", () => {
    // Everyone lay low: no rings, so nothing to cool, and no raid.
    const s = play(game(4), {});
    for (const p of s.playerOrder) expect(lines(s, p)).toEqual([]);
  });

  it("a raid names its room and the coins seized, then Wanted's new level, for everyone (design §5.3, §5.4)", () => {
    const s = play(game(4), { p1: grab("vault", 3), p2: grab("vault", 3) });
    for (const p of s.playerOrder) expect(shared(lines(s, p))).toEqual(["Vault raided: 6 coins seized", "Wanted up to 1"]);
    expect(lines(s, "p3").find((l) => l.art === "wanted")).toMatchObject({ from: 0, to: 1 });
  });

  it("several raids in a round: one line each, then one Wanted line at the level after them (design §5.3)", () => {
    const s = play(game(6), { p1: grab("vault", 3), p2: grab("vault", 3), p3: grab("office", 2), p4: grab("office", 2), p5: grab("office", 2) });
    expect(shared(lines(s, "p6"))).toEqual(["Vault raided: 6 coins seized", "Office raided: 6 coins seized", "Wanted up to 2"]);
  });

  describe("Rooftop cooling, from the public bells only (design §5.6)", () => {
    it("names the room that dropped more than the 1 bulb every room drops", () => {
      // Office rang 2 → every room drops 1 → the Rooftop cools the hottest (the Office) to 0. The Lobby's 1 → 0 is the usual drop.
      const s = play(game(4), { p1: grab("office", 2), p3: grab("lobby", 1) });
      for (const p of s.playerOrder) expect(shared(lines(s, p))).toEqual(["Rooftop cooled the Office"]);
    });

    it("says how often when several Rooftop players cool the same room", () => {
      // The Vault rang 3 → 2; two Rooftop players cool it to 1, then 0.
      const s = play(game(4), { p1: grab("vault", 3), p2: grab("security", 0, { watch: "office" }) });
      expect(shared(lines(s, "p2"))).toEqual(["Rooftop cooled the Vault twice"]);
    });

    it("three Rooftop players on one room: three times", () => {
      // The Vault rang 4 → 3, then three Rooftop players cool it to 0.
      const s = play(game(5), { p1: grab("vault", 3), p2: grab("vault", 1) });
      expect(shared(lines(s, "p1"))).toEqual(["Rooftop cooled the Vault three times"]);
      expect(lines(s, "p1")[0]).toMatchObject({ art: "cool", room: "vault", from: 4, to: 0 });
    });

    it("names each room when Rooftop players cool different rooms", () => {
      // Office 2 + Lobby 1 + Vault 3 → 1, 0, 2: the first Rooftop player cools the Vault to 1, the second ties Office and Vault.
      // With this seed the tie goes to the Office.
      const s = play(game(6, "cool-0"), { p1: grab("vault", 3), p2: grab("office", 2), p3: grab("lobby", 1), p4: grab("security", 0, { watch: "lobby" }) });
      expect(shared(lines(s, "p4")).sort()).toEqual(["Rooftop cooled the Office", "Rooftop cooled the Vault"]);
    });

    it("says nothing when every bell was already at its last bulb or dark", () => {
      const s = play(game(4), { p1: grab("lobby", 1) });
      expect(lines(s, "p1")).toEqual([]);
    });

    it("leaves out a raided room (its bell resets)", () => {
      // The Vault is raided and its bell resets; the Office rang 2 and the Rooftop cools it.
      const s = play(game(4), { p2: grab("vault", 3), p3: grab("vault", 3), p4: grab("office", 2) });
      expect(shared(lines(s, "p4"))).toEqual(["Vault raided: 6 coins seized", "Wanted up to 1", "Rooftop cooled the Office"]);
    });

    it("says nothing after a bust: no cooling ran (design §4.2 step 4)", () => {
      const s = play(game(6), { p1: grab("vault", 3), p2: grab("vault", 3), p3: grab("office", 2), p4: grab("office", 2), p5: grab("office", 2), p6: grab("lobby", 1) });
      // Two raids from 1 star make 3: a bust.
      const third = play(next(play(next(s), { p1: grab("lobby", 1) })), {});
      expect(third.phase.kind).not.toBe("ended");
      const bust = play(next(third), { p1: grab("vault", 3), p2: grab("vault", 3), p3: grab("lobby", 1) });
      expect(bust.phase.kind).toBe("ended");
      expect(shared(lines(bust, "p6")).filter((t) => t.startsWith("Rooftop"))).toEqual([]);
    });
  });

  describe("only you: your cameras (design §3.4)", () => {
    it("who was in the watched room and the coins taken there; nobody else sees it", () => {
      const s = play(game(4), { p1: grab("security", 0, { watch: "vault" }), p2: grab("vault", 3) });
      const own = privateTo(s, "p1");
      expect(mine(own)).toEqual(["Cameras: Ben in the Vault, 3 taken"]);
      expect(own.find((l) => l.only)).toMatchObject({ only: "cameras", art: "camera", room: "vault", players: ["p2"], taken: 3 });
      othersLack(s, "p1", (l) => l.only === "cameras" || l.art === "camera");
    });

    it("nobody there", () => {
      const s = play(game(4), { p1: grab("security", 0, { watch: "vault" }) });
      expect(mine(lines(s, "p1"))).toEqual(["Cameras: nobody in the Vault, 0 taken"]);
    });
  });

  it("each line's \"i\" states the rule at this game's own numbers, never who (design §15.6, §18)", () => {
    // A game with its own alarm: 4 bulbs, taped off 3 rounds, busted at 2 stars.
    const s = play(createGame({ ...config(4), contentOverrides: { alarm: { bulbs: 4, tapedRounds: 3, bustStars: 2 } } }), { p1: grab("vault", 3), p2: grab("vault", 3) });
    const [raid, wanted] = lines(s, "p3").map((l) => infoText(l.info)!.text);
    expect(raid).toBe("The bell rang past its 4th bulb: grabs there were seized and it's taped off 3 rounds.");
    expect(wanted).toBe("Every raid adds a Wanted star; two stars bust the crew.");
    // The tips name no player.
    for (const p of s.playerOrder) for (const l of lines(s, p)) for (const n of NAMES.slice(0, 4)) expect(infoText(l.info)!.text).not.toMatch(new RegExp(`\\b${n}\\b`));
  });

  it("public lines come first, then yours", () => {
    const s = play(game(4), { p1: grab("security", 0, { watch: "vault" }), p2: grab("vault", 3), p3: grab("vault", 3) });
    expect(lines(s, "p1").map((l) => !!l.only)).toEqual([false, false, true]);
  });
});

// design §15.6: no line kind without its "why". Runs after the tests above have read every kind.
describe("the recap's InfoTips", () => {
  it("are one short sentence each, at most 20 words (owner)", () => {
    for (const t of Object.values(recapTipsFor(BANK_JOB))) expect(t.text.split(/\s+/).length, t.name).toBeLessThanOrEqual(20);
  });

  it("cover every line kind the tests produced", () => {
    expect([...kinds].sort()).toEqual(["camera/cameras/recap", "cool/public/recap", "raid/public/recap", "wanted/public/recap"]);
  });
});
