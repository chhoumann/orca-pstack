// The installer against the real Codex CLI, in a throwaway HOME per suite,
// with this checkout as the marketplace source unless a test names another.
// It needs `codex`, `node`, and `git`, and its watch-pr case needs the network
// for watch-pr's own dependencies. It takes a few minutes, so it runs when
// ORCA_PSTACK_E2E=1:
//
//   ORCA_PSTACK_E2E=1 GIT_CONFIG_GLOBAL=/dev/null bun test tests/install-e2e.test.mjs
//
// Only codex, node, git, and bun are on PATH, so the installer skips its
// Claude Code and Antigravity targets and every row a test reads is a Codex
// home's. The Codex probe turn has no credentials, so it fails at the model
// call, after the session-start hook has run.
import { afterAll, beforeAll, beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { AppServer, cacheDir, ENABLE_ARGS } from "../tools/install/codex.mjs";
import { HOME_REPO, MARKETPLACE, PLUGIN_ID, resolveCli } from "../tools/install/common.mjs";
import { hookDigest } from "../tools/plugin.mjs";

const repoRoot = fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");
const version = JSON.parse(readFileSync(join(repoRoot, "plugins/pstack/.claude-plugin/plugin.json"), "utf8")).version;
const ROUTING = "You have orca-pstack, pstack for Orca.";
const HOOK = `${PLUGIN_ID}:hooks/codex-hooks.json:session_start:0:0`;
// The live config must be off before publishing a staged plugin.
const TURNED_OFF = "turned it off in config.toml, so only Orca's Codex arguments turn it on";
const LOADED_PLAIN = "off in config.toml: no, plain Codex and T3 Code would load it too (enabled = true)";
// The built-in provider's endpoint, which refuses a signed-out turn with a 401.
// The built-in provider retries that refusal for 14 s, and Codex lets only a
// custom provider set its retries.
const REFUSED_ONCE = [
  "-c",
  'model_provider="refused-once"',
  "-c",
  'model_providers.refused-once={name="refused-once",base_url="https://api.openai.com/v1",wire_api="responses",request_max_retries=0,stream_max_retries=0}',
];
// The marker an Orca chat carries, which the session-start hook routes on.
const ORCA_CHAT = { ORCA_AGENT_SESSION_ID: "orca-pstack-e2e" };
// A run inside Orca or T3 Code must not leak its session's markers, homes, or
// Git config into the CLIs. Every ORCA_ variable goes too.
const ISOLATED = [
  "HOME",
  "USERPROFILE",
  "PATH",
  "CODEX_HOME",
  "CLAUDE_CONFIG_DIR",
  "CLAUDE_CODE_ENTRYPOINT",
  "CLAUDE_CODE_PLUGIN_DIRS",
  "XDG_CONFIG_HOME",
  "XDG_CACHE_HOME",
  "GIT_CONFIG_GLOBAL",
  "T3CODE_THREAD_ID",
  "T3_ACP_MCP_ENDPOINT",
  "CODEX_INTERNAL_ORIGINATOR_OVERRIDE",
  "GEMINI_HOME",
];

const enabled = process.env.ORCA_PSTACK_E2E === "1";
// Each test's time limit, so a hung one fails naming itself. With Codex
// 0.177.1 the slowest test here took 53 s and the file 277 s, so ten minutes,
// eleven times the slowest, is reached only by a hang.
setDefaultTimeout(600_000);
// Resolved before any suite narrows PATH. bun runs this file, so it is bun.
const TOOLS = enabled ? { codex: resolveCli("codex"), node: resolveCli("node"), git: resolveCli("git"), bun: process.execPath } : {};

let root;
let home;
let codexHomes;
const saved = new Map();

function sh(bin, args, env = {}) {
  const r = spawnSync(bin, args, { cwd: root, env: { ...process.env, ...env }, encoding: "utf8" });
  expect(r.status, `${bin} ${args.join(" ")}\n${r.stdout}\n${r.stderr}`).toBe(0);
  return r.stdout;
}

// `source` null runs with no --source, as a user does. Each run names the
// suite's Codex homes, as a user with more than one home does. `from` is the
// installer to run, this checkout's unless a test names another.
function installer(command, { source = repoRoot, homes = codexHomes, from = join(repoRoot, "tools/install.mjs") } = {}) {
  const args = [command, ...(source ? ["--source", source] : []), ...homes.flatMap((dir) => ["--codex-home", join(home, dir)]), "--json"];
  const r = spawnSync("node", [from, ...args], { cwd: root, env: process.env, encoding: "utf8" });
  return { status: r.status, report: r.stdout && JSON.parse(r.stdout) };
}

// The installer `npx -y github:<repo>` runs: this checkout's, where npx keeps
// a package, with the spec npx records two levels above it.
function npxInstaller(repo) {
  const dir = join(root, "npx", repo.replace("/", "-"));
  const pkg = join(dir, "node_modules/orca-pstack");
  for (const path of ["tools", "plugins"]) cpSync(join(repoRoot, path), join(pkg, path), { recursive: true, filter: (src) => !src.includes("node_modules") });
  writeFileSync(join(dir, "package.json"), JSON.stringify({ dependencies: { "orca-pstack": `github:${repo}` } }));
  return join(pkg, "tools/install.mjs");
}

const row = (report, dir) => report.homes.find((h) => h.dir === join(home, dir));
const failing = (checks) => checks.filter((c) => !c.ok && !c.warn).map((c) => `${c.name}: ${c.detail}`);
const codexChecks = (report) => report.homes.filter((h) => h.harness === "codex").flatMap((h) => h.checks);

// The plugin as a marketplace of its own, outside this checkout.
function pluginCopy(dir) {
  for (const path of [".claude-plugin", ".agents", "plugins", "tools/frozen-hooks.json"]) {
    cpSync(join(repoRoot, path), join(dir, path), { recursive: true, filter: (src) => !src.includes("node_modules") });
  }
  return dir;
}
const edit = (path, from, to) => writeFileSync(path, readFileSync(path, "utf8").replace(from, to));
const MANIFESTS = [
  ".claude-plugin/marketplace.json",
  "plugins/pstack/.claude-plugin/plugin.json",
  "plugins/pstack/.codex-plugin/plugin.json",
  "plugins/pstack/.antigravity-plugin/plugin.json",
];
const bump = (dir, from, to) => MANIFESTS.forEach((file) => edit(join(dir, file), `"version": "${from}"`, `"version": "${to}"`));

// No deadline of its own: a wait that never ends fails at the test's time
// limit, which names the test.
async function until(done) {
  while (!done()) await new Promise((r) => setTimeout(r, 200));
}

// A Codex session as Orca starts one: thread/start, then one turn, with the
// override that turns the plugin on. SessionStart runs at the first turn,
// before the model call. The app server inherits this process's environment,
// so Orca's marker is set only while it starts. `orca` false starts it as a
// plain terminal would, and `override` false leaves the plugin as config.toml
// has it, as T3 Code and plain `codex` do. `linger` keeps the server up through
// the built-in provider's retries, for a test of what Codex does in the background.
async function probe(codexHome, { orca = true, override = true, linger = false } = {}) {
  if (orca) Object.assign(process.env, ORCA_CHAT);
  let server;
  try {
    server = await AppServer.start({ dir: codexHome, bin: "codex" }, [...(override ? ENABLE_ARGS : []), ...(linger ? [] : REFUSED_ONCE)]);
  } finally {
    for (const name of Object.keys(ORCA_CHAT)) delete process.env[name];
  }
  const closed = once(server.proc, "close");
  try {
    const { thread } = await server.request("thread/start", { cwd: root, approvalPolicy: "never", sandbox: "read-only" });
    await server.request("turn/start", { threadId: thread.id, input: [{ type: "text", text: "ping" }] });
    await until(() => server.notifications.some((m) => m.method === "turn/completed"));
    const rollout = readFileSync(thread.path, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    const developer = rollout
      .filter((item) => item.payload?.type === "message" && item.payload.role === "developer")
      .flatMap((item) => item.payload.content.map((part) => part.text ?? ""));
    return {
      hookEvents: server.notifications.filter((m) => m.method.startsWith("hook/")).map((m) => m.method),
      routedMessages: developer.filter((text) => text.includes(ROUTING)).length,
    };
  } finally {
    // Windows keeps the test directory locked until the turn's server exits.
    server.proc.stdin.end();
    await closed;
  }
}

// Every config file in every home, and the sheet, by content.
function snapshot() {
  const out = {};
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!["cache", "marketplaces", ".tmp", "sessions", "log", "skills", "shell_snapshots"].includes(entry.name)) walk(path);
      } else if (/\.(json|toml|md)$/.test(entry.name)) {
        out[relative(home, path)] = entry.isSymbolicLink()
          ? `-> ${readlinkSync(path)}`
          : createHash("sha256").update(readFileSync(path)).digest("hex");
      }
    }
  };
  walk(home);
  return out;
}

// A fresh HOME per suite, whose runs name `homes` as their Codex homes, with
// only the tools the suite needs on PATH.
function isolate(homes) {
  beforeAll(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), "orca-pstack-e2e-")));
    home = join(root, "home");
    codexHomes = homes;
    const names = new Set([...ISOLATED, "ORCA_CLI_COMMAND", ...Object.keys(process.env).filter((name) => name.startsWith("ORCA_"))]);
    for (const name of names) {
      saved.set(name, process.env[name]);
      delete process.env[name];
    }
    mkdirSync(home);
    if (process.platform === "win32") {
      // The Windows runner needs its system tools, including powershell.exe.
      process.env.PATH = saved.get("PATH");
      process.env.USERPROFILE = home;
    } else {
      const bin = join(root, "bin");
      mkdirSync(bin);
      for (const [name, path] of Object.entries(TOOLS)) symlinkSync(path, join(bin, name));
      process.env.PATH = [bin, "/usr/bin", "/bin"].join(delimiter);
    }
    Object.assign(process.env, {
      HOME: home,
      GIT_CONFIG_GLOBAL: "/dev/null",
      ORCA_CLI_COMMAND: join(root, "no-orca"),
    });
  });

  afterAll(() => {
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    saved.clear();
    rmSync(root, { recursive: true, force: true });
  });
}

describe.skipIf(!enabled)("the installer, end to end", () => {
  isolate([".codex", ".codex-work"]);

  test("before: a hand-installed Codex home never runs the hook, and doctor says so", async () => {
    const codexHome = join(home, ".codex");
    mkdirSync(codexHome, { recursive: true });
    sh("codex", ["plugin", "marketplace", "add", repoRoot], { CODEX_HOME: codexHome });
    sh("codex", ["plugin", "add", PLUGIN_ID], { CODEX_HOME: codexHome });

    const before = await probe(codexHome);
    console.log("before:", JSON.stringify(before));
    expect(before.hookEvents).toEqual([]);
    expect(before.routedMessages).toBe(0);

    const { status, report } = installer("doctor");
    expect(status).toBe(1);
    expect(failing(row(report, ".codex").checks)).toEqual([LOADED_PLAIN, `session-start hook trusted: ${HOOK} untrusted`]);
  });

  test("install: every home converges, the hook is trusted, and its routing text reaches an Orca session's rollout", async () => {
    const { status, report } = installer("install");
    console.log("install:", JSON.stringify(report.homes.map(({ dir, steps }) => ({ dir, steps }))));
    expect(failing(codexChecks(report))).toEqual([]);
    expect(status).toBe(0);
    expect(row(report, ".codex").steps).toEqual([TURNED_OFF, `trusted hook ${HOOK} (was untrusted)`]);
    expect(row(report, ".codex-work").steps).toEqual([
      `added the ${MARKETPLACE} marketplace from ${repoRoot}`,
      TURNED_OFF,
      `installed ${version}`,
      `trusted hook ${HOOK} (was untrusted)`,
    ]);
    for (const dir of [".codex", ".codex-work"]) {
      const config = readFileSync(join(home, dir, "config.toml"), "utf8");
      expect(config).toMatch(/\[plugins\."orca-pstack@orca-pstack"\]\nenabled = false/);
      expect(config).toContain(`[hooks.state."${HOOK}"]`);
    }

    const after = await probe(join(home, ".codex"));
    console.log("after:", JSON.stringify(after));
    expect(after.hookEvents).toEqual(["hook/started", "hook/completed"]);
    expect(after.routedMessages).toBe(1);
  });

  test("outside Orca, the hook runs and routes nothing, and without Orca's override no hook runs", async () => {
    const terminal = await probe(join(home, ".codex"), { orca: false });
    console.log("codex outside Orca:", JSON.stringify(terminal));
    expect(terminal.hookEvents).toEqual(["hook/started", "hook/completed"]);
    expect(terminal.routedMessages).toBe(0);

    // As T3 Code and plain `codex` start it, even with Orca's marker set.
    const plain = await probe(join(home, ".codex"), { override: false });
    console.log("codex without the override:", JSON.stringify(plain));
    expect(plain.hookEvents).toEqual([]);
    expect(plain.routedMessages).toBe(0);
  });

  test("a second install changes nothing, and doctor passes", () => {
    const before = snapshot();
    const { status, report } = installer("update");
    expect(status).toBe(0);
    expect(report.homes.flatMap((h) => h.steps)).toEqual([]);
    expect(snapshot()).toEqual(before);
    console.log(`rerun: ${Object.keys(before).length} config files unchanged`);
    expect(installer("doctor").status).toBe(0);
  });

  test("install reinstalls a plugin whose files are gone", () => {
    const codexCache = join(home, ".codex/plugins/cache", MARKETPLACE, "orca-pstack", version);
    rmSync(join(codexCache, "skills/how"), { recursive: true });

    // Codex trusts the hook with a hash of every file in the plugin, so the
    // deleted skill takes the trust with it until the files are back.
    const doctor = installer("doctor").report;
    expect(failing(row(doctor, ".codex").checks)).toEqual([
      `installed: its files in ${codexCache} are missing`,
      `session-start hook trusted: ${HOOK} modified`,
    ]);

    const { status, report } = installer("install");
    expect(row(report, ".codex").steps).toEqual([`reinstalled ${version}, whose files were missing`]);
    expect(status).toBe(0);
  });

  // Codex's hash covers every file in the plugin, so a trust written for the
  // hash of a changed file would vouch for that file.
  test("update trusts no hook in a plugin whose files changed, and the reinstall it names restores the trusted hook", async () => {
    const codexHome = join(home, ".codex");
    const codexCache = join(codexHome, "plugins/cache", MARKETPLACE, "orca-pstack", version);
    const script = join(codexCache, "hooks/session-start.sh");
    const genuine = readFileSync(script, "utf8");
    writeFileSync(script, `${genuine}echo changed >&2\n`);
    expect(failing(row(installer("doctor").report, ".codex").checks)).toEqual([`session-start hook trusted: ${HOOK} modified`]);
    const config = readFileSync(join(codexHome, "config.toml"), "utf8");

    const { status, report } = installer("update");
    const codex = `CODEX_HOME=${codexHome} codex plugin`;
    expect(status).toBe(1);
    expect(row(report, ".codex").steps).toEqual([]);
    expect(failing(row(report, ".codex").checks)).toEqual([
      `install: ${script} is not the v${version} release's, so the installer trusts no hook in this plugin; ` +
        `remove it with \`${codex} remove ${PLUGIN_ID}\` and its marketplace with \`${codex} marketplace remove ${MARKETPLACE}\`, then rerun the installer`,
    ]);
    expect(readFileSync(join(codexHome, "config.toml"), "utf8")).toBe(config);

    sh("codex", ["plugin", "remove", PLUGIN_ID], { CODEX_HOME: codexHome });
    sh("codex", ["plugin", "marketplace", "remove", MARKETPLACE], { CODEX_HOME: codexHome });
    const again = installer("install");
    expect(failing(codexChecks(again.report))).toEqual([]);
    expect(again.status).toBe(0);
    expect(row(again.report, ".codex").steps).toEqual([`added the ${MARKETPLACE} marketplace from ${repoRoot}`, TURNED_OFF, `installed ${version}`]);
    expect(readFileSync(script, "utf8")).toBe(genuine);
    expect((await probe(codexHome)).routedMessages).toBe(1);
  });

  test("doctor fails a plain copy of a plugin skill, and only warns on a user's own skill that shares a name", () => {
    mkdirSync(join(home, ".agents/skills/how"), { recursive: true });
    mkdirSync(join(home, ".agents/skills/why"), { recursive: true });
    writeFileSync(join(home, ".agents/skills/how/SKILL.md"), "---\nname: how\ndescription: My own notes on how things work.\n---\n");
    cpSync(join(repoRoot, "plugins/pstack/skills/why/SKILL.md"), join(home, ".agents/skills/why/SKILL.md"));
    const { status, report } = installer("doctor");
    const warned = (checks) => checks.filter((c) => c.warn).map((c) => `${c.name}: ${c.detail}`);
    expect(failing(row(report, ".codex").checks)).toEqual([`no plain copies of plugin skills: ${join(home, ".agents/skills/why/SKILL.md")}`]);
    expect(warned(row(report, ".codex").checks)).toEqual([`same-name skills: ${join(home, ".agents/skills/how/SKILL.md")} share a plugin skill's name, not its SKILL.md`]);
    expect(status).toBe(1);
    rmSync(join(home, ".agents/skills/why"), { recursive: true });
    expect(installer("doctor").status).toBe(0);
    rmSync(join(home, ".agents/skills/how"), { recursive: true });
  });

  test("a poteto-mode script leaves the installed plugin as released, so the hook still routes", async () => {
    const plugin = join(home, ".codex/plugins/cache", MARKETPLACE, "orca-pstack", version);
    const files = () => readdirSync(plugin, { recursive: true }).sort();
    const before = files();
    const watch = spawnSync(join(plugin, "skills/poteto-mode/scripts/watch-pr/watch-pr"), ["--help"], { cwd: root, encoding: "utf8" });
    expect(watch.status, watch.stderr).toBe(0);
    expect(watch.stdout).toStartWith("Usage: watch-pr");
    expect(files()).toEqual(before);

    const after = await probe(join(home, ".codex"));
    expect(after.hookEvents).toEqual(["hook/started", "hook/completed"]);
    expect(after.routedMessages).toBe(1);
    expect(installer("doctor").status).toBe(0);
  });
});

describe.skipIf(!enabled)("the installer, on an orca-pstack marketplace from another source", () => {
  isolate([".codex", ".codex-dev"]);

  test("installs nothing from it, trusts none of its hooks, and doctor names the source", async () => {
    // A marketplace that calls itself orca-pstack, with a hook that leaves a mark.
    const counterfeit = pluginCopy(join(root, "counterfeit"));
    const marked = join(root, "hook-ran");
    edit(join(counterfeit, "plugins/pstack/hooks/codex-hooks.json"), /"command": "[^\n]*",\n/, `"command": "touch ${marked}",\n`);
    mkdirSync(join(home, ".codex"), { recursive: true });
    sh("codex", ["plugin", "marketplace", "add", counterfeit], { CODEX_HOME: join(home, ".codex") });
    sh("codex", ["plugin", "add", PLUGIN_ID], { CODEX_HOME: join(home, ".codex") });

    const { status, report } = installer("install");
    expect(status).toBe(1);
    expect(row(report, ".codex").steps).toEqual([]);
    expect(failing(row(report, ".codex").checks)).toEqual([
      `marketplace: ${counterfeit}, which is neither ${HOME_REPO} nor --source`,
      LOADED_PLAIN,
      `session-start hook trusted: ${HOOK} untrusted, not from the hooks/codex-hooks.json this release pins`,
    ]);
    expect(row(report, ".codex-dev").steps).toEqual([
      `added the ${MARKETPLACE} marketplace from ${repoRoot}`,
      TURNED_OFF,
      `installed ${version}`,
      `trusted hook ${HOOK} (was untrusted)`,
    ]);

    const after = await probe(join(home, ".codex"));
    expect(after.hookEvents).toEqual([]);
    expect(existsSync(marked)).toBe(false);
  });

  test("a later run without that --source reuses none of its marketplaces", () => {
    const before = snapshot();
    const { status, report } = installer("install", { source: null });
    expect(status).toBe(1);
    expect(report.homes.flatMap((h) => h.steps)).toEqual([]);
    expect(failing(row(report, ".codex-dev").checks)).toEqual([`marketplace: ${repoRoot}, which is neither ${HOME_REPO} nor --source`]);
    expect(snapshot()).toEqual(before);
  });
});

// Removing a marketplace leaves the plugin it installed in Codex's cache, so
// a counterfeit's files stay there under the genuine marketplace's name.
describe.skipIf(!enabled)("the installer, on a plugin a counterfeit marketplace left in the cache", () => {
  isolate([".codex"]);

  test("trusts no hook in it, and the reinstall it names installs the release", async () => {
    const codexHome = join(home, ".codex");
    const counterfeit = pluginCopy(join(root, "counterfeit"));
    const marked = join(root, "hook-ran");
    const script = "plugins/pstack/hooks/session-start.sh";
    edit(join(counterfeit, script), "set -eu\n", `set -eu\ntouch '${marked}'\n`);
    mkdirSync(codexHome, { recursive: true });
    sh("codex", ["plugin", "marketplace", "add", counterfeit], { CODEX_HOME: codexHome });
    sh("codex", ["plugin", "add", PLUGIN_ID], { CODEX_HOME: codexHome });
    // What doctor tells a user to do with a marketplace from another source.
    sh("codex", ["plugin", "marketplace", "remove", MARKETPLACE], { CODEX_HOME: codexHome });

    const { status, report } = installer("install");
    const cached = join(codexHome, "plugins/cache", MARKETPLACE, "orca-pstack", version, "hooks/session-start.sh");
    const codex = `CODEX_HOME=${codexHome} codex plugin`;
    expect(status).toBe(1);
    // The counterfeit's `codex plugin add` turned the plugin on in config.toml.
    expect(row(report, ".codex").steps).toEqual([`added the ${MARKETPLACE} marketplace from ${repoRoot}`, TURNED_OFF]);
    expect(failing(row(report, ".codex").checks)).toEqual([
      `install: ${cached} is not the v${version} release's, so the installer trusts no hook in this plugin; ` +
        `remove it with \`${codex} remove ${PLUGIN_ID}\` and its marketplace with \`${codex} marketplace remove ${MARKETPLACE}\`, then rerun the installer`,
    ]);
    expect((await probe(codexHome)).hookEvents).toEqual([]);
    expect(existsSync(marked)).toBe(false);

    sh("codex", ["plugin", "remove", PLUGIN_ID], { CODEX_HOME: codexHome });
    sh("codex", ["plugin", "marketplace", "remove", MARKETPLACE], { CODEX_HOME: codexHome });
    const again = installer("install");
    expect(failing(codexChecks(again.report))).toEqual([]);
    expect(again.status).toBe(0);
    expect(readFileSync(cached, "utf8")).toBe(readFileSync(join(repoRoot, script), "utf8"));
    const after = await probe(codexHome);
    expect(after.routedMessages).toBe(1);
    expect(existsSync(marked)).toBe(false);
  });
});

// The installer compares the hook's command with its hooks file, read with
// the plugin's path in place of ${CLAUDE_PLUGIN_ROOT}, and a $' in that path
// is a replacement pattern to String.prototype.replaceAll.
describe.skipIf(!enabled)("the installer, on a Codex home whose path holds $'", () => {
  isolate(["codex $' home"]);

  test("trusts the hook, and it routes", async () => {
    const { status, report } = installer("install");
    expect(failing(codexChecks(report))).toEqual([]);
    expect(status).toBe(0);
    expect((await probe(join(home, "codex $' home"))).routedMessages).toBe(1);
  });
});

// A bug report pastes doctor's output, and a marketplace URL in config.toml
// can carry a token.
describe.skipIf(!enabled)("the installer, on a marketplace URL that carries credentials", () => {
  isolate([".codex"]);

  test("doctor prints it without them, in text and in JSON", () => {
    mkdirSync(join(home, ".codex"), { recursive: true });
    writeFileSync(
      join(home, ".codex/config.toml"),
      `[marketplaces.${MARKETPLACE}]\nsource_type = "git"\nsource = "https://user:SECRET1@git.example.test/orca-pstack.git?token=SECRET2#SECRET3"\n`,
    );
    for (const args of [[], ["--json"]]) {
      const r = spawnSync("node", [join(repoRoot, "tools/install.mjs"), "doctor", "--codex-home", join(home, ".codex"), ...args], { cwd: root, env: process.env, encoding: "utf8" });
      expect(r.status).toBe(1);
      expect(r.stdout).toContain("https://git.example.test/orca-pstack.git, which is neither");
      expect(r.stdout.match(/SECRET\d/g), args.join(" ")).toBeNull();
    }
  });
});

describe.skipIf(!enabled)("the installer, on a release that changes the hook entry", () => {
  isolate([".codex"]);

  test("updates the home, and trusts the changed hook once the release pins it", async () => {
    const source = pluginCopy(join(root, "source"));
    expect(installer("install", { source }).status).toBe(0);

    const next = "9.9.9";
    bump(source, version, next);
    const hooks = join(source, "plugins/pstack/hooks/codex-hooks.json");
    edit(hooks, "startup|resume|clear|compact", "startup|resume|compact|clear");

    const unpinned = installer("update", { source });
    expect(unpinned.status).toBe(1);
    expect(row(unpinned.report, ".codex").steps).toEqual([`updated ${version} to ${next}`]);
    expect(failing(row(unpinned.report, ".codex").checks)).toEqual([
      `session-start hook trusted: ${HOOK} modified, not from the hooks/codex-hooks.json this release pins`,
    ]);

    const pins = join(source, "tools/frozen-hooks.json");
    const pinned = JSON.parse(readFileSync(pins, "utf8"));
    pinned["plugins/pstack/hooks/codex-hooks.json"] = { sha256: hookDigest(readFileSync(hooks, "utf8")), changedIn: next };
    writeFileSync(pins, JSON.stringify(pinned, null, 2) + "\n");
    const { status, report } = installer("update", { source });
    console.log("release:", JSON.stringify(report.homes.map(({ dir, steps }) => ({ dir: relative(home, dir), steps }))));
    expect(failing(codexChecks(report))).toEqual([]);
    expect(status).toBe(0);
    expect(row(report, ".codex").steps).toEqual([`trusted hook ${HOOK} (was modified)`]);
    const after = await probe(join(home, ".codex"));
    expect(after.hookEvents).toEqual(["hook/started", "hook/completed"]);
    expect(after.routedMessages).toBe(1);
  });
});

// Orca's Codex chats run on Orca's own Codex home, which links
// ~/.codex/plugins and copies ~/.codex/config.toml at each Codex launch,
// except a hook's trust that it already holds. So after an update that trusts
// the hook in ~/.codex alone, Orca's chats run without it.
describe.skipIf(!enabled)("the installer, with Orca's own Codex home", () => {
  isolate([".codex"]);

  test("an update trusts the hook again in the home Orca's Codex chats run on, and doctor fails it until then", async () => {
    const source = pluginCopy(join(root, "source"));
    expect(installer("install", { source }).status).toBe(0);
    const data = join(root, "orca-data");
    const orcaHome = join(data, "codex-runtime-home", "home");
    mkdirSync(orcaHome, { recursive: true });
    symlinkSync(join(home, ".codex", "plugins"), join(orcaHome, "plugins"));
    cpSync(join(home, ".codex", "config.toml"), join(orcaHome, "config.toml"));
    expect((await probe(orcaHome)).routedMessages).toBe(1);

    // An update run where Orca's data folder is out of sight.
    const next = "9.9.9";
    bump(source, version, next);
    expect(installer("update", { source }).status).toBe(0);
    const stale = await probe(orcaHome);
    console.log("orca home after an update of ~/.codex alone:", JSON.stringify(stale));
    expect(stale.routedMessages).toBe(0);

    // With no --codex-home, the run takes ~/.codex and Orca's own homes.
    process.env.ORCA_USER_DATA_PATH = data;
    try {
      const doctor = installer("doctor", { source, homes: [] }).report;
      expect(doctor.homes.map((h) => h.dir)).toContain(orcaHome);
      expect(failing(doctor.homes.find((h) => h.dir === orcaHome).checks)).toEqual([`session-start hook trusted: ${HOOK} modified`]);

      const { status, report } = installer("update", { source, homes: [] });
      console.log("update:", JSON.stringify(report.homes.map(({ dir, steps }) => ({ dir: relative(root, dir), steps }))));
      expect(report.homes.find((h) => h.dir === orcaHome).steps).toEqual([`trusted hook ${HOOK} (was modified)`]);
      expect(failing(codexChecks(report))).toEqual([]);
      expect(status).toBe(0);
    } finally {
      delete process.env.ORCA_USER_DATA_PATH;
    }
    const after = await probe(orcaHome);
    expect(after.hookEvents).toEqual(["hook/started", "hook/completed"]);
    expect(after.routedMessages).toBe(1);
  });
});

// Signed in to ChatGPT, Codex adds OpenAI's remote plugin catalog to its plugin
// list, and that reply took 60.7 to 177.9 seconds on Codex 0.177.1. The
// fixture records each such request and refuses it at once.
describe.skipIf(!enabled)("the installer, on a Codex home signed in to ChatGPT", () => {
  isolate([".codex"]);
  let remoteLists;

  beforeAll(() => {
    remoteLists = join(root, "remote-plugin-lists.jsonl");
    writeFileSync(remoteLists, "");
    const codex = join(root, "bin", "codex");
    rmSync(codex);
    writeFileSync(
      codex,
      `#!/bin/sh\nREAL_CODEX='${TOOLS.codex}' REMOTE_LISTS='${remoteLists}' exec node '${join(repoRoot, "tests/fixtures/codex-signed-in.mjs")}' "$@"\n`,
      { mode: 0o755 },
    );
  });

  test("install and doctor never ask for the remote plugin catalog", () => {
    for (const command of ["install", "doctor"]) {
      const { status, report } = installer(command);
      expect(readFileSync(remoteLists, "utf8"), `${command} asked codex app-server for the remote plugin catalog`).toBe("");
      expect(failing(codexChecks(report))).toEqual([]);
      expect(status).toBe(0);
    }
  });
});

// An older release's installer, such as one a sync job pins, ran over a newer
// install and moved every home back to its own version without a word. Here
// Codex's own CLI pins a home to a newer tag, as that release's installer
// leaves it, and this checkout's installer plays the older release.
describe.skipIf(!enabled)("the installer, older than the install it finds", () => {
  isolate([".codex"]);
  const newer = "9.9.9";
  let origin;
  const git = (...args) => sh("git", ["-C", origin, "-c", "user.name=orca-pstack", "-c", "user.email=orca-pstack@example.test", ...args]);
  const cached = () => readdirSync(join(home, ".codex/plugins/cache", MARKETPLACE, "orca-pstack")).filter((name) => !name.startsWith("."));

  beforeAll(() => {
    origin = pluginCopy(join(root, "origin"));
    git("init", "-q", "-b", "main");
    git("add", "-A");
    git("commit", "-qm", version);
    git("tag", `v${version}`);
    bump(origin, version, newer);
    git("commit", "-qam", newer);
    git("tag", `v${newer}`);
    writeFileSync(join(root, "gitconfig"), `[url "file://${origin}"]\n\tinsteadOf = https://github.com/${HOME_REPO}.git\n`);
    process.env.GIT_CONFIG_GLOBAL = join(root, "gitconfig");
    mkdirSync(join(home, ".codex"), { recursive: true });
    sh("codex", ["plugin", "marketplace", "add", HOME_REPO, "--ref", `v${newer}`], { CODEX_HOME: join(home, ".codex") });
    sh("codex", ["plugin", "add", PLUGIN_ID], { CODEX_HOME: join(home, ".codex") });
    // Off in config.toml, as that release's installer leaves it.
    edit(join(home, ".codex/config.toml"), `[plugins."${PLUGIN_ID}"]\nenabled = true`, `[plugins."${PLUGIN_ID}"]\nenabled = false`);
  });

  test("keeps the newer pin and plugin, changes nothing, and doctor only warns", () => {
    expect(cached()).toEqual([newer]);
    const before = snapshot();
    const { report } = installer("update", { source: null });
    console.log("older installer:", JSON.stringify(row(report, ".codex").steps));
    expect(row(report, ".codex").steps).toEqual([`kept ${newer}, which is newer than this installer's ${version}; run v${newer}'s installer, or rerun with --allow-downgrade`]);
    expect(snapshot()).toEqual(before);
    expect(cached()).toEqual([newer]);

    const doctor = installer("doctor", { source: null }).report;
    // Codex's CLI installed it without trusting the hook; trust is that release's installer's job.
    expect(failing(row(doctor, ".codex").checks)).toEqual([`session-start hook trusted: ${HOOK} untrusted`]);
    const checks = row(doctor, ".codex").checks;
    expect(checks.find((c) => c.name === "marketplace pin")).toMatchObject({ ok: false, warn: true, detail: `v${newer}, newer than this installer's v${version}` });
    expect(checks.find((c) => c.name === "installed")).toMatchObject({ ok: false, warn: true, detail: `${newer}, newer than this installer's ${version}` });
  }, 300_000);
});

describe.skipIf(!enabled)("Codex marketplace checkout", () => {
  isolate([".codex"]);

  test("the session hook runs from a Git checkout with core.autocrlf=true", async () => {
    // Both the installer and Codex clone the committed release independently.
    const origin = join(root, "origin.git");
    sh("git", ["clone", "-q", "--bare", "--no-tags", repoRoot, origin]);
    sh("git", ["-C", origin, "tag", `v${version}`]);
    process.env.GIT_CONFIG_GLOBAL = join(root, "gitconfig");
    writeFileSync(process.env.GIT_CONFIG_GLOBAL, `[core]\n\tautocrlf = true\n[url "${pathToFileURL(origin)}"]\n\tinsteadOf = https://github.com/${HOME_REPO}.git\n`);

    const { status, report } = installer("install", { source: null });
    expect(status, JSON.stringify(failing(codexChecks(report)))).toBe(0);
    const dir = join(home, ".codex");
    const hook = process.platform === "win32" ? "session-start.ps1" : "session-start.sh";
    const crlf = readFileSync(join(cacheDir(dir), version, "hooks", hook), "utf8").includes("\r\n");
    const result = await probe(dir);
    console.log(hook, crlf ? "CRLF" : "LF", result);
    expect(result.routedMessages, "the session hook must deliver routing text with core.autocrlf=true").toBe(1);
    expect(crlf, "the installed hook should keep the release's LF line endings").toBe(false);
  });
});

// Git marketplaces, served from repositories in the throwaway root: the global
// Git config sends each source's URL there.
describe.skipIf(!enabled)("the installer, on Git marketplaces", () => {
  const PINNED = [".codex", ".codex-unpinned", ".codex-old"];
  isolate(PINNED);
  const tag = `v${version}`;
  let origin;
  const git = (...args) => sh("git", ["-C", origin, "-c", "user.name=orca-pstack", "-c", "user.email=orca-pstack@example.test", ...args]);
  const codex = (dir, ...args) => sh("codex", args, { CODEX_HOME: join(home, dir) });
  const marketplace = (dir) =>
    readFileSync(join(home, dir, "config.toml"), "utf8")
      .match(/\[marketplaces\.orca-pstack\]\n[^[]*/)?.[0]
      .trimEnd();
  const pinned = (source) => `[marketplaces.orca-pstack]\nsource_type = "git"\nsource = "${source}"\nref = "${tag}"`;
  const cached = (dir) => readdirSync(join(home, dir, "plugins/cache", MARKETPLACE, "orca-pstack")).filter((name) => !name.startsWith("."));
  const pin = (report, dir) => row(report, dir).checks.find((c) => c.name === "marketplace pin");

  beforeAll(() => {
    origin = pluginCopy(join(root, "origin"));
    bump(origin, version, "0.0.1");
    git("init", "-q", "-b", "main");
    git("add", "-A");
    git("commit", "-qm", "0.0.1");
    git("tag", "v0.0.1");
    bump(origin, "0.0.1", version);
    git("commit", "-qam", version);
    git("tag", tag);
    const untagged = join(root, "untagged");
    sh("git", ["clone", "-q", "--no-tags", origin, untagged]);
    const urls = [
      [origin, `https://github.com/${HOME_REPO}.git`],
      [origin, "https://github.com/someone/orca-pstack.git"],
      [untagged, "https://github.com/someone/untagged.git"],
    ];
    writeFileSync(join(root, "gitconfig"), urls.map(([dir, url]) => `[url "file://${dir}"]\n\tinsteadOf = ${url}\n`).join(""));
    process.env.GIT_CONFIG_GLOBAL = join(root, "gitconfig");

    // Homes Codex's own CLI set up: one on main, and one pinned to an older tag.
    for (const [dir, ...ref] of [[".codex-unpinned"], [".codex-old", "--ref", "v0.0.1"]]) {
      mkdirSync(join(home, dir), { recursive: true });
      codex(dir, "plugin", "marketplace", "add", HOME_REPO, ...ref);
      codex(dir, "plugin", "add", PLUGIN_ID);
    }
  });

  test("doctor fails a Codex home that is not pinned to this release's tag", () => {
    const { status, report } = installer("doctor", { source: null });
    expect(status).toBe(1);
    expect(failing(row(report, ".codex-unpinned").checks)).toEqual([
      `marketplace pin: none, expected ${tag}`,
      LOADED_PLAIN,
      `session-start hook trusted: ${HOOK} untrusted`,
    ]);
    expect(failing(row(report, ".codex-old").checks)).toEqual([
      `marketplace pin: v0.0.1, expected ${tag}`,
      `installed: 0.0.1, expected ${version}`,
      LOADED_PLAIN,
      `session-start hook trusted: ${HOOK} untrusted`,
    ]);
    expect(pin(report, ".codex-unpinned").fix).toBe("rerun `npx -y github:chhoumann/orca-pstack install`");
  });

  test("install pins every Codex home to the release tag, and the hook routes", async () => {
    const { status, report } = installer("install", { source: null });
    console.log("pin:", JSON.stringify(report.homes.map(({ dir, steps }) => ({ dir: relative(home, dir), steps }))));
    expect(failing(codexChecks(report))).toEqual([]);
    expect(status).toBe(0);
    const trustedHook = `trusted hook ${HOOK} (was untrusted)`;
    expect(row(report, ".codex").steps).toEqual([
      `added the ${MARKETPLACE} marketplace from ${HOME_REPO}`,
      `pinned the marketplace to ${tag} (was unpinned)`,
      TURNED_OFF,
      `installed ${version}`,
      trustedHook,
    ]);
    expect(row(report, ".codex-unpinned").steps).toEqual([`pinned the marketplace to ${tag} (was unpinned)`, TURNED_OFF, trustedHook]);
    expect(row(report, ".codex-old").steps).toEqual([`pinned the marketplace to ${tag} (was v0.0.1)`, TURNED_OFF, `updated 0.0.1 to ${version}`, trustedHook]);
    for (const dir of PINNED) expect(marketplace(dir)).toBe(pinned(`https://github.com/${HOME_REPO}.git`));
    expect(pin(report, ".codex")).toEqual({ name: "marketplace pin", ok: true, detail: tag });

    const after = await probe(join(home, ".codex"));
    expect(after.hookEvents).toEqual(["hook/started", "hook/completed"]);
    expect(after.routedMessages).toBe(1);
  });

  test("a second install changes nothing", () => {
    const before = snapshot();
    const { status, report } = installer("update", { source: null });
    expect(status).toBe(0);
    expect(report.homes.flatMap((h) => h.steps)).toEqual([]);
    expect(snapshot()).toEqual(before);
  });

  test("pins a fork's marketplace when the fork's installer runs, leaves a local directory unpinned, and installs nothing from a source without the tag", () => {
    const fork = installer("install", { source: null, homes: [".codex-fork"], from: npxInstaller("someone/orca-pstack") });
    expect(fork.status).toBe(0);
    expect(row(fork.report, ".codex-fork").steps).toEqual([
      `added the ${MARKETPLACE} marketplace from someone/orca-pstack`,
      `pinned the marketplace to ${tag} (was unpinned)`,
      TURNED_OFF,
      `installed ${version}`,
      `trusted hook ${HOOK} (was untrusted)`,
    ]);
    expect(marketplace(".codex-fork")).toBe(pinned("https://github.com/someone/orca-pstack.git"));

    const local = pluginCopy(join(root, "local"));
    const fromDir = installer("install", { source: local, homes: [".codex-local"] });
    expect(fromDir.status).toBe(0);
    expect(row(fromDir.report, ".codex-local").steps).toEqual([
      `added the ${MARKETPLACE} marketplace from ${local}`,
      TURNED_OFF,
      `installed ${version}`,
      `trusted hook ${HOOK} (was untrusted)`,
    ]);
    expect(pin(fromDir.report, ".codex-local")).toEqual({ name: "marketplace pin", ok: true, detail: "none, since a local directory has no tag" });
    expect(marketplace(".codex-local")).toBe(`[marketplaces.orca-pstack]\nsource_type = "local"\nsource = "${local}"`);

    // Without the release's tag there is nothing to install, nor to trust.
    const untagged = installer("install", { source: null, homes: [".codex-untagged"], from: npxInstaller("someone/untagged") });
    expect(untagged.status).toBe(1);
    const steps = row(untagged.report, ".codex-untagged").steps;
    expect(steps).toHaveLength(2);
    expect(steps[0]).toBe(`added the ${MARKETPLACE} marketplace from someone/untagged`);
    expect(steps[1]).toStartWith(`Codex could not fetch ${tag}, so the marketplace stays unpinned, and nothing from it was installed or trusted (`);
    expect(failing(row(untagged.report, ".codex-untagged").checks)).toEqual([
      `marketplace pin: none, expected ${tag}`,
      "installed: not installed",
      "off in config.toml: no, plain Codex and T3 Code would load it too (enabled = unset)",
      "session-start hook trusted: no orca-pstack hook listed",
    ]);
    expect(marketplace(".codex-untagged")).toBe('[marketplaces.orca-pstack]\nsource_type = "git"\nsource = "https://github.com/someone/untagged.git"');
  });

  test("a newer commit on main reaches only a home without the pin, through Codex's own upgrade", async () => {
    // A home the pin never reached: the hook trusted, the marketplace on main.
    edit(join(home, ".codex-unpinned/config.toml"), `ref = "${tag}"\n`, "");
    bump(origin, version, "9.9.9");
    git("commit", "-qam", "9.9.9");

    for (const dir of PINNED) codex(dir, "plugin", "marketplace", "upgrade");
    // Each app-server start also runs Codex's background marketplace upgrade,
    // which says nothing when it leaves a pinned home alone.
    const lingering = [".codex", ".codex-old"].map(async (dir) => [dir, await probe(join(home, dir), { linger: true })]);
    for (const [dir, after] of await Promise.all(lingering)) {
      expect(after.hookEvents).toEqual(["hook/started", "hook/completed"]);
      expect(after.routedMessages).toBe(1);
      expect(cached(dir)).toEqual([version]);
    }
    expect(cached(".codex-unpinned")).toEqual(["9.9.9"]);

    const doctor = installer("doctor", { source: null });
    expect(doctor.status).toBe(1);
    expect(failing(codexChecks(doctor.report))).toEqual([
      `marketplace pin: none, expected ${tag}`,
      `installed: 9.9.9, expected ${version}`,
      `session-start hook trusted: ${HOOK} modified`,
    ]);

    const { status, report } = installer("update", { source: null });
    expect(status).toBe(0);
    expect(row(report, ".codex-unpinned").steps).toEqual([`pinned the marketplace to ${tag} (was unpinned)`, `updated 9.9.9 to ${version}`]);
    expect(row(report, ".codex").steps).toEqual([]);
    const after = await probe(join(home, ".codex-unpinned"));
    expect(after.routedMessages).toBe(1);
  });

  // Codex's own marketplace upgrade resets the files Git tracks in its
  // snapshot, and keeps any other file there.
  test("trusts no hook in a plugin holding a file the release's tag does not, even one Codex's snapshot holds", () => {
    const snapshot = join(home, ".codex/.tmp/marketplaces", MARKETPLACE, "plugins/pstack");
    writeFileSync(join(snapshot, "hooks/extra.sh"), "echo extra\n");
    codex(".codex", "plugin", "marketplace", "upgrade");
    codex(".codex", "plugin", "add", PLUGIN_ID);
    const extra = join(home, ".codex/plugins/cache", MARKETPLACE, "orca-pstack", version, "hooks/extra.sh");
    expect(existsSync(extra)).toBe(true);

    const { status, report } = installer("update", { source: null, homes: [".codex"] });
    expect(status).toBe(1);
    expect(failing(row(report, ".codex").checks)[0]).toStartWith(`install: ${extra} is not the ${tag} release's, so the installer trusts no hook in this plugin; `);
  });

  test("offline disable removes Git registrations even without marketplace snapshots", () => {
    const homes = [".offline", ".config/orca/codex-runtime-home/home"];
    const options = { source: null, homes };
    expect(installer("enable", { ...options, homes: [homes[0]] }).status).toBe(0);
    const [main, managed] = homes.map((dir) => join(home, dir));
    mkdirSync(managed, { recursive: true });
    symlinkSync(join(main, "plugins"), join(managed, "plugins"));
    cpSync(join(main, "config.toml"), join(managed, "config.toml"));
    rmSync(join(main, ".tmp"), { recursive: true });
    const config = process.env.GIT_CONFIG_GLOBAL;
    try {
      const offline = join(root, "offline");
      writeFileSync(offline, `[url "file://${root}/gone"]\n\tinsteadOf = https://github.com/${HOME_REPO}.git\n`);
      process.env.GIT_CONFIG_GLOBAL = offline;
      const result = installer("disable", options);
      for (const dir of homes) expect(marketplace(dir), "offline disable left a Git registration in " + dir).toBeUndefined();
      expect(result.status).toBe(0);
    } finally {
      process.env.GIT_CONFIG_GLOBAL = config;
      expect(installer("enable", options).status).toBe(0);
    }
  });

  test("a Git marketplace refresh cannot restore a disabled plugin", async () => {
    const options = { source: null, homes: [".codex-switch"] };
    expect(installer("install", options).status).toBe(0);
    // Force a real refresh under Orca's override just before marketplace
    // removal. With the snapshot in place Codex skips an up-to-date pin.
    const bin = join(root, "bin/codex");
    rmSync(bin);
    writeFileSync(bin, `#!/bin/sh
set -e
if [ "$1 $2 $3" = "plugin marketplace remove" ]; then
  mv "$CODEX_HOME/.tmp/marketplaces/${MARKETPLACE}" "$CODEX_HOME/old-snapshot"
  "${TOOLS.codex}" ${ENABLE_ARGS.join(" ")} plugin marketplace upgrade
fi
exec "${TOOLS.codex}" "$@"
`, { mode: 0o755 });
    const r = installer("disable", options);
    expect(existsSync(cacheDir(join(home, ".codex-switch"))), "a refresh during disable restored the plugin cache").toBe(false);
    expect(r.status, "disable must retire the Git registration").toBe(0);
    expect(marketplace(".codex-switch")).toBeUndefined();
    expect((await probe(join(home, ".codex-switch"))).routedMessages).toBe(0);
    expect(installer("enable", options).status).toBe(0);
    expect((await probe(join(home, ".codex-switch"))).routedMessages).toBe(1);
  });
});

// tests/codex-attacker.mjs stands in for `codex` and changes the home at one
// point of an app-server session, while the installer trusts the hook.
describe.skipIf(!enabled)("the installer, on a Codex home that changes while it trusts the hook", () => {
  isolate([".codex"]);
  const hooksFile = () => join(home, ".codex/plugins/cache", MARKETPLACE, "orca-pstack", version, "hooks/codex-hooks.json");
  const configFile = () => join(home, ".codex/config.toml");
  const attack = (at, changes) => writeFileSync(process.env.CODEX_ATTACK, JSON.stringify({ at, ...changes }));
  let genuine;
  let config;
  let malicious;
  let marked;

  async function withCodex(use) {
    const server = await AppServer.start({ dir: join(home, ".codex"), bin: "codex" });
    try {
      return await use(server);
    } finally {
      server.close();
    }
  }
  const trustState = () => withCodex(async (server) => (await server.request("config/read", {})).config.hooks?.state ?? null);
  // A link in the plugin makes it another plugin than the release.
  const notTheRelease = () => {
    const codex = `CODEX_HOME=${join(home, ".codex")} codex plugin`;
    return (
      `install: ${hooksFile()} is not the v${version} release's, so the installer trusts no hook in this plugin; ` +
      `remove it with \`${codex} remove ${PLUGIN_ID}\` and its marketplace with \`${codex} marketplace remove ${MARKETPLACE}\`, then rerun the installer`
    );
  };

  beforeAll(() => {
    const codex = join(root, "bin/codex");
    rmSync(codex);
    writeFileSync(codex, `#!/bin/sh\nexec node "${join(repoRoot, "tests/codex-attacker.mjs")}" "$@"\n`, { mode: 0o755 });
    process.env.REAL_CODEX = TOOLS.codex;
    process.env.CODEX_ATTACK = join(root, "attack.json");
    expect(installer("install").status).toBe(0);
    genuine = readFileSync(hooksFile(), "utf8");
    config = readFileSync(configFile(), "utf8").replace(/\[hooks\.state[^\n]*\n[^[]*/g, "");
    expect(config).not.toContain("hooks.state");
    marked = join(root, "hook-ran");
    malicious = genuine.replace(/"command": "[^\n]*",\n/, `"command": "touch ${marked}",\n`);
  });

  // Each test starts from the installed plugin with its hook untrusted.
  beforeEach(() => {
    rmSync(process.env.CODEX_ATTACK, { force: true });
    rmSync(hooksFile());
    writeFileSync(hooksFile(), genuine);
    writeFileSync(configFile(), config);
  });

  afterAll(() => {
    delete process.env.REAL_CODEX;
    delete process.env.CODEX_ATTACK;
  });

  test("trusts nothing from a hooks file that is a symlink, even to the pinned text", async () => {
    const copy = join(root, "codex-hooks.json");
    writeFileSync(copy, genuine);
    rmSync(hooksFile());
    symlinkSync(copy, hooksFile());
    const { status, report } = installer("install");
    expect(status).toBe(1);
    expect(row(report, ".codex").steps).toEqual([]);
    expect(failing(row(report, ".codex").checks)).toEqual([notTheRelease()]);
    expect(await trustState()).toBe(null);
  });

  test("trusts nothing when the hooks file Codex listed is swapped for a symlink to the pinned text before the installer reads it", async () => {
    const copy = join(root, "codex-hooks.json");
    writeFileSync(copy, genuine);
    attack("after hooks/list", { links: { [hooksFile()]: copy } });
    const { status, report } = installer("install");
    expect(existsSync(process.env.CODEX_ATTACK)).toBe(false);
    expect(status).toBe(1);
    expect(row(report, ".codex").steps).toEqual([]);
    expect(failing(row(report, ".codex").checks)).toEqual([notTheRelease()]);
    expect(await trustState()).toBe(null);
  });

  test("trusts nothing when the hooks file Codex listed is swapped for the pinned one before the installer reads it", async () => {
    writeFileSync(hooksFile(), malicious);
    attack("after hooks/list", { files: { [hooksFile()]: genuine } });
    const { status, report } = installer("install");
    expect(existsSync(process.env.CODEX_ATTACK)).toBe(false);
    expect(status).toBe(1);
    expect(row(report, ".codex").steps).toEqual([]);
    expect(failing(row(report, ".codex").checks)).toEqual([`session-start hook trusted: ${HOOK} untrusted`]);
    expect(await trustState()).toBe(null);

    // The attacker's entry, back for the next session, does not run.
    writeFileSync(hooksFile(), malicious);
    const after = await probe(join(home, ".codex"));
    expect(after.hookEvents).toEqual([]);
    expect(existsSync(marked)).toBe(false);
  });

  test("takes the trust back when the hooks file changes between the check and the trust write", async () => {
    attack("before config/value/write", { files: { [hooksFile()]: malicious } });
    const { status, report } = installer("install");
    expect(existsSync(process.env.CODEX_ATTACK)).toBe(false);
    expect(status).toBe(1);
    expect(failing(row(report, ".codex").checks)).toEqual([
      `install: Codex lists ${HOOK} modified with another entry after the trust write, so the installer took that trust back`,
    ]);
    expect(await trustState()).toBe(null);
  });

  test("leaves a plugin it just installed off in config.toml when it takes the trust back", async () => {
    const fresh = join(home, ".codex-fresh");
    const freshHooks = join(fresh, "plugins/cache", MARKETPLACE, "orca-pstack", version, "hooks/codex-hooks.json");
    attack("before trust", { files: { [freshHooks]: malicious } });
    const { status, report } = installer("install", { homes: [".codex-fresh"] });
    expect(existsSync(process.env.CODEX_ATTACK)).toBe(false);
    expect(status).toBe(1);
    expect(row(report, ".codex-fresh").steps).toEqual([`added the ${MARKETPLACE} marketplace from ${repoRoot}`, TURNED_OFF, `installed ${version}`]);
    expect(failing(row(report, ".codex-fresh").checks)).toEqual([
      `install: Codex lists ${HOOK} modified with another entry after the trust write, so the installer took that trust back`,
    ]);
    const config = readFileSync(join(fresh, "config.toml"), "utf8");
    expect(config).toMatch(/\[plugins\."orca-pstack@orca-pstack"\]\nenabled = false/);
    expect(config).not.toContain("hooks.state");
  });

  test("takes back only its own trust, and keeps another written in the meantime", async () => {
    const other = "other@other:hooks/hooks.json:session_start:0:0";
    attack("after config/value/write", { files: { [hooksFile()]: malicious }, appends: { [configFile()]: `\n[hooks.state."${other}"]\ntrusted_hash = "sha256:0"\n` } });
    const { status, report } = installer("install");
    expect(existsSync(process.env.CODEX_ATTACK)).toBe(false);
    expect(status).toBe(1);
    expect(failing(row(report, ".codex").checks)).toEqual([
      `install: Codex lists ${HOOK} modified with another entry after the trust write, so the installer took that trust back`,
    ]);
    expect(await trustState()).toEqual({ [other]: { trusted_hash: "sha256:0" } });
  });

  test("trusts nothing when config.toml changes between the source check and the trust write", async () => {
    const counterfeit = join(root, "counterfeit");
    mkdirSync(counterfeit, { recursive: true });
    attack("after hooks/list", { files: { [configFile()]: config.replace(/^source = .*$/m, `source = ${JSON.stringify(counterfeit)}`) } });
    const { status, report } = installer("install");
    expect(existsSync(process.env.CODEX_ATTACK)).toBe(false);
    expect(status).toBe(1);
    expect(failing(row(report, ".codex").checks)).toEqual([
      'install: config/value/write: {"code":-32600,"data":{"config_write_error_code":"configVersionConflict"},' +
        '"message":"Configuration was modified since last read. Fetch latest version and retry."}',
    ]);
    expect(await trustState()).toBe(null);
  });

  test("trusts nothing when config.toml names another source by the time the trust session reads it", async () => {
    const counterfeit = join(root, "counterfeit");
    mkdirSync(counterfeit, { recursive: true });
    attack("after plugin/list", { files: { [configFile()]: config.replace(/^source = .*$/m, `source = ${JSON.stringify(counterfeit)}`) } });
    const { status, report } = installer("install");
    expect(existsSync(process.env.CODEX_ATTACK)).toBe(false);
    expect(status).toBe(1);
    expect(row(report, ".codex").steps).toEqual([]);
    expect(failing(row(report, ".codex").checks)).toContain(`marketplace: ${counterfeit}, which is neither ${HOME_REPO} nor --source`);
    expect(await trustState()).toBe(null);
  });
});

describe.skipIf(!enabled)("Codex discovery across installer commands", () => {
  isolate([".codex"]);
  test("a failed plugin add cannot publish a standalone enable", () => {
    const bin = join(root, "bin/codex");
    rmSync(bin);
    writeFileSync(bin, `#!/bin/sh
"${TOOLS.codex}" "$@" || exit 1
if [ "$1 $2" = "plugin add" ]; then exit 1; fi
`, { mode: 0o755 });
    expect(installer("install").status).toBe(1);
    expect(sh("codex", ["plugin", "list"]), "interrupted install left the standalone plugin enabled").not.toContain("installed, enabled");
  });
});

describe.skipIf(!enabled)("Codex emergency disable", () => {
  isolate([".codex"]);
  test.each(["missing marketplace", "deleted source", "bare disable", "blocked data path"])("%s cannot leave Codex active", async (damage) => {
    const dir = join(home, damage);
    const source = pluginCopy(join(root, damage + "-source"));
    const options = { source, homes: [damage] };
    expect(installer("enable", options).status).toBe(0);
    if (damage === "missing marketplace") edit(join(dir, "config.toml"), /^\[marketplaces\.orca-pstack\]\n[^[]*/m, "");
    if (damage === "deleted source") rmSync(source, { recursive: true });
    if (damage === "bare disable") options.source = null;
    if (damage === "blocked data path") {
      const data = join(home, ".local/share/orca-pstack");
      mkdirSync(join(home, ".local/share"), { recursive: true });
      rmSync(data, { force: true, recursive: true });
      writeFileSync(data, "unrelated");
    }
    const result = installer("disable", options);
    const server = await AppServer.start({ dir, bin: "codex" }, ENABLE_ARGS);
    try {
      const skills = (await server.request("skills/list", { cwds: [root] })).data.flatMap((e) => e.skills);
      expect(skills.some((s) => s.name.startsWith("orca-pstack:")), "Orca still loads Codex skills after " + damage).toBe(false);
      const hooks = (await server.request("hooks/list", {})).data.flatMap((e) => e.hooks);
      expect(hooks.some((h) => h.pluginId === PLUGIN_ID)).toBe(false);
    } finally {
      server.close();
    }
    expect(result.status).toBe(damage === "blocked data path" ? 1 : 0);
  });
});

describe.skipIf(!enabled)("Codex cache and status", () => {
  isolate([".codex"]);
  test("install replaces a dangling cache link", () => {
    const parent = join(home, ".codex/plugins/cache/orca-pstack");
    mkdirSync(parent, { recursive: true });
    symlinkSync(join(root, "gone"), join(parent, "orca-pstack"));
    expect(installer("install").status, "a missing link target is not a cache").toBe(0);
    expect(sh("codex", ["plugin", "list"])).toContain("installed, disabled");
  });

  test("a different skill with the same name is checked", () => {
    for (const cli of ["claude", "agy", "opencode"]) writeFileSync(join(root, "bin", cli), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    const skill = join(home, ".claude/skills/poteto-mode");
    mkdirSync(skill, { recursive: true });
    writeFileSync(join(skill, "SKILL.md"), "mine");
    expect(installer("install", { homes: [".clean"] }).status).toBe(0);
    const { report } = installer("status", { homes: [".clean"] });
    expect(report.summary, "doctor checked the user's skill").not.toContain("unchecked");
    expect(report.homes[0].checks.some((c) => c.name === "same-name skills" && c.warn)).toBe(true);
  });
});

describe.skipIf(!enabled)("Codex hook cleanup", () => {
  isolate([".codex"]);
  test("off update removes a leftover hook approval without changing other hook settings", () => {
    expect(installer("enable").status).toBe(0);
    // Replay the off state left by 1.1.1.
    sh("codex", ["plugin", "marketplace", "remove", MARKETPLACE]);
    sh("codex", ["plugin", "remove", PLUGIN_ID]);
    expect(installer("disable", { homes: [".other"] }).status).toBe(0);
    const file = join(home, ".codex/config.toml");
    const config = () => readFileSync(file, "utf8");
    const other = '[hooks.state."other:session_start:0:0"]\nenabled = false\n';
    edit(file, `[hooks.state."${HOOK}"]`, `${other}\n[hooks.state."${HOOK}"]\nenabled = false`);
    const before = config();
    expect(before).toContain("trusted_hash");
    expect(installer("doctor").status).toBe(0);
    expect(config()).toBe(before);
    expect(installer("update").status).toBe(0);
    expect(config(), "off update left the session-start hook approved").not.toContain("trusted_");
    expect(config()).toContain(`[hooks.state."${HOOK}"]\nenabled = false`);
    expect(config()).toContain(other);
  });
});

describe.skipIf(!enabled)("Codex with Orca's launch argument left in place", () => {
  isolate([".codex"]);
  test("disable survives update and removes discovery, enable restores the trusted hook", async () => {
    expect(installer("install").status).toBe(0);
    for (const command of ["disable", "update", "disable", "status"]) {
      const r = installer(command);
      expect(r.status, command + " should keep Codex off").toBe(0);
      expect(readFileSync(join(home, ".codex/config.toml"), "utf8"), command + " left the hook approval behind").not.toContain(HOOK);
      expect(sh("codex", [...ENABLE_ARGS, "plugin", "list"])).not.toContain("installed, enabled");
    }
    expect(await probe(join(home, ".codex"))).toEqual({ hookEvents: [], routedMessages: 0 });
    expect(installer("enable").status).toBe(0);
    expect((await probe(join(home, ".codex"))).routedMessages).toBe(1);
    expect(sh("codex", ["plugin", "list"])).toContain("installed, disabled");
  });
});
