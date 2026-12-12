import { lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { check, sameNameChecks, sameNameSkills, tempBeside } from "./common.mjs";
import { installedCheck, NAME, ownsCopy, retireCopy, writeCopy } from "./copy.mjs";

export function retireOpenCode({ dir }, context, steps) {
  const copy = join(dir, NAME);
  const entry = join(dir, "plugins", `${NAME}.js`);
  const stat = lstatSync(entry, { throwIfNoEntry: false });
  if (stat) {
    const expected = `export { default } from ${JSON.stringify(pathToFileURL(join(copy, "hooks/opencode.mjs")).href)};\n`;
    if (!stat.isFile() || readFileSync(entry, "utf8") !== expected) {
      return [check("global plugin", false, `${entry} is unrecognized`, `review and move ${entry} aside`)];
    }
    if (!context.write) return [check("global plugin", false, `${entry} loads in every session`, context.hint)];
    unlinkSync(entry);
    steps.push(`removed ${entry}`);
  }
  return retireCopy(copy, context, steps);
}

// OpenCode 2 requires a package directory. Both majors accept the same
// module as the package entry point.
const copyPath = (data) => join(data, "opencode");
const layout = ({ pluginRoot, version, allowDowngrade }) => {
  const entry = "./hooks/opencode.mjs";
  const pkg = { name: NAME, version, type: "module", main: entry, exports: entry };
  return { pluginRoot, version, allowDowngrade, manifest: ".claude-plugin/plugin.json", extra: { "package.json": JSON.stringify(pkg) + "\n" } };
};

function overlay({ data, hint }, on, steps) {
  const path = join(data, "opencode.json");
  // OpenCode 1 rewrites documents without a schema, including an empty {}.
  const schema = { $schema: "https://opencode.ai/config.json" };
  const active = JSON.stringify({ ...schema, plugin: [pathToFileURL(copyPath(data)).href] }) + "\n";
  const inactive = JSON.stringify(schema) + "\n";
  const wanted = on ? active : inactive;
  const stat = lstatSync(path, { throwIfNoEntry: false });
  const old = stat?.isFile() && readFileSync(path, "utf8");
  if (stat && old !== active && old !== inactive) return check("plugin entry", false, `${path} is unrecognized`, `review and move ${path} aside`);
  if (old !== wanted) {
    if (!steps) return check("plugin entry", false, `${path} needs update`, hint);
    mkdirSync(data, { recursive: true });
    const fresh = tempBeside(path);
    writeFileSync(fresh, wanted, { flag: "wx" });
    renameSync(fresh, path);
    steps.push(`wrote ${path}`);
  }
  return check("plugin entry", true, path);
}

function plainSkills(target, { home, skills }) {
  const folders = [join(target.dir, "skills"), join(home, ".claude", "skills"), join(home, ".agents", "skills")];
  return sameNameChecks(sameNameSkills(folders, skills), "OpenCode 2 loads them in place of the plugin's");
}

export function offOpenCode(target, context, steps) {
  return [overlay(context, false, context.write ? steps : undefined), ...plainSkills(target, context)];
}

export function installOpenCode(target, context) {
  const copy = copyPath(context.data);
  const steps = writeCopy(copy, layout(context));
  overlay(context, ownsCopy(copy), steps);
  return steps;
}

export function doctorOpenCode(target, context) {
  return [
    installedCheck(copyPath(context.data), { ...layout(context), hint: context.hint }),
    overlay(context, true),
    ...plainSkills(target, context),
  ];
}
