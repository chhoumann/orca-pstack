// session-start.ps1 is Codex's and Antigravity's hook on Windows. It must gate
// on the same markers as session-start.sh, and speak and stay silent in the
// same cases. The parity check runs everywhere. The runs need PowerShell, so
// they run on CI's Windows job, or anywhere pwsh is installed.
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { writeSheet } from "./session-hook-sheets.mjs";

const pluginRoot = fileURLToPath(new URL("../plugins/pstack/", import.meta.url));
const sh = readFileSync(join(pluginRoot, "hooks/session-start.sh"), "utf8");
const ps1 = readFileSync(join(pluginRoot, "hooks/session-start.ps1"), "utf8");
const context = readFileSync(join(pluginRoot, "hooks/session-start-context.md"), "utf8");

// The marker variables each gate names, with the exact value it compares
// against where it compares one.
const shMarkers = (gate) =>
  [...gate.matchAll(/\$\{([A-Z0-9_]+):-\}"?(?:\s*=\s*"?([^"\]]+?)"?\s*\])?/g)].map(([, name, value]) => (value ? `${name}=${value.trim()}` : name));
const psMarkers = (gate) => [...gate.matchAll(/\$env:([A-Z0-9_]+)(?:\s+-ceq\s+'([^']+)')?/g)].map(([, name, value]) => (value ? `${name}=${value}` : name));
const between = (text, from, to) => text.slice(text.indexOf(from), text.indexOf(to, text.indexOf(from)));

test("session-start.ps1 gates on exactly the markers session-start.sh gates on", () => {
  const shGate = new Set([...shMarkers(between(sh, "in_t3() {", "speak=true")), "GEMINI_HOME"]);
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

function runHook(runtime, env, { sheet } = {}) {
  const fixture = mkdtempSync(join(tmpdir(), "orca-pstack windows hook "));
  try {
    const plugin = join(fixture, "plugin with spaces");
    const profile = join(fixture, "user profile");
    cpSync(join(pluginRoot, "hooks"), join(plugin, "hooks"), { recursive: true });
    mkdirSync(join(profile, ".config/orca-pstack"), { recursive: true });
    if (sheet !== undefined) writeSheet(join(profile, ".config/orca-pstack/models.md"), sheet);
    const r = spawnSync(powershell, ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(plugin, "hooks/session-start.ps1"), ...(runtime === "antigravity" ? ["antigravity"] : [])], {
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, USERPROFILE: profile, HOME: profile, ...env },
      encoding: "utf8",
    });
    return { status: r.status, stdout: r.stdout };
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
}

describe.skipIf(!powershell)("session-start.ps1 under PowerShell", () => {
  const ORCA = { ORCA_AGENT_SESSION_ID: "id", CLAUDE_CODE_ENTRYPOINT: "orca" };
  const json = JSON.stringify({ injectSteps: [{ systemMessage: { systemMessage: context } }] }) + "\n";

  test("an Orca session gets the routing text", () => {
    expect(runHook("codex", ORCA).stdout).toBe(context);
    expect(runHook("antigravity", ORCA).stdout).toBe(json);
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

  test("an off sheet silences it, UTF-16 included", () => {
    expect(runHook("codex", ORCA, { sheet: "session hook: off\n" }).stdout).toBe("");
    expect(runHook("codex", ORCA, { sheet: Buffer.from("\uFEFFsession hook: off\r\n", "utf16le") }).stdout).toBe("");
  });
});
