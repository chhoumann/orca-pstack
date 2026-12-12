import { lstatSync, mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// An empty home and a disabled install can look alike. Remember only the
// user's choice, before changing discovery, so a retry finishes the switch.
export function control(command, data) {
  if (lstatSync(data, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`move the link at ${data} aside`);
  const marker = join(data, "off");
  const off = lstatSync(marker, { throwIfNoEntry: false });
  if (off && (!off.isFile() || off.size)) throw new Error(`move the unrecognized ${marker} aside`);
  if (command === "disable" && !off) {
    mkdirSync(data, { recursive: true, mode: 0o700 });
    writeFileSync(marker, "", { flag: "wx" });
  }
  if (command === "enable" && off) unlinkSync(marker);
  return { on: command === "enable" || (command !== "disable" && !off), write: !["doctor", "status"].includes(command) };
}

export function summary({ on, failed, homes, sheet }) {
  const parts = [on ? "Orca on" : "Orca off"];
  if (failed) parts.push("incomplete");
  const checks = homes.flatMap((h) => h.checks);
  if (checks.some((c) => c.name === "CLI" || c.name === "same-name skills")) parts.push("some targets unchecked");
  if (on) {
    if (!checks.some((c) => c.name === "installed" && c.ok)) parts.push("no verified install");
    else parts.push(sheet.hook === "off" ? "session hook off, skills available on request" : `session hook ${sheet.hook}`);
    parts.push("host settings unverified");
  }
  return parts.join(" | ");
}
