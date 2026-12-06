// The session-start hook speaks only in an Orca session that no T3 Code
// marker claims (docs/COEXISTENCE.md 1.1), and only while the machine's sheet
// leaves it on. When it speaks, the sheet's role lines follow the routing
// text. Each case runs session-start.sh the way its runtime's hooks file does,
// or, for OpenCode, through hooks/opencode.mjs as OpenCode runs that plugin,
// with a clean environment, so the user's own shell decides nothing.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { hooksFile as antigravityHooksFile } from "../tools/install/antigravity.mjs";
import { naming, sheetCases, withSheet, writeSheet } from "./session-hook-sheets.mjs";

const pluginRoot = fileURLToPath(new URL("../plugins/pstack/", import.meta.url));
const context = readFileSync(join(pluginRoot, "hooks/session-start-context.md"), "utf8");
const handler = (file) => JSON.parse(readFileSync(join(pluginRoot, file), "utf8")).hooks.SessionStart[0].hooks[0].command;

// Each runtime's command line, as its hooks file writes it.
const COMMANDS = {
  claude: handler("hooks/hooks.json"),
  codex: handler("hooks/codex-hooks.json"),
  devin: JSON.parse(readFileSync(join(pluginRoot, "hooks.json"), "utf8")).SessionStart[0].hooks[0].command,
  antigravity: JSON.parse(antigravityHooksFile("darwin"))["orca-pstack"].SessionStart[0].command,
};

const ORCA_CHAT = { ORCA_AGENT_SESSION_ID: "26f15a8b-a27d-4bf4-8453-cae0560bbc29", ORCA_STRUCTURED_SESSION: "1", CLAUDE_CODE_ENTRYPOINT: "orca" };
const ORCA_PANE = { ORCA_PANE_KEY: "tab-1:leaf-1", ORCA_WORKTREE_ID: "repo::/work" };

const OPENCODE_SESSION = fileURLToPath(new URL("fixtures/opencode-session.mjs", import.meta.url));

// One OpenCode process running the plugin at `plugin` through `steps`, as
// fixtures/opencode-session.mjs reports it.
function runOpenCode(plugin, env, { config = {}, steps = [{ session: "ses_1" }] } = {}) {
  const r = spawnSync(process.execPath, [OPENCODE_SESSION, join(plugin, "hooks/opencode.mjs"), JSON.stringify(config), JSON.stringify(steps)], {
    env: { PATH: process.env.PATH, ...env },
    encoding: "utf8",
  });
  if (r.status !== 0) throw new Error(`opencode-session.mjs exited ${r.status}: ${r.stderr}`);
  return { ...JSON.parse(r.stdout), stderr: r.stderr };
}

// A copy of the hook files and the sheet reader at a path with spaces, and a
// home for the machine's sheet.
function hookFixture(fixture) {
  const plugin = join(fixture, "plugin with spaces");
  const home = join(fixture, "home");
  cpSync(join(pluginRoot, "hooks"), join(plugin, "hooks"), { recursive: true });
  cpSync(join(pluginRoot, "skills/setup-pstack/scripts"), join(plugin, "skills/setup-pstack/scripts"), { recursive: true });
  mkdirSync(join(home, ".config/orca-pstack"), { recursive: true });
  return { plugin, home, sheetPath: join(home, ".config/orca-pstack/models.md") };
}

// The output names the sheet's path as `<sheet>`.
function runHook(runtime, env, { sheet } = {}) {
  const fixture = mkdtempSync(join(tmpdir(), "orca-pstack hook "));
  try {
    const { plugin, home, sheetPath } = hookFixture(fixture);
    if (sheet !== undefined) writeSheet(sheetPath, sheet);
    if (runtime === "opencode") {
      const { systems, stderr } = runOpenCode(plugin, { HOME: home, ...env });
      return { status: 0, stdout: naming(systems[0].join(""), sheetPath), stderr };
    }
    const antigravity = runtime === "antigravity";
    const command = antigravity ? COMMANDS.antigravity : COMMANDS[runtime].replaceAll("${CLAUDE_PLUGIN_ROOT}", plugin);
    const r = spawnSync("/bin/sh", ["-c", command], {
      cwd: antigravity ? plugin : fixture,
      env: { PATH: process.env.PATH, HOME: home, ...(antigravity ? { PLUGIN_ROOT: plugin } : { CLAUDE_PLUGIN_ROOT: plugin }), ...env },
      encoding: "utf8",
    });
    return { status: r.status, stdout: naming(r.stdout, sheetPath), stderr: r.stderr };
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
}

// What a runtime prints when the hook speaks `text`, and when it stays silent.
const spoken = (runtime, text = context) =>
  runtime === "antigravity"
    ? JSON.stringify({ injectSteps: [{ systemMessage: { systemMessage: text } }] }) + "\n"
    : runtime === "devin"
      ? JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: text } }) + "\n"
      : text;
const silent = (runtime) => (runtime === "antigravity" || runtime === "devin" ? "{}\n" : "");

const T3_MARKERS = [
  ["T3CODE_THREAD_ID", { T3CODE_THREAD_ID: "thread-1" }],
  ["T3_ACP_MCP_ENDPOINT", { T3_ACP_MCP_ENDPOINT: "http://127.0.0.1:1/mcp" }],
  ["CLAUDE_CODE_ENTRYPOINT=t3-code", { CLAUDE_CODE_ENTRYPOINT: "t3-code" }],
  ['CODEX_INTERNAL_ORIGINATOR_OVERRIDE="T3 Code"', { CODEX_INTERNAL_ORIGINATOR_OVERRIDE: "T3 Code" }],
  ["a T3 Antigravity profile as GEMINI_HOME", { GEMINI_HOME: "/Users/x/.t3/userdata/providers/antigravity/ac0a3dfd" }],
];

// A sheet whose role line needs escaping in a JSON reply.
const ROLE_SHEET = '# defaults: 1\n# a comment\nbug-fix: "a\\b"\tcafé 中文\nsession hook: on\n';
const ROLE_LINES = ["# defaults: 1", 'bug-fix: "a\\b"\tcafé 中文'];

describe.each([...Object.keys(COMMANDS), "opencode"])("%s", (runtime) => {
  test("an Orca chat gets the routing text", () => {
    const r = runHook(runtime, ORCA_CHAT);
    expect(r.status).toBe(0);
    expect(r.stdout).toBe(spoken(runtime));
  });

  test("an Orca chat gets the routing text and the sheet's role lines", () => {
    const r = runHook(runtime, ORCA_CHAT, { sheet: ROLE_SHEET });
    expect(r.status).toBe(0);
    expect(r.stdout).toBe(spoken(runtime, withSheet(context, ROLE_LINES)));
  });

  test("an Orca terminal pane gets the routing text", () => {
    expect(runHook(runtime, ORCA_PANE).stdout).toBe(spoken(runtime));
  });

  test("a plain terminal outside Orca stays silent", () => {
    const r = runHook(runtime, {}, { sheet: ROLE_SHEET });
    expect(r.status).toBe(0);
    expect(r.stdout).toBe(silent(runtime));
  });

  test.each(T3_MARKERS)("an Orca session that %s claims stays silent", (_, marker) => {
    expect(runHook(runtime, { ...ORCA_PANE, ...ORCA_CHAT, ...marker }, { sheet: ROLE_SHEET }).stdout).toBe(silent(runtime));
  });

  // Orca's own environment carries T3CODE_TELEMETRY_ENABLED, so a prefix
  // check would silence every Orca session.
  test("a T3CODE_ variable that is not a T3 marker leaves an Orca session on", () => {
    expect(runHook(runtime, { ...ORCA_CHAT, T3CODE_TELEMETRY_ENABLED: "1", T3CODE_HOME: "/Users/x/.t3" }).stdout).toBe(spoken(runtime));
  });

  test("an Orca Antigravity home as GEMINI_HOME leaves the session on", () => {
    const home = { GEMINI_HOME: "/Users/x/Library/Application Support/orca/antigravity-agy-chat" };
    expect(runHook(runtime, { ...ORCA_CHAT, ...home }).stdout).toBe(spoken(runtime));
  });
});

describe("the machine's sheet", () => {
  test.each(sheetCases.map((c) => [c.name, c]))("%s", (_, { sheet, off, shown }) => {
    expect(runHook("claude", ORCA_CHAT, { sheet }).stdout).toBe(off ? "" : withSheet(context, shown));
  });

  test("an off sheet keeps a JSON runtime's reply valid", () => {
    expect(runHook("antigravity", ORCA_CHAT, { sheet: "bug-fix: configured-model\nsession hook: off\n" }).stdout).toBe("{}\n");
  });
});

test("an unknown runtime exits 2 naming the runtimes", () => {
  const plugin = fileURLToPath(new URL("../plugins/pstack/", import.meta.url));
  const r = spawnSync("/bin/sh", [join(plugin, "hooks/session-start.sh"), "kiro"], { env: { PATH: process.env.PATH }, encoding: "utf8" });
  expect(r.status).toBe(2);
  expect(r.stderr).toContain("expected claude, codex, antigravity, devin, or opencode");
});

// OpenCode runs the plugin in every session, so the plugin itself scopes the
// skills: they load in exactly the sessions the hook speaks in, whatever the
// sheet says, as a Claude Code or Codex plugin's skills do.
describe("OpenCode's plugin", () => {
  let fixture;
  let files;
  beforeEach(() => {
    fixture = mkdtempSync(join(tmpdir(), "orca-pstack opencode "));
    files = hookFixture(fixture);
  });
  afterEach(() => rmSync(fixture, { recursive: true, force: true }));
  const run = (env, options) => runOpenCode(files.plugin, { HOME: files.home, ...env }, options);
  const skills = () => join(files.plugin, "skills");

  test("adds the skills after the paths the config already has, in an Orca chat and an Orca pane", () => {
    for (const env of [ORCA_CHAT, ORCA_PANE]) {
      expect(run(env, { config: { skills: { paths: ["/orca/skills"] } } }).skillPaths).toEqual(["/orca/skills", skills()]);
      expect(run(env).skillPaths).toEqual([skills()]);
    }
  });

  test("registers no hook outside Orca or where a T3 marker claims the session", () => {
    for (const env of [{}, ...T3_MARKERS.map(([, marker]) => ({ ...ORCA_PANE, ...ORCA_CHAT, ...marker }))]) {
      expect(run(env, { config: { skills: { paths: ["/mine"] } } })).toMatchObject({ hooks: [], skillPaths: ["/mine"], systems: [[]] });
    }
  });

  test("an off sheet silences the text and keeps the skills", () => {
    writeSheet(files.sheetPath, "bug-fix: configured-model\nsession hook: off\n");
    expect(run(ORCA_CHAT)).toMatchObject({ skillPaths: [skills()], systems: [[]] });
  });

  // OpenCode rebuilds the system prompt for every request.
  test("a session keeps the text it started with, and a new session reads the sheet again", () => {
    const steps = [{ session: "ses_1" }, { sheet: "bug-fix: configured-model\n" }, { session: "ses_1" }, { session: "ses_2" }];
    const { systems } = run(ORCA_CHAT, { steps });
    expect(systems.map((texts) => texts.map((text) => naming(text, files.sheetPath)))).toEqual([
      [context],
      [context],
      [withSheet(context, ["bug-fix: configured-model"])],
    ]);
  });

  // OpenCode fails the request when a system transform throws (docs/OPENCODE.md).
  test("a hook script that fails adds no text, says so, and leaves the session running", () => {
    writeFileSync(join(files.plugin, "hooks/session-start.sh"), "exit 3\n");
    const r = run(ORCA_CHAT);
    expect(r).toMatchObject({ skillPaths: [skills()], systems: [[]] });
    expect(r.stderr).toContain("orca-pstack: the session-start hook failed");
  });

  test("gates on exactly the markers session-start.sh gates on", () => {
    const between = (text, from, to) => text.slice(text.indexOf(from), text.indexOf(to, text.indexOf(from)));
    const sh = readFileSync(join(pluginRoot, "hooks/session-start.sh"), "utf8");
    const js = readFileSync(join(pluginRoot, "hooks/opencode.mjs"), "utf8");
    const shGate = [...between(sh, "in_t3() {", "speak=true").matchAll(/\$\{([A-Z0-9_]+):-\}"?(?:\s*=\s*"?([^"\]]+?)"?\s*\])?/g)];
    const jsGate = [...between(js, "function inOrca", "\n}\n").matchAll(/env\.([A-Z0-9_]+)(?:\s*===\s*"([^"]+)")?/g)];
    const named = (matches) => new Set(matches.map(([, name, value]) => (value ? `${name}=${value.trim()}` : name)));
    expect([...named(jsGate)].sort()).toEqual([...named(shGate)].sort());
    expect([...named(jsGate)]).toContain("CODEX_INTERNAL_ORIGINATOR_OVERRIDE=T3 Code");
  });
});
