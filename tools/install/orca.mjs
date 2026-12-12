// Orca's side of the install: the agent settings that scope orca-pstack to
// Orca's sessions (docs/COEXISTENCE.md 4), and whether Orca itself answers.
// Orca keeps its settings in a private SQLite profile with no CLI to read
// them, so the installer prints the lines to add in Settings > Agents and
// checks each setting where a running agent exposes it.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";

import { check, childEnv, expandHome, hasCli, launch, neutralCwd } from "./common.mjs";
import { ENABLE_ARGS } from "./codex.mjs";

// Orca's data folder, found the way Orca 1.4.304's server and its CLI find it:
// ORCA_USER_DATA_PATH, which Orca sets in its own terminals and chats, else
// the platform's folder for app data.
export function orcaDataDir(env, home, platform = process.platform) {
  if (env.ORCA_USER_DATA_PATH) return env.ORCA_USER_DATA_PATH;
  if (platform === "darwin") return join(home, "Library", "Application Support", "orca");
  if (platform === "win32") return join(env.APPDATA || join(home, "AppData", "Roaming"), "orca");
  return join(env.XDG_CONFIG_HOME || join(home, ".config"), "orca");
}

// The Codex homes Orca's Codex chats run on: one for the system account, and
// one per account added in Orca. Each links ~/.codex/plugins and copies
// ~/.codex/config.toml at each launch, except a hook's trust that it already
// holds, so a plugin update leaves the hook untrusted there until the
// installer trusts it again.
export function orcaCodexHomes(env, home, platform) {
  const data = orcaDataDir(env, home, platform);
  const accounts = join(data, "codex-accounts");
  const perAccount = existsSync(accounts) ? readdirSync(accounts).map((id) => join(accounts, id, "home")) : [];
  return [join(data, "codex-runtime-home", "home"), ...perAccount].filter((dir) => existsSync(join(dir, "config.toml")));
}

export const T3_OFF_SETTINGS = `--settings '{"enabledPlugins":{"t3-pstack@t3-pstack":false}}'`;
export const T3_OFF_CODEX = "-c plugins.t3-pstack@t3-pstack.enabled=false";

// Claude Code splits CLAUDE_CODE_PLUGIN_DIRS on ";" on Windows, whose paths
// hold a colon after the drive letter, and on ":" elsewhere (Claude Code's
// environment variable reference).
const pathDelimiter = (platform) => (platform === "win32" ? ";" : ":");

// The lines to add, as Settings > Agents names them.
export function settingsLines({ data, claudeDir, t3InClaude, t3InCodex, platform = process.platform }) {
  return [
    `Claude Code, Environment: CLAUDE_CODE_PLUGIN_DIRS=${claudeDir}  (join with "${pathDelimiter(platform)}" if it already holds a folder)`,
    ...(t3InClaude ? [`Claude Code, Arguments: ${T3_OFF_SETTINGS}  (t3-pstack is installed in ~/.claude)`] : []),
    `Codex, Arguments: ${ENABLE_ARGS.join(" ")}${t3InCodex ? ` ${T3_OFF_CODEX}  (t3-pstack is on in a Codex home)` : ""}`,
    `Antigravity, Arguments: --add-dir ${join(data, "agy")}`,
    `OpenCode and OpenCode 2, Environment: OPENCODE_CONFIG=${join(data, "opencode.json")}`,
  ];
}

function samePath(path, target, home) {
  if (!path) return false;
  const expanded = expandHome(path, home);
  return expanded === target || (existsSync(expanded) && existsSync(target) && realpathSync(expanded) === realpathSync(target));
}

// Orca has no settings CLI. On Linux an agy chat can inspect the arguments
// of its own ACP process. Never include a command line in doctor output.
function agyArgs() {
  if (process.platform !== "linux") return;
  try {
    let pid = process.ppid;
    while (pid > 1) {
      const status = readFileSync(`/proc/${pid}/status`, "utf8");
      if (/^Name:\s+agy$/m.test(status)) return readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0");
      pid = Number(status.match(/^PPid:\s+(\d+)/m)?.[1]);
    }
  } catch {
    // The parent exited or this session cannot inspect it.
  }
}

export function sessionChecks({ env, claudeDir, home, data, platform = process.platform }) {
  const checks = claudeChecks({ env, claudeDir, home, platform });
  const orca = env.ORCA_AGENT_SESSION_ID || env.ORCA_PANE_KEY;
  if (!orca && env.CLAUDE_CODE_PLUGIN_DIRS?.split(pathDelimiter(platform)).some((p) => samePath(p, claudeDir, home))) {
    checks.push(check("standalone", false, "CLAUDE_CODE_PLUGIN_DIRS loads orca-pstack", "remove the plugin from the shell environment"));
  }
  const overlay = join(data, "opencode.json");
  const inOpenCode = orca && env.OPENCODE_CLIENT === "acp";
  if (inOpenCode || env.OPENCODE_CONFIG) {
    const matches = samePath(env.OPENCODE_CONFIG, overlay, home);
    const ok = Boolean(inOpenCode && matches);
    const fix = !inOpenCode && matches ? "remove OPENCODE_CONFIG from the shell environment" : `keep existing options in OpenCode's normal config and set OPENCODE_CONFIG=${overlay} only in Orca`;
    checks.push(check("OpenCode environment", ok, ok ? overlay : "OPENCODE_CONFIG is missing, in use or set outside Orca", fix));
  } else {
    checks.push(check("OpenCode environment", false, "not checked here", "run doctor in an Orca OpenCode chat", true));
  }
  const dir = join(data, "agy");
  const args = orca && env.ANTIGRAVITY_CONVERSATION_ID ? agyArgs() : undefined;
  const found = args?.some((arg, i) =>
    arg === "--add-dir" ? samePath(args[i + 1], dir, home) : arg.startsWith("--add-dir=") && samePath(arg.slice("--add-dir=".length), dir, home),
  );
  checks.push(check("Antigravity arguments", !!found, found ? dir : args ? "missing extra directory" : "not checked here", `check --add-dir ${dir} in Orca's Antigravity arguments`, !args));
  return checks;
}

// From an Orca Claude chat, its environment shows Orca's Claude agent
// environment. Anywhere else the check can only say where to run it. Claude
// Code expands a leading ~ in each folder of CLAUDE_CODE_PLUGIN_DIRS, and Orca
// may leave one after a separator as pasted, so the check expands it too.
function claudeChecks({ env, claudeDir, home, platform = process.platform }) {
  const inOrcaClaude = Boolean(env.ORCA_AGENT_SESSION_ID || env.ORCA_PANE_KEY) && env.CLAUDE_CODE_ENTRYPOINT === "orca";
  if (!inOrcaClaude) {
    return [
      check(
        "Claude Code environment",
        false,
        "not checked here; it is visible only from an Orca Claude chat",
        "run this doctor from an Orca Claude chat to check CLAUDE_CODE_PLUGIN_DIRS",
        true,
      ),
    ];
  }
  const dirs = (env.CLAUDE_CODE_PLUGIN_DIRS ?? "").split(pathDelimiter(platform)).filter(Boolean);
  return [
    check(
      "Claude Code environment",
      dirs.some((dir) => samePath(dir, claudeDir, home)),
      dirs.length ? `CLAUDE_CODE_PLUGIN_DIRS=${env.CLAUDE_CODE_PLUGIN_DIRS}` : "CLAUDE_CODE_PLUGIN_DIRS is unset in this Orca chat",
      `add CLAUDE_CODE_PLUGIN_DIRS=${claudeDir} to Orca's Claude Code agent environment, then start a new chat`,
    ),
  ];
}

// Orca's Linux packages install its CLI as orca-ide. Only Orca's own sessions
// get an `orca` and ORCA_CLI_COMMAND. The CLI bounds its own wait for the
// runtime: Orca 1.4.304 answered `runtime_timeout` in 1.2 s from a runtime that
// accepted the connection and never replied, so this sets no limit of its own.
export function orcaCheck(env) {
  const orca = launch(env.ORCA_CLI_COMMAND || ["orca", "orca-ide"].find(hasCli) || "orca", ["status", "--json"]);
  try {
    const status = JSON.parse(
      execFileSync(orca.file, orca.args, { ...orca.options, cwd: neutralCwd(), env: childEnv(), encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }),
    );
    const state = status.result?.runtime?.state ?? status.runtime?.state;
    return check("Orca", state === "ready", state ? `runtime ${state}` : "no runtime state", "open Orca, or run `orca open`", true);
  } catch {
    return check("Orca", false, "the orca CLI did not answer", "install Orca, or put its CLI on PATH", true);
  }
}
