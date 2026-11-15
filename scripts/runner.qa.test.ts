import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

// QA for #329: poll.sh's gather() counts a PR as the ticket's PR only when karthik24iyer opened it from a branch
// in this repo. Edge cases next to runner.test.ts: deleted forks, ghost users, look-alike logins and repos.
const ROOT = process.cwd();
const tmp = mkdtempSync(join(ROOT, "..", ".skimjob-runner-qa-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const R = "repos/EssenKay-Studios/Skimjob";
const OK = "EssenKay-Studios/Skimjob";

// Serves $GH_FIX/<path with non-alphanumerics as _>.json through --jq; anything else fails like an API error.
const GH_STUB = `#!/bin/bash
[ "$1" = auth ] && { echo tok; exit 0; }
shift; path= jq=
while [ $# -gt 0 ]; do case $1 in --jq) jq=$2; shift 2 ;; -*) shift ;; *) path=$1; shift ;; esac; done
f=$GH_FIX/$(printf %s "$path" | tr -c 'A-Za-z0-9' _).json
[ -f "$f" ] || exit 1
if [ -n "$jq" ]; then jq -r "$jq" "$f"; else cat "$f"; fi
`;

let n = 0;
/** Runs `poll.sh check 9` (dry run) with these open PRs: its output and the PR the stub gate was asked about. */
function check(prs: unknown[]) {
  const dir = join(tmp, `w${n++}`), bin = join(dir, "bin"), fix = join(dir, "fix"), repo = join(dir, "repo"), work = join(dir, "work");
  for (const d of [bin, fix, join(repo, "scripts"), join(repo, "docs/pipeline"), join(work, "jobs")]) mkdirSync(d, { recursive: true });
  writeFileSync(join(bin, "gh"), GH_STUB);
  chmodSync(join(bin, "gh"), 0o755);
  copyFileSync(join(ROOT, "scripts/agent-start.ts"), join(repo, "scripts/agent-start.ts"));
  writeFileSync(join(repo, "docs/pipeline/verdicts.sh"), `echo "#$1" > ${join(dir, "asked")}; echo "MERGEABLE: no (x)"\n`);
  const fixture = (path: string, data: unknown) => writeFileSync(join(fix, `${path.replace(/[^A-Za-z0-9]/g, "_")}.json`), JSON.stringify(data));
  const labels = ["agent:max", "on:mac"];
  fixture(`${R}/issues/9`, {
    number: 9, title: "T", user: { login: "karthik24iyer" }, type: { name: "Task" }, body: "### Area\n\nci",
    labels: labels.map((name) => ({ name })), issue_field_values: [{ issue_field_name: "Effort", single_select_option: { name: "Low" } }],
  });
  fixture(`${R}/issues/9/events?per_page=100`, labels.map((name) => ({ event: "labeled", label: { name }, actor: { login: "karthik24iyer" }, created_at: "2026-11-10T10:00:00Z" })));
  fixture(`${R}/issues/9/comments?per_page=100`, []);
  fixture(`${R}/issues?state=open&per_page=100`, []);
  fixture(`${R}/pulls?state=open&per_page=100`, prs);
  const env: NodeJS.ProcessEnv = { PATH: `${bin}:${process.env.PATH}`, HOME: dir, GH_FIX: fix, GH_TOKEN: "tok", DRY_RUN: "1",
    ENV_FILE: join(dir, "none"), PLACE: "mac", REPO_DIR: repo, WORK_DIR: work, E2E_PORT_BASE: "41" };
  const r = spawnSync("bash", [join(ROOT, "docs/pipeline/runner/poll.sh"), "check", "9"], { env, encoding: "utf8" });
  return { out: r.stdout + r.stderr, asked: existsSync(join(dir, "asked")) ? readFileSync(join(dir, "asked"), "utf8").trim() : "none" };
}
const pr = (number: number, user: unknown, repo: unknown, body = "Closes #9") => ({ number, body, user, head: { repo } });

describe("poll.sh gather(): whose PR counts (#329, common.md Security)", () => {
  it("ignores a PR from a deleted fork (head.repo null)", () => {
    expect(check([pr(12, { login: "karthik24iyer" }, null)])).toEqual({ out: expect.stringContaining("start build"), asked: "none" });
  });
  it("ignores a PR by a deleted (ghost) user", () => {
    expect(check([pr(12, null, { full_name: OK })])).toEqual({ out: expect.stringContaining("start build"), asked: "none" });
  });
  it("ignores look-alike logins and repos", () => {
    const out = check([
      pr(10, { login: "Karthik24iyer" }, { full_name: OK }),
      pr(11, { login: "karthik24iyer-x" }, { full_name: OK }),
      pr(12, { login: "karthik24iyer" }, { full_name: "EssenKay-Studios/Skimjob-fork" }),
      pr(13, { login: "karthik24iyer" }, { full_name: "essenkay-studios/skimjob2" }),
    ]);
    expect(out).toEqual({ out: expect.stringContaining("start build"), asked: "none" });
  });
  it("picks the owner's same-repo PR among strangers' PRs that all say Closes #9, numbered either side", () => {
    const out = check([pr(11, { login: "mallory" }, { full_name: OK }), pr(14, { login: "karthik24iyer" }, { full_name: OK }), pr(12, { login: "karthik24iyer" }, { full_name: "mallory/Skimjob" }), pr(20, { login: "mallory" }, { full_name: "mallory/Skimjob" })]);
    expect(out.asked).toBe("#14");
    expect(out.out).not.toContain("start build");
  });
  it("still matches only the ticket's number among the owner's PRs", () => {
    const out = check([pr(12, { login: "karthik24iyer" }, { full_name: OK }, "Closes #99"), pr(13, { login: "karthik24iyer" }, { full_name: OK }, "Fixes #9")]);
    expect(out.asked).toBe("#13");
  });
});
