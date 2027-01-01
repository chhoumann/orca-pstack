#!/usr/bin/env node
// The Orca model sheet: one `<role>: <entry>` line per role, or a
// comma-separated list for a panel role. An entry is `<agentId>/<modelId>`
// plus an optional `effort=<level>`, or `inherit-parent` (alias `auto`). An
// entry maps one to one onto `orca orchestration worker-start --agent <agentId>
// --model <modelId> [--effort <level>]`. The generator checks the models.json
// tiers with this file, fanout resolves a role with it, and setup-pstack and
// the installer's doctor check a sheet with it, the doctor without a catalog.
// The session-start hooks, which run without Node, show the chat a sheet's
// role lines by patterns of their own, and tests/orca-sheet.test.mjs holds
// this parser to the lines tests/session-hook-sheets.mjs says they show.
//
//   node orca-sheet.mjs <sheet.md> <catalog.json>
//
// prints one line per problem and exits 1 when there is any.

import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const INHERIT = ["inherit-parent", "auto"];
const HOOK_VALUES = ["on", "off"];

// No role runs above xhigh. The ladder the budget moves along, top first.
export const LADDER = ["xhigh", "high", "medium", "low"];
const LEVELS = new Set(["minimal", ...LADDER]);

// Antigravity's CLI lists each level as its own model ID, such as
// antigravity/gemini-4-neon-xhigh, and Orca refuses --effort above high for it
// (docs/SPIKES.md, S3), so its entries carry the level in the model ID.
export const LEVEL_IN_MODEL_ID = new Set(["antigravity"]);

// Throws on a malformed entry; returns null for an inherit alias. Spaces and
// tabs separate an entry's parts, and each part of a model ID starts with a
// letter or a digit, so no entry reaches worker-start as a flag. The ID may end
// in one `[1m]`, as in claude-fable-5-1[1m], which Orca lists for Claude Code.
export function parseEntry(text) {
  const shown = text.replace(/^[ \t]+|[ \t]+$/g, "");
  const [target, ...pairs] = shown.split(/[ \t]+/);
  if (INHERIT.includes(target)) {
    if (pairs.length) throw new Error(`"${shown}": ${target} takes no options`);
    return null;
  }
  const match = target.match(/^([a-z0-9][a-z0-9-]*)\/([A-Za-z0-9][A-Za-z0-9._@:-]*(?:\/[A-Za-z0-9][A-Za-z0-9._@:-]*)*(?:\[1m\])?)$/);
  if (!match) throw new Error(`"${shown}" does not start with <agentId>/<modelId>`);
  let effort = null;
  for (const pair of pairs) {
    const option = pair.match(/^effort=([a-z]+)$/);
    if (!option) throw new Error(`"${shown}": "${pair}" is not effort=<level>`);
    if (effort) throw new Error(`"${shown}" sets effort twice`);
    effort = option[1];
  }
  if (effort && !LEVELS.has(effort)) {
    throw new Error(`"${shown}": effort=${effort} is not one of ${[...LEVELS].join(", ")} (no role runs above xhigh)`);
  }
  if (effort && LEVEL_IN_MODEL_ID.has(match[1])) {
    throw new Error(`"${shown}": ${match[1]} takes the level in the model ID, such as antigravity/gemini-4-neon-xhigh, not effort=`);
  }
  return { agent: match[1], model: match[2], effort };
}

// Adjust a single role's level without asking the chat to repeat its model.
export function withEffort(entry, effort) {
  if (!entry) throw new Error("inherit-parent takes no --effort");
  if (!LEVELS.has(effort)) throw new Error(`--effort must be one of ${[...LEVELS].join(", ")}`);
  const { agent, model } = entry;
  let text = `${agent}/${model} effort=${effort}`;
  if (LEVEL_IN_MODEL_ID.has(agent)) {
    const level = model.lastIndexOf("-");
    if (level < 0 || !LEVELS.has(model.slice(level + 1))) throw new Error(`${agent}/${model} has no level to adjust`);
    text = `${agent}/${model.slice(0, level)}-${effort}`;
  }
  return { text, entry: parseEntry(text) };
}

// The worker-start flags for an entry. An inherit entry runs on `self`, the
// coordinator's own `<agentId>/<modelId>`.
export function workerArgs(entry, self) {
  const resolved = entry ?? (self ? parseEntry(self) : null);
  if (!resolved) throw new Error("inherit-parent needs --self <agentId>/<modelId>, the agent and model you run as");
  return [
    "--agent",
    resolved.agent,
    "--model",
    resolved.model,
    ...(resolved.effort ? ["--effort", resolved.effort] : []),
  ];
}

// The family is the first segment (`claude`, `gpt`, `gemini`) of the model ID's
// last `/` part, so a Claude model that Antigravity serves still counts as
// Claude, and a provider prefix such as `openrouter/` decides nothing. Fable is
// its own family, `claude-fable`, as Lauren's pstack has it since 0.15.42.
// A trailing `[1m]` is a context size, so `route[1m]` and `route` are one family.
export function family(model) {
  const id = model.split("/").pop().replace(/\[1m\]$/, "");
  return /^claude-fable(?:-|$)/.test(id) ? "claude-fable" : id.split("-")[0];
}

// A panel's families among its concrete targets. An inherit entry does not
// count: one sheet serves every chat on the machine, so its family depends on
// the chat that dispatches.
export function panelFamilies(entries) {
  return new Set(entries.filter(Boolean).map((e) => family(e.model)));
}

// The sheet's text, decoded as the session-start hooks decode it: UTF-16 LE
// after that byte-order mark, which Windows PowerShell 5.1's `>` writes, else
// UTF-8, without a leading byte-order mark.
export function readSheet(path) {
  const bytes = readFileSync(path);
  const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe;
  return bytes.toString(utf16 ? "utf16le" : "utf8").replace(/^\uFEFF/, "");
}

// Every line but blank lines and `#` headings, as `{ line, key, value }`, with
// no key or value when the line is not exactly `<key>: <value>`. A line ends
// at LF, and one CR at its end is dropped.
export function parseSheet(text) {
  return text.split("\n").flatMap((raw, i) => {
    const line = raw.replace(/\r$/, "");
    if (/^[ \t]*$/.test(line) || line.startsWith("#")) return [];
    const match = line.match(/^([a-z][a-z ,-]*[a-z]): (\S(?:.*\S)?)$/);
    return [{ line: i + 1, key: match?.[1], value: match?.[2] }];
  });
}

// The machine's sheet path. There is one sheet per machine and no fallback in
// an agent's home: orca-pstack never shipped one there.
export function sheetPath(env = process.env, home = homedir()) {
  const base = env.XDG_CONFIG_HOME?.trim() || join(home, ".config");
  return join(base, "orca-pstack", "models.md");
}

// The entries a role resolves to: its sheet line when the sheet has one,
// else its tier default. A sheet the checker refuses resolves no role, since a
// line it cannot read may be the one meant for this role, and the default
// would then run a model the user did not choose.
export function roleEntries(sheetText, models, roleName) {
  const role = models.roles.find((r) => r.role === roleName || r.alias === roleName);
  if (!role) throw new Error(`"${roleName}" is not a pstack role; the roles are ${models.roles.map((r) => `"${r.role}"`).join(", ")}`);
  let line;
  if (sheetText !== null) {
    const sheet = parseSheet(sheetText);
    const problems = checkSheet(sheet, { roles: models.roles, defaults: models.tiers, catalog: null, retired: models.retired });
    if (problems.length) {
      throw new Error(`the model sheet has problems, so no role resolves from it until they are fixed. Edit the sheet, or rerun setup-pstack:\n${problems.map((p) => `  ${p}`).join("\n")}`);
    }
    line = sheet.find((l) => l.key === role.role || l.key === role.alias);
  }
  const texts = line ? line.value.split(",") : [models.tiers[role.tier]].flat();
  return texts.map((t) => ({ text: t.trim(), entry: parseEntry(t) }));
}

// Problems with a parsed sheet, for the role vocabulary of models.json, its
// tier defaults, and a catalog of `{ agents: [{ id, models: [{ id, efforts }] | null }] }`.
// A role whose tier default is a list takes a list that spans two model
// families. A role with no line runs on its tier's default, so that default
// must dispatch here too. A `retired` role's line passes unchecked. With no
// catalog, as in the installer's doctor, only the grammar is checked.
export function checkSheet(sheet, options) {
  return checkSheetFull(sheet, options).problems;
}

// The problems, and the warnings: entries that a listing cannot confirm but
// that may still run, which a sheet keeps.
export function checkSheetFull(sheet, { roles, defaults, catalog, retired = [] }) {
  const problems = [];
  const warnings = [];
  const byRole = new Map(roles.flatMap((r) => [[r.role, r], ...(r.alias ? [[r.alias, r]] : [])]));
  const seen = new Set();
  for (const { line, key, value } of sheet) {
    if (!key) {
      problems.push(`line ${line}: not a "<role>: <value>" line (lowercase role, one space after the colon, no indent or markup)`);
      continue;
    }
    if (retired.includes(key)) continue;
    const canonical = byRole.get(key)?.role ?? key;
    if (seen.has(canonical)) problems.push(`"${key}" appears twice; only one line may set it`);
    seen.add(canonical);
    if (key === "session hook") {
      if (!HOOK_VALUES.includes(value)) problems.push(`session hook: "${value}" is not on or off`);
      continue;
    }
    const role = byRole.get(key);
    if (!role) {
      problems.push(`"${key}" is not a pstack role`);
      continue;
    }
    const texts = value.split(",");
    const isList = Array.isArray(defaults[role.tier]);
    if (!isList && texts.length > 1) problems.push(`${key}: takes one entry, not a list`);
    const entries = [];
    for (const text of texts) {
      try {
        entries.push(parseEntry(text));
      } catch (err) {
        problems.push(`${key}: ${err.message}`);
      }
    }
    const runnable = [];
    for (const entry of entries.filter(Boolean)) {
      const found = checkTarget(entry, catalog);
      problems.push(...found.problems.map((p) => `${key}: ${p}`));
      warnings.push(...found.warnings.map((w) => `${key}: ${w}`));
      if (!found.problems.length) runnable.push({ ...entry, model: found.resolvedModel ?? entry.model });
    }
    const targets = entries.filter(Boolean).map((e) => `${e.agent}/${e.model} ${e.effort}`);
    if (new Set(targets).size < targets.length) problems.push(`${key}: lists the same target twice`);
    if (isList) {
      const families = panelFamilies(runnable);
      if (families.size < 2) {
        problems.push(
          `${key}: a panel needs at least two model families among its targets (inherit-parent does not count), got ${[...families].join(", ") || "none"}`,
        );
      }
    }
  }
  for (const role of roles.filter((r) => !seen.has(r.role))) {
    for (const entry of [defaults[role.tier]].flat()) {
      const found = checkTarget(parseEntry(entry), catalog);
      problems.push(...found.problems.map((p) => `${role.role} (no line, tier default): ${p}`));
      warnings.push(...found.warnings.map((w) => `${role.role} (no line, tier default): ${w}`));
    }
  }
  return { problems, warnings };
}

// Claude Code's model list is its model picker's short list, not every model
// it runs. On Claude Code 2.1.341 it named claude-fable-5-1 and not
// claude-fable-5-2, and the CLI ran claude-fable-5-2, claude-sonnet-5-5,
// claude-haiku-5-5, and claude-opus-5, none of them listed. Codex resolves a
// model from its list: it refused gpt-5.4, gpt-5.5, and gpt-9-nope, which its
// list leaves out, with "unknown provider for model". So a Claude model the
// list leaves out is unchecked, not missing.
export const PARTIAL_LISTINGS = new Map([["claude", "Claude Code"]]);

// The listed model an entry names. Antigravity's entries name the level in
// the model ID, such as antigravity/gemini-4-neon-xhigh, where Orca lists gemini-4-neon
// with its levels.
function listedModel(listed, agent, model) {
  const exact = listed.models.find((m) => m.id === model);
  if (exact || !LEVEL_IN_MODEL_ID.has(agent)) return exact;
  const leveled = model.match(/^(.+)-([a-z]+)$/);
  const base = leveled && listed.models.find((m) => m.id === leveled[1] && (m.efforts ?? []).includes(leveled[2]));
  return base ? { id: model, efforts: [] } : undefined;
}

function checkTarget({ agent, model, effort }, catalog) {
  const none = { problems: [], warnings: [] };
  if (!catalog) return none;
  const at = `${agent}/${model}`;
  const listed = catalog.agents.find((a) => a.id === agent);
  if (!listed) return { ...none, problems: [`${at}: Orca has no installed agent "${agent}" (orca agent installed lists ${catalog.agents.map((a) => a.id).join(", ") || "none"})`] };
  if (listed.takesModel === false) {
    return { ...none, problems: [`${at}: Orca starts "${agent}" only on the model in its own config (${listed.reason}), so no sheet entry can name one`] };
  }
  if (!Array.isArray(listed.models)) {
    return { ...none, warnings: [`${at}: Orca has no model list for "${agent}"${listed.reason ? ` (${listed.reason})` : ""}, so this entry is not checked here`] };
  }
  const found = listedModel(listed, agent, model);
  if (!found && PARTIAL_LISTINGS.has(agent)) {
    const name = PARTIAL_LISTINGS.get(agent);
    return { ...none, warnings: [`${at}: ${name}'s model list does not name "${model}", and that list leaves out models ${name} runs, so this entry is not checked here`] };
  }
  if (!found) return { ...none, problems: [`${at}: "${agent}" does not list model "${model}"`] };
  if (effort && !(found.efforts ?? []).includes(effort)) {
    return { ...none, problems: [`${at}: effort=${effort} is not one of ${(found.efforts ?? []).join(", ") || "none"} for this model`] };
  }
  return { ...none, ...(found.resolvedModel && { resolvedModel: found.resolvedModel }) };
}

const invoked = process.argv[1] && existsSync(process.argv[1]) ? realpathSync(process.argv[1]) : null;
if (invoked === fileURLToPath(import.meta.url)) {
  const [sheetArg, catalogPath] = process.argv.slice(2);
  if (!sheetArg || !catalogPath) {
    console.error("usage: orca-sheet.mjs <sheet.md> <catalog.json>");
    process.exit(2);
  }
  const { roles, tiers, retired } = JSON.parse(readFileSync(new URL("../../../models.json", import.meta.url), "utf8"));
  const { problems, warnings } = checkSheetFull(parseSheet(readSheet(sheetArg)), {
    roles,
    defaults: tiers,
    catalog: JSON.parse(readFileSync(catalogPath, "utf8")),
    retired,
  });
  for (const problem of problems) console.log(problem);
  for (const warning of warnings) console.log(`warning: ${warning}`);
  if (problems.length) process.exit(1);
  console.log(
    warnings.length
      ? "ok: every role line parses and dispatches on this Orca, except that the warnings above could not be checked; keep those entries"
      : "ok: every role line parses and dispatches on this Orca",
  );
}
