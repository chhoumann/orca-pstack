// fanout starts one Orca worker per spec on a role's entries, at most four at
// a time, prints the ledger from each worker's effective launch, and cleans up
// a worker with its worktree and branch (docs/SPIKES.md S1, S2). A fake orca
// stands in for the CLI and records each call. Its worker records are shaped
// like Orca 1.4.304's, which names a new worktree only in `worker.worktreeId`.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

// With `out`, fanout's stdout goes to that file, which the fake orca can read
// while fanout runs.
function run(args, { cwd = dir, sheet = "", env = {}, out } = {}) {
  const sheetFile = join(dir, "models.md");
  writeFileSync(sheetFile, sheet);
  const fd = out && openSync(out, "w");
  const r = spawnSync(fanout, [...args, ...(args[0] === "start" && !args.includes("--sheet") ? ["--sheet", sheetFile] : [])], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, ORCA_CLI_COMMAND: fake, FAKE_ORCA_DIR: dir, FAKE_ORCA_OUT: out, GIT_CONFIG_GLOBAL: "/dev/null", ...env },
    stdio: ["ignore", fd || "pipe", "pipe"],
  });
  if (fd) closeSync(fd);
  const stdout = out ? readFileSync(out, "utf8") : r.stdout;
  return { status: r.status, lines: stdout.split("\n").filter(Boolean).map((l) => JSON.parse(l)), stderr: r.stderr };
}

const calls = () => (existsSync(join(dir, "calls.jsonl")) ? readFileSync(join(dir, "calls.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const starts = () => calls().filter((c) => c[1] === "worker-start");
const spec = (name, text = "do the thing\n") => {
  const path = join(dir, name);
  writeFileSync(path, text);
  return path;
};

describe("usage", () => {
  test("--help prints the usage and each role quoted, and exits 0", () => {
    for (const args of [["--help"], ["start", "--help"]]) {
      const r = spawnSync(fanout, args, { encoding: "utf8" });
      expect(r.status).toBe(0);
      expect(r.stdout).toContain("fanout start --role <role> --spec <file>");
      expect(r.stdout).toContain('roles: "feature, refactoring", "bug-fix",');
    }
  });
});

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
    // Each line prints as its start returns, so lines come in any order.
    expect(r.lines.map((l) => [l.seat, l.dispatchId, l.runId]).sort()).toEqual([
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

  // `[1m]` is a glob to sh and zsh. The working directory holds a file it would match.
  test("a role's [1m] model reaches worker-start whole", () => {
    writeFileSync(join(dir, "claude-opus-5-61"), "");
    const r = run(["start", "--role", "bug-fix", "--spec", spec("a.md")], { sheet: "bug-fix: claude/claude-opus-5-6[1m] effort=high\n" });
    expect(r.stderr).toBe("");
    const c = starts()[0];
    expect(c.slice(c.indexOf("--agent"), c.indexOf("--json"))).toEqual(["--agent", "claude", "--model", "claude-opus-5-6[1m]", "--effort", "high"]);
  });

  test("a stale --entry from session start cannot override the role after a sheet edit", () => {
    const args = ["start", "--role", "bug-fix", "--spec", spec("a.md")];
    const before = run(args, { sheet: "bug-fix: claude/claude-opus-5-5 effort=high\n" });
    expect(before.status).toBe(0);
    const sheet = "bug-fix: codex/gpt-6.3-astra effort=xhigh\n";
    const stale = run([...args, "--entry", before.lines[0].entry], { sheet });
    expect(starts(), "stale session entry started a worker after the sheet changed").toHaveLength(1);
    expect(stale.status).toBe(2);
    expect(stale.stderr).toContain("bug-fix");
    const fresh = run(args, { sheet });
    expect(fresh.status).toBe(0);
    const c = starts()[1];
    expect(c.slice(c.indexOf("--agent"), c.indexOf("--json"))).toEqual(["--agent", "codex", "--model", "gpt-6.3-astra", "--effort", "xhigh"]);
  });

  test("a stale reviewer or effort stops the whole panel before Orca creates a Run", () => {
    const first = "antigravity/gemini-4-neon-xhigh";
    const current = "codex/gpt-6.3-astra effort=xhigh";
    const sheet = `interrogate reviewers: ${first}, ${current}\n`;
    const args = ["start", "--role", "interrogate reviewers", "--spec", spec("a.md")];
    for (const old of ["codex/gpt-6.2-astra effort=high", "codex/gpt-6.3-astra effort=high"]) {
      const r = run([...args, "--entry", first, "--entry", old, "--spec", spec("b.md")], { sheet });
      expect(calls(), "stale reviewer bypassed the current panel").toEqual([]);
      expect(r.status).toBe(2);
      expect(r.stderr).toContain(current);
    }
    const r = run([...args, "--entry", current], { sheet });
    expect(r.status).toBe(0);
    expect(starts()[0]).toContain("gpt-6.3-astra");
  });

  test("a selected entry cannot bypass sheet validation", () => {
    const r = run(["start", "--role", "bug-fix", "--entry", "codex/gpt-6.3-astra", "--spec", spec("a.md")], { sheet: "bug-fix: bad\n" });
    expect(calls(), "an explicit entry bypassed a broken role line").toEqual([]);
    expect(r.stderr).toContain("does not start with <agentId>/<modelId>");
  });

  test("adjusting effort keeps the role's current model and its agent's level syntax", () => {
    const args = ["start", "--role", "bug-fix", "--effort", "medium", "--spec", spec("a.md")];
    const codex = run(args, { sheet: "bug-fix: codex/gpt-6.3-astra effort=xhigh\n" });
    expect(codex.lines[0]).toMatchObject({ entry: "codex/gpt-6.3-astra effort=medium", model: "gpt-6.3-astra", effort: "medium" });
    const agy = run(args, { sheet: "bug-fix: antigravity/gemini-4-neon-xhigh\n" });
    expect(agy.lines[0]).toMatchObject({ entry: "antigravity/gemini-4-neon-medium", model: "gemini-4-neon-medium", effort: null });
  });

  test("an invalid effort or an adjustment to a panel or inherited role starts nothing", () => {
    const args = ["start", "--spec", spec("a.md"), "--role"];
    expect(run([...args, "bug-fix", "--effort", "max"]).stderr).toContain("--effort must be one of");
    expect(run([...args, "arena runners", "--effort", "low"]).stderr).toContain("single-model role");
    expect(run([...args, "bug-fix", "--effort", "low"], { sheet: "bug-fix: auto\n" }).stderr).toContain("inherit-parent takes no --effort");
    expect(calls()).toEqual([]);
  });

  // The session-start hooks read this sheet too, so the chat sees the line it names.
  test("a sheet in UTF-16 LE, as Windows PowerShell 5.1 writes it, selects its line", () => {
    const sheet = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("bug-fix: codex/gpt-6.2-sol effort=high\r\n", "utf16le")]);
    const r = run(["start", "--role", "bug-fix", "--spec", spec("a.md")], { sheet });
    expect(r.status).toBe(0);
    const c = starts()[0];
    expect(c.slice(c.indexOf("--agent"), c.indexOf("--json"))).toEqual(["--agent", "codex", "--model", "gpt-6.2-sol", "--effort", "high"]);
  });

  // A role whose line does not parse ran on its default while the chat read the
  // user's line from the session-start hook.
  test("a sheet line that does not parse stops the start before any call, naming the line", () => {
    const r = run(["start", "--role", "bug-fix", "--spec", spec("a.md")], { sheet: "bug-fix: codex/gpt-6.2-sol effort=high \n" });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('line 1: not a "<role>: <value>" line');
    expect(r.lines).toEqual([]);
    expect(calls()).toEqual([]);
  });

  test("a --sheet that names no file stops the start before any call", () => {
    const r = run(["start", "--role", "bug-fix", "--sheet", join(dir, "missing.md"), "--spec", spec("a.md")]);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("missing.md");
    expect(calls()).toEqual([]);
  });

  test("an explicit --run joins it and creates no Run", () => {
    run(["start", "--entry", "claude/claude-opus-5-5 effort=low", "--run", "run_given", "--spec", spec("a.md")]);
    expect(calls().some((c) => c[1] === "run-create")).toBe(false);
    expect(starts()[0][starts()[0].indexOf("--run") + 1]).toBe("run_given");
  });

  // A fanout that starts fewer than four together never fills a wave, so this
  // fails at the test's time limit.
  test("six specs start in waves, never more than four at once", () => {
    const specs = ["1", "2", "3", "4", "5", "6"].flatMap((n) => ["--spec", spec(`${n}.md`)]);
    const r = run(["start", "--role", "swarm workers", ...specs], { env: { FAKE_ORCA_WAVE: "4", FAKE_ORCA_STARTS: "6" } });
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
    const bad = r.lines.find((l) => l.seat === 2);
    expect(bad).toMatchObject({ code: "invalid_argument", next: ["Fix the command flags."] });
    expect(bad.error).toContain("does not support effort xhigh");
    expect(starts()).toHaveLength(2);
  });

  // Orca starts opencode2 only on its own config's model, and a sheet entry
  // always names one, so Orca's "Omit --model" is a step fanout cannot take.
  test("an opencode2 seat fails naming why no sheet entry can start it", () => {
    const r = run(["start", "--entry", "opencode2/opencode/big-pickle", "--spec", spec("a.md")]);
    expect(r.status).toBe(1);
    expect(r.lines[0].error).toContain("opencode2 cannot run a sheet seat: Orca starts it only on the model in its own config, and every sheet entry names a model");
    expect(r.lines[0].next).toEqual(["Give this role an opencode/<provider>/<model> entry, or another agent's."]);
  });

  test("a relative path placement is refused before anything starts", () => {
    const r = run(["start", "--entry", "claude/claude-opus-5-5", "--placement", "path:rel/dir", "--spec", spec("a.md")]);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("the path must be absolute");
    expect(calls()).toEqual([]);
  });

  // A panel whose second seat is inherit-parent, started without --self.
  test("a seat that cannot start stops the fan-out before Orca creates a Run or starts any worker", () => {
    const sheet = "interrogate reviewers: codex/gpt-6.2-sol, auto, antigravity/gemini-4-neon-xhigh\n";
    const r = run(["start", "--role", "interrogate reviewers", "--spec", spec("a.md"), "--spec", spec("b.md"), "--spec", spec("c.md")], { sheet });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("inherit-parent needs --self");
    expect(calls()).toEqual([]);
  });

  test("a seat in a later wave that cannot start stops the first wave from starting too", () => {
    const specs = ["1", "2", "3", "4", "5"].flatMap((n) => ["--spec", spec(`${n}.md`)]);
    const entries = ["claude/claude-opus-5-5", "claude/claude-opus-5-5", "claude/claude-opus-5-5", "claude/claude-opus-5-5", "auto"].flatMap((e) => ["--entry", e]);
    const r = run(["start", ...entries, ...specs]);
    expect(r.status).toBe(2);
    expect(calls()).toEqual([]);
  });

  test("each receipt prints as its start returns, while another start still runs", () => {
    const r = run(["start", "--entry", "claude/claude-opus-5-5", "--spec", spec("quick.md"), "--spec", spec("slow.md", "HOLD\n")], { out: join(dir, "out.jsonl") });
    expect(r.lines.find((l) => l.seat === 2)?.error).toBeUndefined();
    expect(r.lines.map((l) => l.seat)).toEqual([1, 2]);
    expect(r.status).toBe(0);
  });

  test("a start that prints no receipt says what the CLI printed and to check worker-list before starting that spec again", () => {
    const r = run(["start", "--entry", "claude/claude-opus-5-5", "--spec", spec("a.md", "NO RECEIPT\n")]);
    expect(r.status).toBe(1);
    expect(r.lines[0].error).toBe("exited 1 with no receipt: error: not signed in");
    expect(r.lines[0].next).toEqual([expect.stringContaining("orca orchestration worker-list --environment local")]);
    expect(r.lines[0].next[0]).toContain("never start that spec again blindly");
  });

  test("a run-create that fails says why, not only that it returned no Run", () => {
    const r = run(["start", "--entry", "claude/claude-opus-5-5", "--spec", spec("a.md")], { env: { ORCA_CLI_COMMAND: join(dir, "no-such-orca") } });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("run-create returned no runId: exited 127 with no receipt");
    expect(r.stderr).toContain("ENOENT");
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

  test("--json names the requested launch when Orca recorded no effective one, as the text form does", () => {
    writeFileSync(join(dir, "show.json"), JSON.stringify({ ctx_r: { worker: { startOptions: { launch: { requested: { agent: "claude", model: "claude-opus-5-5", effort: "high" } } } } } }));
    const r = run(["ledger", "ctx_r", "--json"]);
    expect(r.lines).toEqual([{ dispatchId: "ctx_r", launch: { agent: "claude", model: "claude-opus-5-5", effort: "high" } }]);
  });

  test("a worker-show that prints no receipt says how it ended", () => {
    const r = run(["ledger", "ctx_x"], { env: { ORCA_CLI_COMMAND: join(dir, "no-such-orca") } });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("ctx_x: worker-show failed: exited 127 with no receipt");
  });
});

// A worker whose start created the worktree at `child`, as Orca 1.4.304
// records it: worker.worktreeId and a `created_child` effect with the
// worktree's name and creation time. `now` is Orca's worktree record today,
// whose creation time differs when a later worktree reuses the path.
function placed(id, child, { name = "pstack-w-1", createdAt = 1, now = { createdAt } } = {}) {
  const worktreeId = `repo::${child}`;
  const show = existsSync(join(dir, "show.json")) ? JSON.parse(readFileSync(join(dir, "show.json"), "utf8")) : {};
  show[id] = {
    worker: {
      worktreeId,
      effects: [{ kind: "worktree", action: "created_child", id: worktreeId, name, createdAt }],
      startOptions: { worktree: "new-child", resolvedWorktreeId: null, name },
    },
  };
  writeFileSync(join(dir, "show.json"), JSON.stringify(show));
  const trees = existsSync(join(dir, "worktrees.json")) ? JSON.parse(readFileSync(join(dir, "worktrees.json"), "utf8")) : {};
  trees[worktreeId] = { id: worktreeId, path: child, identity: { key: `wt2:local:${id}` }, ...now };
  writeFileSync(join(dir, "worktrees.json"), JSON.stringify(trees));
}

const commitIn = (cwd, message) => git(cwd, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", message);

describe("cleanup", () => {
  test("releases the worker, removes the worktree it created, and deletes its branch", () => {
    const main = repo();
    const child = join(dir, "child");
    git(main, "worktree", "add", "-q", "-b", "pstack-w-1", child, "HEAD");
    placed("ctx_w", child);
    const r = run(["cleanup", "ctx_w"], { cwd: main });
    expect(r.lines).toEqual([{ dispatchId: "ctx_w", released: true, worktreeRemoved: true, branchDeleted: "pstack-w-1", problems: [] }]);
    expect(r.status).toBe(0);
    expect(existsSync(child)).toBe(false);
    expect(git(main, "branch", "--list", "pstack-w-1").stdout.trim()).toBe("");
  });

  test("deletes a branch Orca named under the user's branch prefix", () => {
    const main = repo();
    const child = join(dir, "child");
    git(main, "worktree", "add", "-q", "-b", "someone/pstack-w-1", child, "HEAD");
    placed("ctx_w", child);
    const r = run(["cleanup", "ctx_w"], { cwd: main });
    expect(r.lines[0]).toMatchObject({ worktreeRemoved: true, branchDeleted: "someone/pstack-w-1", problems: [] });
  });

  test("every Orca call runs on the local Orca, as start's do", () => {
    const main = repo();
    const child = join(dir, "child");
    git(main, "worktree", "add", "-q", "-b", "pstack-w-1", child, "HEAD");
    placed("ctx_w", child);
    run(["cleanup", "ctx_w"], { cwd: main });
    run(["ledger", "ctx_w", "--json"]);
    expect(calls().length).toBeGreaterThan(3);
    for (const c of calls()) expect([c.slice(0, 2).join(" "), c[c.indexOf("--environment") + 1]]).toEqual([c.slice(0, 2).join(" "), "local"]);
  });

  test("keeps a branch whose commits this checkout's HEAD does not hold, and says so", () => {
    const main = repo();
    const child = join(dir, "child");
    git(main, "worktree", "add", "-q", "-b", "pstack-w-1", child, "HEAD");
    commitIn(child, "only here");
    placed("ctx_w", child);
    const r = run(["cleanup", "ctx_w"], { cwd: main });
    expect(r.status).toBe(1);
    expect(r.lines[0].branchDeleted).toBeNull();
    expect(r.lines[0].problems[0]).toContain("git branch -d pstack-w-1");
    expect(git(main, "branch", "--list", "pstack-w-1").stdout.trim()).toBe("pstack-w-1");
  });

  // git branch -d accepts a branch its upstream holds, though HEAD does not.
  test("keeps a pushed branch that this checkout's HEAD does not hold", () => {
    const main = repo();
    git(dir, "init", "-q", "--bare", "remote.git");
    git(main, "remote", "add", "origin", join(dir, "remote.git"));
    const child = join(dir, "child");
    git(main, "worktree", "add", "-q", "-b", "pstack-w-1", child, "HEAD");
    commitIn(child, "pushed, not merged");
    git(child, "push", "-q", "-u", "origin", "pstack-w-1");
    placed("ctx_w", child);
    const r = run(["cleanup", "ctx_w"], { cwd: main });
    expect(r.lines[0].branchDeleted).toBeNull();
    expect(git(main, "branch", "--list", "pstack-w-1").stdout.trim()).toBe("pstack-w-1");
  });

  // Orca starts each chat in a worktree of its own, on its own branch, and the
  // coordinator merges a worker's branch into that branch, not into main.
  test("deletes a worker's branch that the coordinator's own branch holds", () => {
    const main = repo();
    const coordinator = join(dir, "coordinator");
    git(main, "worktree", "add", "-q", "-b", "feature", coordinator, "HEAD");
    const child = join(dir, "child");
    git(coordinator, "worktree", "add", "-q", "-b", "pstack-w-3", child, "HEAD");
    commitIn(child, "the worker's change");
    git(coordinator, "merge", "-q", "--ff-only", "pstack-w-3");
    placed("ctx_w", child, { name: "pstack-w-3" });
    const r = run(["cleanup", "ctx_w"], { cwd: coordinator });
    expect(r.lines).toEqual([{ dispatchId: "ctx_w", released: true, worktreeRemoved: true, branchDeleted: "pstack-w-3", problems: [] }]);
    expect(git(main, "branch", "--list", "pstack-w-3").stdout.trim()).toBe("");
  });

  test("a worker in the coordinator's own checkout is released and nothing is removed", () => {
    writeFileSync(join(dir, "show.json"), JSON.stringify({ ctx_c: { worker: { worktreeId: `repo::${dir}`, effects: [], startOptions: { worktree: "current", resolvedWorktreeId: `repo::${dir}` } } } }));
    const r = run(["cleanup", "ctx_c"]);
    expect(r.lines).toEqual([{ dispatchId: "ctx_c", released: true, worktreeRemoved: null, branchDeleted: null, problems: [] }]);
    expect(calls().some((c) => c[0] === "worktree")).toBe(false);
  });

  test("removes a worktree whose path holds ::, which also separates Orca's repo ID from the path", () => {
    const main = repo();
    const child = join(dir, "a::b", "child");
    git(main, "worktree", "add", "-q", "-b", "pstack-w-1", child, "HEAD");
    placed("ctx_w", child);
    const r = run(["cleanup", "ctx_w"], { cwd: main });
    expect(r.lines[0]).toMatchObject({ worktreeRemoved: true, branchDeleted: "pstack-w-1", problems: [] });
    expect(existsSync(child)).toBe(false);
  });

  test("leaves a worktree that a later start made at the same path", () => {
    const main = repo();
    const child = join(dir, "child");
    git(main, "worktree", "add", "-q", "-b", "pstack-w-1", child, "HEAD");
    placed("ctx_old", child, { createdAt: 1, now: { createdAt: 2 } });
    const r = run(["cleanup", "ctx_old"], { cwd: main });
    expect(r.status).toBe(1);
    expect(r.lines[0]).toMatchObject({ released: true, worktreeRemoved: null, branchDeleted: null });
    expect(r.lines[0].problems[0]).toContain("not the one this worker's start made");
    expect(existsSync(child)).toBe(true);
  });

  test("leaves a worktree when Orca's record of the start does not say when it made it", () => {
    const main = repo();
    const child = join(dir, "child");
    git(main, "worktree", "add", "-q", "-b", "pstack-w-1", child, "HEAD");
    placed("ctx_w", child, { createdAt: null, now: { createdAt: 5 } });
    const r = run(["cleanup", "ctx_w"], { cwd: main });
    expect(r.lines[0].worktreeRemoved).toBeNull();
    expect(r.lines[0].problems[0]).toContain("cannot tell it from a later worktree there");
    expect(existsSync(child)).toBe(true);
  });

  test("keeps a branch the worktree switched to, which Orca did not make for it", () => {
    const main = repo();
    git(main, "branch", "shared");
    const child = join(dir, "child");
    git(main, "worktree", "add", "-q", "-b", "pstack-w-1", child, "HEAD");
    git(child, "switch", "-q", "shared");
    placed("ctx_w", child);
    const r = run(["cleanup", "ctx_w"], { cwd: main });
    expect(r.lines[0]).toMatchObject({ worktreeRemoved: true, branchDeleted: null });
    expect(r.lines[0].problems[0]).toContain("kept branch shared");
    expect(git(main, "branch", "--list", "shared").stdout.trim()).toBe("shared");
  });

  test("deletes no branch in a checkout of another repository", () => {
    const main = repo();
    const child = join(dir, "child");
    git(main, "worktree", "add", "-q", "-b", "pstack-w-1", child, "HEAD");
    const other = join(dir, "other");
    mkdirSync(other);
    git(other, "init", "-q", "-b", "main");
    commitIn(other, "base");
    git(other, "branch", "pstack-w-1");
    placed("ctx_w", child);
    const r = run(["cleanup", "ctx_w"], { cwd: other });
    expect(r.lines[0].branchDeleted).toBeNull();
    expect(r.lines[0].problems[0]).toContain("run cleanup from a checkout of the worker's repository");
    expect(git(other, "branch", "--list", "pstack-w-1").stdout.trim()).toBe("pstack-w-1");
    expect(git(main, "branch", "--list", "pstack-w-1").stdout.trim()).toBe("pstack-w-1");
  });

  test("keeps a worktree holding an ignored file that removing it would delete, and names the file", () => {
    const main = repo();
    writeFileSync(join(main, ".git", "info", "exclude"), ".env\nnode_modules/\n");
    const child = join(dir, "child");
    git(main, "worktree", "add", "-q", "-b", "pstack-w-1", child, "HEAD");
    writeFileSync(join(child, ".env"), "TOKEN=only-here\n");
    mkdirSync(join(child, "node_modules"));
    writeFileSync(join(child, "node_modules", "dep.js"), "\n");
    placed("ctx_w", child);
    const r = run(["cleanup", "ctx_w"], { cwd: main });
    expect(r.status).toBe(1);
    expect(r.lines[0]).toMatchObject({ released: true, worktreeRemoved: null, branchDeleted: null });
    expect(r.lines[0].problems[0]).toContain("holds files that removing it would delete: .env.");
    expect(readFileSync(join(child, ".env"), "utf8")).toBe("TOKEN=only-here\n");
  });

  test("removes a worktree whose only ignored files are installed dependencies", () => {
    const main = repo();
    writeFileSync(join(main, ".git", "info", "exclude"), "node_modules/\n");
    const child = join(dir, "child");
    git(main, "worktree", "add", "-q", "-b", "pstack-w-1", child, "HEAD");
    mkdirSync(join(child, "node_modules"));
    writeFileSync(join(child, "node_modules", "dep.js"), "\n");
    placed("ctx_w", child);
    const r = run(["cleanup", "ctx_w"], { cwd: main });
    expect(r.lines[0]).toMatchObject({ worktreeRemoved: true, branchDeleted: "pstack-w-1", problems: [] });
  });

  test("lets through the same ignored directories as worktree-audit.sh", async () => {
    const { DISPOSABLE } = await import(join(root, "plugins/pstack/skills/poteto-mode/scripts/fanout.mjs"));
    const audit = readFileSync(join(root, "plugins/pstack/skills/poteto-mode/scripts/worktree-audit.sh"), "utf8");
    const names = [...audit.matchAll(/^disposable\+?='(.*)'$/gm)]
      .map((m) => m[1])
      .join("")
      .replace(/^\(|\)$/g, "")
      .split("|")
      .map((n) => n.replaceAll("\\", ""));
    expect(names.length).toBeGreaterThan(0);
    expect([...DISPOSABLE].sort()).toEqual(names.sort());
  });
});
