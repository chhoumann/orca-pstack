// The model sheet: one per machine, written by /setup-pstack. The installer
// only checks it, and orca-pstack never wrote a copy or a link anywhere else.
import { existsSync, readFileSync } from "node:fs";

import { checkSheetFull, parseSheet } from "../../plugins/pstack/skills/setup-pstack/scripts/orca-sheet.mjs";
import { check } from "./common.mjs";

export { sheetPath } from "../../plugins/pstack/skills/setup-pstack/scripts/orca-sheet.mjs";

// Each agent names a plugin's skill its own way, as the README says.
const SETUP_HINT =
  "run setup-pstack in an Orca chat: /orca-pstack:setup-pstack on Claude Code and Antigravity, $orca-pstack:setup-pstack on Codex, setup-pstack on OpenCode";

export function doctorSheet(path, { catalog, roles, tiers, retired = [] }) {
  if (!existsSync(path)) return [check("model sheet", true, "none, so every role runs on its default")];
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch (err) {
    return [check("model sheet", false, `unreadable: ${err.message}`, SETUP_HINT)];
  }
  const { problems, warnings } = checkSheetFull(parseSheet(text), { roles, defaults: tiers, catalog, retired });
  return [
    check(
      "model sheet",
      problems.length === 0,
      problems.length ? problems.join("; ") : catalog ? "every line parses and dispatches" : "every line parses (no --catalog, so entries were not checked against this machine)",
      SETUP_HINT,
    ),
    ...(problems.length === 0 && warnings.length
      ? [check("model sheet entries not checked", false, warnings.join("; "), "nothing to change; these entries may still run", true)]
      : []),
  ];
}
