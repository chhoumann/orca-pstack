// A plugin copy the installer owns: a whole tree swapped in by rename, so a
// session never loads half a plugin and files a release dropped do not linger.
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { INSTALL_RECORD } from "../plugin.mjs";
import { check, keptNewer, newerFix, newerThan, readJson, tempBeside, treeDiff } from "./common.mjs";

export const NAME = "orca-pstack";

// The record the installer writes into each copy it makes, the one mark it
// replaces a folder by. A manifest that names orca-pstack is no such mark:
// a folder with one could hold anything else too.
const RECORD = `${JSON.stringify({ name: NAME })}\n`;

// The copy's manifest, or undefined when it is missing or does not parse.
function manifestOf(path, manifest) {
  try {
    return readJson(join(path, manifest));
  } catch {
    return undefined;
  }
}

export const copiedVersion = (path, manifest) => manifestOf(path, manifest)?.version;

// A directory the installer may replace: absent, or a copy it made.
export function ownsCopy(path) {
  if (!existsSync(path)) return true;
  try {
    if (!lstatSync(path).isDirectory() || !lstatSync(join(path, INSTALL_RECORD)).isFile()) return false;
    return readFileSync(join(path, INSTALL_RECORD), "utf8") === RECORD;
  } catch {
    return false;
  }
}

// The first path at which the copy differs from this run's plugin, every
// file of it and the record, or null when the copy holds the plugin whole.
const copyDiff = (path, { pluginRoot, extra = {} }) =>
  existsSync(path) ? treeDiff(path, realpathSync(pluginRoot), { ...extra, [INSTALL_RECORD]: RECORD }) : ".";

// Doctor's words for a folder the installer will not replace.
function foreign(path, manifest, hint) {
  if (manifestOf(path, manifest)?.name !== NAME) return { detail: `${path} is not an orca-pstack copy`, fix: `move it, then ${hint}` };
  return {
    detail: `${path} is an orca-pstack copy without the ${INSTALL_RECORD} the installer writes, as copies from 0.3.4 and earlier are, so the installer leaves it as it is`,
    fix: `delete that folder or move it aside, then ${hint}`,
  };
}

// Doctor's check that `path` holds this run's plugin, whole.
export function installedCheck(path, { version, hint, ...layout }) {
  if (!ownsCopy(path)) {
    const { detail, fix } = foreign(path, layout.manifest, hint);
    return check("installed", false, detail, fix);
  }
  const installed = copiedVersion(path, layout.manifest);
  if (installed && newerThan(installed, version)) {
    return check("installed", false, `${installed}, newer than this installer's ${version}`, newerFix(installed), true);
  }
  const diff = installed === version && copyDiff(path, layout);
  return check(
    "installed",
    installed === version && !diff,
    !existsSync(path) || (!installed && readdirSync(path).length === 1)
      ? "not installed"
      : !installed
        ? `${join(path, layout.manifest)} is missing or unreadable`
        : installed !== version
          ? `${installed}, expected ${version}`
          : diff
            ? `${installed}, but ${join(path, diff)} is not this release's`
            : installed,
    hint,
  );
}

// Converge `path` on this run's plugin. `extra` maps a copy-relative file to
// the text the installer writes there over the plugin's own. A folder that is
// not a copy stays as it is, and doctor says to move it.
export function writeCopy(path, { pluginRoot, version, manifest, extra = {}, allowDowngrade = false, stageBeside = path }) {
  if (!ownsCopy(path)) return [];
  const before = copiedVersion(path, manifest);
  if (before && newerThan(before, version) && !allowDowngrade) return [keptNewer(before, version)];
  if (before === version && !copyDiff(path, { pluginRoot, extra })) return [];
  mkdirSync(dirname(path), { recursive: true });
  const fresh = tempBeside(stageBeside);
  // cpSync copies a link as a link, so copy the folder a linked root names.
  cpSync(realpathSync(pluginRoot), fresh, { recursive: true });
  for (const [file, text] of Object.entries({ ...extra, [INSTALL_RECORD]: RECORD })) writeFileSync(join(fresh, file), text);
  // lstat, because existsSync calls a link to a folder that is gone absent.
  const old = lstatSync(path, { throwIfNoEntry: false }) ? tempBeside(stageBeside) : undefined;
  if (old) renameSync(path, old);
  renameSync(fresh, path);
  if (old) rmSync(old, { recursive: true, force: true });
  if (!old) return [`installed ${version}`];
  return [before === undefined || before === version ? `reinstalled ${version}, whose files were missing or changed` : `updated ${before} to ${version}`];
}

// Claude reports a missing inline path. Keep just the existing ownership
// record there so even the 0.4.0 installer can replace the disabled copy.
export function retireCopy(path, { write, hint }, steps, keepSlot = false) {
  if (!existsSync(path)) return [];
  if (!ownsCopy(path)) return [check("ownership", false, `${path} lacks the installer's ${INSTALL_RECORD}`, `review and move ${path} aside`)];
  if (keepSlot && readdirSync(path).length === 1) return [];
  if (!write) return [check("discovery", false, `${path} still present`, hint)];
  rmSync(path, { recursive: true });
  if (keepSlot) {
    mkdirSync(path);
    writeFileSync(join(path, INSTALL_RECORD), RECORD);
  }
  steps.push(`removed ${path}`);
  return [];
}
