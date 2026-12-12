import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { check, readJson, sameNameChecks, sameNameSkills, tempBeside } from "./common.mjs";
import { installedCheck, NAME, ownsCopy, retireCopy, writeCopy } from "./copy.mjs";

export function retireOpenCode({ dir }, context, steps) {
  const copy = join(dir, NAME);
  const entry = join(dir, "plugins", `${NAME}.js`);
  const checks = [];
  const stat = lstatSync(entry, { throwIfNoEntry: false });
  if (stat) {
    const expected = `export { default } from ${JSON.stringify(pathToFileURL(join(copy, "hooks/opencode.mjs")).href)};\n`;
    if (!stat.isFile() || readFileSync(entry, "utf8") !== expected) {
      return [check("global plugin", false, `${entry} is unrecognized`, `review and move ${entry} aside`)];
    }
    if (context.write) {
      unlinkSync(entry);
      steps.push(`removed ${entry}`);
    } else checks.push(check("global plugin", false, `${entry} loads in every session`, context.hint));
  }
  return [...checks, ...retireCopy(copy, context, steps)];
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
  if (!on && !existsSync(path)) return check("plugin entry", true, "absent");
  const stat = lstatSync(path, { throwIfNoEntry: false });
  const uri = pathToFileURL(copyPath(data)).href;
  // OpenCode 1 rewrites documents without a schema, including an empty {}.
  const schema = "https://opencode.ai/config.json";
  const config = !stat ? { $schema: schema } : stat.isFile() && readJson(path);
  const plugins = config?.plugin ?? [];
  if (!Array.isArray(plugins) || (config?.$schema !== schema && !plugins.includes(uri))) {
    return check("plugin entry", false, `${path} is unrecognized`, `review and move ${path} aside`);
  }
  if (plugins.includes(uri) !== on) {
    if (!steps) return check("plugin entry", false, `${path} needs update`, hint);
    config.$schema ??= schema;
    config.plugin = on ? [...plugins, uri] : plugins.filter((p) => p !== uri);
    if (!config.plugin.length) delete config.plugin;
    mkdirSync(data, { recursive: true });
    const fresh = tempBeside(path);
    writeFileSync(fresh, JSON.stringify(config) + "\n", { flag: "wx" });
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
