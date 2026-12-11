// fanout starts one Orca worker per spec on a role's entries, at most four at
// a time, prints the ledger from each worker's effective launch, and cleans up
// a worker with its worktree and branch (docs/SPIKES.md S1, S2). A fake orca
// stands in for the CLI and records each call. Its worker records are shaped
// like Orca 1.4.304's, which names a new worktree only in `worker.worktreeId`.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const fanout = join(root, "plugins/pstack/skills/poteto-mode/scripts/fanout");
const fake = join(root, "tests/fixtures/fake-orca.mjs");
chmodSync(fake, 0o755);

let dir;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "fanout-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const git = (cwd, ...args) => spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" } });

function repo() {
  const path = join(dir, "repo");
  mkdirSync(path);
  git(path, "init", "-q", "-b", "main");
  git(path, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "base");
  git(path, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "unpushed");
  return path;
}

function run(args, { cwd = dir, sheet } = {}) {
  const sheetFile = join(dir, "models.md");
  if (sheet !== undefined) writeFileSync(sheetFile, sheet);
  const r = spawnSync(fanout, [...args, ...(args[0] === "start" ? ["--sheet", sheetFile] : [])], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, ORCA_CLI_COMMAND: fake, FAKE_ORCA_DIR: dir, GIT_CONFIG_GLOBAL: "/dev/null" },
  });
  return { status: r.status, lines: r.stdout.split("\n").filter(Boolean).map((l) => JSON.parse(l)), stderr: r.stderr };
}

const calls = () => readFileSync(join(dir, "calls.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const starts = () => calls().filter((c) => c[1] === "worker-start");
const spec = (name, text = "do the thing\n") => {
  const path = join(dir, name);
  writeFileSync(path, text);
  return path;
};

describe("start", () => {
  test("a panel role gives each spec its entry, with --effort only where the entry has one", () => {
    const r = run(["start", "--role", "interrogate reviewers", "--spec", spec("a.md"), "--spec", spec("b.md"), "--spec", spec("c.md")]);
    expect(r.status).toBe(0);
    // Starts run in parallel, so match each to its seat by its spec file.
    const bySeat = (c) => c[c.indexOf("--spec-file") + 1];
    const flags = starts()
      .sort((x, y) => bySeat(x).localeCompare(bySeat(y)))
      .map((c) => c.slice(c.indexOf("--agent"), c.indexOf("--json")));
    expect(flags).toEqual([
      ["--agent", "claude", "--model", "claude-fable-5-2", "--effort", "high"],
      ["--agent", "claude", "--model", "claude-opus-5-5", "--effort", "high"],
      ["--agent", "antigravity", "--model", "gemini-4-neon-xhigh"],
    ]);
    expect(r.lines.map((l) => [l.seat, l.dispatchId, l.runId])).toEqual([
      [1, "ctx_a", "run_fake"],
      [2, "ctx_b", "run_fake"],
      [3, "ctx_c", "run_fake"],
    ]);
    expect(calls()[0]).toEqual(["orchestration", "run-create", "--environment", "local", "--objective", "pstack interrogate reviewers", "--json"]);
    for (const c of starts()) expect(c).toContain("--environment");
  });

  test("the sheet's line overrides the role's default", () => {
    run(["start", "--role", "swarm workers", "--spec", spec("a.md")], { sheet: "swarm workers: codex/gpt-6.2-sol effort=medium\n" });
    expect(starts()[0]).toContain("gpt-6.2-sol");
  });

  test("an explicit --run joins it and creates no Run", () => {
    run(["start", "--entry", "claude/claude-opus-5-5 effort=low", "--run", "run_given", "--spec", spec("a.md")]);
    expect(calls().some((c) => c[1] === "run-create")).toBe(false);
    expect(starts()[0][starts()[0].indexOf("--run") + 1]).toBe("run_given");
  });

  test("six specs start in waves, never more than four at once", () => {
    const specs = ["1", "2", "3", "4", "5", "6"].flatMap((n) => ["--spec", spec(`${n}.md`)]);
    const r = run(["start", "--role", "swarm workers", ...specs]);
    expect(r.lines).toHaveLength(6);
    const overlap = readFileSync(join(dir, "overlap.txt"), "utf8").split("\n").filter(Boolean).map(Number);
    expect(Math.max(...overlap)).toBe(4);
  });

  test("a new child worktree is based on this checkout's HEAD, never Orca's default base", () => {
    const path = repo();
    const head = git(path, "rev-parse", "HEAD").stdout.trim();
    run(["start", "--role", "swarm workers", "--placement", "new-child", "--name", "w", "--spec", spec("a.md")], { cwd: path });
    const c = starts()[0];
    expect(c.slice(c.indexOf("--worktree"), c.indexOf("--worktree") + 6)).toEqual(["--worktree", "new-child", "--name", "w-1", "--base-branch", head]);
  });

  test("inherit-parent runs on --self and fails without it", () => {
    run(["start", "--entry", "inherit-parent", "--self", "codex/gpt-6.2-sol", "--spec", spec("a.md")]);
    expect(starts()[0]).toContain("gpt-6.2-sol");
    const r = run(["start", "--entry", "auto", "--spec", spec("b.md")]);
    expect(r.status).not.toBe(0);
  });

  test("a refused start reports Orca's error and next step, exits 1, and is not retried", () => {
    const r = run(["start", "--entry", "claude/claude-opus-5-5 effort=low", "--spec", spec("ok.md"), "--spec", spec("bad.md", "FAIL\n")]);
    expect(r.status).toBe(1);
    expect(r.lines[1]).toMatchObject({ seat: 2, code: "invalid_argument", next: ["Fix the command flags."] });
    expect(r.lines[1].error).toContain("does not support effort xhigh");
    expect(starts()).toHaveLength(2);
  });

  test("a relative path placement is refused before anything starts", () => {
    const r = run(["start", "--entry", "claude/claude-opus-5-5", "--placement", "path:rel/dir", "--run", "run_x", "--spec", spec("a.md")]);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("the path must be absolute");
  });
});

describe("ledger", () => {
  test("names each worker's effective launch, where worker-list names only the base model", () => {
    writeFileSync(
      join(dir, "show.json"),
      JSON.stringify({
        ctx_g: { worker: { startOptions: { launch: { requested: { agent: "antigravity", model: "gemini-4-neon-xhigh", effort: null }, effective: { agent: "antigravity", model: "gemini-4-neon", effort: "xhigh" } } } } },
        ctx_c: { worker: { startOptions: { launch: { effective: { agent: "claude", model: "claude-fable-5-2", effort: "high" } } } } },
      }),
    );
    const r = spawnSync(fanout, ["ledger", "ctx_g", "ctx_c"], { encoding: "utf8", env: { ...process.env, ORCA_CLI_COMMAND: fake, FAKE_ORCA_DIR: dir } });
    expect(r.stderr).toBe("");
    expect(r.stdout).toBe("ctx_g antigravity/gemini-4-neon effort=xhigh\nctx_c claude/claude-fable-5-2 effort=high\n");
    expect(r.status).toBe(0);
  });
});

describe("cleanup", () => {
  test("releases the worker, removes the worktree it created, and deletes its branch", () => {
    const main = repo();
    const child = join(dir, "child");
    git(main, "worktree", "add", "-q", "-b", "pstack-w-1", child, "HEAD");
    writeFileSync(join(dir, "show.json"), JSON.stringify({ ctx_w: { worker: { worktreeId: `repo::${child}`, startOptions: { worktree: "new-child", resolvedWorktreeId: null } } } }));
    const r = run(["cleanup", "ctx_w"], { cwd: main });
    expect(r.lines).toEqual([{ dispatchId: "ctx_w", released: true, worktreeRemoved: true, branchDeleted: "pstack-w-1", problems: [] }]);
    expect(r.status).toBe(0);
    expect(existsSync(child)).toBe(false);
    expect(git(main, "branch", "--list", "pstack-w-1").stdout.trim()).toBe("");
  });

  test("keeps a branch whose commits nothing else holds, and says so", () => {
    const main = repo();
    const child = join(dir, "child");
    git(main, "worktree", "add", "-q", "-b", "pstack-w-2", child, "HEAD");
    git(child, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "only here");
    writeFileSync(join(dir, "show.json"), JSON.stringify({ ctx_w: { worker: { worktreeId: `repo::${child}`, startOptions: { worktree: "new-child", resolvedWorktreeId: null } } } }));
    const r = run(["cleanup", "ctx_w"], { cwd: main });
    expect(r.status).toBe(1);
    expect(r.lines[0].branchDeleted).toBeNull();
    expect(r.lines[0].problems[0]).toContain("git branch -d pstack-w-2");
    expect(git(main, "branch", "--list", "pstack-w-2").stdout.trim()).toBe("pstack-w-2");
  });

  // Orca starts each chat in a worktree of its own, on its own branch, and the
  // coordinator merges a worker's branch into that branch, not into main.
  test("deletes a worker's branch that the coordinator's own branch holds", () => {
    const main = repo();
    const coordinator = join(dir, "coordinator");
    git(main, "worktree", "add", "-q", "-b", "feature", coordinator, "HEAD");
    const child = join(dir, "child");
    git(coordinator, "worktree", "add", "-q", "-b", "pstack-w-3", child, "HEAD");
    git(child, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "the worker's change");
    git(coordinator, "merge", "-q", "--ff-only", "pstack-w-3");
    writeFileSync(join(dir, "show.json"), JSON.stringify({ ctx_w: { worker: { worktreeId: `repo::${child}`, startOptions: { worktree: "new-child", resolvedWorktreeId: null } } } }));
    const r = run(["cleanup", "ctx_w"], { cwd: coordinator });
    expect(r.lines).toEqual([{ dispatchId: "ctx_w", released: true, worktreeRemoved: true, branchDeleted: "pstack-w-3", problems: [] }]);
    expect(git(main, "branch", "--list", "pstack-w-3").stdout.trim()).toBe("");
  });

  test("a worker in the coordinator's own checkout is released and nothing is removed", () => {
    writeFileSync(join(dir, "show.json"), JSON.stringify({ ctx_c: { worker: { worktreeId: `repo::${dir}`, startOptions: { worktree: "current", resolvedWorktreeId: `repo::${dir}` } } } }));
    const r = run(["cleanup", "ctx_c"]);
    expect(r.lines).toEqual([{ dispatchId: "ctx_c", released: true, worktreeRemoved: null, branchDeleted: null, problems: [] }]);
    expect(calls().some((c) => c[0] === "worktree")).toBe(false);
  });
});
