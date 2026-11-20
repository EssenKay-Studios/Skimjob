// The LLM cost script (#345): prints each game's running LLM cost total and
// games per day, from the database the server uses (same env: DATABASE_URL,
// or PGlite). `pnpm --filter @skimjob/server llm:costs`, or on the box
// `node dist/llm-costs.js` (docs/deploy.md "The LLM reader").
import { loadConfig, StartupError } from "./config";
import { costReport } from "./llm/cost";
import { openDatabase } from "./startup";

try {
  const { db } = await openDatabase(loadConfig());
  try {
    process.stdout.write(await costReport(db));
  } finally {
    await db.close();
  }
} catch (err) {
  console.error(`llm-costs: ${err instanceof StartupError ? err.message : err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
  process.exit(1);
}
