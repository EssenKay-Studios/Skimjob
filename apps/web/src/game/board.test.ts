// The bank board on the game screen, from real engine views. M2-9 acceptance:
// the figures come only from the player's case file and the public alibis.
// design §5, §5.4, §6, §18
import { handleCommand, viewFor, type GameConfig, type GameState, type PlayerCommand, type PlayerView, type SystemCommand } from "@skimjob/engine";
import { createGame } from "./deal.testkit";
import { describe, expect, it } from "vitest";
import { bellKind, boardScene, seatLooks, timeOfRound } from "./board";
import { BANK_JOB } from "@skimjob/content";

const config = (n = 4): GameConfig => ({
  seed: "board-test",
  players: Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: i === 0 ? "Ana" : `BB${i}`, isBot: i > 0 })),
  job: "bank",
  eventsEnabled: false,
  voteVisibility: "hiddenThenRevealed",
});

function run(state: GameState, ...commands: (PlayerCommand | SystemCommand)[]): GameState {
  for (const c of commands) {
    const r = handleCommand(state, c);
    if (!r.ok) throw new Error(`${c.type}: ${r.reason}`);
    state = r.state;
  }
  return state;
}
const move = (player: string, room: string, watch?: string): PlayerCommand =>
  ({ type: "submitMove", player, move: { room, duffel: BANK_JOB.rooms[room]?.coins ?? 0, pocket: 0, ...(watch ? { watch } : {}) } }) as PlayerCommand;
const alibi = (player: string, room: string): PlayerCommand => ({ type: "postAlibi", player, round: 1, room }) as PlayerCommand;
const round = (r: number): SystemCommand => ({ type: "advance", deadline: { kind: "round", round: r } });

/** p1 + p2 in the vault, p3 in the lobby, p4 in the office; round 1 resolved. */
function afterRound1(): GameState {
  return run(createGame(config()), move("p1", "vault"), move("p2", "vault"), move("p3", "lobby"), move("p4", "office"), round(1));
}

const figures = (scene: ReturnType<typeof boardScene>) =>
  Object.entries(scene.occupants)
    .flatMap(([room, list]) => list.map((o) => `${o.id}@${room}${o.ghost ? "?" : o.camera ? "~cam" : ""}`))
    .sort();

describe("board scene (M2-9 wiring)", () => {
  it("while planning shows only you, in the room you picked (design §5)", () => {
    const s = createGame(config());
    const v = viewFor(s, "p1");
    expect(figures(boardScene(v))).toEqual([]);
    const picked = boardScene(v, "vault");
    expect(picked).toMatchObject({ round: 1, mode: "pick", selected: "vault", time: "day" });
    expect(figures(picked)).toEqual(["p1@vault"]);
    // A locked move is the default pick; other players' locked moves never show.
    const locked = viewFor(run(s, move("p1", "office"), move("p2", "vault")), "p1");
    expect(figures(boardScene(locked))).toEqual(["p1@office"]);
  });

  it("after a round shows you and who your case file says was in your room (design §6)", () => {
    const v = viewFor(afterRound1(), "p1");
    const scene = boardScene(v);
    expect(scene).toMatchObject({ round: 1, mode: "seen", selected: "vault" });
    expect(figures(scene)).toEqual(["p1@vault", "p2@vault"]);
    // p3's view: alone in the lobby.
    expect(figures(boardScene(viewFor(afterRound1(), "p3")))).toEqual(["p3@lobby"]);
  });

  it("draws alibi claims as ghosts, true or not, but not a claim you already see (design §11.3)", () => {
    // p3 lies (says vault), p4 tells the truth (office) but p1 didn't see it; p2's claim matches what p1 saw.
    const s = run(afterRound1(), alibi("p3", "vault"), alibi("p4", "office"), alibi("p2", "vault"));
    const v = viewFor(s, "p1");
    expect(figures(boardScene(v))).toEqual(["p1@vault", "p2@vault", "p3@vault?", "p4@office?"]);
  });

  it("draws the room you watched as seen on camera, never twice (design §6.1 Security)", () => {
    // p1 is Security watching the lobby; p2 stands with p1; p3 is in the lobby; p4 in the office.
    const s = run(createGame(config()), move("p1", "security", "lobby"), move("p2", "security", "office"), move("p3", "lobby"), move("p4", "office"), round(1));
    const v = viewFor(s, "p1");
    expect(v.caseFile.some((x) => x.event.type === "roomWatched")).toBe(true);
    expect(figures(boardScene(v))).toEqual(["p1@security", "p2@security", "p3@lobby~cam"]);
    // A claim that matches the camera adds nothing; a lie about the camera's room shows up as a ghost elsewhere.
    const claims = run(s, alibi("p3", "lobby"), alibi("p4", "lobby"));
    expect(figures(boardScene(viewFor(claims, "p1")))).toEqual(["p1@security", "p2@security", "p3@lobby~cam", "p4@lobby?"]);
    // p3 watched nobody: no camera figures in their view.
    expect(figures(boardScene(viewFor(s, "p3")))).toEqual(["p3@lobby"]);
  });

  it("figures come only from the case file and the alibis: strip them and only you are left (M2-9 acceptance)", () => {
    const s = run(
      createGame(config()),
      move("p1", "vault"),
      move("p2", "vault"),
      move("p3", "lobby"),
      move("p4", "security", "vault"),
      round(1),
      alibi("p3", "vault"),
      alibi("p1", "office"),
    );
    for (const viewer of ["p1", "p4"]) {
      const v = viewFor(s, viewer);
      const stripped: PlayerView = {
        ...v,
        caseFile: v.caseFile.filter((x) => x.event.type !== "roomSighting" && x.event.type !== "roomWatched"),
        ledger: v.ledger.filter((x) => x.event.type !== "said"),
      };
      expect(figures(boardScene(stripped)), viewer).toEqual([viewer === "p1" ? "p1@vault" : "p4@security"]);
      // Every non-ghost figure other than you is backed by a roomSighting or roomWatched in your case file.
      const seenIds = new Set(
        v.caseFile.flatMap((x) => (x.event.type === "roomSighting" ? x.event.others : x.event.type === "roomWatched" ? x.event.seen : [])),
      );
      for (const list of Object.values(boardScene(v).occupants))
        for (const o of list ?? []) if (!o.ghost && o.id !== viewer) expect(seenIds.has(o.id), `${viewer} sees ${o.id}`).toBe(true);
      expect(boardScene(JSON.parse(JSON.stringify(v)) as PlayerView)).toEqual(boardScene(v));
    }
    expect(figures(boardScene(viewFor(s, "p4")))).toEqual(["p1@office?", "p1@vault~cam", "p2@vault~cam", "p3@vault?", "p4@security"]);
  });

  it("acceptance, single viewer with sightings only (M2-9)", () => {
    const s = run(afterRound1(), alibi("p3", "vault"), alibi("p4", "office"));
    const v = viewFor(s, "p1");
    const stripped: PlayerView = {
      ...v,
      caseFile: v.caseFile.filter((x) => x.event.type !== "roomSighting"),
      ledger: v.ledger.filter((x) => x.event.type !== "said"),
    };
    expect(figures(boardScene(stripped))).toEqual(["p1@vault"]);
    const seenIds = new Set(v.caseFile.flatMap((x) => (x.event.type === "roomSighting" ? x.event.others : [])));
    for (const list of Object.values(boardScene(v).occupants))
      for (const o of list ?? []) if (!o.ghost && o.id !== "p1") expect(seenIds.has(o.id), o.id).toBe(true);
    // The scene is a function of the view alone: a JSON round trip (what the socket sends) gives the same board.
    expect(boardScene(JSON.parse(JSON.stringify(v)) as PlayerView)).toEqual(boardScene(v));
  });

  it("tapes off the room Lockdown shut for that round (design §13)", () => {
    const v = viewFor(createGame(config()), "p1");
    const locked: PlayerView = { ...v, card: { round: 1, id: "lockdown", room: "office" } };
    expect(boardScene(locked).closed).toEqual(["office"]);
    expect(boardScene({ ...v, card: { round: 1, id: "lockdown", room: null } }).closed).toEqual([]);
    expect(boardScene({ ...locked, card: { round: 0, id: "lockdown", room: "office" } }).closed).toEqual([]);
  });

  describe("bells (design §5.1, §5.2, §5.3, §11.1)", () => {
    const bulbs = BANK_JOB.alarm.bulbs;
    const planning = () => viewFor(createGame(config(6)), "p1");

    it("shows every open room's lit bulbs, no preview before you pick", () => {
      const v: PlayerView = { ...planning(), bells: { vault: 2, office: 0 } };
      const { bells } = boardScene(v);
      expect(bells.vault).toEqual({ lit: 2 });
      expect(bells.office).toEqual({ lit: 0 });
    });

    it("previews the rings of the room you picked: the coins past the quiet ones (Office: 2 coins, 1 quiet)", () => {
      const v = planning();
      const office = BANK_JOB.rooms.office!;
      expect(boardScene(v, "office").bells.office).toEqual({ lit: v.bells.office ?? 0, preview: office.coins - office.quietCoins });
      expect(boardScene(v, "vault").bells.vault?.preview).toBe(BANK_JOB.rooms.vault!.coins - BANK_JOB.rooms.vault!.quietCoins);
      // The Lobby's coin rings too (owner, 19 Nov); a room with no coins (Security) previews nothing, and so does the room you didn't pick.
      expect(boardScene(v, "lobby").bells.lobby?.preview).toBe(1);
      expect(boardScene(v, "security").bells.security).not.toHaveProperty("preview");
      expect(boardScene(v, "vault").bells.office).not.toHaveProperty("preview");
    });

    it("the Rooftop and Security have no bulbs: the Rooftop cools, Security never rings (owner, 19 Nov; design §3.1, §5.6)", () => {
      const v = planning();
      expect(boardScene(v).bells.rooftop).toEqual({ lit: 0, quiet: "cools" });
      expect(boardScene(v, "security").bells.security).toEqual({ lit: 0, quiet: "silent" });
      expect(bellKind(v, "rooftop")).toBe("cools");
      expect(bellKind(v, "security")).toBe("silent");
      for (const room of ["lobby", "office", "vault"]) {
        expect(bellKind(v, room), room).toBe("rings");
        expect(boardScene(v).bells[room], room).not.toHaveProperty("quiet");
      }
    });

    it("a Locksmith's full grab previews one ring fewer (design §5.2)", () => {
      const v = planning();
      const locksmith: PlayerView = { ...v, me: { ...v.me, role: "locksmith" } };
      for (const room of ["office", "vault"]) expect(boardScene(locksmith, room).bells[room]?.preview).toBe(BANK_JOB.rooms[room]!.coins - 1);
    });

    it("a Locksmith's muffle follows this game's content overrides: fewerRings 0 rings like anyone's (design §5.2, §11.1)", () => {
      const v = viewFor(createGame({ ...config(6), contentOverrides: { roles: { locksmith: { fewerRings: 0 } } } }), "p1");
      const locksmith: PlayerView = { ...v, me: { ...v.me, role: "locksmith" } };
      expect(boardScene(locksmith, "vault").bells.vault?.preview).toBe(BANK_JOB.rooms.vault!.coins - BANK_JOB.rooms.vault!.quietCoins);
    });

    it("after Soft shoes your coins ring nothing, so nothing is previewed that round (design §5.2, §12)", () => {
      const v = planning();
      const bought = (round: number, perk: object = { kind: "softShoes" }) =>
        ({ seq: 99, event: { type: "perkBought", visibility: { kind: "private", to: v.me.id }, player: v.me.id, round, perk, cost: 2 } }) as unknown as PlayerView["caseFile"][number];
      expect(boardScene(v, "vault").bells.vault?.preview).toBeGreaterThan(0);
      // Bought the round before this one: silent.
      const shod: PlayerView = { ...v, round: 2, caseFile: [...v.caseFile, bought(1)] };
      expect(boardScene(shod, "vault").bells.vault).not.toHaveProperty("preview");
      // Bought this round for the next one, or another perk, or someone else's: no effect yet.
      const other = (e: PlayerView["caseFile"][number]) => ({ ...v, round: 2, caseFile: [...v.caseFile, e] });
      expect(boardScene(other(bought(2)), "vault").bells.vault?.preview).toBeGreaterThan(0);
      expect(boardScene(other(bought(1, { kind: "tail", target: "p2" })), "vault").bells.vault?.preview).toBeGreaterThan(0);
    });

    it("a hidden bell shows '?' unless the view carries the real count (the Hacker who hid it)", () => {
      const v = planning();
      const rest = Object.fromEntries(Object.entries(v.bells).filter(([room]) => room !== "office"));
      const seen = boardScene({ ...v, bells: rest, hiddenBells: ["office"] });
      expect(seen.bells.office).toEqual({ lit: 0, hidden: true });
      expect(seen.bells.vault).toEqual({ lit: 0 });
      expect(boardScene({ ...v, bells: { ...rest, office: 2 }, hiddenBells: ["office"] }).bells.office).toEqual({ lit: 2 });
    });

    it("a taped-off room has no bell and counts its rounds down: CLOSED 2, then CLOSED 1", () => {
      // Raided in round 1: closed through round 1 + tapedRounds.
      const raided = (phase: PlayerView["phase"], round: number): PlayerView => ({ ...planning(), round, phase, taped: { vault: 1 + BANK_JOB.alarm.tapedRounds } });
      const result = boardScene(raided({ kind: "result", round: 1 } as PlayerView["phase"], 1));
      expect(result.bells).not.toHaveProperty("vault");
      expect(result.closed).toContain("vault");
      expect(result.taped).toEqual({ vault: BANK_JOB.alarm.tapedRounds });
      expect(boardScene(raided({ kind: "planning", round: 2 } as PlayerView["phase"], 2)).taped).toEqual({ vault: BANK_JOB.alarm.tapedRounds });
      expect(boardScene(raided({ kind: "planning", round: 3 } as PlayerView["phase"], 3)).taped).toEqual({ vault: 1 });
    });
  });

  describe("the bells between rounds: the cooling shows when the next planning starts (design §4.1, §4.2 step 6, §5.6)", () => {
    type Cmd = PlayerCommand | SystemCommand;
    const grab = (player: string, room: string, ability?: object): PlayerCommand =>
      ({ type: "submitMove", player, move: { room, duffel: BANK_JOB.rooms[room]?.coins ?? 0, pocket: 0, ...(ability ? { ability } : {}) } }) as PlayerCommand;
    /** The phase's deadline (an awaited meeting is scheduled first), or null while planning or once the game is over. */
    const next = (s: GameState): Cmd[] | null => {
      const p = s.phase;
      if (p.kind === "alibi" || p.kind === "result") return [{ type: "advance", deadline: { kind: p.kind, round: p.round } }];
      if (p.kind === "awaitingMeeting")
        return [...(s.scheduledMeeting ? [] : [{ type: "scheduleMeeting", meetingId: p.meetingId, slot: `s-${p.meetingId}` } as SystemCommand]), { type: "advance", deadline: { kind: "openMeeting", meetingId: p.meetingId } }];
      if (p.kind === "meeting") return [{ type: "advance", deadline: { kind: "closeMeeting", meetingId: p.meetingId } }];
      if (p.kind === "shakedownPending") return [{ type: "advance", deadline: { kind: "resolveShakedown", meetingId: p.meetingId } }];
      return null;
    };
    /** Every state from `s` up to the next planning (or the end), and that last one. */
    const between = (s: GameState): { states: GameState[]; last: GameState } => {
      const states: GameState[] = [];
      for (let cmds = next(s); cmds; cmds = next(s)) {
        states.push(s);
        s = run(s, ...cmds);
      }
      return { states, last: s };
    };
    const rungOf = (v: PlayerView) => v.ledger.flatMap(({ event: e }) => (e.type === "bellsRung" ? [e] : [])).at(-1)!;
    const lit = (v: PlayerView, room: string) => boardScene(v).bells[room]?.lit;

    it("alibi window and result window show the round's rung bulbs; the next planning shows them cooled (3 and 12 players)", () => {
      for (const n of [3, 12]) {
        // The Vault rings 3, the Office 2, the Lobby 1; the rest lie low on the Rooftop.
        const moves = Array.from({ length: n }, (_, i) => grab(`p${i + 1}`, ["vault", "office", "lobby"][i] ?? "rooftop"));
        const { states, last } = between(run(createGame(config(n)), ...moves, round(1)));
        expect(states.map((s) => s.phase.kind), `${n}`).toEqual(["alibi", "result"]);
        for (const s of states) {
          const v = viewFor(s, "p1");
          const rung = rungOf(v);
          expect(rung.bells).toMatchObject({ vault: 3, office: 2, lobby: 1 });
          for (const room of ["vault", "office", "lobby"]) expect(lit(v, room), `${n} ${s.phase.kind} ${room}`).toBe(rung.bells[room]);
          // The view itself already holds the cooled bells (§4.2 step 6); only the board waits.
          expect(v.bells.vault).toBeLessThan(3);
          // A reload: the board is a function of the view alone.
          expect(boardScene(JSON.parse(JSON.stringify(v)) as PlayerView)).toEqual(boardScene(v));
        }
        const planning = viewFor(last, "p1");
        expect(planning.phase).toEqual({ kind: "planning", round: 2 });
        for (const room of ["vault", "office", "lobby"]) expect(lit(planning, room), `${n} planning ${room}`).toBe(planning.bells[room]);
        expect(lit(planning, "vault")).toBeLessThan(3);
        // The Rooftop and Security keep their icons throughout.
        expect(boardScene(viewFor(states[0]!, "p1")).bells.rooftop).toEqual({ lit: 0, quiet: "cools" });
        expect(boardScene(viewFor(states[0]!, "p1")).bells.security).toEqual({ lit: 0, quiet: "silent" });
      }
    });

    it("a raided room stays CLOSED with no bell through the briefing; the other rooms show their rings (design §5.3, §9.2)", () => {
      // The Vault is rung 6 times (raided); the Office twice, the Lobby once.
      const { states, last } = between(run(createGame(config()), grab("p1", "vault"), grab("p2", "vault"), grab("p3", "office"), grab("p4", "lobby"), round(1)));
      expect(states.map((s) => s.phase.kind)).toEqual(expect.arrayContaining(["alibi", "awaitingMeeting", "meeting"]));
      for (const s of states) {
        const scene = boardScene(viewFor(s, "p1"));
        expect(scene.bells, s.phase.kind).not.toHaveProperty("vault");
        expect(scene.closed).toContain("vault");
        expect(scene.bells.office, s.phase.kind).toEqual({ lit: 2 });
        expect(scene.bells.lobby, s.phase.kind).toEqual({ lit: 1 });
      }
      const planning = boardScene(viewFor(last, "p1"));
      expect(planning.bells).not.toHaveProperty("vault");
      expect(planning.bells.office).toEqual({ lit: 1 });
    });

    it("game over: the final board shows the last round's rung bulbs, not the cooled ones (design §6.2)", () => {
      // A 4-coin bank: the Vault (3) and the Lobby (1) empty it in round 1, the rest cool on the Rooftop.
      const s = run(createGame({ ...config(), contentOverrides: { bank: { coinsPerPlayer: 1 } } }), grab("p1", "vault"), grab("p2", "lobby"), grab("p3", "rooftop"), grab("p4", "rooftop"), round(1));
      const v = viewFor(s, "p1");
      expect(v.phase.kind).toBe("ended");
      expect(v.ledger.some(({ event: e }) => e.type === "bellsCooled")).toBe(true);
      expect(v.bells.vault).toBe(0);
      expect(lit(v, "vault")).toBe(3);
      expect(lit(v, "lobby")).toBe(1);
    });

    it("a bell the Hacker hid: '?' to everyone else until the next round; the Hacker sees the real bulbs it learned (design §5.1, §11.1)", () => {
      // p1 (Hacker) hides the Office, which p2 and p3 ring twice each: 4 lit, 3 once cooled.
      const start = run(createGame(config(), ["hacker"]), grab("p1", "vault", { kind: "hide", room: "office" }), grab("p2", "office"), grab("p3", "office"), grab("p4", "lobby"), round(1));
      const { states, last } = between(start);
      for (const s of states) {
        expect(boardScene(viewFor(s, "p2")).bells.office, s.phase.kind).toEqual({ lit: 0, hidden: true });
        const hacker = viewFor(s, "p1");
        expect(boardScene(hacker).bells.office, s.phase.kind).toEqual({ lit: 3 });
        expect(lit(viewFor(s, "p2"), "vault")).toBe(3);
      }
      // The next round it reappears, cooled, for everyone.
      for (const p of ["p1", "p2"]) expect(boardScene(viewFor(last, p)).bells.office, p).toEqual({ lit: 3 });
    });

    it("a called emergency, its meeting and a pending shakedown all show the rung bulbs; the next planning cools them (design §9.3, §9.6, §12)", () => {
      // Bail on the market, so a passed shakedown opens its Bail choice window (shakedownPending).
      let s: GameState = { ...createGame(config(5)), shop: ["bail", "tail", "softShoes"] };
      s = run(s, grab("p1", "vault"), grab("p2", "office"), grab("p3", "lobby"), grab("p4", "rooftop"), grab("p5", "rooftop"), round(1));
      while (s.phase.kind !== "result") s = run(s, ...next(s)!);
      const vote = (player: string): PlayerCommand => ({ type: "castVote", player, vote: { kind: "shakedown", target: "p2" } }) as PlayerCommand;
      const seen: GameState[] = [];
      s = run(s, { type: "callEmergency", player: "p3" } as PlayerCommand);
      expect(s.phase.kind).toBe("result");
      expect(s.pendingEmergency).not.toBeNull();
      seen.push(s);
      s = run(s, { type: "advance", deadline: { kind: "openMeeting", meetingId: "emergency-1" } }, vote("p1"), vote("p3"), vote("p4"), vote("p5"));
      expect(s.phase.kind).toBe("meeting");
      seen.push(s);
      s = run(s, { type: "advance", deadline: { kind: "closeMeeting", meetingId: "emergency-1" } });
      expect(s.phase.kind).toBe("shakedownPending");
      seen.push(s);
      for (const st of seen) {
        const v = viewFor(st, "p2");
        for (const room of ["vault", "office", "lobby"]) expect(lit(v, room), `${st.phase.kind} ${room}`).toBe(rungOf(v).bells[room]);
        expect(lit(v, "vault"), st.phase.kind).toBe(3);
      }
      const planning = viewFor(between(s).last, "p2");
      expect(planning.phase).toEqual({ kind: "planning", round: 2 });
      for (const room of ["vault", "office", "lobby"]) expect(lit(planning, room), room).toBe(planning.bells[room]);
      expect(lit(planning, "vault")).toBeLessThan(3);
    });

    it("a room shut by Lockdown: closed while planned; between rounds open as today (the card ends with the round) with its bell as the round left it; cooled next round (design §13)", () => {
      // Round 1 lights the Office twice (1 once cooled, nobody on the Rooftop); round 2 a Lockdown shuts it, so nothing rings it.
      let s = between(run(createGame(config()), grab("p1", "office"), grab("p2", "vault"), grab("p3", "lobby"), grab("p4", "lobby"), round(1))).last;
      expect(s.bells.office).toBe(1);
      s = { ...s, card: { round: 2, id: "lockdown", room: "office" } };
      expect(boardScene(viewFor(s, "p1")).closed).toContain("office");
      s = run(s, grab("p1", "lobby"), grab("p2", "rooftop"), grab("p3", "rooftop"), grab("p4", "rooftop"), round(2));
      const { states, last } = between(s);
      for (const st of states) {
        const v = viewFor(st, "p1");
        const scene = boardScene(v);
        expect(scene.closed, st.phase.kind).not.toContain("office");
        // Not rung in round 2: its bulb from round 1, not yet cooled to 0.
        expect(scene.bells.office, st.phase.kind).toEqual({ lit: 1 });
        expect(v.bells.office).toBe(0);
        expect(scene.bells.lobby, st.phase.kind).toEqual({ lit: rungOf(v).bells.lobby });
      }
      const planning = boardScene(viewFor(last, "p1"));
      expect(planning.closed).not.toContain("office");
      expect(planning.bells.office).toEqual({ lit: 0 });
      expect(planning.bells.lobby).toEqual({ lit: viewFor(last, "p1").bells.lobby });
    });

    it("a room the Fixer reopened comes back at 0 from the end of its round (design §5.3, §11.1)", () => {
      // Round 1: the Vault is raided. Round 2: the Fixer (p1) tears its tape off.
      let s = between(run(createGame(config(), ["fixer"]), grab("p1", "lobby"), grab("p2", "vault"), grab("p3", "vault"), grab("p4", "rooftop"), round(1))).last;
      s = run(s, grab("p1", "lobby", { kind: "reopen", room: "vault" }), grab("p2", "rooftop"), grab("p3", "rooftop"), grab("p4", "rooftop"), round(2));
      const { states, last } = between(s);
      for (const st of states) {
        const scene = boardScene(viewFor(st, "p2"));
        expect(scene.bells.vault, st.phase.kind).toEqual({ lit: 0 });
        expect(scene.closed).not.toContain("vault");
      }
      expect(boardScene(viewFor(last, "p2")).bells.vault).toEqual({ lit: 0 });
    });
  });

  it("lights the bank by thirds of the round cap: day, dusk, night (ui-style, design §6.2)", () => {
    expect([1, 4, 5, 8, 9, 12].map((r) => timeOfRound(r, 12))).toEqual(["day", "day", "dusk", "dusk", "night", "night"]);
    // A 6-round Learn the game crew sees dusk and night too. design §14
    expect([1, 2, 3, 4, 5, 6].map((r) => timeOfRound(r, 6))).toEqual(["day", "day", "dusk", "dusk", "night", "night"]);
  });

  it("gives each seat its index as the look and a crew-unique tag", () => {
    const looks = seatLooks(viewFor(createGame(config()), "p2"));
    expect([...looks.values()].map((l) => l.look)).toEqual([0, 1, 2, 3]);
    expect(looks.get("p2")).toMatchObject({ name: "BB1", bot: true });
    expect(new Set([...looks.values()].map((l) => l.tag)).size).toBe(4);
  });
});
