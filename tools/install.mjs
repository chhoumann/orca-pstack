#!/usr/bin/env node
// orca-pstack's installer. `install`, or `update`, the same command, brings
// each agent CLI Orca runs to this package's version of orca-pstack, scoped so
// that only Orca's sessions load it (docs/COEXISTENCE.md 4):
//
//   Claude Code  a copy at ~/.local/share/orca-pstack/plugin, which Orca loads
//                through CLAUDE_CODE_PLUGIN_DIRS in its Claude agent environment
//   Codex        the orca-pstack marketplace in each Codex home, pinned to this
//                release's tag, with its session-start hook trusted, and off in
//                config.toml, so Orca's Codex arguments turn it on with -c
//   Antigravity  an extra workspace with a plugin under .agents/plugins
//   OpenCode     a package that only Orca's OPENCODE_CONFIG names
//
// It then prints the Orca agent settings that finish the scoping. Each step
// converges, so a second run changes nothing. `doctor` checks the same places
// and writes nothing itself, though the Codex app-server it starts refreshes a
// Git marketplace, as any Codex session does. Both exit 1 when a check fails.
//
// A Codex home's orca-pstack marketplace must come from chhoumann/orca-pstack
// or from this run's --source, which defaults to the repository npx fetched
// this installer from. A remote --source must be that repository, since the
// other agents get this package's own plugin. A home whose marketplace has
// another source gets nothing installed and no hook trusted, and doctor fails
// it with that source.
//
//   npx -y github:chhoumann/orca-pstack <install|update|doctor|disable|enable|status>
//     --source <owner/repo|git URL|dir>   plugin source: the repo npx ran (the default, else chhoumann/orca-pstack), or a checkout
//     --claude-dir <dir>                  the Claude Code copy, default ~/.local/share/orca-pstack/plugin
//     --codex-home <dir>                  a Codex home, repeatable, default $CODEX_HOME or ~/.codex, and Orca's own
//     --gemini-home <dir>                 the Antigravity home, default ~/.gemini
//     --opencode-config <dir>             OpenCode's config folder, default $XDG_CONFIG_HOME/opencode or ~/.config/opencode
//     --catalog <file>                    a detect-models.mjs catalog to check the sheet's entries against
//     --allow-downgrade                   replace an install newer than this installer, which install otherwise keeps
//     --json
// A run whose home folder is not the account's own, such as a test's throwaway
// HOME, leaves each of these folders outside it alone unless its flag names it.
// Node 18.11 or later, the floor package.json's engines states, no dependencies.
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { doctorAntigravity, installAntigravity, offAntigravity, retireAntigravity } from "./install/antigravity.mjs";
import { doctorClaude, installClaude, offClaude, t3PstackInClaude } from "./install/claude.mjs";
import { cacheDir, doctorCodex, installCodex, offCodex, t3PstackInCodex } from "./install/codex.mjs";
import { accountHome, check, expandHome, hasCli, HOME_REPO, installHint, npxOrigin, ownFolders, parseSource, readJson, walk } from "./install/common.mjs";
import { doctorOpenCode, installOpenCode, offOpenCode, retireOpenCode } from "./install/opencode.mjs";
import { orcaCheck, orcaCodexHomes, sessionChecks, settingsLines } from "./install/orca.mjs";
import { doctorSheet, sheetPath } from "./install/sheet.mjs";
import { control, summary } from "./install/control.mjs";
import { FROZEN_HOOKS } from "./plugin.mjs";

const HARNESSES = {
  claude: { name: "Claude Code", flag: "claude-dir", install: installClaude, doctor: doctorClaude, off: offClaude },
  codex: { name: "Codex", flag: "codex-home", install: installCodex, doctor: doctorCodex, off: offCodex },
  antigravity: { name: "Antigravity", flag: "gemini-home", install: installAntigravity, doctor: doctorAntigravity, off: offAntigravity, retire: retireAntigravity },
  opencode: { name: "OpenCode", flag: "opencode-config", install: installOpenCode, doctor: doctorOpenCode, off: offOpenCode, retire: retireOpenCode },
};

const USAGE =
  "usage: orca-pstack <install|update|doctor|disable|enable|status> [--source <owner/repo|git URL|dir>] [--claude-dir <dir>] " +
  "[--codex-home <dir>]... [--gemini-home <dir>] [--opencode-config <dir>] [--catalog <file>] [--allow-downgrade] [--json]";

// What to converge on comes from the plugin this run installs: the local
// source, or else this package, which is the marketplace's own repo.
function pluginFacts(root) {
  const plugin = join(root, "plugins/pstack");
  // The installer copies the plugin and then writes into the copy, so a link
  // inside it would carry that write, or a session's read, out of the plugin.
  // The plugin folder itself may be a link, since the copy starts from its
  // real path.
  const odd = [...walk(plugin)].find(({ stat }) => !stat.isFile() && !stat.isDirectory());
  if (odd) throw new Error(`${join(plugin, odd.path)} is a symlink or a special file, and a plugin the installer copies holds only files and folders`);
  const { roles, tiers, retired } = readJson(join(plugin, "models.json"));
  const hooks = readJson(join(plugin, ".codex-plugin/plugin.json")).hooks.replace(/^\.\//, "");
  // A skill is a folder with a SKILL.md. A checkout leaves a dropped skill's
  // folder behind while it holds an ignored file, such as a .DS_Store.
  const skills = readdirSync(join(plugin, "skills")).filter((name) => existsSync(join(plugin, "skills", name, "SKILL.md")));
  return {
    pluginRoot: plugin,
    version: readJson(join(plugin, ".claude-plugin/plugin.json")).version,
    skills: new Map(skills.map((name) => [name, readFileSync(join(plugin, "skills", name, "SKILL.md"), "utf8")])),
    codexHook: { path: hooks, sha256: readJson(join(root, FROZEN_HOOKS))[`plugins/pstack/${hooks}`].sha256 },
    roles,
    tiers,
    retired,
  };
}

export async function run(argv, env, home, account = accountHome()) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      source: { type: "string" },
      "claude-dir": { type: "string" },
      "codex-home": { type: "string", multiple: true, default: [] },
      "gemini-home": { type: "string" },
      "opencode-config": { type: "string" },
      catalog: { type: "string" },
      "allow-downgrade": { type: "boolean", default: false },
      json: { type: "boolean", default: false },
    },
  });
  const [command] = positionals;
  if (positionals.length !== 1 || !["install", "update", "doctor", "disable", "enable", "status"].includes(command)) return { usage: true };

  const data = join(home, ".local/share/orca-pstack");
  const { on, write, checks } = control(command, data);
  const packageRoot = fileURLToPath(new URL("..", import.meta.url));
  const origin = npxOrigin(packageRoot) ?? HOME_REPO;
  const source = parseSource(on && values.source ? values.source : origin, home);
  // Claude Code, Antigravity, and OpenCode get this package's plugin unless
  // --source is a folder, so a remote --source must name this package's own
  // repository, or the copies and Codex would hold different plugins.
  if (!source.local && source.key !== parseSource(origin, home).key) {
    const instead = source.repo ? `run its own installer, \`npx -y github:${source.repo} install\`` : "clone it, then pass that folder as --source";
    throw new Error(`--source ${source.arg} is not ${origin}, where this installer comes from, and the installer copies its own plugin into Claude Code, Antigravity, and OpenCode; ${instead}`);
  }
  const facts = pluginFacts(source.local ?? packageRoot);
  const trusted = new Set([parseSource(HOME_REPO, home).key, source.key]);
  const catalog = on && values.catalog ? readJson(values.catalog) : null;
  const hint = installHint(source, on ? "install" : "disable");
  const context = {
    data,
    write,
    source,
    trusted,
    hint,
    home,
    pluginRoot: facts.pluginRoot,
    version: facts.version,
    skills: facts.skills,
    codexHook: facts.codexHook,
    allowDowngrade: values["allow-downgrade"],
  };
  const dir = (value, fallback) => resolve(expandHome(value ?? fallback, home));
  const claudeDir = dir(values["claude-dir"], join(data, "plugin"));
  // Orca's Codex chats run on Orca's own Codex homes, after the default one.
  // A --codex-home names every home to use, so a run aimed at a throwaway
  // home leaves Orca's alone.
  const codexHomes = values["codex-home"].length ? values["codex-home"] : [env.CODEX_HOME?.trim() || join(home, ".codex"), ...orcaCodexHomes(env, home)];
  const candidates = [
    { harness: "claude", dir: claudeDir, bin: "claude" },
    ...[...new Set(codexHomes.map((h) => dir(h)))].map((d) => ({ harness: "codex", dir: d, bin: "codex" })),
    { harness: "antigravity", dir: dir(values["gemini-home"], join(home, ".gemini")), bin: "agy" },
    // Orca runs OpenCode 2 as `opencode2`, and this target only copies files, so either name will do.
    { harness: "opencode", dir: dir(values["opencode-config"], join(env.XDG_CONFIG_HOME?.trim() || join(home, ".config"), "opencode")), bin: ["opencode", "opencode2"] },
  ];
  const own = ownFolders(home, account);
  const targets = candidates.filter(({ harness, dir }) => values[HARNESSES[harness].flag]?.length || own(dir));
  const leftAlone = candidates.filter((target) => !targets.includes(target)).map(({ harness, dir }) => ({ harness, dir }));

  const report = { command, on, version: facts.version, source: source.arg, leftAlone, homes: [] };
  let t3InCodex = false;
  for (const target of targets) {
    const harness = HARNESSES[target.harness];
    const row = { harness: target.harness, dir: target.dir, steps: [], checks: [] };
    report.homes.push(row);
    const bins = [target.bin].flat();
    try {
      if (harness.retire) row.checks.push(...harness.retire(target, context, row.steps));
      if ((on || target.harness === "codex") && !bins.some(hasCli)) {
        row.skipped = true;
        const needsCodex = target.harness === "codex" && existsSync(cacheDir(target.dir));
        row.checks.push(check("CLI", false, `${bins.join(" or ")} not found, so this was skipped`, `install ${harness.name} if Orca runs it`, !needsCodex));
        continue;
      }
      if (!on) {
        row.checks.push(...(await harness.off(target, context, row.steps)));
        continue;
      }
      if (write) row.steps.push(...(await harness.install(target, context)));
      row.checks.push(...(await harness.doctor(target, context)));
      if (target.harness === "codex") t3InCodex ||= await t3PstackInCodex(target);
    } catch (err) {
      row.steps = err.steps ?? row.steps;
      // Rerunning alone repeats an error such as a config file that does not parse.
      row.checks.push(check(write ? "install" : "doctor", false, err.message, `${hint} once the cause above is fixed`));
    }
  }
  const sheet = sheetPath(env, home);
  report.sheet = on ? doctorSheet(sheet, { catalog, roles: facts.roles, tiers: facts.tiers, retired: facts.retired }) : { path: sheet, checks: [] };
  report.orca = {
    settings: on ? settingsLines({ data, claudeDir, t3InClaude: t3PstackInClaude(home), t3InCodex }) : [],
    checks: on ? [orcaCheck(env), ...sessionChecks({ env, claudeDir, home, data })] : checks,
  };
  const all = [...report.homes.flatMap((row) => row.checks), ...report.sheet.checks, ...report.orca.checks];
  report.failed = all.filter((c) => !c.ok && !c.warn).length;
  report.warnings = all.filter((c) => !c.ok && c.warn).length;
  report.summary = summary(report);
  return { report, json: values.json };
}

// A URL as the report shows it: without a user name and password, which can
// be a token, and without the query and fragment, which can carry one too.
// An ssh:// URL keeps a user name, since SSH signs in with a key. Doctor's
// output is what a bug report pastes.
const URL_TEXT = /\b([a-z][a-z0-9+.-]*:\/\/)(?:([^\s/?#@"'`]*)@)?([^\s?#"'`]*)(?:[?#][^\s"'`]*?)?(?=[,;.:)\]]*(?:[\s"'`]|$))/gi;
export const redact = (text) =>
  text.replace(URL_TEXT, (_, scheme, user, rest) => scheme + (user && /^ssh:/i.test(scheme) && !user.includes(":") ? `${user}@` : "") + rest);

export function render({ command, on, summary, version, source, leftAlone, homes, sheet, orca, failed, warnings }, home) {
  const brief = command === "status";
  const lines = brief ? [summary] : [`orca-pstack ${version} from ${source}`, summary];
  if (leftAlone.length) {
    const flags = leftAlone.map(({ harness, dir }) => `--${HARNESSES[harness].flag} ${dir}`).join(", ");
    lines.push(`This run's home folder is not your account's, so what lies outside it was left alone. To include a folder, name it: ${flags}`);
  }
  const section = (title, steps, checks) => {
    if (brief) checks = checks.filter((c) => !c.ok && !c.warn);
    if (!checks.length && !steps.length) return;
    lines.push("", title);
    for (const step of steps) lines.push(`  - ${step}`);
    for (const c of checks) {
      lines.push(`  ${c.ok ? "ok  " : c.warn ? "warn" : "FAIL"}  ${c.name}: ${c.detail}`);
      if (!c.ok) lines.push(`        fix: ${c.fix}`);
    }
  };
  for (const row of homes) section(`${HARNESSES[row.harness].name}  ${row.dir}`, row.steps, row.checks);
  section(`Model sheet  ${sheet.path}`, [], sheet.checks);
  section("Orca", [], orca.checks);
  if (brief) return lines.join("\n").replace(homePath(home), "~");
  if (on) {
    lines.push("", "Orca settings that scope orca-pstack to Orca (Settings > Agents):");
    for (const line of orca.settings) lines.push(`  ${line}`);
    lines.push("", "Antigravity and OpenCode have no pstack in Orca until you add the --add-dir and OPENCODE_CONFIG settings above and restart the agents.");
  }
  if (command === "disable" || command === "enable") lines.push("", "Restart agent servers and open new chats.");
  const changed = homes.flatMap((row) => row.steps).length;
  const count = (n, noun) => `${n} ${noun}${n === 1 ? "" : "s"}`;
  lines.push(
    "",
    `${command === "doctor" ? "" : changed ? `${count(changed, "change")}. ` : "Nothing to change. "}` +
      (failed ? `${count(failed, "check")} failed` : warnings ? "No checks failed" : "Every check passes") +
      (warnings ? `, ${count(warnings, "warning")}.` : "."),
  );
  return lines.join("\n").replace(homePath(home), "~");
}

// The home folder where it starts a path and ends at a separator, and not
// inside single quotes, where a shell would not expand the ~.
const homePath = (home) => new RegExp(`(?<=^|[\\s=\`"(:;])${home.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=[/\\\\]|$|[\\s\`"),:;])`, "gm");

// npx runs the bin through a symlink, so compare real paths.
const invoked = process.argv[1] && existsSync(process.argv[1]) ? realpathSync(process.argv[1]) : null;
if (invoked === fileURLToPath(import.meta.url)) {
  const home = homedir();
  try {
    const { usage, report, json } = await run(process.argv.slice(2), process.env, home);
    if (usage) {
      console.error(USAGE);
      process.exitCode = 2;
    } else {
      const shown = JSON.parse(JSON.stringify(report), (_, value) => (typeof value === "string" ? redact(value) : value));
      console.log(json ? JSON.stringify(shown, null, 2) : render(shown, home));
      process.exitCode = report.failed ? 1 : 0;
    }
  } catch (err) {
    console.error(`orca-pstack: ${redact(err.message)}`);
    process.exitCode = 2;
  }
}
