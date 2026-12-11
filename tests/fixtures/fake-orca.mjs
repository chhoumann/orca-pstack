#!/usr/bin/env node
// A stand-in for the orca CLI that fanout's tests point ORCA_CLI_COMMAND at.
// It appends each call's argv to $FAKE_ORCA_DIR/calls.jsonl, counts how many
// worker-starts overlap, and answers with receipts shaped like Orca 1.4.304's:
// one line for an orchestration verb's concise receipt, and indented over many
// lines with `--full` and for every other verb, such as `worktree rm`.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

const dir = process.env.FAKE_ORCA_DIR;
const args = process.argv.slice(2);
appendFileSync(join(dir, "calls.jsonl"), JSON.stringify(args) + "\n");
const flag = (name) => args[args.indexOf(name) + 1];
const reply = (body, code = 0) => {
  const concise = args[0] === "orchestration" && !args.includes("--full");
  console.log(concise ? JSON.stringify(body) : JSON.stringify(body, null, 2));
  process.exit(code);
};
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

const [group, verb] = args;
if (group === "orchestration" && verb === "run-create") reply({ ok: true, result: { runId: "run_fake" } });

if (group === "orchestration" && verb === "worker-start") {
  const active = join(dir, "active");
  mkdirSync(active, { recursive: true });
  const me = join(active, String(process.pid));
  writeFileSync(me, "");
  // With FAKE_ORCA_WAVE=w and FAKE_ORCA_STARTS=n, a start holds until every
  // start of its wave has begun: w at a time, the last wave being what is
  // left of n. Each counts the starts in flight only once its wave is in, so
  // a fanout that starts w together counts w however slowly the runner starts
  // each process. Each then stays in flight a while, so a start fanout issues
  // too early counts it too; that wait changes only how surely an over-full
  // wave shows, never what a correct one counts.
  const started = join(dir, "started");
  appendFileSync(started, `${process.pid}\n`);
  const begun = () => readFileSync(started, "utf8").split("\n").filter(Boolean);
  const wave = Number(process.env.FAKE_ORCA_WAVE ?? 1);
  const waveEnd = Math.min(Math.ceil((begun().indexOf(String(process.pid)) + 1) / wave) * wave, Number(process.env.FAKE_ORCA_STARTS ?? 0));
  while (begun().length < waveEnd) sleep(10);
  appendFileSync(join(dir, "overlap.txt"), `${readdirSync(active).length}\n`);
  sleep(250);
  rmSync(me);
  const spec = readFileSync(flag("--spec-file"), "utf8");
  if (spec.includes("NO RECEIPT")) {
    console.error("error: not signed in");
    process.exit(1);
  }
  // Holds this start open until fanout's stdout, which the test sends to
  // $FAKE_ORCA_OUT, shows seat 1's receipt. fanout prints a receipt within
  // milliseconds of its start returning, so the ten seconds run out only on a
  // fanout that holds receipts back until every start returns.
  if (spec.includes("HOLD")) {
    const until = Date.now() + 10_000;
    while (!(existsSync(process.env.FAKE_ORCA_OUT) && readFileSync(process.env.FAKE_ORCA_OUT, "utf8").includes('"seat":1,')) && Date.now() < until) sleep(20);
    if (Date.now() >= until) reply({ ok: false, error: { code: "held", message: "seat 1's receipt was not printed while this start ran" } }, 1);
  }
  // Orca 1.4.304's refusal of any --model for opencode2.
  if (flag("--agent") === "opencode2" && args.includes("--model")) {
    reply({ ok: false, error: { code: "invalid_argument", message: "Agent opencode2 does not support launch-time model selection. Omit --model to run the model from its own config.", data: { nextSteps: ["Fix the command flags or RPC params exactly as described by the error message."] } } }, 1);
  }
  if (spec.includes("FAIL")) {
    reply({ ok: false, error: { code: "invalid_argument", message: "Agent antigravity model gemini-4-neon does not support effort xhigh.", data: { nextSteps: ["Fix the command flags."] } } }, 1);
  }
  // Starts overlap, so each one's IDs come from its own spec file's name.
  const n = basename(flag("--spec-file"), ".md");
  reply({
    ok: true,
    result: { dispatchId: `ctx_${n}`, taskId: `task_${n}`, runId: flag("--run"), agent: flag("--agent"), model: flag("--model"), effort: args.includes("--effort") ? flag("--effort") : null, workspace: "repo::/work" },
  });
}

if (group === "orchestration" && verb === "worker-show") {
  const shown = JSON.parse(readFileSync(join(dir, "show.json"), "utf8"))[flag("--dispatch")];
  if (!shown) reply({ ok: false, error: { code: "not_found", message: "no such dispatch" } }, 1);
  reply({ ok: true, result: shown });
}

if (group === "orchestration" && verb === "worker-release") reply({ ok: true, result: { dispatchId: flag("--dispatch"), state: "released" } });

// Orca's worktree records, keyed by `<repoId>::<path>`, as the test wrote
// them, with the branch read from git, as Orca reads it.
const worktrees = () => (existsSync(join(dir, "worktrees.json")) ? JSON.parse(readFileSync(join(dir, "worktrees.json"), "utf8")) : {});

if (group === "worktree" && verb === "show") {
  const record = worktrees()[flag("--worktree").replace(/^id:/, "")];
  if (!record || !existsSync(record.path)) reply({ ok: false, error: { code: "selector_not_found", message: "selector_not_found" } }, 1);
  let branch = null;
  try {
    branch = execFileSync("git", ["-C", record.path, "symbolic-ref", "-q", "HEAD"], { encoding: "utf8" }).trim();
  } catch {}
  reply({ ok: true, result: { worktree: { ...record, branch } } });
}

if (group === "worktree" && verb === "rm") {
  const selector = flag("--worktree");
  const path = selector.startsWith("identity:")
    ? Object.values(worktrees()).find((w) => w.identity.key === selector.slice("identity:".length))?.path
    : selector.replace(/^path:/, "");
  if (!path || !existsSync(path)) reply({ ok: false, error: { code: "selector_not_found", message: "selector_not_found" } }, 1);
  // Like Orca, remove the worktree and leave its branch. git refuses untracked
  // files and deletes ignored ones, and so does Orca 1.4.304 without --force.
  try {
    execFileSync("git", ["-C", path, "worktree", "remove", path], { stdio: "pipe" });
  } catch (err) {
    reply({ ok: false, error: { code: "runtime_error", message: `Failed to delete worktree at ${path}. ${String(err.stderr).trim()}` } }, 1);
  }
  reply({ ok: true, result: { removed: true, branchDeleted: false, branchDeleteOutcome: "skipped" } });
}

reply({ ok: false, error: { code: "unknown", message: `fake orca does not know ${args.join(" ")}` } }, 2);
