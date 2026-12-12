// Claude Code: a plain copy of the plugin that only Orca loads. Claude Code
// reads extra plugin folders from CLAUDE_CODE_PLUGIN_DIRS, and Orca applies its
// Claude agent environment to chats and terminals alike, so the copy never
// enters ~/.claude, where T3 Code and plain terminals would load it too
// (docs/COEXISTENCE.md 4, docs/SPIKES.md C1).
import { existsSync, mkdirSync, rmdirSync } from "node:fs";
import { join } from "node:path";

import { readJson, sameNameChecks, sameNameSkills } from "./common.mjs";
import { emptySlot, installedCheck, retireCopy, writeCopy } from "./copy.mjs";

const MANIFEST = ".claude-plugin/plugin.json";

export const installClaude = (target, { pluginRoot, version, allowDowngrade }) => {
  if (emptySlot(target.dir)) rmdirSync(target.dir);
  return writeCopy(target.dir, { pluginRoot, version, manifest: MANIFEST, allowDowngrade });
};

export function offClaude({ dir }, context, steps) {
  const checks = emptySlot(dir) ? [] : retireCopy(dir, context, steps);
  if (!checks.length && context.write) mkdirSync(dir, { recursive: true });
  return [...checks, ...plainSkills(context)];
}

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

// Claude Code lists ~/.claude/skills beside the plugin, and a chat asked to
// use poteto-mode can run a stale `poteto-mode` from there.
const plainSkills = ({ home, skills }) =>
  sameNameChecks(sameNameSkills([join(home, ".claude", "skills")], skills), "Claude Code loads them beside the plugin's");

export const doctorClaude = (target, { pluginRoot, version, hint, home, skills }) => [
  installedCheck(target.dir, { version, hint, pluginRoot, manifest: MANIFEST }),
  ...plainSkills({ home, skills }),
];
