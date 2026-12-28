// What must a change test? (docs/testing.md "Scoped tests")
//   node scripts/scope.mjs           changed paths (one per line) on stdin -> JSON { full, unit, e2e, sim, reason }
//   node scripts/scope.mjs --run     `pnpm test:scoped`: scope the diff against origin/main and run it
// unit: "all", "" (none) or package dirs ("scripts" for the repo tooling's tests); e2e: run the e2e suite; sim: games.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = /^(apps|packages)\/[^/]+\/(src|e2e)\/.*\.(tsx?|css)$/;
const TEST = /\.(test|testkit)\.tsx?$/;
export const SPEC = /\/e2e\/.*\.spec\.ts$/;
const RULES = ["packages/engine", "packages/content", "packages/bots"];
const FULL = { full: true, unit: "all", e2e: true, sim: 200 };
// Repo tooling: its own tests only, no sim or e2e.
const TOOLING = /^(scripts\/.*\.test\.ts|\.github\/)/;
// Docs: the static checks only.
const DOCS = /(^docs\/|\.md$)/;

// Workspace packages and what each depends on, from the package.json files.
export function buildGraph(files, readFile) {
  const dirOf = {}; // package name -> dir
  const needs = {}; // dir -> workspace package names it depends on
  for (const f of files) {
    const m = /^((?:apps|packages)\/[^/]+)\/package\.json$/.exec(f);
    if (!m) continue;
    const pkg = JSON.parse(readFile(f));
    dirOf[pkg.name] = m[1];
    needs[m[1]] = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
  }
  return {
    // The package and everything that depends on it, directly or not.
    dependents(dir) {
      const out = new Set([dir]);
      for (let grew = true; grew; ) {
        grew = false;
        for (const [d, names] of Object.entries(needs)) {
          if (!out.has(d) && names.some((n) => out.has(dirOf[n]))) out.add(d), (grew = true);
        }
      }
      return out;
    },
  };
}

// What a diff needs: the unit tests of the changed packages and the packages that depend on them, the e2e suite when
// any app or package source changed (it is a few full-game runs, so it runs whole), and the sim smoke for rules.
export function scope(changed, graph) {
  if (!changed.some(Boolean)) return { ...FULL, reason: "no changed paths" };
  const unit = new Set();
  let e2e = false;
  let sim = 0;
  for (const f of changed.filter(Boolean)) {
    if (TOOLING.test(f)) {
      unit.add("scripts");
      continue;
    }
    if (f === "docs/design.md") unit.add("packages/content").add("apps/web"); // their tests read it
    if (DOCS.test(f)) continue;
    if (!SOURCE.test(f)) return { ...FULL, reason: `${f} is config or not source` };
    const pkg = f.split("/").slice(0, 2).join("/");
    if (SPEC.test(f) || f.startsWith(`${pkg}/e2e/`)) {
      e2e = true;
      continue;
    }
    for (const d of TEST.test(f) ? [pkg] : graph.dependents(pkg)) unit.add(d);
    if (TEST.test(f)) continue;
    e2e = true;
    if (RULES.includes(pkg)) unit.add("packages/engine"), (sim = 50);
  }
  return { full: false, unit: [...unit].sort().join(" "), e2e, sim, reason: "scoped" };
}

const out = (cmd, args, cwd = root) => execFileSync(cmd, args, { cwd, encoding: "utf8", maxBuffer: 1 << 28 });
const lines = (s) => s.split("\n").filter(Boolean);

// Paths this checkout changed against origin/main (committed, staged, unstaged and untracked).
export function changedPaths() {
  const base = out("git", ["merge-base", "origin/main", "HEAD"]).trim();
  return [...lines(out("git", ["diff", "--name-only", "--no-renames", base])), ...lines(out("git", ["ls-files", "--others", "--exclude-standard"]))];
}

function main(mode) {
  const files = lines(out("git", ["ls-files"])).filter((f) => existsSync(join(root, f))); // not deleted in the working tree
  const graph = buildGraph(files, (f) => readFileSync(join(root, f), "utf8"));
  if (mode !== "--run") return console.log(JSON.stringify(scope(lines(readFileSync(0, "utf8")), graph)));
  const s = scope(changedPaths(), graph);
  console.log(JSON.stringify(s));
  const run = (cmd, args, cwd = root) => spawnSync(cmd, args, { cwd, stdio: "inherit" }).status === 0 || process.exit(1);
  if (s.unit) run("pnpm", ["test", ...(s.unit === "all" ? [] : s.unit.split(" "))]);
  if (s.e2e) run("npx", ["playwright", "test"], join(root, "apps/web"));
  if (s.sim) run("bash", ["scripts/sim-smoke.sh", String(s.sim)]);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv[2]);
