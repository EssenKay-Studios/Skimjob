// The Talking bots trial runner's core (#354; design §19.4): plays games of only
// bots with Talking bots on, one after the other, through the server's real
// paths (lobby, live game, LLM layer, brain, talk, whispers), on the shortest
// session preset. Stops starting games once the dollar cap is reached. Never
// run in CI: tests pass the fake adapter.
import { randomBytes } from "node:crypto";
import { drawBotIdentity } from "@skimjob/bots";
import { createGuestUser } from "../auth";
import { systemClock } from "../clock";
import type { LlmConfig, LlmModelConfig } from "../config";
import type { Db } from "../db";
import { gameConfig, playerIdFor } from "../lobby";
import { buildServer } from "../server";
import { BOT_NAMES, botName, DEFAULT_SETTINGS } from "../settings";
import { createGameStore } from "../store";
import { tickFor } from "../timing";
import { costReport } from "./cost";
import { llmLayer } from "./layer";
import type { LlmAdapter } from "./types";

export interface TrialOptions {
  readonly db: Db;
  readonly llm: LlmConfig;
  readonly games: number;
  readonly players: number;
  /** Stop starting new games once the games played have cost this many dollars. */
  readonly capDollars: number;
  /** TIME_SCALE (every deadline runs faster); 1 is real time, 15 minutes a game. */
  readonly timeScale?: number;
  readonly adapterFor?: (m: LlmModelConfig) => LlmAdapter;
  readonly log?: (line: string) => void;
}

/** Plays the games and returns the cost report (the cost script's text) for them. */
export async function runTrial(opts: TrialOptions): Promise<string> {
  const { db, llm, log = () => {} } = opts;
  if (llm.off) throw new Error("LLM_OFF=1 is set: the trial needs real LLM calls");
  if (!llm.decision || !llm.talk) throw new Error("set LLM_PROVIDER, LLM_MODEL, LLM_TALK_PROVIDER and LLM_TALK_MODEL: the trial needs both models");
  const store = createGameStore(db);
  const timeScale = opts.timeScale ?? 1;
  const app = buildServer({ db, store, clock: systemClock, timeScale, tickMs: tickFor(timeScale), llm: llmLayer({ config: llm, db, ...(opts.adapterFor && { adapterFor: opts.adapterFor }) }) });
  await app.ready();
  try {
    for (let n = 1; n <= opts.games; n++) {
      const [row] = await db.query<{ spent: string }>("select coalesce(sum(dollars), 0)::text as spent from llm_costs");
      const spent = Number(row?.spent ?? 0);
      if (spent >= opts.capDollars) {
        log(`cap $${opts.capDollars} reached ($${spent.toFixed(4)}): not starting game ${n}`);
        break;
      }
      // Seated and started here, not through the lobby routes: those need a person (the host) in a seat.
      const id = await store.create({ hostUserId: (await createGuestUser(db, "Trial")).id, inviteCode: randomBytes(5).toString("hex"), settings: { ...DEFAULT_SETTINGS, talkingBots: true, sessionLength: "15m" } });
      const seats = BOT_NAMES.slice(0, opts.players).map((name, seat_no) => ({ seat_no, nickname: botName(name), is_bot: true }));
      for (const s of seats) await db.query("insert into seats (game_id, seat_no, nickname, is_bot) values ($1, $2, $3, true)", [id, s.seat_no, s.nickname]);
      const seed = randomBytes(16).toString("hex");
      await store.start(id, gameConfig({ ...DEFAULT_SETTINGS, talkingBots: true, sessionLength: "15m" }, seats, seed), async (tx) => {
        for (const s of seats) await tx.query("update seats set player_id = $3, bot_personality = $4 where game_id = $1 and seat_no = $2", [id, s.seat_no, playerIdFor(s.seat_no), drawBotIdentity(seed, s.seat_no).personality]);
      });
      await app.live.settle(id);
      log(`game ${n}/${opts.games} started (${id})`);
      // ponytail: no per-game timeout; a bot-only game always ends at the round cap. Add one if a trial ever hangs.
      while ((await db.query<{ status: string }>("select status from games where id = $1", [id]))[0]?.status !== "ended") await new Promise((r) => setTimeout(r, 500));
      await app.live.botsIdle();
      log(`game ${n}/${opts.games} ended`);
    }
  } finally {
    await app.close();
  }
  return costReport(db);
}
