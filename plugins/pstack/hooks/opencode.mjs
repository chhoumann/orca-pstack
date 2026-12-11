// orca-pstack for OpenCode. OpenCode runs every plugin in its config's plugins
// folder in every session, T3 Code's and a plain terminal's included, so this
// one acts only in an Orca session that no T3 Code marker claims
// (docs/COEXISTENCE.md 1.1). There it adds the plugin's skills, which no
// folder OpenCode scans on its own holds, because OpenCode skills have no
// namespace, and appends session-start.sh's text to each session's system
// prompt (docs/OPENCODE.md). The installer writes plugins/orca-pstack.js,
// which re-exports this module's default from the installed copy.
//
// OpenCode 1.x reads `server` and OpenCode 2.x reads `setup`. 1.x calls
// `setup` too, with no `ctx.session`, so `setup` leaves 1.x to `server`.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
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

// One text per session, read when it starts, so the system prompt stays the
// same for the whole session.
const texts = new Map();
function textFor(sessionID) {
  if (!texts.has(sessionID)) texts.set(sessionID, sessionStartText());
  return texts.get(sessionID);
}

// Each skill as OpenCode 2.x's own loader reads a SKILL.md: the body without
// its frontmatter, and hidden from the model when the frontmatter sets
// `disable-model-invocation`. A skill is a folder with a SKILL.md, so a file
// such as Finder's .DS_Store is not one.
function skills() {
  const ids = readdirSync(join(root, "skills")).filter((id) => existsSync(join(root, "skills", id, "SKILL.md")));
  return ids.map((id) => {
    const path = join(root, "skills", id, "SKILL.md");
    const [, frontmatter, content] = readFileSync(path, "utf8").match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
    const data = Bun.YAML.parse(frontmatter);
    return { id, name: data.name, description: data.description, ...(data["disable-model-invocation"] === true && { autoinvoke: false }), path, content };
  });
}

const server = async () => {
  if (!inOrca(process.env)) return {};
  return {
    config: async (config) => {
      config.skills ??= {};
      config.skills.paths = [...(config.skills.paths ?? []), join(root, "skills")];
    },
    "experimental.chat.system.transform": async ({ sessionID }, output) => {
      const text = textFor(sessionID);
      if (text) output.system.push(text);
    },
  };
};

const setup = async (ctx) => {
  if (!ctx.session || !inOrca(process.env)) return;
  await ctx.skill.transform((editor) => skills().forEach((skill) => editor.add(skill)));
  await ctx.session.hook("context", (event) => {
    const text = textFor(event.sessionID);
    if (text) event.system.push({ type: "text", text });
  });
};

export default { id: "orca-pstack", server, setup };
