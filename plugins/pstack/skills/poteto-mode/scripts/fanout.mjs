#!/usr/bin/env node
// Start, account for, and clean up the Orca workers a pstack playbook delegates
// to, so no skill repeats Orca's parallel-start recipe by hand.
//
//   fanout start --role <role> --spec <file> [--spec <file>...] [--entry <entry>...]
//                [--placement current|new-child|new-top-level|path:<abs>] [--base <ref>]
//                [--run <runId>] [--name <prefix>] [--self <agent>/<model>]
//                [--sheet <models.md>] [--title <text>] [--setup run|skip|inherit]
//   fanout ledger <dispatchId>... [--json]
//   fanout cleanup <dispatchId>...
//
// `start` gives spec i the role's entry i, round-robin, starts at most four
// workers at a time (Orca's parallel-start guide), and prints one JSON line per
// worker. It never retries a failed start: it prints the receipt's error and
// next step instead, as Orca requires. `ledger` reads each worker's effective
// launch, because worker-list shows only an Antigravity model's base ID
// (docs/SPIKES.md, S1). `cleanup` releases each worker, removes a worktree the
// start created, and deletes its branch, because `orca worktree rm` leaves the
// branch behind (docs/SPIKES.md, S2).

import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { parseEntry, roleEntries, sheetPath, workerArgs } from "../../setup-pstack/scripts/orca-sheet.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const models = JSON.parse(readFileSync(join(here, "../../../models.json"), "utf8"));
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

function git(cwd, args) {
  return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

export function parseArgs(argv) {
  const [command, ...rest] = argv;
  const opts = { spec: [], entry: [], ids: [] };
  const many = new Set(["spec", "entry"]);
  const valued = new Set(["role", "placement", "base", "run", "name", "self", "sheet", "title", "setup", "spec", "entry"]);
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

// What each seat runs: spec i on entry i mod the entry count.
export function planSeats({ role, entry, spec, sheet }) {
  if (!spec.length) throw new Error("start needs at least one --spec <file>");
  const entries = entry.length
    ? entry.map((text) => ({ text, entry: parseEntry(text) }))
    : roleEntries(sheet, models, role ?? (() => { throw new Error("start needs --role <role> or --entry <entry>"); })());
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
  const sheetFile = opts.sheet ?? sheetPath();
  const sheet = existsSync(sheetFile) ? readFileSync(sheetFile, "utf8") : null;
  const seats = planSeats({ ...opts, sheet });
  // Orca bases a new worktree on the repo's default branch, never on HEAD
  // (docs/SPIKES.md, S2), so a child gets this checkout's commit unless told otherwise.
  const base = opts.base ?? (placement === "new-child" ? git(process.cwd(), ["rev-parse", "HEAD"]) : undefined);
  const name = opts.name ?? `pstack-${(opts.role ?? "seat").replace(/[^a-z0-9]+/g, "-")}-${Date.now().toString(36)}`;
  let runId = opts.run;
  if (!runId) {
    const made = receipt(await orca(["orchestration", "run-create", "--environment", "local", "--objective", opts.title ?? `pstack ${opts.role ?? "fan-out"}`, "--json"]));
    runId = made?.result?.runId;
    if (!runId) throw new Error(`run-create returned no runId: ${JSON.stringify(made)}`);
  }
  const lines = [];
  for (let at = 0; at < seats.length; at += MAX_PARALLEL) {
    const wave = seats.slice(at, at + MAX_PARALLEL);
    const results = await Promise.all(
      wave.map(async (seat) => {
        const args = [
          "orchestration",
          "worker-start",
          "--environment",
          "local",
          "--run",
          runId,
          "--spec-file",
          seat.spec,
          "--task-title",
          `${opts.title ?? opts.role ?? "pstack"} seat ${seat.seat}: ${basename(seat.spec)}`,
          ...placementArgs(placement, seat.seat, { base, name, setup: opts.setup }),
          ...workerArgs(seat.entry, opts.self),
          "--json",
        ];
        const out = await orca(args);
        const got = receipt(out);
        if (out.code === 0 && got?.ok) {
          const r = got.result;
          return { seat: seat.seat, spec: seat.spec, entry: seat.text, runId, dispatchId: r.dispatchId, taskId: r.taskId, agent: r.agent, model: r.model, effort: r.effort ?? null, workspace: r.workspace };
        }
        return {
          seat: seat.seat,
          spec: seat.spec,
          entry: seat.text,
          runId,
          error: got?.error?.message ?? (out.stderr.trim() || `worker-start exited ${out.code} with no receipt`),
          code: got?.error?.code ?? null,
          next: got?.error?.data?.nextSteps ?? got?.result?.next ?? null,
          failedStage: got?.result?.failedStage ?? null,
        };
      }),
    );
    lines.push(...results);
  }
  for (const line of lines) console.log(JSON.stringify(line));
  return lines.some((l) => l.error) ? 1 : 0;
}

async function show(id) {
  const got = receipt(await orca(["orchestration", "worker-show", "--dispatch", id, "--full", "--json"]));
  if (!got?.ok) throw new Error(`${id}: worker-show failed: ${got?.error?.message ?? "no receipt"}`);
  return got.result;
}

// The model and effort Orca launched, which worker-list does not show whole.
export function ledgerLine(id, shown) {
  const launch = shown.worker?.startOptions?.launch;
  const effective = launch?.effective ?? launch?.requested;
  if (!effective?.agent) return `${id} unknown (worker-show names no launch)`;
  return `${id} ${effective.agent}/${effective.model ?? "(agent default)"}${effective.effort ? ` effort=${effective.effort}` : ""}`;
}

async function ledger(opts) {
  if (!opts.ids.length) throw new Error("ledger needs one or more dispatch IDs");
  for (const id of opts.ids) {
    const shown = await show(id);
    if (opts.json) console.log(JSON.stringify({ dispatchId: id, launch: shown.worker?.startOptions?.launch?.effective ?? null }));
    else console.log(ledgerLine(id, shown));
  }
  return 0;
}

async function cleanup(opts) {
  if (!opts.ids.length) throw new Error("cleanup needs one or more dispatch IDs");
  let failed = false;
  for (const id of opts.ids) {
    const line = { dispatchId: id, released: false, worktreeRemoved: null, branchDeleted: null, problems: [] };
    try {
      const shown = await show(id);
      const placed = shown.worker?.startOptions?.worktree;
      // Orca names a new worktree in worker.worktreeId; startOptions.resolvedWorktreeId is null for it.
      const path = shown.worker?.worktreeId?.split("::").pop();
      const created = NEW_WORKTREE.has(placed) && path && existsSync(path);
      // Read the branch and the shared .git before the worktree goes.
      const branch = created ? git(path, ["branch", "--show-current"]) : "";
      const common = created ? resolve(path, git(path, ["rev-parse", "--git-common-dir"])) : "";
      const released = receipt(await orca(["orchestration", "worker-release", "--dispatch", id, "--json"]));
      line.released = Boolean(released?.ok);
      if (!line.released) {
        line.problems.push(`worker-release: ${released?.error?.message ?? "no receipt"}. A live worker needs worker-stop first.`);
      } else if (created) {
        const removed = receipt(await orca(["worktree", "rm", "--worktree", `path:${path}`, "--json"]));
        line.worktreeRemoved = Boolean(removed?.ok);
        if (!line.worktreeRemoved) line.problems.push(`worktree rm: ${removed?.error?.message ?? "no receipt"}`);
        if (line.worktreeRemoved && branch) {
          try {
            execFileSync("git", ["--git-dir", common, "branch", "-d", branch], { stdio: ["ignore", "pipe", "pipe"] });
            line.branchDeleted = branch;
          } catch (err) {
            // -d refuses a branch whose commits nothing else holds; that refusal is the stop.
            line.problems.push(`git branch -d ${branch}: ${String(err.stderr ?? err.message).trim()}`);
          }
        }
      }
    } catch (err) {
      line.problems.push(err.message);
    }
    if (line.problems.length) failed = true;
    console.log(JSON.stringify(line));
  }
  return failed ? 1 : 0;
}

const USAGE = "usage: fanout <start|ledger|cleanup> ... (see the header of fanout.mjs)";

export async function main(argv) {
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
