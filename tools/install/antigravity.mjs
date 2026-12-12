import { existsSync, lstatSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { check, readJson, sameNameChecks, sameNameSkills } from "./common.mjs";
import { installedCheck, NAME, retireCopy, writeCopy } from "./copy.mjs";

export const ANTIGRAVITY_MANIFEST = ".antigravity-plugin/plugin.json";

function installPath(data) {
  let path = join(data, "agy");
  for (const child of [".agents", "plugins", NAME]) {
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`review the link at ${path} before changing its plugins`);
    path = join(path, child);
  }
  return path;
}

// agy also loads hidden directories left by an interrupted global swap.
export function retireAntigravity({ dir }, context, steps) {
  const plugins = join(dir, "config/plugins");
  if (!existsSync(plugins)) return [];
  const copies = readdirSync(plugins).filter((name) => name === NAME || (name.startsWith(`.${NAME}.`) && name.endsWith(".orca-pstack.tmp")));
  if (copies.length && [join(dir, "config"), plugins].some((path) => lstatSync(path).isSymbolicLink())) {
    return [check("global plugin", false, `${plugins} leads to a linked profile`, `review the copies in ${plugins} and move them aside`)];
  }
  return copies.flatMap((name) => retireCopy(join(plugins, name), context, steps));
}

export function offAntigravity(target, context, steps) {
  const checks = existsSync(join(context.data, "agy")) ? retireCopy(installPath(context.data), context, steps) : [];
  return [...checks, ...plainSkills(target, context)];
}

// agy loads a plugin's hooks only from hooks.json at its root, and runs each
// command in that directory with `sh -c` on Unix and `cmd /c` on Windows. Its
// hooks file has no Windows command, so the installer writes the copy's
// hooks.json for the platform it runs on. The plugin's own root hooks.json is
// Devin's.
const hookCommand = (platform) =>
  platform === "win32" ? "powershell.exe -NoProfile -ExecutionPolicy Bypass -File ./hooks/session-start.ps1 antigravity" : "sh ./hooks/session-start.sh antigravity";
export const hooksFile = (platform) =>
  JSON.stringify({ [NAME]: { SessionStart: [{ type: "command", command: hookCommand(platform) }] } }, null, 2) + "\n";

const layout = (pluginRoot, platform) => ({ pluginRoot, manifest: ANTIGRAVITY_MANIFEST, extra: { "hooks.json": hooksFile(platform) } });

// config.json wins over the manifest wherever it has an entry, and the
// manifest ships the plugin on.
const enabled = (target) => {
  const config = join(target.dir, "config", "config.json");
  return !existsSync(config) || readJson(config).plugins?.[NAME]?.enabled !== false;
};

export function installAntigravity(target, { data, pluginRoot, version, allowDowngrade, platform = process.platform }) {
  const workspace = join(data, "agy");
  mkdirSync(workspace, { recursive: true, mode: 0o700 });
  return writeCopy(installPath(data), { stageBeside: workspace, version, allowDowngrade, ...layout(pluginRoot, platform) });
}

// agy reads plain skills from <home>/config/skills and ~/.agents/skills, the
// first winning a name both hold (agy 1.5.29's changelog).
function plainSkills(target, { home, skills }) {
  const folders = [join(target.dir, "config", "skills"), join(home, ".agents", "skills")];
  return sameNameChecks(sameNameSkills(folders, skills), "Antigravity loads them beside the plugin's");
}

export function doctorAntigravity(target, { data, pluginRoot, version, skills, hint, home, platform = process.platform }) {
  const on = enabled(target);
  const stray = join(target.dir, "config", "plugins", "t3-pstack");
  return [
    installedCheck(installPath(data), { version, hint, ...layout(pluginRoot, platform) }),
    check("enabled", on, on ? "yes" : `no, ${join(target.dir, "config", "config.json")} turns it off`, `turn ${NAME} on in that file's "plugins" map`),
    check(
      "no t3-pstack copy here",
      !existsSync(stray),
      existsSync(stray) ? `${stray} loads t3-pstack into Orca's and plain agy sessions` : "none",
      "remove it with `agy plugin uninstall t3-pstack`; T3 Code keeps its own copy in each instance's private profile",
      true,
    ),
    ...plainSkills(target, { home, skills }),
  ];
}
