#!/usr/bin/env node
// Write the catalog orca-sheet.mjs checks a sheet against: for each agent
// `orca agent installed --json` lists, the models and effort levels
// `orca agent models --agent <id> --json` reports. An alias such as `opus`
// keeps the model it resolves to, so a panel's families count it right. An
// agent Orca has no list for, such as one that takes its model from its own
// config or is signed out, gets `models: null` and the reason, and an empty
// list counts as none: orca-sheet.mjs then leaves its entries unchecked and
// says so.
//
//   node detect-models.mjs > catalog.json

import { execFileSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

// `orca agent installed --json` rows.
export function parseInstalled(json) {
  const agents = JSON.parse(json)?.result?.agents;
  if (!Array.isArray(agents)) throw new Error("orca agent installed --json returned no agents list");
  return agents.map((a) => a.id);
}

// One agent's `orca agent models --json` reply. `takesModel` is false where
// Orca says the agent takes no `--model` at launch, as it does for opencode2,
// amp, and droid; Orca 1.4.304 says so only in the message of a
// capability_unsupported error, which it also returns for an agent it cannot
// list, such as claude-agent-teams.
export function parseOrcaModels(json) {
  const reply = JSON.parse(json);
  if (!reply.ok) {
    const reason = reply.error?.message ?? "orca agent models failed";
    return { models: null, reason, ...(/does not support --model at launch/.test(reason) && { takesModel: false }) };
  }
  const models = (reply.result?.models ?? []).map((m) => ({
    id: m.id,
    efforts: (m.efforts ?? []).map((e) => (typeof e === "string" ? e : e.value)),
    ...(m.resolvedModel && m.resolvedModel !== m.id && { resolvedModel: m.resolvedModel }),
  }));
  return models.length ? { models } : { models: null, reason: "Orca lists no models for it" };
}

// The reply `orca` prints, which a failed call prints on stdout too.
function orca(args) {
  try {
    return execFileSync(process.env.ORCA_CLI_COMMAND || "orca", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (err) {
    return err.stdout?.trim() ? err.stdout : JSON.stringify({ ok: false, error: { message: String(err.stderr || err.message).trim().split("\n")[0] } });
  }
}

export function detect({ run = orca } = {}) {
  return { agents: parseInstalled(run(["agent", "installed", "--json"])).map((id) => ({ id, ...parseOrcaModels(run(["agent", "models", "--agent", id, "--json"])) })) };
}

const invoked = process.argv[1] && existsSync(process.argv[1]) ? realpathSync(process.argv[1]) : null;
if (invoked === fileURLToPath(import.meta.url)) {
  const catalog = detect();
  for (const agent of catalog.agents.filter((a) => a.models === null)) console.error(`${agent.id}: no model list (${agent.reason}), so its entries stay unchecked`);
  console.log(JSON.stringify(catalog, null, 2));
}
