// orca-pstack for OpenCode. OpenCode runs every plugin in its config's plugins
// folder in every session, T3 Code's and a plain terminal's included, so this
// one acts only in an Orca session that no T3 Code marker claims
// (docs/COEXISTENCE.md 1.1). There it adds the plugin's skills, which no
// folder OpenCode scans on its own holds, because OpenCode skills have no
// namespace, and appends session-start.sh's text to each session's system
// prompt (docs/OPENCODE.md). The installer writes plugins/orca-pstack.js,
// which re-exports OrcaPstack from the installed copy.
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));

// The markers session-start.sh's in_t3 and in_orca read.
function inOrca(env) {
  const t3 =
    env.T3CODE_THREAD_ID ||
    env.T3_ACP_MCP_ENDPOINT ||
    env.CLAUDE_CODE_ENTRYPOINT === "t3-code" ||
    env.CODEX_INTERNAL_ORIGINATOR_OVERRIDE === "T3 Code" ||
    (env.GEMINI_HOME ?? "").replaceAll("\\", "/").includes("/userdata/providers/antigravity/");
  return Boolean(env.ORCA_AGENT_SESSION_ID || env.ORCA_PANE_KEY) && !t3;
}

function sessionStartText() {
  const [command, args] =
    process.platform === "win32"
      ? ["powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(root, "hooks/session-start.ps1"), "opencode"]]
      : ["sh", [join(root, "hooks/session-start.sh"), "opencode"]];
  try {
    return execFileSync(command, args, { env: { ...process.env, PLUGIN_ROOT: root }, encoding: "utf8" });
  } catch (err) {
    // OpenCode fails the turn when a system transform throws, where the other
    // agents only report a hook that failed.
    console.error(`orca-pstack: the session-start hook failed: ${err.message}`);
    return "";
  }
}

export const OrcaPstack = async () => {
  if (!inOrca(process.env)) return {};
  // One text per session, read when it starts, so the system prompt stays the
  // same for the whole session.
  const texts = new Map();
  return {
    config: async (config) => {
      config.skills ??= {};
      config.skills.paths = [...(config.skills.paths ?? []), join(root, "skills")];
    },
    "experimental.chat.system.transform": async ({ sessionID }, output) => {
      if (!texts.has(sessionID)) texts.set(sessionID, sessionStartText());
      if (texts.get(sessionID)) output.system.push(texts.get(sessionID));
    },
  };
};
