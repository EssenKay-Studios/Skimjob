// Per-game CSV/JSON output and the printed report.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GAME_COLUMNS, PLAYER_COLUMNS, csvCell, gameRows, playerRows, prepareOutDir, toCsv, writeOutputs } from "./output";
import { formatReport, summarize } from "./report";
import { MEASURES } from "./suite/targets";
import { gameRec, seat } from "./testkit";

const games = [
  gameRec({ seed: "a,b", players: 2, playerRecords: [seat({ id: "p1" }), seat({ id: "p2" })], winners: ["p1"] }),
  gameRec({ seed: "c", players: 2, endedBy: "bust", playerRecords: [seat({ id: "p1" }), seat({ id: "p2" })] }),
];

describe("CSV", () => {
  it("quotes only fields that need it", () => {
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell("x\ny")).toBe('"x\ny"');
    expect(csvCell(null)).toBe("");
    expect(csvCell(false)).toBe("false");
    expect(toCsv(["a", "b"], [[1, "x,y"]])).toBe('a,b\n1,"x,y"\n');
  });
  it("one row per game and one per seat, matching the headers", () => {
    expect(gameRows(games)).toHaveLength(2);
    expect(gameRows(games).every((r) => r.length === GAME_COLUMNS.length)).toBe(true);
    expect(playerRows(games)).toHaveLength(4);
    expect(playerRows(games).every((r) => r.length === PLAYER_COLUMNS.length)).toBe(true);
  });
});

describe("writeOutputs", () => {
  it("writes games.csv, players.csv, games.json and summary.json", () => {
    const dir = mkdtempSync(join(tmpdir(), "sim-out-"));
    try {
      const files = writeOutputs(join(dir, "nested"), games, summarize(games), { seed: "x" });
      expect(files.map((f) => f.slice(f.lastIndexOf("/") + 1))).toEqual(["games.csv", "players.csv", "games.json", "summary.json"]);
      expect(JSON.parse(readFileSync(files[2] as string, "utf8"))).toEqual(games);
      expect(JSON.parse(readFileSync(files[3] as string, "utf8")).options).toEqual({ seed: "x" });
      expect(readFileSync(files[0] as string, "utf8").split("\n")[1]).toMatch(/^"a,b",2,bankLow/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("prepareOutDir — checked before any game runs (PR #10 QA)", () => {
  it("creates a missing directory and accepts an existing one", () => {
    const dir = mkdtempSync(join(tmpdir(), "sim-prep-"));
    try {
      expect(prepareOutDir(join(dir, "a", "b"))).toBeNull();
      expect(prepareOutDir(join(dir, "a", "b"))).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it("refuses a file in place of the directory, or a directory in place of an output file", () => {
    const dir = mkdtempSync(join(tmpdir(), "sim-prep-"));
    try {
      writeFileSync(join(dir, "file"), "x");
      expect(prepareOutDir(join(dir, "file"))).toMatch(/not a directory/);
      expect(prepareOutDir(join(dir, "file", "below"))).toMatch(/--out/);
      mkdirSync(join(dir, "out", "games.csv"), { recursive: true });
      expect(prepareOutDir(join(dir, "out"))).toMatch(/games\.csv exists and is not a file/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("formatReport", () => {
  it("shows every measure with its target, one column per crew size — core §10", () => {
    const text = formatReport(summarize([...games, gameRec({ players: 3 })]), "title");
    for (const m of MEASURES) expect(text).toContain(m.label);
    expect(text).toMatch(/2p\s+3p/);
    expect(text).toMatch(/bust \(aim\) %\s+8–20%\s+50\.0\s+0\.0/);
  });
  it("warns about refused commands", () => {
    expect(formatReport(summarize([gameRec({ rejections: 2 })]), "t")).toContain("WARNING: bots sent 2 refused commands");
  });
});
