// The Talking bots trial runner (#354): `pnpm --filter @skimjob/server llm:trial -- --games 3 --players 6 --cap 2`,
// or on the box `node dist/llm-trial.js` (docs/deploy.md "Talking bots trial"). Real API calls, so never in
// CI or tests (llm/trial.ts is what they run). It plays in its own in-memory database, never the server's.
import { parseArgs } from "node:util";
import { loadConfig, StartupError } from "./config";
import { runTrial } from "./llm/trial";
import { openDatabase } from "./startup";

try {
  const { values } = parseArgs({ args: process.argv.slice(2).filter((a) => a !== "--"), options: { games: { type: "string", default: "1" }, players: { type: "string", default: "6" }, cap: { type: "string" } } });
  const [games, players, cap] = [Number(values.games), Number(values.players), Number(values.cap)];
  if (!Number.isInteger(games) || games < 1 || !Number.isInteger(players) || !(cap > 0)) throw new StartupError("usage: llm-trial --games N [--players N (default 6)] --cap <dollars>");
  const config = loadConfig();
  const { db } = await openDatabase({ ...config, databaseUrl: null, pgliteDir: null });
  try {
    process.stdout.write(await runTrial({ db, llm: config.llm, games, players, capDollars: cap, timeScale: config.timeScale, log: (l) => console.error(l) }));
  } finally {
    await db.close();
  }
} catch (err) {
  console.error(`llm-trial: ${err instanceof StartupError ? err.message : err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
  process.exit(1);
}
