// Antigravity: Orca runs agy on ~/.gemini for a Google sign-in (Orca's
// antigravity-agy-orca-home.ts), and agy discovers a plugin at
// <home>/config/plugins/<dir>. T3 Code runs agy on a private profile per
// instance whose plugins never come from ~/.gemini, so a copy here reaches
// Orca and plain agy only. The installer never writes <home>/config/skills:
// T3's profiles link that folder (docs/COEXISTENCE.md 1.2).
import { existsSync } from "node:fs";
import { join } from "node:path";

import { check, readJson } from "./common.mjs";
import { copiedVersion, copyIntact, NAME, ownsCopy, writeCopy } from "./copy.mjs";

export const ANTIGRAVITY_MANIFEST = ".antigravity-plugin/plugin.json";

const installPath = (target) => join(target.dir, "config", "plugins", NAME);

// agy loads a plugin's hooks only from hooks.json at its root, and runs each
// command in that directory with `sh -c` on Unix and `cmd /c` on Windows. Its
// hooks file has no Windows command, so the installer writes the copy's
// hooks.json for the platform it runs on. The plugin's own root hooks.json is
// Devin's.
const hookCommand = (platform) =>
  platform === "win32" ? "powershell.exe -NoProfile -ExecutionPolicy Bypass -File ./hooks/session-start.ps1 antigravity" : "sh ./hooks/session-start.sh antigravity";
export const hooksFile = (platform) =>
  JSON.stringify({ [NAME]: { SessionStart: [{ type: "command", command: hookCommand(platform) }] } }, null, 2) + "\n";

const HOOK_FILES = ["hooks/session-start.sh", "hooks/session-start.ps1", "hooks/session-start-context.md", "skills/setup-pstack/scripts/read-sheet.sh"];
const layout = (pluginRoot, skills, platform) => ({
  pluginRoot,
  skills,
  manifest: ANTIGRAVITY_MANIFEST,
  files: HOOK_FILES,
  extra: { "hooks.json": hooksFile(platform) },
});

// config.json wins over the manifest wherever it has an entry, and the
// manifest ships the plugin on.
const enabled = (target) => {
  const config = join(target.dir, "config", "config.json");
  return !existsSync(config) || readJson(config).plugins?.[NAME]?.enabled !== false;
};

export function installAntigravity(target, { pluginRoot, version, skills, platform = process.platform }) {
  return writeCopy(installPath(target), { version, ...layout(pluginRoot, skills, platform) });
}

export function doctorAntigravity(target, { pluginRoot, version, skills, hint, platform = process.platform }) {
  const path = installPath(target);
  const installed = copiedVersion(path, ANTIGRAVITY_MANIFEST);
  const whole = copyIntact(path, layout(pluginRoot, skills, platform));
  const on = enabled(target);
  const stray = join(target.dir, "config", "plugins", "t3-pstack");
  const owned = ownsCopy(path, ANTIGRAVITY_MANIFEST);
  return [
    check(
      "installed",
      owned && installed === version && whole,
      !owned
        ? `${path} is not an orca-pstack copy`
        : !installed
          ? "not installed"
          : installed !== version
            ? `${installed}, expected ${version}`
            : whole
              ? installed
              : `${installed}, but its files at ${path} are missing or changed`,
      owned ? hint : `move it, then ${hint}`,
    ),
    check("enabled", on, on ? "yes" : `no, ${join(target.dir, "config", "config.json")} turns it off`, `turn ${NAME} on in that file's "plugins" map`),
    check(
      "no t3-pstack copy here",
      !existsSync(stray),
      existsSync(stray) ? `${stray} loads t3-pstack into Orca's and plain agy sessions` : "none",
      "remove it with `agy plugin uninstall t3-pstack`; T3 Code keeps its own copy in each instance's private profile",
      true,
    ),
  ];
}
