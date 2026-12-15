// session-start.ps1 is Codex's, Antigravity's, and OpenCode's hook on Windows. It must gate
// on the same markers as session-start.sh, speak and stay silent in the same
// cases, and show the same sheet lines, so both write the same bytes. The parity check runs everywhere. The runs need PowerShell, so
// they run on CI's Windows job, or anywhere pwsh is installed.
import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { hooksFile as antigravityHooksFile } from "../tools/install/antigravity.mjs";
import { naming, sheetCases, withSheet, writeSheet } from "./session-hook-sheets.mjs";
import { PROCESS_TEST_TIMEOUT } from "./time-limit.mjs";

setDefaultTimeout(PROCESS_TEST_TIMEOUT);

const pluginRoot = fileURLToPath(new URL("../plugins/pstack/", import.meta.url));
const sh = readFileSync(join(pluginRoot, "hooks/session-start.sh"), "utf8");
const ps1 = readFileSync(join(pluginRoot, "hooks/session-start.ps1"), "utf8");
const context = readFileSync(join(pluginRoot, "hooks/session-start-context.md"), "utf8");
// OpenCode's text names each skill bare, as session-start.sh prints it.
const openCodeContext = context.replaceAll("orca-pstack:", "");

// The marker variables each gate names, with the exact value it compares
// against where it compares one.
const shMarkers = (gate) =>
  [...gate.matchAll(/\$\{([A-Z0-9_]+):-\}"?(?:\s*=\s*"?([^"\]]+?)"?\s*\])?/g)].map(([, name, value]) => (value ? `${name}=${value.trim()}` : name));
const psMarkers = (gate) => [...gate.matchAll(/\$env:([A-Z0-9_]+)(?:\s+-ceq\s+'([^']+)')?/g)].map(([, name, value]) => (value ? `${name}=${value}` : name));
const between = (text, from, to) => text.slice(text.indexOf(from), text.indexOf(to, text.indexOf(from)));

test("session-start.ps1 gates on exactly the markers session-start.sh gates on", () => {
  const shGate = new Set(shMarkers(between(sh, "in_t3() {", "speak=true")));
  const psGate = new Set(psMarkers(between(ps1, "function Test-InT3", "$speak =")));
  expect([...psGate].sort()).toEqual([...shGate].sort());
  expect([...psGate]).toContain("CODEX_INTERNAL_ORIGINATOR_OVERRIDE=T3 Code");
  expect([...psGate]).toContain("CLAUDE_CODE_ENTRYPOINT=t3-code");
  expect([...psGate].some((m) => m.startsWith("T3CODE_") && m !== "T3CODE_THREAD_ID")).toBe(false);
});

const powershell = ["pwsh", "powershell"].find((bin) => spawnSync(bin, ["-NoProfile", "-Command", "exit 0"]).status === 0);

// CI's Windows job sets this, so a runner without PowerShell fails instead of
// skipping every run below.
test.skipIf(process.env.PSTACK_REQUIRE_WINDOWS_HOOK !== "1")("PowerShell is available where CI requires it", () => {
  expect(powershell).toBeTruthy();
});

// The output names the sheet's path as `<sheet>`. `text` replaces the routing
// text in the fixture's copy of the hook files.
function runHook(runtime, env, { sheet, text } = {}) {
  const fixture = mkdtempSync(join(tmpdir(), "orca-pstack windows hook "));
  try {
    const plugin = join(fixture, "plugin with spaces");
    const profile = join(fixture, "user profile");
    const sheetPath = join(profile, ".config/orca-pstack/models.md");
    cpSync(join(pluginRoot, "hooks"), join(plugin, "hooks"), { recursive: true });
    if (text !== undefined) writeFileSync(join(plugin, "hooks/session-start-context.md"), text);
    mkdirSync(join(profile, ".config/orca-pstack"), { recursive: true });
    if (sheet !== undefined) writeSheet(sheetPath, sheet);
    const r = spawnSync(powershell, ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(plugin, "hooks/session-start.ps1"), ...(runtime === "codex" ? [] : [runtime])], {
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, USERPROFILE: profile, HOME: profile, ...env },
      encoding: "utf8",
    });
    return { status: r.status, stdout: naming(r.stdout, sheetPath) };
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
}

describe.skipIf(!powershell)("session-start.ps1 under PowerShell", () => {
  const ORCA = { ORCA_AGENT_SESSION_ID: "id", CLAUDE_CODE_ENTRYPOINT: "orca" };
  const json = (text = context) => JSON.stringify({ injectSteps: [{ systemMessage: { systemMessage: text } }] }) + "\n";

  test("an Orca session gets the routing text", () => {
    expect(runHook("codex", ORCA).stdout).toBe(context);
    expect(runHook("antigravity", ORCA).stdout).toBe(json());
  });

  // Written here rather than read from session-start-context.md, which the
  // other cases compare the hook with, so an emptied or cut routing text fails.
  test("an Orca session is told to enter poteto-mode and to delegate to Orca workers with fanout", () => {
    const routing = ["runs as an Orca worker on that role's sheet entry, started with poteto-mode's `scripts/fanout`", "An Orca worker is a leaf instead."];
    const texts = {
      codex: runHook("codex", ORCA).stdout,
      antigravity: JSON.parse(runHook("antigravity", ORCA).stdout).injectSteps[0].systemMessage.systemMessage,
      opencode: runHook("opencode", ORCA).stdout,
    };
    for (const [runtime, text] of Object.entries(texts)) {
      expect(text).toContain(runtime === "opencode" ? "Invoke the `poteto-mode` skill" : "Invoke the `orca-pstack:poteto-mode` skill");
      for (const line of routing) expect(text).toContain(line);
    }
  });

  test("outside Orca it stays silent", () => {
    expect(runHook("codex", {}).stdout).toBe("");
    expect(runHook("antigravity", {}).stdout).toBe("{}\n");
  });

  test.each([
    { T3CODE_THREAD_ID: "t" },
    { T3_ACP_MCP_ENDPOINT: "http://127.0.0.1:1/mcp" },
    { CLAUDE_CODE_ENTRYPOINT: "t3-code" },
    { CODEX_INTERNAL_ORIGINATOR_OVERRIDE: "T3 Code" },
    { GEMINI_HOME: "C:\\Users\\x\\.t3\\userdata\\providers\\antigravity\\ac0a" },
  ])("an Orca session a T3 marker claims stays silent: %o", (marker) => {
    expect(runHook("codex", { ...ORCA, ...marker }).stdout).toBe("");
  });

  test("a T3CODE_ variable that is not a T3 marker leaves an Orca session on", () => {
    expect(runHook("codex", { ...ORCA, T3CODE_TELEMETRY_ENABLED: "1" }).stdout).toBe(context);
  });

  test.each(sheetCases.map((c) => [c.name, c]))("the sheet has %s", (_, { sheet, off, shown }) => {
    expect(runHook("codex", ORCA, { sheet }).stdout).toBe(off ? "" : withSheet(context, shown));
  });

  test("Antigravity's reply carries the sheet's role lines in its one JSON string", () => {
    const shown = ["bug-fix: codex/gpt-6.2-sol effort=high"];
    expect(runHook("antigravity", ORCA, { sheet: `${shown[0]}\n` }).stdout).toBe(json(withSheet(context, shown)));
    expect(runHook("antigravity", ORCA, { sheet: `${shown[0]}\nsession hook: off\n` }).stdout).toBe("{}\n");
  });

  test("Antigravity's reply escapes a quote, a backslash, and each control character as JSON.stringify does", () => {
    const text = `${context}"quoted" C:\\path\\ tab\there ${Array.from({ length: 31 }, (_, i) => String.fromCharCode(i + 1)).join("")} café 中文\n`;
    expect(runHook("antigravity", ORCA, { text }).stdout).toBe(json(text));
  });

  test("OpenCode's runtime prints plain text, with each skill named bare", () => {
    expect(runHook("opencode", ORCA).stdout).toBe(openCodeContext);
    expect(runHook("opencode", {}).stdout).toBe("");
    expect(runHook("opencode", ORCA, { sheet: "bug-fix: codex/gpt-6.2-sol effort=high\nsession hook: off\n" }).stdout).toBe("");
  });

  // hooks/opencode.mjs runs the PowerShell hook on Windows, where `sh` is missing.
  test.skipIf(process.platform !== "win32").each([1, 2])("OpenCode %i's plugin appends the PowerShell hook's text", (major) => {
    const fixture = mkdtempSync(join(tmpdir(), "orca-pstack windows opencode "));
    try {
      const plugin = join(fixture, "plugin with spaces");
      const profile = join(fixture, "user profile");
      cpSync(join(pluginRoot, "hooks"), join(plugin, "hooks"), { recursive: true });
      cpSync(join(pluginRoot, "skills"), join(plugin, "skills"), { recursive: true, filter: (src) => !src.includes("node_modules") });
      const session = fileURLToPath(new URL("fixtures/opencode-session.mjs", import.meta.url));
      // bun needs more of the Windows environment than PowerShell does, so the
      // run keeps the runner's own, less every variable the gate reads.
      const MARKER = /^(ORCA_|T3CODE_THREAD_ID$|T3_ACP_MCP_ENDPOINT$|CLAUDE_CODE_ENTRYPOINT$|CODEX_INTERNAL_ORIGINATOR_OVERRIDE$|GEMINI_HOME$)/i;
      const base = Object.fromEntries(Object.entries(process.env).filter(([name]) => !MARKER.test(name)));
      const run = (env) => {
        const r = spawnSync(process.execPath, [session, join(plugin, "hooks/opencode.mjs"), String(major), "{}", JSON.stringify([{ session: "ses_1" }])], {
          env: { ...base, USERPROFILE: profile, HOME: profile, ...env },
          encoding: "utf8",
        });
        expect({ status: r.status, stderr: r.stderr }).toEqual({ status: 0, stderr: "" });
        return JSON.parse(r.stdout);
      };
      expect(run({}).systems).toEqual([[]]);
      const inOrca = run(ORCA);
      expect(inOrca.systems).toEqual([[openCodeContext]]);
      if (major === 2) expect(inOrca.skills.find((skill) => skill.id === "poteto-mode").path).toBe(join(plugin, "skills", "poteto-mode", "SKILL.md"));
    } finally {
      rmSync(fixture, { recursive: true, force: true });
    }
  });

  test("outside Orca a sheet with role lines adds nothing", () => {
    expect(runHook("codex", {}, { sheet: "bug-fix: codex/gpt-6.2-sol effort=high\n" }).stdout).toBe("");
    expect(runHook("codex", { ...ORCA, T3CODE_THREAD_ID: "t" }, { sheet: "bug-fix: codex/gpt-6.2-sol effort=high\n" }).stdout).toBe("");
  });
});

// agy runs a plugin's hook command with `cmd /c` in the plugin's root. The
// installer writes the copy's hooks.json for the platform it runs on, and on
// Windows its command must reach session-start.ps1 with no `sh` on PATH.
const antigravityCommand = JSON.parse(antigravityHooksFile("win32"))["orca-pstack"].SessionStart[0].command;

describe.skipIf(process.platform !== "win32" && process.env.PSTACK_REQUIRE_WINDOWS_HOOK !== "1")("Antigravity on native Windows", () => {
  test("cmd.exe runs the hook command the installer writes, in the copy's root, and gets the routing text", () => {
    const fixture = mkdtempSync(join(tmpdir(), "orca-pstack antigravity hook "));
    try {
      const plugin = join(fixture, "plugin with spaces");
      cpSync(join(pluginRoot, "hooks"), join(plugin, "hooks"), { recursive: true });
      const env = {
        SystemRoot: process.env.SystemRoot,
        // Windows PowerShell's folder alone, so Git for Windows' sh cannot answer.
        PATH: join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0"),
        PATHEXT: process.env.PATHEXT,
        USERPROFILE: join(fixture, "user profile"),
        PSExecutionPolicyPreference: "Restricted",
        ORCA_AGENT_SESSION_ID: "id",
      };
      for (const name of ["TEMP", "TMP", "LOCALAPPDATA", "APPDATA", "ProgramData", "PSModulePath"]) {
        if (process.env[name] !== undefined) env[name] = process.env[name];
      }
      const r = spawnSync(process.env.ComSpec ?? "cmd.exe", ["/d", "/s", "/c", antigravityCommand], {
        cwd: plugin,
        env,
        encoding: "utf8",
        windowsVerbatimArguments: true,
      });
      const reply = JSON.stringify({ injectSteps: [{ systemMessage: { systemMessage: context } }] }) + "\n";
      expect({ status: r.status, stdout: r.stdout, stderr: r.stderr }).toEqual({ status: 0, stdout: reply, stderr: "" });
    } finally {
      rmSync(fixture, { recursive: true, force: true });
    }
  });
});
