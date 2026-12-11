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
  const overlap = readdirSync(active).length;
  appendFileSync(join(dir, "overlap.txt"), `${overlap}\n`);
  sleep(250);
  rmSync(me);
  const spec = readFileSync(flag("--spec-file"), "utf8");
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

if (group === "worktree" && verb === "rm") {
  const path = flag("--worktree").replace(/^path:/, "");
  if (!existsSync(path)) reply({ ok: false, error: { code: "not_found", message: `no worktree at ${path}` } }, 1);
  // Like Orca, remove the worktree and leave its branch.
  execFileSync("git", ["-C", path, "worktree", "remove", path], { stdio: "ignore" });
  reply({ ok: true, result: { removed: true } });
}

reply({ ok: false, error: { code: "unknown", message: `fake orca does not know ${args.join(" ")}` } }, 2);
