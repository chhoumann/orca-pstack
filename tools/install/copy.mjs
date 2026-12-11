// A plugin copy the installer owns: a whole tree swapped in by rename, so a
// session never loads half a plugin and files a release dropped do not linger.
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { check, keptNewer, newerFix, newerThan, pluginIntact, readJson, tempBeside } from "./common.mjs";

export const NAME = "orca-pstack";

export const copiedVersion = (path, manifest) => (existsSync(join(path, manifest)) ? readJson(join(path, manifest)).version : undefined);

// A directory the installer may replace: absent, or a copy of this plugin.
export function ownsCopy(path, manifest) {
  if (!existsSync(path)) return true;
  try {
    return readJson(join(path, manifest)).name === NAME;
  } catch {
    return false;
  }
}

// The copy holds this run's plugin: its manifest, every skill, and each listed
// file byte for byte.
export function copyIntact(path, { pluginRoot, skills, manifest, files = [], extra = {} }) {
  return (
    pluginIntact(path, manifest, skills) &&
    files.every((file) => existsSync(join(path, file)) && readFileSync(join(path, file)).equals(readFileSync(join(pluginRoot, file)))) &&
    Object.entries(extra).every(([file, text]) => existsSync(join(path, file)) && readFileSync(join(path, file), "utf8") === text)
  );
}

// Doctor's check that `path` holds this run's plugin, whole.
export function installedCheck(path, { version, hint, ...layout }) {
  const installed = copiedVersion(path, layout.manifest);
  const whole = copyIntact(path, layout);
  const owned = ownsCopy(path, layout.manifest);
  if (owned && installed && newerThan(installed, version)) {
    return check("installed", false, `${installed}, newer than this installer's ${version}`, newerFix(installed), true);
  }
  return check(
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
  );
}

// Converge `path` on this run's plugin. `extra` maps a copy-relative file to
// the text the installer writes there over the plugin's own. A folder that is
// not a copy stays as it is, and doctor says to move it.
export function writeCopy(path, { pluginRoot, version, skills, manifest, files = [], extra = {}, allowDowngrade = false }) {
  if (!ownsCopy(path, manifest)) return [];
  const before = copiedVersion(path, manifest);
  if (before && newerThan(before, version) && !allowDowngrade) return [keptNewer(before, version)];
  if (before === version && copyIntact(path, { pluginRoot, skills, manifest, files, extra })) return [];
  mkdirSync(dirname(path), { recursive: true });
  const fresh = tempBeside(path);
  // cpSync copies a link as a link, so copy the folder a linked root names.
  cpSync(realpathSync(pluginRoot), fresh, { recursive: true });
  for (const [file, text] of Object.entries(extra)) writeFileSync(join(fresh, file), text);
  // lstat, because existsSync calls a link to a folder that is gone absent.
  const old = lstatSync(path, { throwIfNoEntry: false }) ? tempBeside(path) : undefined;
  if (old) renameSync(path, old);
  renameSync(fresh, path);
  if (old) rmSync(old, { recursive: true, force: true });
  return [before === undefined ? `installed ${version}` : before === version ? `reinstalled ${version}, whose files were missing or changed` : `updated ${before} to ${version}`];
}
