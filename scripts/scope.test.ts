import { describe, expect, it } from "vitest";
import { buildGraph, scope } from "./scope.mjs";

// A tiny repo: server and web depend on engine, engine on content.
const text: Record<string, string> = {
  "apps/server/package.json": '{"name":"@skimjob/server","dependencies":{"@skimjob/engine":"workspace:*"}}',
  "apps/web/package.json": '{"name":"@skimjob/web","dependencies":{"@skimjob/engine":"workspace:*"}}',
  "packages/engine/package.json": '{"name":"@skimjob/engine","dependencies":{"@skimjob/content":"workspace:*"}}',
  "packages/content/package.json": '{"name":"@skimjob/content"}',
};
const run = (...changed: string[]) => scope(changed, buildGraph(Object.keys(text), (f: string) => text[f]));
const none = { full: false, unit: "", e2e: false, sim: 0 };

describe("scope", () => {
  it("runs nothing for docs only", () => {
    expect(run("docs/decisions.md", "README.md")).toMatchObject(none);
  });

  it("runs the content and web tests for the rules spec, which they read", () => {
    expect(run("docs/design.md")).toMatchObject({ ...none, unit: "apps/web packages/content" });
  });

  it("runs only the scripts tests for a tooling test", () => {
    expect(run("scripts/scope.test.ts")).toMatchObject({ ...none, unit: "scripts" });
  });

  it("runs everything for config or other non-source files", () => {
    for (const f of ["package.json", "apps/web/package.json", "scripts/scope.mjs", "scripts/sim-smoke.sh", "apps/server/migrations/001.sql"]) {
      expect(run(f)).toMatchObject({ full: true, unit: "all", e2e: true, sim: 200 });
    }
  });

  it("runs everything when nothing changed", () => {
    expect(run()).toMatchObject({ full: true });
  });

  it("runs a package's unit tests, its dependents' and the e2e suite for a source change", () => {
    expect(run("apps/web/src/Chat.tsx")).toMatchObject({ ...none, unit: "apps/web", e2e: true });
    expect(run("apps/server/src/chat.ts")).toMatchObject({ ...none, unit: "apps/server", e2e: true });
  });

  it("adds the engine tests and the sim smoke for the rules packages", () => {
    expect(run("packages/content/src/index.ts")).toMatchObject({
      unit: "apps/server apps/web packages/content packages/engine",
      e2e: true,
      sim: 50,
    });
  });

  it("runs only its own package for a unit test, and the e2e suite for an e2e file", () => {
    expect(run("apps/web/src/Chat.test.ts")).toMatchObject({ ...none, unit: "apps/web" });
    expect(run("apps/web/e2e/game.spec.ts")).toMatchObject({ ...none, e2e: true });
    expect(run("apps/web/e2e/setupGame.ts")).toMatchObject({ ...none, e2e: true });
  });
});
