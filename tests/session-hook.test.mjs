// The session-start hook speaks only in an Orca session that no T3 Code
// marker claims (docs/COEXISTENCE.md 1.1), and only while the machine's sheet
// leaves it on. When it speaks, the sheet's role lines follow the routing
// text. Each case runs session-start.sh the way its runtime's hooks file does,
// or, for OpenCode 1 and 2, through hooks/opencode.mjs as each runs that
// plugin, with a clean environment, so the user's own shell decides nothing.
import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { parseFrontmatter } from "../tools/derive-orca.mjs";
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

const ORCA_CHAT = { ORCA_AGENT_SESSION_ID: "00000000-0000-4000-8000-000000000001", ORCA_STRUCTURED_SESSION: "1", CLAUDE_CODE_ENTRYPOINT: "orca" };
const ORCA_PANE = { ORCA_PANE_KEY: "tab-1:leaf-1", ORCA_WORKTREE_ID: "repo::/work" };

const OPENCODE_SESSION = fileURLToPath(new URL("fixtures/opencode-session.mjs", import.meta.url));

// One process of OpenCode `major` running the plugin at `plugin` through
// `steps`, as fixtures/opencode-session.mjs reports it.
function runOpenCode(plugin, major, env, { config = {}, steps = [{ session: "ses_1" }] } = {}) {
  const r = spawnSync(process.execPath, [OPENCODE_SESSION, join(plugin, "hooks/opencode.mjs"), String(major), JSON.stringify(config), JSON.stringify(steps)], {
    env: { PATH: process.env.PATH, ...env },
    encoding: "utf8",
  });
  if (r.status !== 0) throw new Error(`opencode-session.mjs exited ${r.status}: ${r.stderr}`);
  return { ...JSON.parse(r.stdout), stderr: r.stderr };
}
const OPENCODE_MAJORS = { opencode: 1, opencode2: 2 };

// A copy of the hook files, every SKILL.md, and the sheet reader at a path
// with spaces, and a home for the machine's sheet.
function hookFixture(fixture) {
  const plugin = join(fixture, "plugin with spaces");
  const home = join(fixture, "home");
  cpSync(join(pluginRoot, "hooks"), join(plugin, "hooks"), { recursive: true });
  for (const name of readdirSync(join(pluginRoot, "skills"))) {
    cpSync(join(pluginRoot, "skills", name, "SKILL.md"), join(plugin, "skills", name, "SKILL.md"));
  }
  cpSync(join(pluginRoot, "skills/setup-pstack/scripts"), join(plugin, "skills/setup-pstack/scripts"), { recursive: true });
  mkdirSync(join(home, ".config/orca-pstack"), { recursive: true });
  return { plugin, home, sheetPath: join(home, ".config/orca-pstack/models.md") };
}

// The output names the sheet's path as `<sheet>`. `text` replaces the routing
// text in the fixture's copy of the hook files.
function runHook(runtime, env, { sheet, text } = {}) {
  const fixture = mkdtempSync(join(tmpdir(), "orca-pstack hook "));
  try {
    const { plugin, home, sheetPath } = hookFixture(fixture);
    if (sheet !== undefined) writeSheet(sheetPath, sheet);
    if (text !== undefined) writeFileSync(join(plugin, "hooks/session-start-context.md"), text);
    if (runtime in OPENCODE_MAJORS) {
      const { systems, stderr } = runOpenCode(plugin, OPENCODE_MAJORS[runtime], { HOME: home, ...env });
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
// OpenCode's text names each skill bare, since OpenCode skills have no namespace.
const spoken = (runtime, text = context) =>
  runtime === "antigravity"
    ? JSON.stringify({ injectSteps: [{ systemMessage: { systemMessage: text } }] }) + "\n"
    : runtime === "devin"
      ? JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: text } }) + "\n"
      : runtime in OPENCODE_MAJORS
        ? text.replaceAll("orca-pstack:", "")
        : text;
const silent = (runtime) => (runtime === "antigravity" || runtime === "devin" ? "{}\n" : "");

// The text a runtime's reply carries.
const textOf = (runtime, stdout) =>
  runtime === "antigravity"
    ? JSON.parse(stdout).injectSteps[0].systemMessage.systemMessage
    : runtime === "devin"
      ? JSON.parse(stdout).hookSpecificOutput.additionalContext
      : stdout;

// What the routing text must tell a chat, written here rather than read from
// session-start-context.md, which every other case compares the hook with, so
// an emptied or cut routing text fails.
const ROUTING = (runtime) => [
  runtime in OPENCODE_MAJORS ? "Invoke the `poteto-mode` skill" : "Invoke the `orca-pstack:poteto-mode` skill",
  "runs as an Orca worker on that role's sheet entry, started with poteto-mode's `scripts/fanout`",
  "fanout start --role <role> --spec <file>",
  "An Orca worker is a leaf instead.",
];

const T3_MARKERS = [
  ["T3CODE_THREAD_ID", { T3CODE_THREAD_ID: "thread-1" }],
  ["T3_ACP_MCP_ENDPOINT", { T3_ACP_MCP_ENDPOINT: "http://127.0.0.1:1/mcp" }],
  ["CLAUDE_CODE_ENTRYPOINT=t3-code", { CLAUDE_CODE_ENTRYPOINT: "t3-code" }],
  ['CODEX_INTERNAL_ORIGINATOR_OVERRIDE="T3 Code"', { CODEX_INTERNAL_ORIGINATOR_OVERRIDE: "T3 Code" }],
  ["a T3 Antigravity profile as GEMINI_HOME", { GEMINI_HOME: "/Users/x/.t3/userdata/providers/antigravity/ac0a3dfd" }],
  // Git Bash runs the hook on Windows and passes a Windows path as it is.
  ["a T3 Antigravity profile as a Windows GEMINI_HOME", { GEMINI_HOME: "C:\\Users\\x\\.t3\\userdata\\providers\\antigravity\\ac0a3dfd" }],
];

const ROLE_SHEET = "# defaults: 1\n# a comment\nbug-fix: codex/gpt-6.2-sol effort=high\nsession hook: on\n";
const ROLE_LINES = ["# defaults: 1", "bug-fix: codex/gpt-6.2-sol effort=high"];

describe.each([...Object.keys(COMMANDS), ...Object.keys(OPENCODE_MAJORS)])("%s", (runtime) => {
  test("an Orca chat gets the routing text", () => {
    const r = runHook(runtime, ORCA_CHAT);
    expect(r.status).toBe(0);
    expect(r.stdout).toBe(spoken(runtime));
  });

  test("an Orca chat is told to enter poteto-mode and to delegate to Orca workers with fanout", () => {
    const text = textOf(runtime, runHook(runtime, ORCA_CHAT).stdout);
    for (const line of ROUTING(runtime)) expect(text).toContain(line);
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
    expect(runHook("antigravity", ORCA_CHAT, { sheet: "bug-fix: codex/gpt-6.2-sol effort=high\nsession hook: off\n" }).stdout).toBe("{}\n");
  });
});

// Antigravity and Devin read the hook's reply as JSON. Alpine and other small
// images ship busybox's awk, and some systems run awk in strict POSIX mode.
// Each awk this machine has writes the reply; the others skip.
const AWKS = [
  ["the default awk", null],
  ["gawk", 'exec gawk "$@"'],
  ["gawk --posix", 'exec gawk --posix "$@"'],
  ["mawk", 'exec mawk "$@"'],
  ["nawk", 'exec nawk "$@"'],
  ["busybox awk", 'exec busybox awk "$@"'],
];
const shims = mkdtempSync(join(tmpdir(), "orca-pstack awk "));
afterAll(() => rmSync(shims, { recursive: true, force: true }));
// Every character a JSON string must escape, and a few it need not.
const ESCAPED = `${context}"quoted" C:\\path\\ tab\there ${Array.from({ length: 31 }, (_, i) => String.fromCharCode(i + 1)).join("")} café 中文\n`;

describe.each(AWKS)("the JSON reply under %s", (name, script) => {
  let path = process.env.PATH;
  if (script) {
    const dir = join(shims, name.replace(/\W+/g, "-"));
    mkdirSync(dir);
    writeFileSync(join(dir, "awk"), `#!/bin/sh\n${script}\n`);
    chmodSync(join(dir, "awk"), 0o755);
    path = `${dir}:${process.env.PATH}`;
  }
  const missing = spawnSync("/bin/sh", ["-c", "awk 'BEGIN { exit 0 }'"], { env: { PATH: path } }).status !== 0;

  test.skipIf(missing).each(["antigravity", "devin"])("%s's reply is the routing text and the sheet's lines as one JSON string", (runtime) => {
    const r = runHook(runtime, { ...ORCA_CHAT, PATH: path }, { sheet: ROLE_SHEET });
    expect(r.stdout).toBe(spoken(runtime, withSheet(context, ROLE_LINES)));
  });

  test.skipIf(missing).each(["antigravity", "devin"])("%s's reply escapes a quote, a backslash, and each control character as JSON.stringify does", (runtime) => {
    expect(runHook(runtime, { ...ORCA_CHAT, PATH: path }, { text: ESCAPED }).stdout).toBe(spoken(runtime, ESCAPED));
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
// sheet says, as a Claude Code or Codex plugin's skills do. OpenCode 1 takes
// them as a skills path in its config, and OpenCode 2 as one entry per skill.
describe("OpenCode's plugin", () => {
  let fixture;
  let files;
  beforeEach(() => {
    // The plugin reports real paths, and macOS's temporary folder is a symlink.
    fixture = realpathSync(mkdtempSync(join(tmpdir(), "orca-pstack opencode ")));
    files = hookFixture(fixture);
  });
  afterEach(() => rmSync(fixture, { recursive: true, force: true }));
  const run = (major, env, options) => runOpenCode(files.plugin, major, { HOME: files.home, ...env }, options);
  const skillsPath = () => join(files.plugin, "skills");
  // The skills each major ends up with.
  const loaded = (major, result) => (major === 1 ? result.skillPaths : result.skills.map((skill) => skill.id));
  const ALL = readdirSync(join(pluginRoot, "skills")).sort();
  const expected = (major) => (major === 1 ? [skillsPath()] : ALL);

  test("on OpenCode 1, adds the skills after the paths the config already has, in an Orca chat and an Orca pane", () => {
    for (const env of [ORCA_CHAT, ORCA_PANE]) {
      expect(run(1, env, { config: { skills: { paths: ["/orca/skills"] } } }).skillPaths).toEqual(["/orca/skills", skillsPath()]);
      expect(run(1, env).skillPaths).toEqual([skillsPath()]);
    }
  });

  // OpenCode 2's own loader reads a SKILL.md this way (docs/OPENCODE.md).
  test("on OpenCode 2, hands over every skill with its body, and hides one marked disable-model-invocation", () => {
    for (const env of [ORCA_CHAT, ORCA_PANE]) {
      const { skills } = run(2, env);
      expect(skills.map((skill) => skill.id).sort()).toEqual(ALL);
      for (const skill of skills) {
        const { data, body } = parseFrontmatter(readFileSync(join(pluginRoot, "skills", skill.id, "SKILL.md"), "utf8"));
        expect(skill).toEqual({
          id: skill.id,
          name: data.name,
          description: data.description,
          ...(data["disable-model-invocation"] === true && { autoinvoke: false }),
          path: join(skillsPath(), skill.id, "SKILL.md"),
          content: body,
        });
      }
      expect(skills.filter((skill) => skill.autoinvoke === undefined).map((skill) => skill.id)).toContain("poteto-mode");
    }
  });

  test.each([1, 2])("on OpenCode %i, registers no hook outside Orca or where a T3 marker claims the session", (major) => {
    for (const env of [{}, ...T3_MARKERS.map(([, marker]) => ({ ...ORCA_PANE, ...ORCA_CHAT, ...marker }))]) {
      const result = run(major, env, { config: { skills: { paths: ["/mine"] } } });
      expect(result).toMatchObject({ hooks: [], systems: [[]] });
      expect(loaded(major, result)).toEqual(major === 1 ? ["/mine"] : []);
    }
  });

  test.each([1, 2])("on OpenCode %i, an off sheet silences the text and keeps the skills", (major) => {
    writeSheet(files.sheetPath, "bug-fix: codex/gpt-6.2-sol effort=high\nsession hook: off\n");
    const result = run(major, ORCA_CHAT);
    expect(result.systems).toEqual([[]]);
    expect(loaded(major, result).sort()).toEqual(expected(major));
  });

  // OpenCode skills have no namespace, and OpenCode 1.19.6 and 2.4.5 both
  // refuse `orca-pstack:poteto-mode` (docs/OPENCODE.md, K5).
  test.each([1, 2])("on OpenCode %i, names each skill without the orca-pstack: namespace OpenCode refuses", (major) => {
    const [[text]] = run(major, ORCA_CHAT).systems;
    expect(text).not.toContain("orca-pstack:");
    expect(text).toContain("Invoke the `poteto-mode` skill");
    expect(text).toContain("still enter through `poteto-mode`");
  });

  // OpenCode rebuilds the system prompt for every request.
  test.each([1, 2])("on OpenCode %i, a session keeps the text it started with, and a new session reads the sheet again", (major) => {
    const steps = [{ session: "ses_1" }, { sheet: "bug-fix: codex/gpt-6.2-sol effort=high\n" }, { session: "ses_1" }, { session: "ses_2" }];
    const { systems } = run(major, ORCA_CHAT, { steps });
    expect(systems.map((texts) => texts.map((text) => naming(text, files.sheetPath)))).toEqual([
      [spoken("opencode")],
      [spoken("opencode")],
      [spoken("opencode", withSheet(context, ["bug-fix: codex/gpt-6.2-sol effort=high"]))],
    ]);
  });

  // OpenCode's task (1.x) and subagent (2.x) tools start a session with a parent.
  test.each([1, 2])("on OpenCode %i, a subagent's session gets no text, and its chat keeps it", (major) => {
    const steps = [{ session: "ses_1" }, { session: "ses_2", parent: "ses_1" }, { session: "ses_1" }];
    expect(run(major, ORCA_CHAT, { steps }).systems).toEqual([[spoken("opencode")], [], [spoken("opencode")]]);
  });

  // Finder writes a .DS_Store into each folder it shows, the installed copy's
  // skills/ included (docs/OPENCODE.md, V7).
  test.each([1, 2])("on OpenCode %i, a file in skills/ that is not a skill leaves the skills and the text", (major) => {
    writeFileSync(join(skillsPath(), ".DS_Store"), "");
    const result = run(major, ORCA_CHAT);
    expect(loaded(major, result).sort()).toEqual(expected(major));
    expect(result.systems).toEqual([[spoken("opencode")]]);
  });

  // OpenCode fails the request when a system transform or a context hook throws (docs/OPENCODE.md).
  test.each([1, 2])("on OpenCode %i, a hook script that fails adds no text, says so, and leaves the session running", (major) => {
    writeFileSync(join(files.plugin, "hooks/session-start.sh"), "exit 3\n");
    const result = run(major, ORCA_CHAT);
    expect(result.systems).toEqual([[]]);
    expect(loaded(major, result).sort()).toEqual(expected(major));
    expect(result.stderr).toContain("orca-pstack: the session-start hook failed");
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
