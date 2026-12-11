// A plugin copy the installer owns: a whole tree swapped in by rename, so a
// session never loads half a plugin and files a release dropped do not linger.
import { cpSync, existsSync, lstatSync, mkdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { check, keptNewer, newerFix, newerThan, readJson, tempBeside, treeDiff } from "./common.mjs";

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

// The first path at which the copy differs from this run's plugin, every
// file of it, or null when the copy holds the plugin whole.
const copyDiff = (path, { pluginRoot, extra = {} }) => (existsSync(path) ? treeDiff(path, realpathSync(pluginRoot), extra) : ".");

// Doctor's check that `path` holds this run's plugin, whole.
export function installedCheck(path, { version, hint, ...layout }) {
  const owned = ownsCopy(path, layout.manifest);
  const installed = copiedVersion(path, layout.manifest);
  if (owned && installed && newerThan(installed, version)) {
    return check("installed", false, `${installed}, newer than this installer's ${version}`, newerFix(installed), true);
  }
  const diff = owned && installed === version && copyDiff(path, layout);
  return check(
    "installed",
    owned && installed === version && !diff,
    !owned
      ? `${path} is not an orca-pstack copy`
      : !installed
        ? "not installed"
        : installed !== version
          ? `${installed}, expected ${version}`
          : diff
            ? `${installed}, but ${join(path, diff)} is not this release's`
            : installed,
    owned ? hint : `move it, then ${hint}`,
  );
}

// Converge `path` on this run's plugin. `extra` maps a copy-relative file to
// the text the installer writes there over the plugin's own. A folder that is
// not a copy stays as it is, and doctor says to move it.
export function writeCopy(path, { pluginRoot, version, manifest, extra = {}, allowDowngrade = false }) {
  if (!ownsCopy(path, manifest)) return [];
  const before = copiedVersion(path, manifest);
  if (before && newerThan(before, version) && !allowDowngrade) return [keptNewer(before, version)];
  if (before === version && !copyDiff(path, { pluginRoot, extra })) return [];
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
