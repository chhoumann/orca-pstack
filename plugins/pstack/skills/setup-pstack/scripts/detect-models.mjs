#!/usr/bin/env node
// Write the catalog orca-sheet.mjs checks a sheet against: the agents Orca can
// start on this machine, and for each agent whose CLI lists its models, those
// models with their effort levels. Orca's runtime has this catalog
// (agentSession.modelCatalog) but no CLI verb for it yet, so this reads each
// CLI's own listing, the same sources Orca's catalog probes read:
//
//   claude       a list_models control request over stream-json
//   codex        $CODEX_HOME/models_cache.json (default ~/.codex)
//   antigravity  `agy models`, one model ID per level, such as antigravity/gemini-4-neon-xhigh
//
// Any other agent gets `models: null`, which orca-sheet.mjs leaves to
// worker-start to check.
//
//   node detect-models.mjs > catalog.json

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const LISTING_TIMEOUT_MS = 60_000; // agy and claude each start a CLI session to list; both answer within seconds here.

// `orca agent installed --json` rows.
export function parseInstalled(json) {
  const agents = JSON.parse(json)?.result?.agents;
  if (!Array.isArray(agents)) throw new Error("orca agent installed --json returned no agents list");
  return agents.map((a) => a.id);
}

// The stream-json lines of a `list_models` control request. Each listed model
// counts under its alias (`opus`) and its resolved ID (`claude-opus-5-5`).
export function parseClaudeListing(stdout) {
  const models = new Map();
  for (const line of stdout.split("\n")) {
    if (!line.trim()) continue;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      continue;
    }
    if (message.type !== "control_response") continue;
    for (const m of message.response?.response?.models ?? []) {
      const efforts = m.supportedEffortLevels ?? m.effortLevels ?? [];
      for (const id of [m.value, m.resolvedModel]) {
        if (id && id !== "default") models.set(id, { id, efforts });
      }
    }
  }
  return [...models.values()];
}

// Codex's models_cache.json: a list, or `{ models: [...] }`, of entries with a
// `slug` and `supported_reasoning_levels` of `{ effort }` objects or strings.
export function parseCodexCache(json) {
  const data = JSON.parse(json);
  const rows = Array.isArray(data) ? data : (data.models ?? data.data ?? []);
  return rows
    .map((m) => ({
      id: m.slug ?? m.id,
      efforts: (m.supported_reasoning_levels ?? m.supportedReasoningEfforts ?? []).map((e) => (typeof e === "string" ? e : e.effort)),
    }))
    .filter((m) => m.id);
}

// `agy models`: a header line, then `<id>\t<label>` per model.
export function parseAgyModels(stdout) {
  return stdout
    .split("\n")
    .map((line) => line.split("\t")[0].trim())
    .filter((id) => /^[a-z0-9][a-z0-9.-]*$/.test(id))
    .map((id) => ({ id, efforts: [] }));
}

function run(cmd, args, input) {
  return execFileSync(cmd, args, { encoding: "utf8", input, timeout: LISTING_TIMEOUT_MS, stdio: ["pipe", "pipe", "ignore"] });
}

// Variables a parent Claude Code session exports; a claude started with them
// would act as part of that session.
const CLAUDE_SESSION_VARIABLES = [
  "CLAUDECODE",
  "CLAUDE_CODE_SESSION_ID",
  "CLAUDE_CODE_CHILD_SESSION",
  "CLAUDE_CODE_MESSAGING_SOCKET",
  "CLAUDE_CODE_MESSAGING_TOKEN",
  "CLAUDE_CODE_EXECPATH",
  "CLAUDE_EFFORT",
  "CLAUDE_PID",
];

function listClaude() {
  const env = { ...process.env };
  for (const name of CLAUDE_SESSION_VARIABLES) delete env[name];
  const request = JSON.stringify({ type: "control_request", request_id: "orca-pstack-models", request: { subtype: "list_models" } });
  const stdout = execFileSync("claude", ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"], {
    encoding: "utf8",
    input: `${request}\n`,
    env,
    timeout: LISTING_TIMEOUT_MS,
    stdio: ["pipe", "pipe", "ignore"],
  });
  return parseClaudeListing(stdout);
}

const LISTERS = {
  claude: listClaude,
  codex: () => parseCodexCache(readFileSync(join(process.env.CODEX_HOME?.trim() || join(homedir(), ".codex"), "models_cache.json"), "utf8")),
  antigravity: () => parseAgyModels(run("agy", ["models"])),
};

export function detect({ installed = () => parseInstalled(run(process.env.ORCA_CLI_COMMAND || "orca", ["agent", "installed", "--json"])), listers = LISTERS } = {}) {
  const notes = [];
  const agents = installed().map((id) => {
    const lister = listers[id];
    if (!lister) return { id, models: null };
    try {
      return { id, models: lister() };
    } catch (err) {
      notes.push(`${id}: listing failed (${err.message.split("\n")[0]}), so its models stay unchecked`);
      return { id, models: null };
    }
  });
  return { agents, notes };
}

const invoked = process.argv[1] && existsSync(process.argv[1]) ? realpathSync(process.argv[1]) : null;
if (invoked === fileURLToPath(import.meta.url)) {
  const { agents, notes } = detect();
  for (const note of notes) console.error(note);
  console.log(JSON.stringify({ agents }, null, 2));
}
