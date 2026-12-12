import { existsSync, mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { check } from "./common.mjs";

// Record intent before touching discovery. Even a blocked marker must not
// prevent disable from reaching other homes, including Codex.
export function control(command, data) {
  const marker = join(data, "off");
  const off = existsSync(marker);
  const checks = [];
  if (command === "disable" && !off) {
    try {
      mkdirSync(data, { recursive: true, mode: 0o700 });
      writeFileSync(marker, "", { flag: "wx" });
    } catch {
      checks.push(check("off marker", false, `could not write ${marker}`, `check ${data} and rerun disable before updating`));
    }
  }
  if (command === "enable" && off) unlinkSync(marker);
  return { on: command === "enable" || (command !== "disable" && !off), write: !["doctor", "status"].includes(command), checks };
}

export function summary({ on, failed, homes, sheet }) {
  const parts = [on ? "Orca on" : "Orca off"];
  if (failed) parts.push("incomplete");
  if (homes.some((h) => h.skipped)) parts.push("some targets unchecked");
  if (on) {
    if (!homes.some((h) => h.checks.some((c) => c.name === "installed" && c.ok))) parts.push("no verified install");
    else parts.push(sheet.hook === "off" ? "session hook off, skills available on request" : `session hook ${sheet.hook}`);
    parts.push("host settings unverified");
  }
  return parts.join(" | ");
}
