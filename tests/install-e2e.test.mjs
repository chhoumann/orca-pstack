// The installer against the real Codex CLI, in a throwaway HOME and
// CODEX_HOME, with this checkout as a local --source. It needs `codex` on PATH
// and takes about a minute, so it runs when ORCA_PSTACK_E2E=1:
//
//   ORCA_PSTACK_E2E=1 GIT_CONFIG_GLOBAL=/dev/null bun test tests/install-e2e.test.mjs --timeout 300000
import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const enabled = process.env.ORCA_PSTACK_E2E === "1" && spawnSync("codex", ["--version"]).status === 0;
const home = enabled ? realpathSync(mkdtempSync(join(tmpdir(), "orca-pstack-e2e-"))) : "";
afterAll(() => home && rmSync(home, { recursive: true, force: true }));

const install = (command) =>
  spawnSync(process.execPath, [join(root, "tools/install.mjs"), command, "--source", root], {
    encoding: "utf8",
    env: { ...process.env, HOME: home, CODEX_HOME: "", XDG_CONFIG_HOME: "", ORCA_AGENT_SESSION_ID: "", ORCA_PANE_KEY: "" },
  });

describe.skipIf(!enabled)("install with the real Codex CLI", () => {
  test("installs, trusts the hook, turns the plugin off in config.toml, and a rerun changes nothing", () => {
    const first = install("install");
    expect(first.stdout).toContain("added the orca-pstack marketplace from");
    expect(first.stdout).toContain("trusted hook orca-pstack@orca-pstack:hooks/codex-hooks.json:session_start:0:0 (was untrusted)");
    expect(first.stdout).toContain("turned it off in config.toml, so only Orca's Codex arguments turn it on");
    expect(first.stdout).toContain("ok    session-start hook trusted");
    expect(first.stdout).toContain("ok    off in config.toml: yes");
    expect(first.stdout).toContain("ok    loads with Orca's override: yes");

    const config = readFileSync(join(home, ".codex/config.toml"), "utf8");
    expect(config).toMatch(/\[plugins\."orca-pstack@orca-pstack"\]\nenabled = false/);
    expect(config).toContain('[hooks.state."orca-pstack@orca-pstack:hooks/codex-hooks.json:session_start:0:0"]');

    const second = install("install");
    expect(second.stdout).toContain("Nothing to change.");
    const doctor = install("doctor");
    expect(doctor.stdout).not.toContain("FAIL");
    expect(doctor.status).toBe(0);
  });
});
