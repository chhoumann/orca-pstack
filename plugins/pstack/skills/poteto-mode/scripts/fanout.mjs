#!/usr/bin/env node
// Start, account for, and clean up the Orca workers a pstack playbook delegates
// to, so no skill repeats Orca's parallel-start recipe by hand.
//
// `fanout --help` prints the usage (USAGE below).
//
// `start` gives spec i the role's entry i, round-robin, checks every seat
// before Orca creates a Run or a worker, starts at most four workers at a time
// (Orca's parallel-start guide), and prints one JSON line per worker as its
// start returns, so the lines name their seat and come in any order. It never
// retries a failed start: it prints the receipt's error and next step
// instead, as Orca requires. `ledger` reads each worker's effective
// launch, because worker-list shows only an Antigravity model's base ID
// (docs/SPIKES.md, S1). `cleanup` releases each worker, removes the worktree its
// start created, and deletes the branch Orca made for it once this checkout's
// HEAD holds it, because `orca worktree rm` leaves the branch behind
// (docs/SPIKES.md, S2), and with `--delete-branch` keeps any branch main does
// not hold, even one this checkout's branch holds. It removes only what it can
// tie to Orca's record of that start, and keeps a worktree whose removal would
// delete a file. Every verb runs with --environment local, so it reaches the
// Orca the start used.

import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";

import { parseEntry, readSheet, roleEntries, sheetPath, withEffort, workerArgs } from "../../setup-pstack/scripts/orca-sheet.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const models = JSON.parse(readFileSync(join(here, "../../../models.json"), "utf8"));
const USAGE = `usage:
  fanout start --role <role> --spec <file> [--spec <file>...] [--effort <level> | --entry <entry>...]
               [--placement current|new-child|new-top-level|path:<abs>] [--base <ref>]
               [--run <runId>] [--name <prefix>] [--self <agent>/<model>]
               [--sheet <models.md>] [--title <text>] [--setup run|skip|inherit]
  fanout ledger <dispatchId>... [--json]
  fanout cleanup <dispatchId>...
--role reads the current sheet. Use --effort to adjust a single model's level,
or --entry to select exact entries from the role. Without --role, --entry sets an explicit target.
roles: ${models.roles.map((r) => `"${r.role}"`).join(", ")}`;
const MAX_PARALLEL = 4; // Orca's parallel-start guide: start up to about four at once.
const NEW_WORKTREE = new Set(["new-child", "new-top-level"]);

const orcaCommand = () => process.env.ORCA_CLI_COMMAND || "orca";

function orca(args) {
  return new Promise((done) => {
    const child = spawn(orcaCommand(), args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", (err) => done({ code: 127, stdout, stderr: String(err.message) }));
    child.on("close", (code) => done({ code, stdout, stderr }));
  });
}

// The receipt `--json` prints, or null when the output is cut off. Orca prints
// an orchestration verb's concise receipt on one line, and `--full` and other
// verbs, such as `worktree rm`, indented over many, so parse stdout whole.
function receipt({ stdout }) {
  try {
    return JSON.parse(stdout);
  } catch {
    return null;
  }
}

// Orca's error message, or how the command ended when it printed no receipt.
function failure(out, got = receipt(out)) {
  if (got?.error?.message) return got.error.message;
  const said = out.stderr.trim();
  return `exited ${out.code} with no receipt${said ? `: ${said}` : ""}`;
}

const NO_RECEIPT_NEXT = "The start may have run: check `orca orchestration worker-list --environment local` before anything else, and never start that spec again blindly.";

function git(cwd, args) {
  return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

export function parseArgs(argv) {
  const [command, ...rest] = argv;
  const opts = { spec: [], entry: [], ids: [] };
  const many = new Set(["spec", "entry"]);
  const valued = new Set(["role", "effort", "placement", "base", "run", "name", "self", "sheet", "title", "setup", "spec", "entry"]);
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === "--json") {
      opts.json = true;
    } else if (arg.startsWith("--")) {
      const key = arg.slice(2);
      if (!valued.has(key)) throw new Error(`unknown flag ${arg}`);
      const value = rest[++i];
      if (value === undefined) throw new Error(`${arg} needs a value`);
      if (many.has(key)) opts[key].push(value);
      else opts[key] = value;
    } else {
      opts.ids.push(arg);
    }
  }
  return { command, opts };
}

// A chat may remember an earlier sheet. Only a start without a role can
// supply its own targets. For a role, --entry selects from the live list.
function targets({ role, entry, effort, sheet }) {
  if (role === undefined) {
    if (effort !== undefined) throw new Error("--effort needs --role");
    if (!entry.length) throw new Error("start needs --role <role> or --entry <entry>");
    return entry.map((text) => ({ text, entry: parseEntry(text) }));
  }
  const current = roleEntries(sheet, models, role);
  if (effort !== undefined) {
    if (entry.length || current.length !== 1) throw new Error("--effort needs a single-model role without --entry");
    return [withEffort(current[0].entry, effort)];
  }
  if (!entry.length) return current;
  return entry.map((text) => {
    const wanted = parseEntry(text);
    const found = current.find((item) => isDeepStrictEqual(item.entry, wanted));
    if (!found) {
      throw new Error(`"${text}" is not a current entry for "${role}". Reread the sheet and choose again with --role. Current choices: ${current.map((item) => item.text).join(", ")}`);
    }
    return found;
  });
}

// What each seat runs: spec i on entry i mod the entry count.
export function planSeats(opts) {
  const { spec } = opts;
  if (!spec.length) throw new Error("start needs at least one --spec <file>");
  const entries = targets(opts);
  return spec.map((file, i) => ({ seat: i + 1, spec: resolve(file), ...entries[i % entries.length] }));
}

export function placementArgs(placement, seat, { base, name, setup }) {
  if (placement === "current") return ["--worktree", "current"];
  if (placement.startsWith("path:")) {
    const path = placement.slice("path:".length);
    if (!isAbsolute(path)) throw new Error(`--placement ${placement}: the path must be absolute`);
    return ["--worktree", `path:${path}`];
  }
  if (!NEW_WORKTREE.has(placement)) throw new Error(`--placement must be current, new-child, new-top-level, or path:<abs>, not ${placement}`);
  return [
    "--worktree",
    placement,
    "--name",
    `${name}-${seat}`,
    ...(base ? ["--base-branch", base] : []),
    ...(setup ? ["--setup", setup] : []),
  ];
}

async function start(opts) {
  const placement = opts.placement ?? "current";
  // The machine's sheet may be missing, and then every role runs on its default.
  // A sheet named with --sheet must be there.
  const sheetFile = opts.sheet ?? sheetPath();
  const sheet = opts.sheet || existsSync(sheetFile) ? readSheet(sheetFile) : null;
  // Orca bases a new worktree on the repo's default branch, never on HEAD
  // (docs/SPIKES.md, S2), so a child gets this checkout's commit unless told otherwise.
  const base = opts.base ?? (placement === "new-child" ? git(process.cwd(), ["rev-parse", "HEAD"]) : undefined);
  const name = opts.name ?? `pstack-${(opts.role ?? "seat").replace(/[^a-z0-9]+/g, "-")}-${Date.now().toString(36)}`;
  // Every seat's flags before anything starts, so a seat that cannot start
  // stops the whole fan-out before Orca creates a Run or a worker.
  const seats = planSeats({ ...opts, sheet }).map((seat) => ({
    ...seat,
    flags: [
      "--spec-file",
      seat.spec,
      "--task-title",
      `${opts.title ?? opts.role ?? "pstack"} seat ${seat.seat}: ${basename(seat.spec)}`,
      ...placementArgs(placement, seat.seat, { base, name, setup: opts.setup }),
      ...workerArgs(seat.entry, opts.self),
    ],
  }));
  let runId = opts.run;
  if (!runId) {
    const out = await orca(["orchestration", "run-create", "--environment", "local", "--objective", opts.title ?? `pstack ${opts.role ?? "fan-out"}`, "--json"]);
    runId = receipt(out)?.result?.runId;
    if (!runId) throw new Error(`run-create returned no runId: ${failure(out)}`);
  }
  let failed = false;
  for (let at = 0; at < seats.length; at += MAX_PARALLEL) {
    await Promise.all(
      seats.slice(at, at + MAX_PARALLEL).map(async (seat) => {
        const line = await startSeat(seat, runId);
        // Print each receipt as its start returns, so a start that hangs, or
        // a fanout the caller kills, loses no other worker's dispatchId.
        console.log(JSON.stringify(line));
        if (line.error) failed = true;
      }),
    );
  }
  return failed ? 1 : 0;
}

async function startSeat(seat, runId) {
  const out = await orca(["orchestration", "worker-start", "--environment", "local", "--run", runId, ...seat.flags, "--json"]);
  const got = receipt(out);
  const line = { seat: seat.seat, spec: seat.spec, entry: seat.text, runId };
  if (out.code === 0 && got?.ok) {
    const r = got.result;
    return { ...line, dispatchId: r.dispatchId, taskId: r.taskId, agent: r.agent, model: r.model, effort: r.effort ?? null, workspace: r.workspace };
  }
  const error = failure(out, got);
  // Orca 1.4.304 starts opencode2 only on its own config's model, and a sheet
  // entry always names one, so its "Omit --model" is no step here.
  const noModel = error.match(/Agent (\S+) does not support launch-time model selection/);
  if (noModel) {
    return {
      ...line,
      error: `${noModel[1]} cannot run a sheet seat: Orca starts it only on the model in its own config, and every sheet entry names a model (Orca: ${error})`,
      code: got?.error?.code ?? null,
      next: ["Give this role an opencode/<provider>/<model> entry, or another agent's."],
      failedStage: got?.result?.failedStage ?? null,
    };
  }
  return {
    ...line,
    error,
    code: got?.error?.code ?? null,
    // Orca's parallel-start guide: a missing or cut-off receipt is an unknown outcome.
    next: got ? (got.error?.data?.nextSteps ?? got.result?.next ?? null) : [NO_RECEIPT_NEXT],
    failedStage: got?.result?.failedStage ?? null,
  };
}

async function show(id) {
  const out = await orca(["orchestration", "worker-show", "--environment", "local", "--dispatch", id, "--full", "--json"]);
  const got = receipt(out);
  if (!got?.ok) throw new Error(`${id}: worker-show failed: ${failure(out, got)}`);
  return got.result;
}

// The model and effort Orca launched, which worker-list does not show whole.
const launchOf = (shown) => shown.worker?.startOptions?.launch?.effective ?? shown.worker?.startOptions?.launch?.requested ?? null;

export function ledgerLine(id, shown) {
  const launch = launchOf(shown);
  if (!launch?.agent) return `${id} unknown (worker-show names no launch)`;
  return `${id} ${launch.agent}/${launch.model ?? "(agent default)"}${launch.effort ? ` effort=${launch.effort}` : ""}`;
}

async function ledger(opts) {
  if (!opts.ids.length) throw new Error("ledger needs one or more dispatch IDs");
  for (const id of opts.ids) {
    const shown = await show(id);
    if (opts.json) console.log(JSON.stringify({ dispatchId: id, launch: launchOf(shown) }));
    else console.log(ledgerLine(id, shown));
  }
  return 0;
}

// Ignored build output, caches, and installed dependencies, which removing a
// worktree may delete: the names worktree-audit.sh lets through, and a test
// keeps the two lists equal. Anything else git status lists goes with the
// worktree, and an ignored file such as .env or .claude/settings.local.json
// may exist nowhere else (cursor/plugins#449).
export const DISPOSABLE = new Set([
  ".build", ".cache", ".dart_tool", ".DS_Store", ".gradle", ".lake", ".lycheecache", ".mypy_cache", ".next", ".nuxt",
  ".parcel-cache", ".pytest_cache", ".ruff_cache", ".svelte-kit", ".tox", ".turbo", ".venv", "__pycache__", "build",
  "coverage", "DerivedData", "dist", "node_modules", "target", "venv",
]);

// The paths that removing the worktree at `path` would lose.
function wouldLose(path) {
  const status = execFileSync("git", ["-C", path, "status", "--porcelain", "-z", "--untracked-files=normal", "--ignored=matching"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  return status
    .split("\0")
    .filter((entry) => entry && !(entry.startsWith("!! ") && DISPOSABLE.has(basename(entry.slice(3)))))
    .map((entry) => entry.slice(3));
}

const commonDir = (cwd) => realpathSync(git(cwd, ["rev-parse", "--path-format=absolute", "--git-common-dir"]));

// Orca's record of a worktree now, or null when it has none.
async function worktreeNow(id) {
  const out = await orca(["worktree", "show", "--environment", "local", "--worktree", `id:${id}`, "--json"]);
  const got = receipt(out);
  if (got?.ok) return got.result.worktree;
  if (got?.error?.code === "selector_not_found") return null;
  throw new Error(`worktree show: ${failure(out, got)}`);
}

async function cleanup(opts) {
  if (!opts.ids.length) throw new Error("cleanup needs one or more dispatch IDs");
  let failed = false;
  for (const id of opts.ids) {
    const line = { dispatchId: id, released: false, worktreeRemoved: null, branchDeleted: null, problems: [] };
    try {
      const problem = await cleanOne(id, line);
      if (problem) line.problems.push(problem);
    } catch (err) {
      line.problems.push(err.message);
    }
    if (line.problems.length) failed = true;
    console.log(JSON.stringify(line));
  }
  return failed ? 1 : 0;
}

// Releases one worker and removes only what its start created, as Orca
// recorded it then. Returns the problem that stopped it, if any.
async function cleanOne(id, line) {
  const { worker } = await show(id);
  // The start's effects name the worktree it created: its `<repoId>::<path>`
  // id, its name, and when Orca made it.
  const made = worker?.effects?.find((e) => e.kind === "worktree" && e.id === worker.worktreeId && e.action?.startsWith("created"));
  const out = await orca(["orchestration", "worker-release", "--environment", "local", "--dispatch", id, "--json"]);
  const released = receipt(out);
  line.released = Boolean(released?.ok);
  if (!line.released) return `worker-release: ${failure(out, released)}. A live worker needs worker-stop first.`;
  if (!made) return NEW_WORKTREE.has(worker?.startOptions?.worktree) ? "Orca recorded no worktree that this worker's start created, so none is removed" : undefined;
  const tree = await worktreeNow(made.id);
  if (!tree) return; // Removed already.
  // A later worktree can reuse the path. Orca 1.4.304 records when the start
  // made its worktree; records an earlier Orca wrote can lack that time.
  if (!made.createdAt) return `Orca's record of this worker's start does not say when it made ${tree.path}, so cleanup cannot tell it from a later worktree there and leaves it`;
  if (tree.createdAt !== made.createdAt) return `${tree.path} holds a worktree Orca made at ${tree.createdAt}, not the one this worker's start made at ${made.createdAt}, so it stays`;
  const lost = wouldLose(tree.path);
  if (lost.length) return `${tree.path} holds files that removing it would delete: ${lost.join(", ")}. Move or delete them, then run cleanup again`;
  // Read before the worktree goes.
  const branch = tree.branch?.replace(/^refs\/heads\//, "") ?? "";
  const sameRepo = commonDir(tree.path) === commonDir(process.cwd());
  const rm = await orca(["worktree", "rm", "--environment", "local", "--worktree", `identity:${tree.identity.key}`, "--json"]);
  const removed = receipt(rm);
  line.worktreeRemoved = Boolean(removed?.ok);
  if (!line.worktreeRemoved) return `worktree rm: ${failure(rm, removed)}`;
  if (!branch) return;
  // Orca names a new worktree's branch for it, under the user's branch prefix.
  if (branch !== made.name && !branch.endsWith(`/${made.name}`)) return `kept branch ${branch}: the worktree had left the branch Orca made for it, named for ${made.name}`;
  if (!sameRepo) return `kept branch ${branch}: run cleanup from a checkout of the worker's repository to delete it`;
  try {
    git(process.cwd(), ["merge-base", "--is-ancestor", branch, "HEAD"]);
  } catch {
    return `kept branch ${branch}: this checkout's HEAD does not hold its commits. Merge it, then run git branch -d ${branch}`;
  }
  try {
    git(process.cwd(), ["branch", "-d", branch]);
    line.branchDeleted = branch;
  } catch (err) {
    return `git branch -d ${branch}: ${String(err.stderr ?? err.message).trim()}`;
  }
}

export async function main(argv) {
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(USAGE);
    return 0;
  }
  const { command, opts } = parseArgs(argv);
  if (command === "start") return start(opts);
  if (command === "ledger") return ledger(opts);
  if (command === "cleanup") return cleanup(opts);
  console.error(USAGE);
  return 2;
}

const invoked = process.argv[1] && existsSync(process.argv[1]) ? realpathSync(process.argv[1]) : null;
if (invoked === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err) => {
      console.error(`fanout: ${err.message}`);
      process.exit(2);
    },
  );
}
