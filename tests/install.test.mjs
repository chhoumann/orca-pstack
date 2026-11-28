// The installer's copies, checks, and Orca settings, against throwaway homes.
// Nothing here touches the user's own ~/.claude, ~/.codex, ~/.gemini, or Orca.
// tests/install-e2e.test.mjs drives the real Codex CLI.
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { doctorAntigravity, hooksFile, installAntigravity } from "../tools/install/antigravity.mjs";
import { doctorClaude, installClaude, t3PstackInClaude } from "../tools/install/claude.mjs";
import { sessionChecks, settingsLines } from "../tools/install/orca.mjs";
import { doctorSheet } from "../tools/install/sheet.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const pluginRoot = join(root, "plugins/pstack");
const version = JSON.parse(readFileSync(join(pluginRoot, ".claude-plugin/plugin.json"), "utf8")).version;
const skillDirs = spawnSync("ls", [join(pluginRoot, "skills")], { encoding: "utf8" }).stdout.split("\n").filter(Boolean);
const skills = new Map(skillDirs.map((name) => [name, readFileSync(join(pluginRoot, "skills", name, "SKILL.md"), "utf8")]));
const models = JSON.parse(readFileSync(join(pluginRoot, "models.json"), "utf8"));
const context = { pluginRoot, version, skills, hint: "rerun the installer" };

let home;
beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), "orca-pstack-install-")));
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

describe("Claude Code copy", () => {
  test("installs a whole copy, reports it current, and a second run changes nothing", () => {
    const target = { dir: join(home, ".local/share/orca-pstack/plugin") };
    expect(installClaude(target, context)).toEqual([`installed ${version}`]);
    expect(readFileSync(join(target.dir, "hooks/session-start.sh"), "utf8")).toBe(readFileSync(join(pluginRoot, "hooks/session-start.sh"), "utf8"));
    expect(doctorClaude(target, context)).toEqual([{ name: "installed", ok: true, detail: version }]);
    expect(installClaude(target, context)).toEqual([]);
  });

  test("repairs a copy whose files changed", () => {
    const target = { dir: join(home, "copy") };
    installClaude(target, context);
    writeFileSync(join(target.dir, "hooks/session-start.sh"), "#!/bin/sh\n");
    expect(doctorClaude(target, context)[0].ok).toBe(false);
    expect(installClaude(target, context)).toEqual([`reinstalled ${version}, whose files were missing or changed`]);
  });

  test("never replaces a folder that is not an orca-pstack copy", () => {
    const target = { dir: join(home, "theirs") };
    mkdirSync(join(target.dir, ".claude-plugin"), { recursive: true });
    writeFileSync(join(target.dir, ".claude-plugin/plugin.json"), JSON.stringify({ name: "t3-pstack", version: "2.8.0" }));
    expect(() => installClaude(target, context)).toThrow("is not an orca-pstack copy");
    expect(JSON.parse(readFileSync(join(target.dir, ".claude-plugin/plugin.json"), "utf8")).name).toBe("t3-pstack");
  });

  test("sees t3-pstack in a Claude Code home's records", () => {
    expect(t3PstackInClaude(home)).toBe(false);
    mkdirSync(join(home, ".claude/plugins"), { recursive: true });
    writeFileSync(join(home, ".claude/plugins/installed_plugins.json"), JSON.stringify({ plugins: { "t3-pstack@t3-pstack": [] } }));
    expect(t3PstackInClaude(home)).toBe(true);
  });
});

describe("Antigravity copy", () => {
  test("installs under config/plugins with the platform's hooks file, and never writes config/skills", () => {
    const target = { dir: join(home, ".gemini") };
    expect(installAntigravity(target, { ...context, platform: "darwin" })).toEqual([`installed ${version}`]);
    expect(readFileSync(join(target.dir, "config/plugins/orca-pstack/hooks.json"), "utf8")).toBe(hooksFile("darwin"));
    expect(existsSync(join(target.dir, "config/skills"))).toBe(false);
    expect(doctorAntigravity(target, { ...context, platform: "darwin" }).every((c) => c.ok)).toBe(true);
  });

  test("warns of a t3-pstack copy that Orca's and plain agy sessions would load", () => {
    const target = { dir: join(home, ".gemini") };
    installAntigravity(target, { ...context, platform: "darwin" });
    mkdirSync(join(target.dir, "config/plugins/t3-pstack"), { recursive: true });
    const stray = doctorAntigravity(target, { ...context, platform: "darwin" }).find((c) => c.name === "no t3-pstack copy here");
    expect(stray).toMatchObject({ ok: false, warn: true });
    expect(stray.fix).toContain("agy plugin uninstall t3-pstack");
  });

  test("a config.json that turns the plugin off fails the enabled check", () => {
    const target = { dir: join(home, ".gemini") };
    installAntigravity(target, { ...context, platform: "darwin" });
    writeFileSync(join(target.dir, "config/config.json"), JSON.stringify({ plugins: { "orca-pstack": { enabled: false } } }));
    expect(doctorAntigravity(target, { ...context, platform: "darwin" }).find((c) => c.name === "enabled").ok).toBe(false);
  });
});

describe("Orca settings", () => {
  test("names the plugin folder, and turns t3-pstack off only where it is installed", () => {
    expect(settingsLines({ claudeDir: "/p", t3InClaude: false, t3InCodex: false })).toEqual([
      'Claude Code, Environment: CLAUDE_CODE_PLUGIN_DIRS=/p  (join with ":" if it already holds a folder)',
      "Codex, Arguments: -c plugins.orca-pstack@orca-pstack.enabled=true",
    ]);
    const both = settingsLines({ claudeDir: "/p", t3InClaude: true, t3InCodex: true });
    expect(both).toContain(`Claude Code, Arguments: --settings '{"enabledPlugins":{"t3-pstack@t3-pstack":false}}'  (t3-pstack is installed in ~/.claude)`);
    expect(both).toContain("Codex, Arguments: -c plugins.orca-pstack@orca-pstack.enabled=true -c plugins.t3-pstack@t3-pstack.enabled=false  (t3-pstack is on in a Codex home)");
  });

  test("checks CLAUDE_CODE_PLUGIN_DIRS from an Orca Claude chat, and only says where to check elsewhere", () => {
    const chat = { ORCA_AGENT_SESSION_ID: "id", CLAUDE_CODE_ENTRYPOINT: "orca" };
    expect(sessionChecks({ env: { ...chat, CLAUDE_CODE_PLUGIN_DIRS: "/other:/p" }, claudeDir: "/p" })[0].ok).toBe(true);
    expect(sessionChecks({ env: chat, claudeDir: "/p" })[0]).toMatchObject({ ok: false, detail: "CLAUDE_CODE_PLUGIN_DIRS is unset in this Orca chat" });
    expect(sessionChecks({ env: {}, claudeDir: "/p" })[0]).toMatchObject({ ok: false, warn: true });
    expect(sessionChecks({ env: { ORCA_AGENT_SESSION_ID: "id", CLAUDE_CODE_ENTRYPOINT: "t3-code" }, claudeDir: "/p" })[0].warn).toBe(true);
  });
});

describe("model sheet", () => {
  const opts = { catalog: null, roles: models.roles, tiers: models.tiers, retired: models.retired };

  test("no sheet passes, since every role runs on its default", () => {
    expect(doctorSheet(join(home, "none.md"), opts)).toEqual([{ name: "model sheet", ok: true, detail: "none, so every role runs on its default" }]);
  });

  test("a T3 entry fails naming the line", () => {
    writeFileSync(join(home, "models.md"), "bug-fix: claudeAgent/claude-opus-5-5 effort=xhigh\n");
    const [c] = doctorSheet(join(home, "models.md"), opts);
    expect(c.ok).toBe(false);
    expect(c.detail).toContain("does not start with <agentId>/<modelId>");
  });
});

describe("the CLI", () => {
  // No claude, codex, or agy on PATH, so each target is skipped with a
  // warning, and nothing outside the temp home is read or written.
  test("doctor with no agent CLIs on PATH warns per target and prints the Orca settings", () => {
    const r = spawnSync(process.execPath, [join(root, "tools/install.mjs"), "doctor", "--source", root], {
      encoding: "utf8",
      env: { HOME: home, PATH: "/usr/bin:/bin", ORCA_CLI_COMMAND: "/nonexistent/orca" },
    });
    expect(r.stdout).toContain("warn  CLI: claude not found, so this was skipped");
    expect(r.stdout).toContain("warn  CLI: codex not found, so this was skipped");
    expect(r.stdout).toContain("warn  CLI: agy not found, so this was skipped");
    expect(r.stdout).toContain("Claude Code, Environment: CLAUDE_CODE_PLUGIN_DIRS=~/.local/share/orca-pstack/plugin");
    expect(r.status).toBe(0);
    expect(existsSync(join(home, ".local"))).toBe(false);
  });

  test("a bad command prints the usage and exits 2", () => {
    const r = spawnSync(process.execPath, [join(root, "tools/install.mjs"), "uninstall"], { encoding: "utf8", env: { HOME: home, PATH: "/usr/bin:/bin" } });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("usage: orca-pstack <install|update|doctor>");
  });
});
