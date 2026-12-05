// Claude Code: a plain copy of the plugin that only Orca loads. Claude Code
// reads extra plugin folders from CLAUDE_CODE_PLUGIN_DIRS, and Orca applies its
// Claude agent environment to chats and terminals alike, so the copy never
// enters ~/.claude, where T3 Code and plain terminals would load it too
// (docs/COEXISTENCE.md 4, docs/SPIKES.md C1).
import { existsSync } from "node:fs";
import { join } from "node:path";

import { check, readJson } from "./common.mjs";
import { copiedVersion, copyIntact, ownsCopy, writeCopy } from "./copy.mjs";

const MANIFEST = ".claude-plugin/plugin.json";
// The session-start hook's scripts and what they read.
export const HOOK_FILES = ["hooks/hooks.json", "hooks/session-start.sh", "hooks/session-start-context.md", "skills/setup-pstack/scripts/read-sheet.sh"];

export const installClaude = (target, { pluginRoot, version, skills }) =>
  writeCopy(target.dir, { pluginRoot, version, skills, manifest: MANIFEST, files: HOOK_FILES });

// Whether t3-pstack is installed in a Claude Code home, so Orca's Claude
// arguments must turn it off for Orca's sessions.
export function t3PstackInClaude(home) {
  const records = join(home, ".claude", "plugins", "installed_plugins.json");
  if (!existsSync(records)) return false;
  try {
    return Object.hasOwn(readJson(records).plugins ?? {}, "t3-pstack@t3-pstack");
  } catch {
    return false;
  }
}

export function doctorClaude(target, { pluginRoot, version, skills, hint }) {
  const installed = copiedVersion(target.dir, MANIFEST);
  const whole = copyIntact(target.dir, { pluginRoot, skills, manifest: MANIFEST, files: HOOK_FILES });
  const owned = ownsCopy(target.dir, MANIFEST);
  return [
    check(
      "installed",
      owned && installed === version && whole,
      !owned
        ? `${target.dir} is not an orca-pstack copy`
        : !installed
          ? "not installed"
          : installed !== version
            ? `${installed}, expected ${version}`
            : whole
              ? installed
              : `${installed}, but its files are missing or changed`,
      owned ? hint : `move it, then ${hint}`,
    ),
  ];
}
