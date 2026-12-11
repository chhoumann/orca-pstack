// OpenCode: a copy of the plugin at <config>/orca-pstack, and
// <config>/plugins/orca-pstack.js, which loads the copy's hooks/opencode.mjs.
// OpenCode runs each file in its config's plugins folder in every session, and
// that plugin adds the skills and the session-start text only in an Orca
// session no T3 Code marker claims. OpenCode never scans the copy's folder on
// its own. The skills stay out of every folder it does scan (skills/,
// ~/.claude/skills, ~/.agents/skills): Claude Code and Codex read two of
// them, and OpenCode skills have no namespace, so t3-pstack's would collide
// with these by name (docs/OPENCODE.md).
import { lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

import { check, sameNameChecks, sameNameSkills, tempBeside } from "./common.mjs";
import { installedCheck, NAME, ownsCopy, writeCopy } from "./copy.mjs";

// The copy is the whole plugin, so it carries the Claude Code manifest, which
// holds the version every manifest shares.
const MANIFEST = ".claude-plugin/plugin.json";
// The plugin module, the session-start hook's scripts, and what they read.
const PLUGIN_FILES = [
  "hooks/opencode.mjs",
  "hooks/session-start.sh",
  "hooks/session-start.ps1",
  "hooks/session-start-context.md",
  "skills/setup-pstack/scripts/read-sheet.sh",
];

const copyPath = (target) => join(target.dir, NAME);
const entryPath = (target) => join(target.dir, "plugins", `${NAME}.js`);
export const entryFile = (copy) => `export { default } from ${JSON.stringify(pathToFileURL(join(copy, "hooks", "opencode.mjs")).href)};\n`;
// An entry the installer wrote, for this copy or one in another config folder.
const ENTRY = /^export \{ default \} from "file:\/\/[^"\n]*\/hooks\/opencode\.mjs";\n$/;
const layout = (pluginRoot, skills) => ({ pluginRoot, skills, manifest: MANIFEST, files: PLUGIN_FILES });

// What is at the entry's path: "current", an entry that loads `copy`;
// "stale", one the installer wrote for another copy; "missing"; or "foreign",
// a link, a folder, or a file the installer did not write.
function entryState(entry, copy) {
  const stat = lstatSync(entry, { throwIfNoEntry: false });
  if (!stat) return "missing";
  if (!stat.isFile()) return "foreign";
  const text = readFileSync(entry, "utf8");
  return text === entryFile(copy) ? "current" : ENTRY.test(text) ? "stale" : "foreign";
}

export function installOpenCode(target, { pluginRoot, version, skills, allowDowngrade }) {
  const copy = copyPath(target);
  const steps = writeCopy(copy, { version, allowDowngrade, ...layout(pluginRoot, skills) });
  const entry = entryPath(target);
  // A folder that is not a copy stays as it is, and the entry never points at
  // it. A foreign entry stays as it is too, and doctor says to move it.
  if (!ownsCopy(copy, MANIFEST) || ["current", "foreign"].includes(entryState(entry, copy))) return steps;
  mkdirSync(dirname(entry), { recursive: true });
  // A new file renamed over the path, so the write never goes through a link
  // or into a file that another name shares.
  const fresh = tempBeside(entry);
  writeFileSync(fresh, entryFile(copy), { flag: "wx" });
  renameSync(fresh, entry);
  return [...steps, `wrote ${entry}`];
}

// OpenCode 2 loads a same-name skill from a folder it scans in place of the
// plugin's, even in an Orca session. OpenCode 1 keeps the plugin's there, and
// loads the other in every other session.
export function doctorOpenCode(target, { pluginRoot, version, skills, hint, home }) {
  const copy = copyPath(target);
  const entry = entryPath(target);
  const state = entryState(entry, copy);
  const folders = [join(target.dir, "skills"), join(home, ".claude", "skills"), join(home, ".agents", "skills")];
  return [
    installedCheck(copy, { version, hint, ...layout(pluginRoot, skills) }),
    check(
      "plugin entry",
      state === "current",
      { current: entry, stale: `${entry} does not load ${copy}`, missing: `${entry} is missing`, foreign: `${entry} is not the file orca-pstack writes there` }[state],
      state === "foreign" ? `move it, then ${hint}` : hint,
    ),
    ...sameNameChecks(sameNameSkills(folders, skills), "OpenCode 2 loads them in place of the plugin's"),
  ];
}
