// Documentation states counts and the upstream pin in prose. Each is derivable from
// the tree, so this pins every occurrence to its source instead of trusting a
// hand edit to keep up.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { agentSkills } from "../tools/generate.mjs";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const readme = readFileSync(join(repoRoot, "README.md"), "utf8");
const skills = agentSkills(join(repoRoot, "plugins/pstack/skills"));
const principles = skills.filter(({ name }) => name.startsWith("principle-")).length;
const agents = readdirSync(join(repoRoot, "plugins/pstack/agents")).filter((f) => f.endsWith(".md")).length;
const pins = JSON.parse(readFileSync(join(repoRoot, "tools/upstream.json"), "utf8")).components;

const numbersBefore = (phrase) => [...readme.matchAll(new RegExp(`(\\d+) (?:${phrase})`, "g"))].map((m) => Number(m[1]));

describe("README facts match the tree", () => {
  test("skill directory, principle leaf, and agent counts", () => {
    expect(numbersBefore("skill directories")).toEqual([skills.length]);
    expect(numbersBefore("of them `principle-\\*` leaves")).toEqual([principles]);
    expect(numbersBefore("agents")).toEqual([agents]);
  });

  test("the pinned installer command names this release's tag", () => {
    const version = readFileSync(join(repoRoot, "VERSION"), "utf8").trim();
    expect([...readme.matchAll(/npx -y github:chhoumann\/orca-pstack#v([^\s`]+)/g)].map((m) => m[1])).toEqual([version]);
  });

  test("the Node floor the README states is the one package.json's engines makes npm warn below", () => {
    const { engines } = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8"));
    expect([...readme.matchAll(/Node (\d+(?:\.\d+)*) or later/g)].map((m) => `>=${m[1]}`)).toEqual([engines?.node]);
  });

  test("CI runs the installer on the Node floor package.json's engines names", () => {
    const { engines } = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8"));
    const ci = readFileSync(join(repoRoot, ".github/workflows/ci.yml"), "utf8");
    const start = ci.indexOf("\n  installer-node:\n") + 1;
    const next = ci.slice(start + 1).search(/\n  [\w-]+:\n/);
    const job = ci.slice(start, next === -1 ? undefined : start + 1 + next);
    expect([...job.matchAll(/node-version: "([^"]+)"/g)].map((m) => `>=${m[1]}`)).toEqual([engines?.node]);
  });

  test("the documented upstream pin matches every component's pin", () => {
    const named = [...readme.matchAll(/synced against upstream `([0-9a-f]+)`/g)].map((m) => m[1]);
    expect(named).toHaveLength(1);
    for (const { sha } of Object.values(pins)) expect(sha.startsWith(named[0])).toBe(true);
  });
});
