// The installer's copies, checks, and Orca settings, against throwaway homes.
// Nothing here touches the user's own ~/.claude, ~/.codex, ~/.gemini,
// ~/.config/opencode, or Orca.
// tests/install-e2e.test.mjs drives the real Codex CLI.
import { afterEach, beforeEach, describe, expect, jest, setDefaultTimeout, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { ANTIGRAVITY_MANIFEST, doctorAntigravity, hooksFile, installAntigravity } from "../tools/install/antigravity.mjs";
import { doctorClaude, installClaude, t3PstackInClaude } from "../tools/install/claude.mjs";
import { doctorOpenCode, installOpenCode } from "../tools/install/opencode.mjs";
import { AppServer, loadsCheck, pinCheck } from "../tools/install/codex.mjs";
import { codexSource, HOME_REPO, marketplaceCheck, npxOrigin, parseSource, treeDiff } from "../tools/install/common.mjs";
import { orcaCodexHomes, orcaDataDir, sessionChecks, settingsLines } from "../tools/install/orca.mjs";
import { doctorSheet } from "../tools/install/sheet.mjs";
import { PROCESS_TEST_TIMEOUT } from "./time-limit.mjs";

setDefaultTimeout(PROCESS_TEST_TIMEOUT);

const root = fileURLToPath(new URL("..", import.meta.url));
const pluginRoot = join(root, "plugins/pstack");
const version = JSON.parse(readFileSync(join(pluginRoot, ".claude-plugin/plugin.json"), "utf8")).version;
const skillDirs = spawnSync("ls", [join(pluginRoot, "skills")], { encoding: "utf8" }).stdout.split("\n").filter(Boolean);
const skills = new Map(skillDirs.map((name) => [name, readFileSync(join(pluginRoot, "skills", name, "SKILL.md"), "utf8")]));
const models = JSON.parse(readFileSync(join(pluginRoot, "models.json"), "utf8"));
// `home` is each test's throwaway home, read when a test spreads the context.
const context = {
  pluginRoot,
  version,
  skills,
  hint: "rerun the installer",
  get data() { return home && join(home, ".local/share/orca-pstack"); },
  get home() {
    return home;
  },
};
const cli = join(root, "tools/install.mjs");
const FIX = "rerun `npx -y github:chhoumann/orca-pstack install`";
// The check every copy's doctor ends with when no skill outside the plugin shares a plugin skill's name.
const NO_COPIES = { name: "no plain copies of plugin skills", ok: true, detail: "none" };

// A bin directory holding a stand-in for each named CLI, which the installer
// only looks up on PATH.
function fakeBin(dir, ...names) {
  mkdirSync(dir, { recursive: true });
  for (const name of names) writeFileSync(join(dir, name), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  return dir;
}

let home;
beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), "orca-pstack-install-")));
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

// A copy at version N, then this installer, version N-1: an older release's
// installer, such as one a sync job pins, must leave the newer install alone.
describe("a copy newer than this installer", () => {
  const newer = () => {
    const source = join(home, "newer");
    cpSync(pluginRoot, source, { recursive: true });
    for (const manifest of [".claude-plugin/plugin.json", ".codex-plugin/plugin.json", ".antigravity-plugin/plugin.json"]) {
      const path = join(source, manifest);
      writeFileSync(path, readFileSync(path, "utf8").replace(`"version": "${version}"`, '"version": "9.9.9"'));
    }
    return { ...context, pluginRoot: source, version: "9.9.9" };
  };
  const KEPT = `kept 9.9.9, which is newer than this installer's ${version}; run v9.9.9's installer, or rerun with --allow-downgrade`;

  test("is kept by install, reported by doctor as a warning, and replaced only with --allow-downgrade", () => {
    const target = { dir: join(home, ".local/share/orca-pstack/plugin") };
    installClaude(target, newer());
    expect(installClaude(target, context)).toEqual([KEPT]);
    expect(JSON.parse(readFileSync(join(target.dir, ".claude-plugin/plugin.json"), "utf8")).version).toBe("9.9.9");
    expect(doctorClaude(target, context)[0]).toEqual({
      name: "installed",
      ok: false,
      warn: true,
      detail: `9.9.9, newer than this installer's ${version}`,
      fix: "run v9.9.9's installer, such as `npx -y github:chhoumann/orca-pstack#v9.9.9 doctor`",
    });
    expect(installClaude(target, { ...context, allowDowngrade: true })).toEqual([`updated 9.9.9 to ${version}`]);
  });

  test("is kept on Antigravity and OpenCode too", () => {
    const linux = { platform: "linux" };
    const agy = { dir: join(home, ".gemini") };
    installAntigravity(agy, { ...newer(), ...linux });
    expect(installAntigravity(agy, { ...context, ...linux })).toEqual([KEPT]);
    const opencode = { dir: join(home, ".config/opencode") };
    installOpenCode(opencode, newer());
    expect(installOpenCode(opencode, context)).toEqual([KEPT]);
  });
});

describe("Claude Code copy", () => {
  test("installs a whole copy, reports it current, and a second run changes nothing", () => {
    const target = { dir: join(home, ".local/share/orca-pstack/plugin") };
    expect(installClaude(target, context)).toEqual([`installed ${version}`]);
    expect(readFileSync(join(target.dir, "hooks/session-start.sh"), "utf8")).toBe(readFileSync(join(pluginRoot, "hooks/session-start.sh"), "utf8"));
    expect(doctorClaude(target, context)).toEqual([{ name: "installed", ok: true, detail: version }, NO_COPIES]);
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
    expect(installClaude(target, context)).toEqual([]);
    expect(JSON.parse(readFileSync(join(target.dir, ".claude-plugin/plugin.json"), "utf8")).name).toBe("t3-pstack");
    expect(doctorClaude(target, context)).toEqual([
      { name: "installed", ok: false, detail: `${target.dir} is not an orca-pstack copy`, fix: "move it, then rerun the installer" },
      NO_COPIES,
    ]);
  });

  // Copies from 0.3.4 and earlier carry no record, and a folder given as
  // --claude-dir can hold a plugin checkout or files of the user's own.
  test("never replaces a folder without the installer's record, even one whose manifest names orca-pstack, and doctor says what to do", () => {
    const target = { dir: join(home, "older") };
    mkdirSync(join(target.dir, ".claude-plugin"), { recursive: true });
    writeFileSync(join(target.dir, ".claude-plugin/plugin.json"), JSON.stringify({ name: "orca-pstack", version: "0.2.0" }));
    writeFileSync(join(target.dir, "notes.txt"), "mine\n");
    expect(installClaude(target, context)).toEqual([]);
    expect(readFileSync(join(target.dir, "notes.txt"), "utf8")).toBe("mine\n");
    expect(doctorClaude(target, context)[0]).toEqual({
      name: "installed",
      ok: false,
      detail: `${target.dir} is an orca-pstack copy without the .orca-pstack-install.json the installer writes, as copies from 0.3.4 and earlier are, so the installer leaves it as it is`,
      fix: "delete that folder or move it aside, then rerun the installer",
    });
    rmSync(target.dir, { recursive: true });
    expect(installClaude(target, context)).toEqual([`installed ${version}`]);
    expect(doctorClaude(target, context)[0]).toEqual({ name: "installed", ok: true, detail: version });
  });

  test("sees t3-pstack in a Claude Code home's records", () => {
    expect(t3PstackInClaude(home)).toBe(false);
    mkdirSync(join(home, ".claude/plugins"), { recursive: true });
    writeFileSync(join(home, ".claude/plugins/installed_plugins.json"), JSON.stringify({ plugins: { "t3-pstack@t3-pstack": [] } }));
    expect(t3PstackInClaude(home)).toBe(true);
  });
});

// Doctor vouches for a copy only when every file of it is this release's,
// such as fanout, which every fan-out runs.
describe("every copy", () => {
  const linux = { ...context, platform: "linux", get home() { return home; }, get data() { return context.data; } };
  const harnesses = [
    ["Claude Code", installClaude, doctorClaude, (target) => target.dir],
    ["Antigravity", installAntigravity, doctorAntigravity, () => join(context.data, "agy/.agents/plugins/orca-pstack")],
    ["OpenCode", installOpenCode, doctorOpenCode, () => join(context.data, "opencode")],
  ];
  const damages = [
    ["missing", "skills/poteto-mode/scripts/fanout", (path) => rmSync(path)],
    ["changed", "skills/poteto-mode/SKILL.md", (path) => writeFileSync(path, "changed\n", { flag: "a" })],
    ["no longer runnable", "skills/poteto-mode/scripts/fanout", (path) => chmodSync(path, 0o644)],
    ["extra", "skills/poteto-mode/notes.md", (path) => writeFileSync(path, "not the release's\n")],
  ];

  test("doctor fails a file that is missing, changed, extra, or no longer runnable anywhere in it, and install restores the release's", () => {
    for (const [name, install, doctor, copyOf] of harnesses) {
      for (const [how, file, damage] of damages) {
        const target = { dir: join(home, `${name}-${how}`.replaceAll(" ", "-")) };
        const copy = copyOf(target);
        install(target, linux);
        damage(join(copy, file));
        expect(doctor(target, linux)[0], `${name}, ${how}`).toEqual({
          name: "installed",
          ok: false,
          detail: `${version}, but ${join(copy, file)} is not this release's`,
          fix: context.hint,
        });
        expect(install(target, linux), `${name}, ${how}`).toEqual([`reinstalled ${version}, whose files were missing or changed`]);
        expect(doctor(target, linux)[0], `${name}, ${how}`).toEqual({ name: "installed", ok: true, detail: version });
      }
    }
  });
});

describe("Antigravity copy", () => {
  // Spread before any test runs, so each reads the test's home itself.
  const linux = { ...context, platform: "linux", get home() { return home; }, get data() { return context.data; } };
  const windows = { ...context, platform: "win32", get home() { return home; }, get data() { return context.data; } };
  const installedAt = () => join(context.data, "agy/.agents/plugins/orca-pstack");
  // The hooks file agy reads from the copy, which runs its command in the copy
  // with `sh -c` on Unix and `cmd /c` on Windows.
  const agyHooks = () => JSON.parse(readFileSync(join(installedAt(), "hooks.json"), "utf8"));
  const agyHook = (command) => ({ "orca-pstack": { SessionStart: [{ type: "command", command }] } });
  const SH_HOOK = agyHook("sh ./hooks/session-start.sh antigravity");
  const POWERSHELL_HOOK = agyHook("powershell.exe -NoProfile -ExecutionPolicy Bypass -File ./hooks/session-start.ps1 antigravity");
  const damaged = (file) => ({ name: "installed", ok: false, detail: `${version}, but ${join(installedAt(), file)} is not this release's`, fix: context.hint });

  test("installs in the private workspace with the platform's hooks file, and never writes config/skills", () => {
    const target = { dir: join(home, ".gemini") };
    expect(installAntigravity(target, { ...context, platform: "darwin" })).toEqual([`installed ${version}`]);
    expect(readFileSync(join(installedAt(), "hooks.json"), "utf8")).toBe(hooksFile("darwin"));
    expect(existsSync(join(target.dir, "config/skills"))).toBe(false);
    expect(doctorAntigravity(target, { ...context, platform: "darwin" }).every((c) => c.ok)).toBe(true);
  });

  test("copies the plugin byte for byte, and a second run changes nothing", () => {
    const target = { dir: join(home, ".gemini") };
    expect(installAntigravity(target, linux)).toEqual([`installed ${version}`]);
    for (const file of [ANTIGRAVITY_MANIFEST, "hooks/session-start.sh", "hooks/session-start.ps1", "skills/poteto-mode/SKILL.md"]) {
      expect(readFileSync(join(installedAt(), file))).toEqual(readFileSync(join(pluginRoot, file)));
    }
    expect(agyHooks()).toEqual(SH_HOOK);
    expect(installAntigravity(target, linux)).toEqual([]);
    expect(readdirSync(dirname(installedAt()))).toEqual(["orca-pstack"]);
    expect(doctorAntigravity(target, linux)).toEqual([
      { name: "installed", ok: true, detail: version },
      { name: "enabled", ok: true, detail: "yes" },
      { name: "no t3-pstack copy here", ok: true, detail: "none", warn: true },
      NO_COPIES,
    ]);
  });

  test("replaces an older copy whole, so a file the release dropped goes with it", () => {
    const target = { dir: join(home, ".gemini") };
    installAntigravity(target, linux);
    writeFileSync(join(installedAt(), ANTIGRAVITY_MANIFEST), JSON.stringify({ name: "orca-pstack", version: "0.0.9" }));
    writeFileSync(join(installedAt(), "dropped.md"), "gone in this release\n");
    expect(doctorAntigravity(target, linux)[0]).toEqual({ name: "installed", ok: false, detail: `0.0.9, expected ${version}`, fix: context.hint });
    expect(installAntigravity(target, linux)).toEqual([`updated 0.0.9 to ${version}`]);
    expect(existsSync(join(installedAt(), "dropped.md"))).toBe(false);
    expect(readdirSync(dirname(installedAt()))).toEqual(["orca-pstack"]);
  });

  test("reinstalls a copy whose skills are missing", () => {
    const target = { dir: join(home, ".gemini") };
    installAntigravity(target, linux);
    rmSync(join(installedAt(), "skills/how"), { recursive: true });
    expect(doctorAntigravity(target, linux)[0]).toEqual(damaged("skills/how"));
    expect(installAntigravity(target, linux)).toEqual([`reinstalled ${version}, whose files were missing or changed`]);
    expect(existsSync(join(installedAt(), "skills/how/SKILL.md"))).toBe(true);
  });

  test("reinstalls a copy whose session-start hook files are missing or changed", () => {
    const remove = (path) => rmSync(path);
    const change = (path) => writeFileSync(path, "changed\n");
    for (const [file, damage] of [
      ["hooks/session-start.sh", remove],
      ["hooks/session-start.ps1", remove],
      ["hooks/session-start-context.md", change],
      ["skills/setup-pstack/scripts/read-sheet.sh", remove],
    ]) {
      const target = { dir: join(home, file.replaceAll("/", "-")) };
      installAntigravity(target, linux);
      damage(join(installedAt(), file));
      expect(doctorAntigravity(target, linux)[0]).toEqual(damaged(file));
      expect(installAntigravity(target, linux)).toEqual([`reinstalled ${version}, whose files were missing or changed`]);
      expect(readFileSync(join(installedAt(), file))).toEqual(readFileSync(join(pluginRoot, file)));
    }
  });

  // The plugin's own root hooks.json is Devin's, which agy cannot read.
  test("rewrites a hooks.json that is missing, Devin's, or another platform's", () => {
    for (const [name, damage] of [
      ["missing", (path) => rmSync(path)],
      ["devin", (path) => cpSync(join(pluginRoot, "hooks.json"), path)],
      ["windows", (path) => writeFileSync(path, `${JSON.stringify(POWERSHELL_HOOK, null, 2)}\n`)],
    ]) {
      const target = { dir: join(home, name) };
      installAntigravity(target, linux);
      damage(join(installedAt(), "hooks.json"));
      expect(doctorAntigravity(target, linux)[0]).toEqual(damaged("hooks.json"));
      expect(installAntigravity(target, linux)).toEqual([`reinstalled ${version}, whose files were missing or changed`]);
      expect(agyHooks()).toEqual(SH_HOOK);
      expect(doctorAntigravity(target, linux)[0]).toEqual({ name: "installed", ok: true, detail: version });
    }
  });

  // Antigravity runs a hook with `cmd /c` on Windows, where `sh` is missing.
  test("on Windows, writes a hooks.json that runs the PowerShell hook, and a second run changes nothing", () => {
    const target = { dir: join(home, ".gemini") };
    expect(installAntigravity(target, windows)).toEqual([`installed ${version}`]);
    expect(agyHooks()).toEqual(POWERSHELL_HOOK);
    expect(installAntigravity(target, windows)).toEqual([]);
    expect(doctorAntigravity(target, windows).every((c) => c.ok)).toBe(true);
    expect(doctorAntigravity(target, linux)[0]).toEqual(damaged("hooks.json"));
  });

  // The record the installer writes into a copy marks it as the installer's,
  // whatever has become of its manifest.
  test("repairs a copy whose manifest is gone or does not parse", () => {
    for (const [how, damage] of [
      ["gone", (path) => rmSync(path)],
      ["unparsable", (path) => writeFileSync(path, "{broken")],
    ]) {
      const target = { dir: join(home, how) };
      installAntigravity(target, linux);
      damage(join(installedAt(), ANTIGRAVITY_MANIFEST));
      expect(doctorAntigravity(target, linux)[0], how).toEqual({
        name: "installed",
        ok: false,
        detail: `${join(installedAt(), ANTIGRAVITY_MANIFEST)} is missing or unreadable`,
        fix: context.hint,
      });
      expect(installAntigravity(target, linux), how).toEqual([`reinstalled ${version}, whose files were missing or changed`]);
      expect(doctorAntigravity(target, linux)[0], how).toEqual({ name: "installed", ok: true, detail: version });
    }
  });

  test("the CLI installs only the private workspace when just agy is available", () => {
    const bin = fakeBin(join(home, "bin"), "agy");
    const run = (command) => {
      const r = spawnSync(process.execPath, [cli, command, "--source", root, "--json"], {
        cwd: home,
        env: { HOME: home, PATH: bin, ORCA_CLI_COMMAND: "/nonexistent/orca" },
        encoding: "utf8",
      });
      return JSON.parse(r.stdout).homes.find((h) => h.harness === "antigravity");
    };
    const first = run("install");
    expect(first).toMatchObject({ dir: join(home, ".gemini"), steps: [`installed ${version}`] });
    expect(first.checks.every((c) => c.ok)).toBe(true);
    expect(JSON.parse(readFileSync(join(home, ".local/share/orca-pstack/agy/.agents/plugins/orca-pstack/hooks.json"), "utf8"))).toEqual(
      process.platform === "win32" ? POWERSHELL_HOOK : SH_HOOK,
    );
    expect(run("update").steps).toEqual([]);
    expect(run("doctor").checks.map((c) => c.name)).toEqual(["installed", "enabled", "no t3-pstack copy here", NO_COPIES.name]);
    for (const dir of [".gemini", ".codex", ".config"]) expect(existsSync(join(home, dir))).toBe(false);
  });

  test("warns of a t3-pstack copy that Orca's and plain agy sessions would load", () => {
    const target = { dir: join(home, ".gemini") };
    installAntigravity(target, { ...context, platform: "darwin" });
    mkdirSync(join(target.dir, "config/plugins/t3-pstack"), { recursive: true });
    const stray = doctorAntigravity(target, { ...context, platform: "darwin" }).find((c) => c.name === "no t3-pstack copy here");
    expect(stray).toMatchObject({ ok: false, warn: true });
    expect(stray.fix).toContain("agy plugin uninstall t3-pstack");
  });

  test("doctor fails a plugin that config.json turns off, and install never edits that config", () => {
    const target = { dir: join(home, ".gemini") };
    installAntigravity(target, linux);
    const config = join(target.dir, "config/config.json");
    mkdirSync(dirname(config), { recursive: true });
    writeFileSync(config, JSON.stringify({ plugins: { "orca-pstack": { enabled: false } } }));
    expect(installAntigravity(target, linux)).toEqual([]);
    expect(JSON.parse(readFileSync(config, "utf8"))).toEqual({ plugins: { "orca-pstack": { enabled: false } } });
    expect(doctorAntigravity(target, linux)[1]).toEqual({
      name: "enabled",
      ok: false,
      detail: `no, ${config} turns it off`,
      fix: 'turn orca-pstack on in that file\'s "plugins" map',
    });
  });

  // Rerunning alone would fail the same way.
  test("a config.json that does not parse fails doctor with a fix that says to mend it first", () => {
    const gemini = join(home, ".gemini");
    mkdirSync(join(gemini, "config"), { recursive: true });
    writeFileSync(join(gemini, "config/config.json"), "{broken");
    const r = spawnSync(process.execPath, [cli, "doctor", "--source", root, "--json"], {
      cwd: home,
      env: { HOME: home, PATH: fakeBin(join(home, "bin"), "agy"), ORCA_CLI_COMMAND: "/nonexistent/orca" },
      encoding: "utf8",
    });
    expect(JSON.parse(r.stdout).homes.find((row) => row.harness === "antigravity").checks).toEqual([
      {
        name: "doctor",
        ok: false,
        detail: `${join(gemini, "config/config.json")}: invalid JSON`,
        fix: `rerun \`npx -y github:chhoumann/orca-pstack install --source ${resolve(root)}\` once the cause above is fixed`,
      },
    ]);
  });

  test("doctor reads a config.json that PowerShell wrote with a UTF-8 byte-order mark", () => {
    const target = { dir: join(home, ".gemini") };
    const config = join(target.dir, "config/config.json");
    mkdirSync(join(config, ".."), { recursive: true });
    writeFileSync(config, `\uFEFF${JSON.stringify({ plugins: { "orca-pstack": { enabled: false } } })}\n`);
    expect(installAntigravity(target, linux)).toEqual([`installed ${version}`]);
    expect(doctorAntigravity(target, linux)[1]).toMatchObject({ name: "enabled", ok: false, detail: `no, ${config} turns it off` });
  });
});

describe("OpenCode copy", () => {
  const config = () => join(home, ".config/opencode");
  const copy = () => join(context.data, "opencode");
  const entry = () => join(context.data, "opencode.json");
  const target = () => ({ dir: config() });
  const ok = () => [
    { name: "installed", ok: true, detail: version },
    { name: "plugin entry", ok: true, detail: entry() },
    NO_COPIES,
  ];

  // What OpenCode 1 or 2 does with the entry: load it once, then hand it the
  // config or the skills.
  const loadEntry = (major, env) => {
    const session = join(root, "tests/fixtures/opencode-session.mjs");
    const r = spawnSync(process.execPath, [session, join(copy(), "hooks/opencode.mjs"), String(major), "{}", "[]"], { env: { PATH: process.env.PATH, HOME: home, ...env }, encoding: "utf8" });
    return JSON.parse(r.stdout);
  };

  test("installs a copy beside OpenCode's scanned folders, and an entry that loads its skills into an Orca session only, on OpenCode 1 and 2", () => {
    expect(installOpenCode(target(), context)).toEqual([`installed ${version}`, `wrote ${entry()}`]);
    expect(readFileSync(join(copy(), "hooks/opencode.mjs"))).toEqual(readFileSync(join(pluginRoot, "hooks/opencode.mjs")));
    expect(JSON.parse(readFileSync(entry())).plugin).toEqual([pathToFileURL(copy()).href]);
    expect(existsSync(config())).toBe(false);
    expect(loadEntry(1, { ORCA_AGENT_SESSION_ID: "id" }).skillPaths).toEqual([join(copy(), "skills")]);
    expect(loadEntry(1, {}).skillPaths).toBeNull();
    expect(loadEntry(2, { ORCA_AGENT_SESSION_ID: "id" }).skills.find((skill) => skill.id === "poteto-mode").path).toBe(join(copy(), "skills/poteto-mode/SKILL.md"));
    expect(loadEntry(2, {}).skills).toEqual([]);
    expect(doctorOpenCode(target(), context)).toEqual(ok());
    expect(installOpenCode(target(), context)).toEqual([]);
  });

  test("restores a missing overlay and leaves a linked overlay alone", () => {
    installOpenCode(target(), context);
    rmSync(entry());
    expect(doctorOpenCode(target(), context)[1].ok).toBe(false);
    expect(installOpenCode(target(), context)).toEqual([`wrote ${entry()}`]);
    const other = join(home, "other.json");
    renameSync(entry(), other);
    const before = readFileSync(other, "utf8");
    symlinkSync(other, entry());
    expect(installOpenCode(target(), context)).toEqual([]);
    expect(doctorOpenCode(target(), context)[1].ok).toBe(false);
    expect(lstatSync(entry()).isSymbolicLink()).toBe(true);
    expect(readFileSync(other, "utf8")).toBe(before);
  });

  test("replaces an older copy whole and reinstalls a copy whose plugin module changed", () => {
    installOpenCode(target(), context);
    writeFileSync(join(copy(), ".claude-plugin/plugin.json"), JSON.stringify({ name: "orca-pstack", version: "0.0.9" }));
    writeFileSync(join(copy(), "dropped.md"), "gone in this release\n");
    expect(doctorOpenCode(target(), context)[0]).toEqual({ name: "installed", ok: false, detail: `0.0.9, expected ${version}`, fix: context.hint });
    expect(installOpenCode(target(), context)).toEqual([`updated 0.0.9 to ${version}`]);
    expect(existsSync(join(copy(), "dropped.md"))).toBe(false);
    writeFileSync(join(copy(), "hooks/opencode.mjs"), 'export default { id: "orca-pstack", server: async () => ({}) };\n');
    expect(doctorOpenCode(target(), context)[0].ok).toBe(false);
    expect(installOpenCode(target(), context)).toEqual([`reinstalled ${version}, whose files were missing or changed`]);
    expect(doctorOpenCode(target(), context)).toEqual(ok());
  });

  test("leaves a folder that is not an orca-pstack copy, and points no entry at it", () => {
    mkdirSync(copy(), { recursive: true });
    writeFileSync(join(copy(), "notes.md"), "mine\n");
    installOpenCode(target(), context);
    expect(existsSync(entry())).toBe(false);
    expect(doctorOpenCode(target(), context)[0]).toMatchObject({ ok: false, detail: `${copy()} is not an orca-pstack copy`, fix: `move it, then ${context.hint}` });
  });

  test("the installer checks $XDG_CONFIG_HOME/opencode and writes only the private package and overlay", () => {
    const xdg = join(home, "xdg");
    const run = (command) => {
      const r = spawnSync(process.execPath, [cli, command, "--source", root, "--json"], {
        cwd: home,
        env: { HOME: home, XDG_CONFIG_HOME: xdg, PATH: fakeBin(join(home, "bin"), "opencode"), ORCA_CLI_COMMAND: "/nonexistent/orca" },
        encoding: "utf8",
      });
      return JSON.parse(r.stdout).homes.find((h) => h.harness === "opencode");
    };
    const first = run("install");
    expect(first).toMatchObject({ dir: join(xdg, "opencode"), steps: [`installed ${version}`, `wrote ${entry()}`] });
    expect(first.checks.every((c) => c.ok)).toBe(true);
    expect(run("update").steps).toEqual([]);
    expect(run("doctor").checks.map((c) => c.name)).toEqual(["installed", "plugin entry", NO_COPIES.name]);
    for (const dir of ["xdg", ".codex", ".gemini", ".config"]) expect(existsSync(join(home, dir))).toBe(false);
  });

  // Orca runs OpenCode 2 as `opencode2`, so a machine can have only that name.
  test("the installer CLI installs for OpenCode when only opencode2 is on PATH", () => {
    const r = spawnSync(process.execPath, [cli, "install", "--source", root, "--json"], {
      cwd: home,
      env: { HOME: home, PATH: fakeBin(join(home, "bin"), "opencode2"), ORCA_CLI_COMMAND: "/nonexistent/orca" },
      encoding: "utf8",
    });
    const row = JSON.parse(r.stdout).homes.find((h) => h.harness === "opencode");
    expect(row.steps).toEqual([`installed ${version}`, `wrote ${entry()}`]);
    expect(row.checks.every((c) => c.ok)).toBe(true);
  });
});

// Claude Code, Antigravity, and OpenCode each read plain skills from folders
// outside the plugin. A skill there with a plugin skill's name is listed beside
// the plugin's, or on OpenCode 2 in its place, so a stale copy is the one an
// Orca chat runs.
describe("doctor's check of skills outside the plugin that share a plugin skill's name", () => {
  const ctx = () => ({ ...context, platform: "linux" });
  // A stale poteto-mode, as an older release or a hand copy leaves it.
  const stale = (dir) => {
    mkdirSync(join(dir, "poteto-mode"), { recursive: true });
    writeFileSync(join(dir, "poteto-mode/SKILL.md"), "---\nname: poteto-mode\ndescription: An older poteto-mode.\n---\n");
    return join(dir, "poteto-mode/SKILL.md");
  };
  // An exact copy of the plugin's `why`.
  const copy = (dir) => {
    mkdirSync(join(dir, "why"), { recursive: true });
    cpSync(join(pluginRoot, "skills/why/SKILL.md"), join(dir, "why/SKILL.md"));
    return join(dir, "why/SKILL.md");
  };
  const flagged = (checks) => checks.filter((c) => !c.ok).map((c) => `${c.warn ? "warn" : "FAIL"} ${c.name}: ${c.detail}`);
  const SHARE = "share a plugin skill's name, not its SKILL.md";

  test("Claude Code fails a copy in ~/.claude/skills and warns of another skill there with a plugin skill's name", () => {
    const target = { dir: join(home, ".local/share/orca-pstack/plugin") };
    installClaude(target, ctx());
    const other = stale(join(home, ".claude/skills"));
    const plain = copy(join(home, ".claude/skills"));
    expect(flagged(doctorClaude(target, ctx()))).toEqual([`FAIL no plain copies of plugin skills: ${plain}`, `warn same-name skills: ${other} ${SHARE}`]);
  });

  test("Antigravity checks its own config/skills and ~/.agents/skills, which it reads with or without Codex", () => {
    const target = { dir: join(home, ".gemini") };
    installAntigravity(target, ctx());
    const other = stale(join(target.dir, "config/skills"));
    const plain = copy(join(home, ".agents/skills"));
    expect(flagged(doctorAntigravity(target, ctx()))).toEqual([`FAIL no plain copies of plugin skills: ${plain}`, `warn same-name skills: ${other} ${SHARE}`]);
  });

  test("OpenCode checks its skills folder, ~/.claude/skills, and ~/.agents/skills", () => {
    const target = { dir: join(home, ".config/opencode") };
    installOpenCode(target, ctx());
    const plain = copy(join(target.dir, "skills"));
    const others = [stale(join(home, ".claude/skills")), stale(join(home, ".agents/skills"))];
    expect(flagged(doctorOpenCode(target, ctx()))).toEqual([`FAIL no plain copies of plugin skills: ${plain}`, `warn same-name skills: ${others.join(", ")} ${SHARE}`]);
  });

  // The fix says to delete each copy, so the check names every one.
  test("every copy is named, however many there are", () => {
    const target = { dir: join(home, ".local/share/orca-pstack/plugin") };
    installClaude(target, ctx());
    const names = ["why", "tdd", "deslop", "unslop", "reframe", "sharpen"];
    for (const name of names) cpSync(join(pluginRoot, "skills", name), join(home, ".claude/skills", name), { recursive: true });
    const plain = names.map((name) => join(home, ".claude/skills", name, "SKILL.md")).sort();
    const [failed] = doctorClaude(target, ctx()).filter((c) => !c.ok);
    expect(failed.detail.split(", ").sort()).toEqual(plain);
  });

  test("a skill of the user's own with another name passes", () => {
    const target = { dir: join(home, ".local/share/orca-pstack/plugin") };
    installClaude(target, ctx());
    mkdirSync(join(home, ".claude/skills/my-notes"), { recursive: true });
    writeFileSync(join(home, ".claude/skills/my-notes/SKILL.md"), "---\nname: my-notes\ndescription: Mine.\n---\n");
    expect(flagged(doctorClaude(target, ctx()))).toEqual([]);
  });
});

describe("Orca settings", () => {
  test("names the plugin folder, and turns t3-pstack off only where it is installed", () => {
    expect(settingsLines({ data: "/data", claudeDir: "/p", t3InClaude: false, t3InCodex: false })).toEqual([
      'Claude Code, Environment: CLAUDE_CODE_PLUGIN_DIRS=/p  (join with ":" if it already holds a folder)',
      "Codex, Arguments: -c plugins.orca-pstack@orca-pstack.enabled=true",
      "Antigravity, Arguments: --add-dir /data/agy",
      "OpenCode and OpenCode 2, Environment: OPENCODE_CONFIG=/data/opencode.json",
    ]);
    const both = settingsLines({ data: "/data", claudeDir: "/p", t3InClaude: true, t3InCodex: true });
    expect(both).toContain(`Claude Code, Arguments: --settings '{"enabledPlugins":{"t3-pstack@t3-pstack":false}}'  (t3-pstack is installed in ~/.claude)`);
    expect(both).toContain("Codex, Arguments: -c plugins.orca-pstack@orca-pstack.enabled=true -c plugins.t3-pstack@t3-pstack.enabled=false  (t3-pstack is on in a Codex home)");
  });

  test("checks CLAUDE_CODE_PLUGIN_DIRS from an Orca Claude chat, and only says where to check elsewhere", () => {
    const chat = { ORCA_AGENT_SESSION_ID: "id", CLAUDE_CODE_ENTRYPOINT: "orca" };
    expect(sessionChecks({ data: "/data", env: { ...chat, CLAUDE_CODE_PLUGIN_DIRS: "/other:/p" }, claudeDir: "/p" })[0].ok).toBe(true);
    expect(sessionChecks({ data: "/data", env: chat, claudeDir: "/p" })[0]).toMatchObject({ ok: false, detail: "CLAUDE_CODE_PLUGIN_DIRS is unset in this Orca chat" });
    expect(sessionChecks({ data: "/data", env: {}, claudeDir: "/p" })[0]).toMatchObject({ ok: false, warn: true });
    expect(sessionChecks({ data: "/data", env: { ORCA_AGENT_SESSION_ID: "id", CLAUDE_CODE_ENTRYPOINT: "t3-code" }, claudeDir: "/p" })[0].warn).toBe(true);
  });

  test("counts the printed ~ folder joined after another, which Claude Code expands", () => {
    const env = { ORCA_AGENT_SESSION_ID: "id", CLAUDE_CODE_ENTRYPOINT: "orca", CLAUDE_CODE_PLUGIN_DIRS: "/other:~/.local/share/orca-pstack/plugin" };
    expect(sessionChecks({ data: "/data", env, claudeDir: "/fixture/.local/share/orca-pstack/plugin", home: "/fixture" })[0].ok).toBe(true);
  });

  // A Windows path holds a colon after its drive letter.
  test("on Windows, joins and splits CLAUDE_CODE_PLUGIN_DIRS on a semicolon", () => {
    const claudeDir = "C:\\Users\\u\\.local\\share\\orca-pstack\\plugin";
    const chat = { ORCA_AGENT_SESSION_ID: "id", CLAUDE_CODE_ENTRYPOINT: "orca" };
    expect(sessionChecks({ data: "/data", env: { ...chat, CLAUDE_CODE_PLUGIN_DIRS: claudeDir }, claudeDir, platform: "win32" })[0]).toEqual({
      name: "Claude Code environment",
      ok: true,
      detail: `CLAUDE_CODE_PLUGIN_DIRS=${claudeDir}`,
    });
    expect(sessionChecks({ data: "/data", env: { ...chat, CLAUDE_CODE_PLUGIN_DIRS: `D:\\other;${claudeDir}` }, claudeDir, platform: "win32" })[0].ok).toBe(true);
    expect(settingsLines({ data: "/data", claudeDir, t3InClaude: false, t3InCodex: false, platform: "win32" })[0]).toBe(
      `Claude Code, Environment: CLAUDE_CODE_PLUGIN_DIRS=${claudeDir}  (join with ";" if it already holds a folder)`,
    );
  });
});

describe("model sheet", () => {
  const opts = { catalog: null, roles: models.roles, tiers: models.tiers, retired: models.retired };

  test("no sheet passes, since every role runs on its default", () => {
    expect(doctorSheet(join(home, "none.md"), opts).checks).toEqual([{ name: "model sheet", ok: true, detail: "none, so every role runs on its default" }]);
  });

  // Windows PowerShell 5.1's `>` writes UTF-16 LE with a byte-order mark.
  test("a sheet in UTF-16 LE after a byte-order mark passes as its text", () => {
    writeFileSync(join(home, "models.md"), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("# defaults: 1\r\nbug-fix: codex/gpt-6.2-sol effort=high\r\n", "utf16le")]));
    expect(doctorSheet(join(home, "models.md"), opts).checks).toEqual([
      { name: "model sheet", ok: true, detail: "every line parses (no --catalog, so entries were not checked against this machine)" },
    ]);
  });

  test("a T3 entry fails naming the line", () => {
    writeFileSync(join(home, "models.md"), "bug-fix: claudeAgent/claude-opus-5-5 effort=xhigh\n");
    const [c] = doctorSheet(join(home, "models.md"), opts).checks;
    expect(c.ok).toBe(false);
    expect(c.detail).toContain("does not start with <agentId>/<modelId>");
  });

  test("with a catalog whose Claude list leaves out a model, the sheet passes and doctor warns", () => {
    writeFileSync(join(home, "models.md"), "bug-fix: claude/claude-fable-5-2 effort=high\n");
    const catalog = { agents: [{ id: "claude", models: [{ id: "claude-opus-5-5", efforts: ["high", "xhigh"] }] }, { id: "antigravity", models: [{ id: "gemini-4-neon-xhigh", efforts: [] }] }] };
    const [sheet, unchecked] = doctorSheet(join(home, "models.md"), { ...opts, catalog }).checks;
    expect(sheet).toEqual({ name: "model sheet", ok: true, detail: "every line parses and dispatches" });
    expect(unchecked).toMatchObject({ name: "model sheet entries not checked", ok: false, warn: true });
    expect(unchecked.detail).toContain(`bug-fix: claude/claude-fable-5-2: Claude Code's model list does not name "claude-fable-5-2"`);
  });

  // Codex names a plugin's skill with `$`, and OpenCode names it bare.
  test("a failing sheet's fix names setup-pstack as each agent invokes it", () => {
    writeFileSync(join(home, "models.md"), "bug-fix: claudeAgent/claude-opus-5-5 effort=xhigh\n");
    const [c] = doctorSheet(join(home, "models.md"), opts).checks;
    expect(c.fix).toContain("/orca-pstack:setup-pstack on Claude Code and Antigravity");
    expect(c.fix).toContain("$orca-pstack:setup-pstack on Codex");
    expect(c.fix).toContain("setup-pstack on OpenCode");
  });
});

describe("a Codex home's marketplace source", () => {
  const github = parseSource(HOME_REPO, "/home/u");
  const fork = parseSource("someone/orca-pstack", "/home/u");
  const remove = "remove it with `CODEX_HOME=/c codex plugin marketplace remove orca-pstack`";

  test("from another source fails naming it, and passes when it is this run's --source", () => {
    const elsewhere = join(home, "elsewhere");
    mkdirSync(elsewhere);
    const sources = [codexSource({ source_type: "local", source: elsewhere })];
    expect(marketplaceCheck(sources, { source: github, trusted: new Set([github.key]) }, remove)).toEqual({
      name: "marketplace",
      ok: false,
      detail: `${elsewhere}, which is neither chhoumann/orca-pstack nor --source`,
      fix: `if you trust it, rerun with --source ${elsewhere}; otherwise ${remove}, then ${FIX}`,
    });
    const local = parseSource(elsewhere, "/home/u");
    expect(marketplaceCheck(sources, { source: local, trusted: new Set([github.key, local.key]) }, remove)).toEqual({
      name: "marketplace",
      ok: true,
      detail: elsewhere,
    });
  });

  test("on chhoumann/orca-pstack, with another --source, only warns, with the commands that switch it", () => {
    const sources = [codexSource({ source_type: "git", source: "https://github.com/chhoumann/orca-pstack.git" })];
    expect(marketplaceCheck(sources, { source: fork, trusted: new Set([github.key, fork.key]) }, remove)).toEqual({
      name: "marketplace",
      ok: false,
      warn: true,
      detail: "https://github.com/chhoumann/orca-pstack.git, not --source someone/orca-pstack",
      fix: `to install from someone/orca-pstack, ${remove}, then rerun \`npx -y github:someone/orca-pstack install --source someone/orca-pstack\``,
    });
  });

  // Anyone on the network path can answer a cleartext fetch with other code.
  test("a cleartext http:// URL to chhoumann/orca-pstack is another source, so nothing installs from it", () => {
    const http = "http://github.com/chhoumann/orca-pstack.git";
    expect(parseSource(http, "/home/u").key).not.toBe(github.key);
    expect(marketplaceCheck([codexSource({ source_type: "git", source: http })], { source: github, trusted: new Set([github.key]) }, remove)).toEqual({
      name: "marketplace",
      ok: false,
      detail: `${http}, which is neither chhoumann/orca-pstack nor --source`,
      fix: `if you trust it, rerun with --source ${http}; otherwise ${remove}, then ${FIX}`,
    });
  });
});

describe("--source", () => {
  test("reads owner/repo as GitHub even where that relative directory exists, and a URL to the same repository as the same source", () => {
    const cwd = join(home, "cwd");
    mkdirSync(join(cwd, HOME_REPO), { recursive: true });
    const r = spawnSync(process.execPath, [cli, "doctor", "--source", HOME_REPO, "--json"], {
      cwd,
      env: { HOME: home, PATH: fakeBin(join(home, "bin")), ORCA_CLI_COMMAND: "/nonexistent/orca" },
      encoding: "utf8",
    });
    expect({ status: r.status, stderr: r.stderr, source: r.status === 0 && JSON.parse(r.stdout).source }).toEqual({
      status: 0,
      stderr: "",
      source: HOME_REPO,
    });
    const github = parseSource(HOME_REPO, "/home/u");
    expect(parseSource("git@github.com:ChHoumann/orca-pstack.git", "/home/u").key).toBe(github.key);
    expect(parseSource("https://github.com/chhoumann/orca-pstack", "/home/u").key).toBe(github.key);
    expect(() => parseSource("./missing", cwd)).toThrow("--source ./missing: not owner/repo, a Git URL, or an existing directory");
  });

  test("is in every fix doctor prints", () => {
    const bin = fakeBin(join(home, "bin"), "claude", "agy");
    const fixes = (source) => {
      const r = spawnSync(process.execPath, [cli, "doctor", "--source", source, "--json"], {
        cwd: home,
        env: { HOME: home, PATH: bin, ORCA_CLI_COMMAND: "/nonexistent/orca" },
        encoding: "utf8",
      });
      const { homes } = JSON.parse(r.stdout);
      return homes.flatMap((row) => row.checks.filter((c) => !c.ok && !c.warn).map((c) => `${row.harness} ${c.name}: ${c.fix}`));
    };
    const local = resolve(root);
    const fromDir = `rerun \`npx -y github:chhoumann/orca-pstack install --source ${local}\``;
    expect(fixes(local)).toEqual([`claude installed: ${fromDir}`, `antigravity installed: ${fromDir}`]);

    // A folder whose path a shell would split, quoted so it reads back whole.
    const spaced = join(home, "plugin source's copy");
    for (const path of ["plugins", "tools"]) cpSync(join(root, path), join(spaced, path), { recursive: true, filter: (src) => !src.includes("node_modules") });
    const [fix] = fixes(spaced);
    const word = fix.match(/--source (.*)`$/)[1];
    expect(word).toBe(`'${spaced.replace("'", "'\\''")}'`);
    expect(spawnSync("sh", ["-c", `printf %s ${word}`], { encoding: "utf8" }).stdout).toBe(spaced);
  });

  test("the text report shortens the home folder only where a path starts with it", () => {
    const user = join(home, "ho/me");
    const claudeDir = join(home, "ho/meadow/p");
    mkdirSync(user, { recursive: true });
    const r = spawnSync(process.execPath, [cli, "doctor", "--source", root, "--claude-dir", claudeDir], {
      cwd: home,
      env: { HOME: user, PATH: fakeBin(join(home, "bin"), "claude"), ORCA_CLI_COMMAND: "/nonexistent/orca" },
      encoding: "utf8",
    });
    expect(r.stdout).toContain(`Claude Code  ${claudeDir}\n`);
    expect(r.stdout).toContain(`CLAUDE_CODE_PLUGIN_DIRS=${claudeDir}  `);
    expect(r.stdout).toContain("Model sheet  ~/.config/orca-pstack/models.md\n");
  });

  // The copies come from this package, so a run that named another
  // repository would give Codex one plugin and every other agent another.
  test("a remote --source other than the installer's own repository installs nothing, and names what to run", () => {
    const bin = fakeBin(join(home, "bin"), "claude");
    const run = (source) => {
      const r = spawnSync(process.execPath, [cli, "install", "--source", source, "--json"], {
        cwd: home,
        env: { HOME: home, PATH: bin, ORCA_CLI_COMMAND: "/nonexistent/orca" },
        encoding: "utf8",
      });
      return { status: r.status, stdout: r.status === 2 ? r.stdout : "", stderr: r.stderr };
    };
    const refused = (source, then) => ({
      status: 2,
      stdout: "",
      stderr: `orca-pstack: --source ${source} is not chhoumann/orca-pstack, where this installer comes from, and the installer copies its own plugin into Claude Code, Antigravity, and OpenCode; ${then}\n`,
    });
    expect(run("someone/orca-pstack")).toEqual(refused("someone/orca-pstack", "run its own installer, `npx -y github:someone/orca-pstack install`"));
    expect(run("https://git.example.test/orca-pstack.git")).toEqual(refused("https://git.example.test/orca-pstack.git", "clone it, then pass that folder as --source"));
    expect(existsSync(join(home, ".local"))).toBe(false);
    // Another spelling of the installer's own repository is that repository.
    expect(run("git@github.com:chhoumann/orca-pstack.git")).toEqual({ status: 0, stdout: "", stderr: "" });
  });

  // CONTRIBUTING asks a bug report for doctor's output, and a Git URL can
  // carry a token in its user name, password, query, or fragment.
  test("doctor prints a URL without its credentials, query, or fragment, in text and in JSON", () => {
    const source = "https://user:SECRET1@git.example.test/orca-pstack.git?token=SECRET2#SECRET3";
    for (const json of [false, true]) {
      const r = spawnSync(process.execPath, [cli, "doctor", "--source", source, ...(json ? ["--json"] : [])], {
        cwd: home,
        env: { HOME: home, PATH: fakeBin(join(home, "bin"), "claude"), ORCA_CLI_COMMAND: "/nonexistent/orca" },
        encoding: "utf8",
      });
      const shown = r.stdout + r.stderr;
      expect(shown.match(/SECRET\d/g), `--json ${json}`).toBeNull();
      expect(shown).toContain("https://git.example.test/orca-pstack.git");
    }
  });

  // A checkout that links its plugins/pstack in from where the plugin is kept.
  test("a directory whose plugins/pstack is a link installs real copies, and nothing is written into the linked plugin", () => {
    const bin = fakeBin(join(home, "bin"), "claude", "agy", "opencode");
    const plugin = join(home, "kept/pstack");
    cpSync(pluginRoot, plugin, { recursive: true });
    const source = join(home, "source");
    cpSync(join(root, "tools/frozen-hooks.json"), join(source, "tools/frozen-hooks.json"));
    mkdirSync(join(source, "plugins"));
    symlinkSync(plugin, join(source, "plugins/pstack"));
    const devinHooks = readFileSync(join(plugin, "hooks.json"), "utf8");
    const r = spawnSync(process.execPath, [cli, "install", "--source", source, "--json"], {
      cwd: home,
      env: { HOME: home, PATH: bin, ORCA_CLI_COMMAND: "/nonexistent/orca" },
      encoding: "utf8",
    });
    const failed = JSON.parse(r.stdout).homes.flatMap((row) => row.checks.filter((c) => !c.ok && !c.warn).map((c) => `${row.harness} ${c.name}: ${c.detail}`));
    expect(failed).toEqual([]);
    const copies = [join(home, ".local/share/orca-pstack/plugin"), join(home, ".local/share/orca-pstack/agy/.agents/plugins/orca-pstack"), join(home, ".local/share/orca-pstack/opencode")];
    expect(copies.filter((path) => lstatSync(path).isSymbolicLink())).toEqual([]);
    expect(readFileSync(join(plugin, "hooks.json"), "utf8")).toBe(devinHooks);
  });

  // The Antigravity copy's hooks.json is the file the installer writes into
  // each copy, so a link there would take the write outside the plugin.
  test("a directory whose plugin holds a symlink installs nothing, and writes nothing through it", () => {
    const bin = fakeBin(join(home, "bin"), "agy");
    const run = (source) =>
      spawnSync(process.execPath, [cli, "install", "--source", source, "--json"], {
        cwd: home,
        env: { HOME: home, PATH: bin, ORCA_CLI_COMMAND: "/nonexistent/orca" },
        encoding: "utf8",
      });
    expect(run(root).status).toBe(0);
    const copy = join(home, ".local/share/orca-pstack/agy/.agents/plugins/orca-pstack");
    const installed = readFileSync(join(copy, "hooks.json"), "utf8");

    const source = join(home, "source");
    for (const path of ["plugins", "tools"]) cpSync(join(root, path), join(source, path), { recursive: true, filter: (src) => !src.includes("node_modules") });
    const sentinel = join(home, "outside.json");
    writeFileSync(sentinel, "not the plugin's\n");
    rmSync(join(source, "plugins/pstack/hooks.json"));
    symlinkSync(sentinel, join(source, "plugins/pstack/hooks.json"));
    const r = run(source);
    expect({ status: r.status, stdout: r.stdout, stderr: r.stderr }).toEqual({
      status: 2,
      stdout: "",
      stderr: `orca-pstack: ${join(source, "plugins/pstack/hooks.json")} is a symlink or a special file, and a plugin the installer copies holds only files and folders\n`,
    });
    expect(readFileSync(sentinel, "utf8")).toBe("not the plugin's\n");
    expect(readFileSync(join(copy, "hooks.json"), "utf8")).toBe(installed);
  });
});

// The check the installer makes before it trusts a Codex hook, whose hash
// covers every file in the plugin.
describe("treeDiff", () => {
  test("names the first entry one folder lacks, or whose kind, execute bit, or bytes differ, and nothing for a copy", () => {
    const release = join(home, "release");
    mkdirSync(join(release, "hooks"), { recursive: true });
    writeFileSync(join(release, "hooks/session-start.sh"), "#!/bin/sh\n", { mode: 0o755 });
    writeFileSync(join(release, "README.md"), "readme\n");
    const copy = (name, damage) => {
      const dir = join(home, name);
      cpSync(release, dir, { recursive: true });
      damage?.(dir);
      return treeDiff(dir, release);
    };
    expect(copy("same")).toBeNull();
    expect(copy("changed", (dir) => writeFileSync(join(dir, "hooks/session-start.sh"), "#!/bin/sh\necho changed\n"))).toBe("hooks/session-start.sh");
    expect(copy("extra", (dir) => writeFileSync(join(dir, "hooks/extra.sh"), "\n"))).toBe("hooks/extra.sh");
    expect(copy("missing", (dir) => rmSync(join(dir, "README.md")))).toBe("README.md");
    expect(copy("mode", (dir) => chmodSync(join(dir, "hooks/session-start.sh"), 0o644))).toBe("hooks/session-start.sh");
    expect(
      copy("link", (dir) => {
        rmSync(join(dir, "README.md"));
        symlinkSync(join(release, "README.md"), join(dir, "README.md"));
      }),
    ).toBe("README.md");
  });
});

// npx run inside a project puts that project's node_modules/.bin on PATH.
describe("the CLIs the installer starts", () => {
  test("come from the user's own PATH, never a project's node_modules/.bin or a relative entry, and skip a folder or a file that cannot run", () => {
    const script = (dir, body) => {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "codex"), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    };
    const project = join(home, "project");
    script(join(project, "node_modules/.bin"), "echo project");
    script(join(project, "bin"), "echo relative");
    mkdirSync(join(home, "folder/codex"), { recursive: true });
    script(join(home, "not-runnable"), "echo not-runnable");
    chmodSync(join(home, "not-runnable/codex"), 0o644);
    script(join(home, "user-bin"), 'printf %s "$PATH"');
    const PATH = [join(project, "node_modules/.bin"), "bin", join(home, "folder"), join(home, "not-runnable"), join(home, "user-bin")].join(":");
    const common = JSON.stringify(join(root, "tools/install/common.mjs"));
    const r = spawnSync(
      process.execPath,
      ["--input-type=module", "-e", `import { resolveCli, runCli } from ${common}; console.log(JSON.stringify({ found: resolveCli("codex"), path: runCli("codex", []) }));`],
      { cwd: project, env: { HOME: home, PATH }, encoding: "utf8" },
    );
    expect(r.stderr).toBe("");
    expect(JSON.parse(r.stdout)).toEqual({ found: join(home, "user-bin/codex"), path: [join(home, "folder"), join(home, "not-runnable"), join(home, "user-bin")].join(":") });
  });
});

describe("codex app-server output that is not JSON-RPC", () => {
  test("fails the request instead of crashing the run", async () => {
    const bin = join(home, "codex");
    writeFileSync(bin, "#!/bin/sh\necho 'token sk-live-123 expired'\nexec cat >/dev/null\n");
    chmodSync(bin, 0o755);
    await expect(AppServer.start({ dir: home, bin })).rejects.toThrow(new Error("codex app-server printed a line that is not JSON-RPC"));
  });
});

test("codex app-server never rescans earlier chunks for a newline", async () => {
  // Feed exact read boundaries. Count characters searched instead of timing a
  // large reply, so a busy runner cannot change the result.
  const server = new AppServer({ dir: home, bin: "sh" }, ["-c", "cat >/dev/null"]);
  const listed = server.request("plugin/list", {});
  const chunks = ['{"id":1,"result":"', "first", ' last"}\n{"method":"do', 'ne"}\n'];
  const indexOf = String.prototype.indexOf;
  let searched = 0;
  try {
    String.prototype.indexOf = function (needle, start = 0) {
      const end = indexOf.call(this, needle, start);
      if (needle === "\n") searched += (end < 0 ? this.length : end + 1) - start;
      return end;
    };
    for (const chunk of chunks) server.proc.stdout.emit("data", chunk);
  } finally {
    String.prototype.indexOf = indexOf;
    server.close();
  }
  expect(await listed).toBe("first last");
  expect(server.notifications).toEqual([{ method: "done" }]);
  expect(searched, "newline search revisited earlier chunks").toBe(chunks.join("").length);
});

// A home or plugin path can hold any character, and a pipe can split a
// character's bytes across two reads.
describe("a codex app-server reply split inside a character", () => {
  test("reads back whole", async () => {
    const bin = join(home, "codex");
    writeFileSync(
      bin,
      `#!/usr/bin/env node
let buffer = "";
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let newline;
  while ((newline = buffer.indexOf("\\n")) >= 0) {
    const message = JSON.parse(buffer.slice(0, newline));
    buffer = buffer.slice(newline + 1);
    if (message.id === undefined) continue;
    const reply = Buffer.from(JSON.stringify({ id: message.id, result: { path: "/home/jöhn" } }) + "\\n");
    const cut = reply.indexOf(0xc3) + 1;
    process.stdout.write(reply.subarray(0, cut));
    setTimeout(() => process.stdout.write(reply.subarray(cut)), 100);
  }
});
`,
    );
    chmodSync(bin, 0o755);
    const server = await AppServer.start({ dir: home, bin });
    try {
      expect(await server.request("config/read", {})).toEqual({ path: "/home/jöhn" });
    } finally {
      server.close();
    }
  });
});

// Codex answers plugin/list only once it has read every marketplace, which
// took 56 and 83 seconds on a host with large ones (measured).
describe("a codex app-server that answers slowly", () => {
  test("is waited for, however long it takes", async () => {
    const go = join(home, "go");
    const bin = join(home, "codex");
    writeFileSync(
      bin,
      `#!/usr/bin/env node
const { existsSync } = require("node:fs");
let buffer = "";
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let newline;
  while ((newline = buffer.indexOf("\\n")) >= 0) {
    const message = JSON.parse(buffer.slice(0, newline));
    buffer = buffer.slice(newline + 1);
    if (message.id === undefined) continue;
    const reply = () => process.stdout.write(JSON.stringify({ id: message.id, result: { method: message.method } }) + "\\n");
    if (message.method === "initialize") reply();
    else {
      const wait = setInterval(() => existsSync(${JSON.stringify(go)}) && (clearInterval(wait), reply()), 20);
    }
  }
});
`,
    );
    chmodSync(bin, 0o755);
    const server = await AppServer.start({ dir: home, bin });
    try {
      jest.useFakeTimers();
      const listed = server.request("plugin/list", {});
      jest.advanceTimersByTime(10 * 60_000);
      jest.useRealTimers();
      writeFileSync(go, "");
      expect(await listed.catch((err) => err.message)).toEqual({ method: "plugin/list" });
    } finally {
      jest.useRealTimers();
      server.close();
    }
  });
});

describe("doctor's check of a Codex marketplace's pin", () => {
  test("passes on this release's tag, and on a local directory, which has no tag", () => {
    const git = { source_type: "git", source: "https://github.com/chhoumann/orca-pstack.git" };
    const pin = (marketplace) => pinCheck(marketplace, "v0.2.0", FIX);
    expect(pin({ ...git, ref: "v0.2.0" })).toEqual({ name: "marketplace pin", ok: true, detail: "v0.2.0" });
    expect(pin({ source_type: "local", source: "/src/orca-pstack" })).toEqual({
      name: "marketplace pin",
      ok: true,
      detail: "none, since a local directory has no tag",
    });
    expect([git, { ...git, ref: "v0.1.0" }, { ...git, ref: "main" }, undefined].map(pin)).toEqual(
      ["none, expected v0.2.0", "v0.1.0, expected v0.2.0", "main, expected v0.2.0", "no marketplace"].map((detail) => ({
        name: "marketplace pin",
        ok: false,
        detail,
        fix: FIX,
      })),
    );
  });
});

// Doctor reads the plugin through an app-server started with Orca's override,
// so an installed plugin that is still off there is off in a config layer
// above the override, such as an admin's managed_config.toml. No rerun of
// the installer writes that layer.
describe("doctor's check that the Codex plugin loads with Orca's override", () => {
  test("says to rerun only when the plugin is not installed, and otherwise names the config above the override", () => {
    expect(loadsCheck({ installed: true, enabled: true }, FIX)).toEqual({ name: "loads with Orca's override", ok: true, detail: "yes" });
    expect(loadsCheck({ installed: false, enabled: false }, FIX)).toEqual({ name: "loads with Orca's override", ok: false, detail: "no", fix: FIX });
    expect(loadsCheck({ installed: true, enabled: false }, FIX).fix).toBe(
      "a Codex config above Orca's override, such as an admin-managed /etc/codex/managed_config.toml, turns it off, " +
        'and rerunning the installer cannot change that; turn plugins."orca-pstack@orca-pstack" on there, or ask its admin to',
    );
  });
});

describe("npxOrigin", () => {
  const npxCache = (spec) => {
    const dir = join(home, "npx", String(Math.random()).slice(2));
    const packageRoot = join(dir, "node_modules/orca-pstack");
    mkdirSync(packageRoot, { recursive: true });
    if (spec !== undefined) writeFileSync(join(dir, "package.json"), JSON.stringify({ dependencies: { "orca-pstack": spec }, _npx: { packages: [spec] } }));
    return packageRoot;
  };

  test("names the GitHub repository npx fetched, with or without a ref", () => {
    expect(npxOrigin(npxCache("github:someone/orca-pstack"))).toBe("someone/orca-pstack");
    expect(npxOrigin(npxCache("github:someone/orca-pstack#v0.1.0"))).toBe("someone/orca-pstack");
    expect(npxOrigin(npxCache("chhoumann/orca-pstack"))).toBe("chhoumann/orca-pstack");
    expect(npxOrigin(npxCache("git+https://github.com/someone/orca-pstack.git"))).toBe("someone/orca-pstack");
    expect(npxOrigin(npxCache("git+ssh://git@github.com/someone/orca-pstack.git#v0.1.0"))).toBe("someone/orca-pstack");
  });

  test("names nothing for a checkout, a registry spec, or a cache without a record", () => {
    expect(npxOrigin(root)).toBeUndefined();
    expect(npxOrigin(npxCache("^0.1.0"))).toBeUndefined();
    expect(npxOrigin(npxCache("git+https://example.com/x/orca-pstack.git"))).toBeUndefined();
    expect(npxOrigin(npxCache(undefined))).toBeUndefined();
  });

  test("a fork's installer defaults --source to that fork", () => {
    const packageRoot = npxCache("github:someone/orca-pstack");
    for (const path of ["tools", "plugins"]) {
      cpSync(join(root, path), join(packageRoot, path), { recursive: true, filter: (src) => !src.includes("node_modules") });
    }
    const r = spawnSync(process.execPath, [join(packageRoot, "tools/install.mjs"), "doctor", "--json"], {
      cwd: home,
      env: { HOME: home, PATH: fakeBin(join(home, "bin")), ORCA_CLI_COMMAND: "/nonexistent/orca" },
      encoding: "utf8",
    });
    expect(JSON.parse(r.stdout).source).toBe("someone/orca-pstack");
  });
});

// Orca's Codex chats run on Codex homes in Orca's data folder, which Orca's
// server and CLI find the same way (Orca 1.4.304).
describe("Orca's own Codex homes", () => {
  test("live in ORCA_USER_DATA_PATH, else the platform's app data folder", () => {
    expect(orcaDataDir({ ORCA_USER_DATA_PATH: "/data/orca" }, "/h", "linux")).toBe("/data/orca");
    expect(orcaDataDir({}, "/h", "linux")).toBe("/h/.config/orca");
    expect(orcaDataDir({ XDG_CONFIG_HOME: "/x" }, "/h", "linux")).toBe("/x/orca");
    expect(orcaDataDir({}, "/h", "darwin")).toBe("/h/Library/Application Support/orca");
    expect(orcaDataDir({ APPDATA: "C:/Users/u/AppData/Roaming" }, "/h", "win32")).toBe("C:/Users/u/AppData/Roaming/orca");
  });

  test("are the system account's and each added account's, where Orca has made them", () => {
    const data = join(home, "orca");
    expect(orcaCodexHomes({ ORCA_USER_DATA_PATH: data }, home)).toEqual([]);
    for (const dir of ["codex-runtime-home/home", "codex-accounts/a1/home", "codex-accounts/a2/home"]) {
      mkdirSync(join(data, dir), { recursive: true });
      writeFileSync(join(data, dir, "config.toml"), "");
    }
    mkdirSync(join(data, "codex-accounts/half-made/home"), { recursive: true });
    expect(orcaCodexHomes({ ORCA_USER_DATA_PATH: data }, home).sort()).toEqual(
      ["codex-accounts/a1/home", "codex-accounts/a2/home", "codex-runtime-home/home"].map((dir) => join(data, dir)),
    );
  });

  // A run aimed at a throwaway home, from an Orca terminal, which sets
  // ORCA_USER_DATA_PATH.
  test("are left alone when --codex-home names the homes to use", () => {
    const data = join(home, "orca-data");
    const orcaHome = join(data, "codex-runtime-home/home");
    mkdirSync(orcaHome, { recursive: true });
    writeFileSync(join(orcaHome, "config.toml"), "");
    const codexRows = (...args) => {
      const r = spawnSync(process.execPath, [cli, "doctor", "--source", root, ...args, "--json"], {
        cwd: home,
        env: { HOME: home, PATH: fakeBin(join(home, "bin"), "codex"), ORCA_USER_DATA_PATH: data, ORCA_CLI_COMMAND: "/nonexistent/orca" },
        encoding: "utf8",
      });
      return JSON.parse(r.stdout).homes.filter((row) => row.harness === "codex").map((row) => row.dir);
    };
    expect(codexRows()).toEqual([join(home, ".codex"), orcaHome]);
    expect(codexRows("--codex-home", join(home, "throwaway"))).toEqual([join(home, "throwaway")]);
  });
});

// An Orca chat exports ORCA_USER_DATA_PATH, and its Codex chats CODEX_HOME, so
// a run that changes only HOME still holds the way to the account's real
// folders. Here `real` stands for those folders, and each codex started is
// recorded by the home it was started on.
describe("a HOME that is not the account's own", () => {
  const codex = (dir) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "config.toml"), "");
    return dir;
  };
  const real = (...path) => join(home, "real", ...path);
  const own = (...path) => join(home, "throwaway", ...path);
  const env = (extra) => {
    const bin = fakeBin(join(home, "bin"), "opencode");
    writeFileSync(join(bin, "codex"), `#!/bin/sh\necho "$CODEX_HOME" >> '${join(home, "started")}'\nexit 1\n`, { mode: 0o755 });
    mkdirSync(own(), { recursive: true });
    return { HOME: own(), PATH: bin, ORCA_CLI_COMMAND: "/nonexistent/orca", ...extra };
  };
  const started = () => (existsSync(join(home, "started")) ? [...new Set(readFileSync(join(home, "started"), "utf8").split("\n").filter(Boolean))] : []);
  const install = (command, extra, ...args) =>
    spawnSync(process.execPath, [cli, command, "--source", root, ...args], { cwd: home, env: env(extra), encoding: "utf8" });
  const NOTE = "This run's home folder is not your account's, so what lies outside it was left alone. To include a folder, name it: ";

  const COMMANDS = ["install", "update", "enable", "doctor", "status", "disable"];

  test.each(COMMANDS)("%s leaves Orca's Codex homes outside it alone, and says how to include them", (command) => {
    const orcaHome = codex(real("orca/codex-runtime-home/home"));
    const account = codex(real("orca/codex-accounts/a1/home"));
    codex(own(".codex"));
    for (const extra of [{ ORCA_USER_DATA_PATH: real("orca") }, ...(process.platform === "linux" ? [{ XDG_CONFIG_HOME: real() }] : [])]) {
      const r = install(command, extra);
      expect(started().filter((dir) => dir.startsWith(real())), `${command} ran codex on a real home`).toEqual([]);
      expect(r.stdout).toContain(`${NOTE}--codex-home ${orcaHome}, --codex-home ${account}`);
      expect(r.stdout.split("\n").filter((line) => line.startsWith(NOTE))).toHaveLength(1);
    }
  });

  test.each(COMMANDS)("%s leaves an inherited CODEX_HOME outside it alone", (command) => {
    const inherited = codex(real("orca/codex-runtime-home/home"));
    const r = install(command, { CODEX_HOME: inherited });
    expect(started(), `${command} ran codex on a real home`).toEqual([]);
    expect(r.stdout).toContain(`${NOTE}--codex-home ${inherited}`);
  });

  test("update leaves the OpenCode folder XDG_CONFIG_HOME names outside it alone, unless --opencode-config names it", () => {
    const dir = real("opencode");
    const entry = join(dir, "plugins/orca-pstack.js");
    mkdirSync(dirname(entry), { recursive: true });
    writeFileSync(entry, `export { default } from ${JSON.stringify(pathToFileURL(join(dir, "orca-pstack/hooks/opencode.mjs")).href)};\n`);
    const r = install("update", { XDG_CONFIG_HOME: real() });
    expect(existsSync(entry), "update removed a file from the real OpenCode folder").toBe(true);
    expect(r.stdout).toContain(`${NOTE}--opencode-config ${dir}`);

    expect(install("update", { XDG_CONFIG_HOME: real() }, "--opencode-config", dir).stdout).not.toContain(NOTE);
    expect(existsSync(entry)).toBe(false);
  });

  test("still uses the Codex homes inside it, through a link too, and any --codex-home", () => {
    const orcaHome = codex(own("orca/codex-runtime-home/home"));
    codex(own(".codex"));
    symlinkSync(own(), join(home, "link"));
    const linked = join(home, "link/orca");
    expect(install("doctor", { ORCA_USER_DATA_PATH: linked }).stdout).not.toContain(NOTE);
    expect(started()).toEqual([own(".codex"), join(linked, "codex-runtime-home/home")]);

    const named = codex(real("orca/codex-runtime-home/home"));
    rmSync(join(home, "started"));
    expect(install("doctor", { ORCA_USER_DATA_PATH: real("orca") }, "--codex-home", named, "--codex-home", orcaHome).stdout).not.toContain(NOTE);
    expect(started()).toEqual([named, orcaHome]);
  });

  // No test may run on the account's own home, so this names a fake one as it.
  // null is a user without an account entry, as a container can run.
  test("the account's own HOME, spelled through a link or not, and one that cannot be compared, still reach Orca's homes outside it", () => {
    const orcaHome = codex(real("orca/codex-runtime-home/home"));
    codex(own(".codex"));
    symlinkSync(own(), join(home, "link"));
    const script =
      `import { run } from ${JSON.stringify(pathToFileURL(cli).href)};\n` +
      "const [home, account] = JSON.parse(process.env.HOMES);\n" +
      `const { report } = await run(["doctor", "--source", ${JSON.stringify(root)}], process.env, home, account);\n` +
      "console.log(JSON.stringify(report.homes.filter((row) => row.harness === 'codex').map((row) => row.dir)));\n";
    writeFileSync(join(home, "run.mjs"), script);
    for (const [at, account] of [[own(), own()], [own(), join(home, "link")], [join(home, "link"), own()], [own(), null]]) {
      const r = spawnSync(process.execPath, [join(home, "run.mjs")], {
        cwd: home,
        env: env({ HOMES: JSON.stringify([at, account]), ORCA_USER_DATA_PATH: real("orca") }),
        encoding: "utf8",
      });
      expect(JSON.parse(r.stdout), `HOME ${at}, account ${account}`).toEqual([join(at, ".codex"), orcaHome]);
    }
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
    expect(r.stdout).toContain("warn  CLI: opencode or opencode2 not found, so this was skipped");
    expect(r.stdout).toContain("Claude Code, Environment: CLAUDE_CODE_PLUGIN_DIRS=~/.local/share/orca-pstack/plugin");
    expect(r.status).toBe(0);
    expect(existsSync(join(home, ".local"))).toBe(false);
  });

  // A checkout leaves a dropped skill's folder behind when it holds an ignored
  // file, such as Finder's .DS_Store, so a --source checkout can have one.
  test("install from a --source whose skills/ holds a folder with no SKILL.md installs the real skills", () => {
    const bin = fakeBin(join(home, "bin"), "claude");
    const source = join(home, "checkout");
    cpSync(join(root, "plugins"), join(source, "plugins"), { recursive: true });
    cpSync(join(root, "tools/frozen-hooks.json"), join(source, "tools/frozen-hooks.json"));
    mkdirSync(join(source, "plugins/pstack/skills/dropped-skill"));
    writeFileSync(join(source, "plugins/pstack/skills/dropped-skill/.DS_Store"), "");
    const r = spawnSync(process.execPath, [cli, "install", "--source", source, "--json"], {
      cwd: home,
      env: { HOME: home, PATH: bin, ORCA_CLI_COMMAND: "/nonexistent/orca" },
      encoding: "utf8",
    });
    expect({ status: r.status, stderr: r.stderr }).toEqual({ status: 0, stderr: "" });
    const claude = JSON.parse(r.stdout).homes.find((row) => row.harness === "claude");
    expect(claude.checks).toEqual([
      { name: "installed", ok: true, detail: version },
      { name: "no plain copies of plugin skills", ok: true, detail: "none" },
    ]);
  });

  // Orca's Linux packages install its CLI as orca-ide. Only Orca's own
  // sessions get an `orca` and ORCA_CLI_COMMAND.
  test("doctor in a plain terminal finds a running Orca by orca-ide, the name its Linux packages install", () => {
    const bin = join(home, "bin");
    mkdirSync(bin);
    writeFileSync(join(bin, "orca-ide"), `#!/bin/sh\n[ "$*" = "status --json" ] && echo '{"result":{"runtime":{"state":"ready"}}}'\n`, { mode: 0o755 });
    const r = spawnSync(process.execPath, [cli, "doctor", "--source", root, "--json"], {
      cwd: home,
      env: { HOME: home, PATH: `${bin}:/usr/bin:/bin` },
      encoding: "utf8",
    });
    expect(JSON.parse(r.stdout).orca.checks[0]).toMatchObject({ name: "Orca", ok: true, detail: "runtime ready" });
  });

  // install never replaces a folder it cannot tell is its own copy, so install
  // and doctor must say to move one, and install must succeed once the user has.
  test("install's and doctor's fix for a folder that is not an orca-pstack copy is to move it, which lets install succeed", () => {
    const bin = fakeBin(join(home, "bin"), "claude", "agy");
    const folders = { claude: join(home, ".local/share/orca-pstack/plugin"), antigravity: join(home, ".local/share/orca-pstack/agy/.agents/plugins/orca-pstack") };
    for (const dir of Object.values(folders)) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "notes.md"), "mine\n");
    }
    const run = (command) => {
      const r = spawnSync(process.execPath, [cli, command, "--source", root, "--json"], {
        cwd: home,
        env: { HOME: home, PATH: bin, ORCA_CLI_COMMAND: "/nonexistent/orca" },
        encoding: "utf8",
      });
      return JSON.parse(r.stdout).homes;
    };
    const checks = (homes, harness) => homes.find((h) => h.harness === harness).checks;
    const installed = (homes, harness) => checks(homes, harness).find((c) => c.name === "installed");
    const move = `move it, then rerun \`npx -y github:chhoumann/orca-pstack install --source ${resolve(root)}\``;
    for (const command of ["install", "doctor"]) {
      const homes = run(command);
      for (const harness of Object.keys(folders)) {
        expect(checks(homes, harness).filter((c) => !c.ok).map((c) => c.fix), `${command}, ${harness}`).toEqual([move]);
      }
    }
    for (const [name, dir] of Object.entries(folders)) {
      expect(readFileSync(join(dir, "notes.md"), "utf8")).toBe("mine\n");
      renameSync(dir, join(home, `${name}.mine`));
    }
    run("install");
    const after = run("doctor");
    for (const harness of Object.keys(folders)) expect(installed(after, harness)).toEqual({ name: "installed", ok: true, detail: version });
  });

  // A newcomer can run doctor before install, with Codex on PATH but never
  // run, so no Codex home exists yet. Codex refuses to start on a CODEX_HOME
  // that does not exist, and doctor must not start it there.
  test("doctor on a Codex home that does not exist yet says it is not installed", () => {
    const bin = fakeBin(join(home, "bin"), "codex");
    const r = spawnSync(process.execPath, [cli, "doctor", "--source", root, "--json"], {
      cwd: home,
      env: { HOME: home, PATH: bin, ORCA_CLI_COMMAND: "/nonexistent/orca" },
      encoding: "utf8",
    });
    const codex = JSON.parse(r.stdout).homes.find((h) => h.harness === "codex");
    expect(codex.checks.filter((c) => !c.ok).map((c) => `${c.name}: ${c.detail}`)).toEqual([`installed: not installed, since ${join(home, ".codex")} does not exist`]);
    expect(existsSync(join(home, ".codex"))).toBe(false);
  });

  test("a bad command prints the usage and exits 2", () => {
    const r = spawnSync(process.execPath, [join(root, "tools/install.mjs"), "uninstall"], { encoding: "utf8", env: { HOME: home, PATH: "/usr/bin:/bin" } });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("usage: orca-pstack <install|update|doctor|disable|enable|status>");
  });

  // A link at a copy's path to a folder that is gone, such as a checkout the
  // user linked there and later deleted.
  test("install replaces a link at a copy's path whose target is gone, and leaves no temp copy beside it", () => {
    const bin = fakeBin(join(home, "bin"), "claude", "agy", "opencode");
    const copies = [join(home, ".local/share/orca-pstack/plugin"), join(home, ".local/share/orca-pstack/agy/.agents/plugins/orca-pstack"), join(home, ".local/share/orca-pstack/opencode")];
    for (const path of copies) {
      mkdirSync(dirname(path), { recursive: true });
      symlinkSync(join(home, "gone"), path);
    }
    const r = spawnSync(process.execPath, [cli, "install", "--source", root, "--json"], {
      cwd: home,
      env: { HOME: home, PATH: bin, ORCA_CLI_COMMAND: "/nonexistent/orca" },
      encoding: "utf8",
    });
    const failed = JSON.parse(r.stdout).homes.flatMap((row) => row.checks.filter((c) => !c.ok && !c.warn).map((c) => `${row.harness} ${c.name}: ${c.detail}`));
    expect(failed).toEqual([]);
    for (const path of copies) {
      expect(lstatSync(path).isDirectory()).toBe(true);
      expect(readdirSync(dirname(path)).filter((name) => name.endsWith(".orca-pstack.tmp"))).toEqual([]);
    }
  });
});

describe("Orca launch settings and the installer switch", () => {
  const data = () => join(home, ".local/share/orca-pstack");
  const globalPlugin = () => join(home, ".gemini/config/plugins/orca-pstack");
  const legacy = () => join(home, ".config/opencode/plugins/orca-pstack.js");
  const overlay = () => join(data(), "opencode.json");
  function run(verb, extra = {}, bins = ["claude", "agy", "opencode"]) {
    const env = { HOME: home, PATH: fakeBin(join(home, "bin-" + bins.join("-")), ...bins), ...extra };
    return spawnSync(process.execPath, [cli, verb, "--source", root], { cwd: home, env, encoding: "utf8" });
  }

  test("plain agy has no global plugin and Orca gets only the dedicated extra directory", () => {
    const result = run("install");
    expect(existsSync(globalPlugin()), "plain agy discovers every global plugin").toBe(false);
    expect(result.stdout).toContain("--add-dir ~/.local/share/orca-pstack/agy");
    expect(existsSync(join(data(), "agy/.agents/plugins/orca-pstack/hooks.json"))).toBe(true);
    expect(lstatSync(join(data(), "agy")).mode & 0o077).toBe(0);
  });

  test("disable retires marked remnants of an interrupted global agy swap", () => {
    const temp = join(dirname(globalPlugin()), ".orca-pstack.interrupted.orca-pstack.tmp");
    installClaude({ dir: temp }, context);
    const result = run("disable");
    expect(existsSync(temp), "plain agy discovers even hidden staging folders").toBe(false);
    expect(result.status).toBe(0);
  });

  test("Antigravity never follows a linked workspace into another directory", () => {
    const dir = join(data(), "agy");
    const other = join(home, "unrelated");
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    mkdirSync(other);
    symlinkSync(other, join(dir, ".agents"));
    for (const verb of ["install", "doctor", "disable"]) {
      expect(run(verb).status, `${verb} must refuse the workspace link`).toBe(1);
      expect(readdirSync(other)).toEqual([]);
    }
  });

  test("no global OpenCode loader remains, and both majors get the package through OPENCODE_CONFIG", () => {
    const result = run("install");
    expect(existsSync(legacy()), "OpenCode imports the global loader even with a silent hook").toBe(false);
    expect(result.stdout).toContain("OPENCODE_CONFIG=~/.local/share/orca-pstack/opencode.json");
    expect(JSON.parse(readFileSync(overlay())).plugin).toHaveLength(1);
  });

  function legacyCopies() {
    installClaude({ dir: globalPlugin() }, context);
    const copy = join(home, ".config/opencode/orca-pstack");
    installClaude({ dir: copy }, context);
    mkdirSync(dirname(legacy()), { recursive: true });
    writeFileSync(legacy(), `export { default } from "${pathToFileURL(join(copy, "hooks/opencode.mjs")).href}";\n`);
    return copy;
  }

  test("update retires the marked global copies and exact loader even after the CLIs leave PATH", () => {
    const copy = legacyCopies();
    expect(run("status", {}, []).status, "status must flag global discovery even with no CLI").toBe(1);
    expect(existsSync(globalPlugin())).toBe(true);
    expect(run("update", {}, []).status).toBe(0);
    for (const path of [globalPlugin(), legacy(), copy]) expect(existsSync(path), path).toBe(false);
  });

  test("disable and update leave inactive launch paths, enable restores the skills, and the sheet is independent", () => {
    const sheet = join(home, ".config/orca-pstack/models.md");
    mkdirSync(dirname(sheet), { recursive: true });
    writeFileSync(sheet, "session hook: off\n");
    expect(run("install").status).toBe(0);
    for (const verb of ["disable", "disable", "update", "status", "doctor"]) {
      const result = run(verb);
      expect(result.status, verb + " keeps Orca off").toBe(0);
      expect(result.stdout).toContain("Orca off");
      expect(readdirSync(join(data(), "plugin")), "0.4.0 must recognize the disabled slot").toEqual([".orca-pstack-install.json"]);
      expect(existsSync(join(data(), "agy/.agents/plugins/orca-pstack"))).toBe(false);
      expect(JSON.parse(readFileSync(overlay())).plugin).toBeUndefined();
      expect(readFileSync(sheet, "utf8")).toBe("session hook: off\n");
    }
    for (const verb of ["enable", "enable", "status"]) {
      const result = run(verb);
      expect(result.status).toBe(0);
      expect(result.stdout).toContain("Orca on");
      expect(result.stdout).toContain("session hook off");
      expect(JSON.parse(readFileSync(overlay())).plugin).toHaveLength(1);
      expect(existsSync(join(data(), "plugin/skills/poteto-mode/SKILL.md"))).toBe(true);
    }
  });

  test("the marker alone cannot hide a remaining install, including when a CLI is missing", () => {
    run("install");
    writeFileSync(join(data(), "off"), "");
    expect(run("status", {}, []).status, "partial disable is incomplete").toBe(1);
    expect(run("disable", {}, []).status).toBe(0);
    expect(run("status").status).toBe(0);
  });

  test("foreign loaders, global copies and overlays are reported and left alone", () => {
    mkdirSync(globalPlugin(), { recursive: true });
    mkdirSync(dirname(legacy()), { recursive: true });
    mkdirSync(data(), { recursive: true });
    for (const path of [legacy(), overlay()]) writeFileSync(path, "mine");
    for (const verb of ["disable", "update", "status", "enable"]) {
      expect(run(verb).status, verb + " fails on unknown ownership").toBe(1);
      expect(existsSync(globalPlugin())).toBe(true);
      for (const path of [legacy(), overlay()]) expect(readFileSync(path, "utf8")).toBe("mine");
    }
  });

  test("disable ignores extra files in the Antigravity workspace and preserves them", () => {
    run("install");
    const dir = join(data(), "agy");
    writeFileSync(join(dir, ".DS_Store"), "metadata");
    const result = run("disable");
    expect(existsSync(join(dir, ".agents/plugins/orca-pstack")), "agy still loads its extra plugin").toBe(false);
    expect(readFileSync(join(dir, ".DS_Store"), "utf8")).toBe("metadata");
    expect(result.status).toBe(0);
    expect(run("enable").status).toBe(0);
  });

  test("the switch edits only pstack's entry in a changed OpenCode config", () => {
    run("install");
    const config = () => JSON.parse(readFileSync(overlay()));
    const ours = config().plugin[0];
    writeFileSync(overlay(), JSON.stringify({ theme: "system", plugin: ["other", ours] }));
    const result = run("disable");
    expect(config().plugin, "OpenCode still imports pstack").toEqual(["other"]);
    expect(config().theme).toBe("system");
    expect(run("status").status, "the edited overlay must stay off on the next run").toBe(0);
    expect(result.status).toBe(0);
    expect(run("enable").status).toBe(0);
    expect(config()).toMatchObject({ theme: "system", plugin: ["other", ours] });
  });

  test("a linked data directory works through the switch", () => {
    run("install");
    const actual = join(home, "dotfiles");
    renameSync(data(), actual);
    symlinkSync(actual, data());
    expect(run("disable").status, "a data link must not block disable").toBe(0);
    expect(existsSync(join(actual, "plugin/skills"))).toBe(false);
    expect(run("enable").status).toBe(0);
    expect(lstatSync(data()).isSymbolicLink()).toBe(true);
  });

  test("a marker written with a newline still disables every target", () => {
    run("install");
    writeFileSync(join(data(), "off"), "\n");
    expect(run("disable").status, "off is a presence marker").toBe(0);
    expect(existsSync(join(data(), "plugin/skills"))).toBe(false);
    expect(run("status").stdout).toContain("Orca off");
    expect(run("enable").status).toBe(0);
  });

  test("disable leaves unused targets absent, and a missing overlay is already off", () => {
    run("disable", {}, []);
    expect(readdirSync(data()), "unused targets need no plugin folders or overlay").toEqual(["off"]);
    expect(run("status", {}, []).status).toBe(0);
  });

  test("a clean Codex uninstall leaves an empty marketplace parent, not an installed plugin", () => {
    mkdirSync(join(home, ".codex/plugins/cache/orca-pstack"), { recursive: true });
    expect(run("disable").status, "an empty cache parent does not require Codex").toBe(0);
    for (const verb of ["status", "doctor"]) expect(run(verb).status).toBe(0);
    mkdirSync(join(home, ".codex/plugins/cache/orca-pstack/orca-pstack"));
    expect(run("status").status).toBe(1);
  });

  test("doctor does not mistake a disabled Claude folder for a foreign plugin", () => {
    run("install");
    run("disable");
    run("enable", {}, []);
    const result = run("doctor", {}, ["claude"]);
    expect(result.stdout, "the disabled Claude slot is not a foreign plugin").toContain("FAIL  installed: not installed");
    expect(result.status).toBe(1);
    expect(run("install").status).toBe(0);
  });

  test("update tells users which settings restore the two retired global plugins", () => {
    legacyCopies();
    const result = run("update");
    expect(result.stdout, "an upgrade removes two working integrations").toContain("Antigravity and OpenCode have no pstack in Orca until");
    expect(result.stdout).toContain("--add-dir ~/.local/share/orca-pstack/agy");
    expect(result.stdout).toContain("OPENCODE_CONFIG=~/.local/share/orca-pstack/opencode.json");
    expect(result.stdout).not.toContain("Every check passes");
  });

  test("doctor names both legacy OpenCode paths in one pass", () => {
    legacyCopies();
    const out = run("doctor").stdout;
    expect(out).toContain("~/.config/opencode/plugins/orca-pstack.js");
    expect(out, "report the old copy too").toContain("~/.config/opencode/orca-pstack still present");
  });

  test("migration never deletes a global Antigravity copy through a linked plugins directory", () => {
    run("install");
    const outside = join(home, "outside");
    mkdirSync(dirname(dirname(globalPlugin())), { recursive: true });
    installClaude({ dir: join(outside, "orca-pstack") }, context);
    symlinkSync(outside, dirname(globalPlugin()));
    for (const verb of ["update", "disable"]) {
      const result = run(verb);
      expect(existsSync(join(outside, "orca-pstack")), "the link target belongs to another profile").toBe(true);
      expect(result.status).toBe(1);
    }
    expect(existsSync(join(data(), "agy/.agents/plugins/orca-pstack")), "a legacy link must not block private removal").toBe(false);
  });

  test("doctor accepts the Claude plugin directory with a trailing slash", () => {
    run("install");
    const chat = { ORCA_AGENT_SESSION_ID: "test", CLAUDE_CODE_ENTRYPOINT: "orca", CLAUDE_CODE_PLUGIN_DIRS: join(data(), "plugin") + "/" };
    expect(run("doctor", chat).status, "Claude loads the same folder with a slash").toBe(0);
  });

  test("doctor flags OpenCode exports in Claude", () => {
    run("install");
    const chat = { ORCA_AGENT_SESSION_ID: "test", CLAUDE_CODE_ENTRYPOINT: "orca", CLAUDE_CODE_PLUGIN_DIRS: join(data(), "plugin") };
    expect(run("doctor", { ...chat, OPENCODE_CONFIG: overlay() }).status, "OpenCode config leaked into Claude").toBe(1);
  });

  test.skipIf(process.platform !== "linux")("doctor checks only its own agy launch and accepts a trailing slash", () => {
    run("install");
    const agy = join(home, "agy");
    symlinkSync("/bin/sh", agy);
    const doctor = (env, args = []) => spawnSync(agy, ["-c", '"$NODE" "$CLI" doctor --source "$SOURCE"; exit $?', "acp", ...args], {
      env: { HOME: home, PATH: fakeBin(join(home, "clients"), "agy"), NODE: process.execPath, CLI: cli, SOURCE: root, ORCA_AGENT_SESSION_ID: "test", ...env },
      encoding: "utf8",
    });
    const chat = { ANTIGRAVITY_CONVERSATION_ID: "fixture" };
    expect(doctor(chat).status).toBe(1);
    expect(doctor(chat, ["--add-dir", join(data(), "agy") + "/"]).status, "agy accepts a trailing slash").toBe(0);
    expect(doctor({ OPENCODE_CLIENT: "acp", OPENCODE_CONFIG: overlay() }).status).toBe(0);
  });

  test("doctor flags shell exports and existing OpenCode config without printing its value", () => {
    run("install");
    for (const env of [{ OPENCODE_CONFIG: overlay() }, { CLAUDE_CODE_PLUGIN_DIRS: join(data(), "plugin") }, { OPENCODE_CONFIG: "/other/config.json" }]) {
      const result = run("doctor", env);
      expect(result.status, Object.keys(env)[0]).toBe(1);
      expect(result.stdout).not.toContain("/other/config.json");
    }
    expect(run("doctor", { ORCA_AGENT_SESSION_ID: "test", OPENCODE_CLIENT: "acp", OPENCODE_CONFIG: overlay() }).status).toBe(0);
    expect(run("doctor", { ORCA_AGENT_SESSION_ID: "test", OPENCODE_CLIENT: "acp" }).status).toBe(1);
  });
});
