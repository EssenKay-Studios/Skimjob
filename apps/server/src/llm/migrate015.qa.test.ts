// QA for #345 after the rebase onto #346: production already ran 016_bot_seats
// before 015_llm_costs existed, so the next boot must still apply 015 (and only
// it), and the cost table must work there. design §19.4.
import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it } from "vitest";
import { migrate, MIGRATIONS_DIR } from "../migrate";
import { freshDb, insertUser } from "../testkit";

it("a database already at 016 gets 015 on the next boot, and its cost row cascades with the game", { timeout: 60_000 }, async () => {
  const db = await freshDb();
  try {
    const dir = await mkdtemp(join(tmpdir(), "skimjob-015-"));
    for (const f of await readdir(MIGRATIONS_DIR)) {
      if (f.endsWith(".sql") && f !== "015_llm_costs.sql" && f !== "021_llm_cost_split.sql" && f !== "023_bots_engine_decides.sql") await writeFile(join(dir, f), await readFile(new URL(f, MIGRATIONS_DIR), "utf8"));
    }
    expect(await migrate(db, pathToFileURL(dir + "/"))).toContain("016_bot_seats.sql");
    expect(await migrate(db)).toEqual(["015_llm_costs.sql", "021_llm_cost_split.sql", "023_bots_engine_decides.sql"]);
    expect(await migrate(db)).toEqual([]);
    const user = await insertUser(db, "Host");
    const [g] = await db.query<{ id: string }>("insert into games (host_user_id, invite_code) values ($1, 'CODE15') returning id", [user]);
    await db.query("insert into llm_costs (game_id, tokens_in) values ($1, 5)", [g!.id]);
    await db.query("delete from games where id = $1", [g!.id]);
    expect(await db.query("select * from llm_costs")).toEqual([]);
  } finally {
    await db.close();
  }
});
