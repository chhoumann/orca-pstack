// models.json is the Orca model policy every stamped Models section and
// setup-pstack's sheet block derive from.
// parseModels checks its shape when the generator loads it, and a role label
// is the runtime join key between the sheet the user writes and the prose that
// tells the agent which role to look up.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { orcaRegions, sheetBlock } from "../tools/derive-orca.mjs";
import { loadModels, parseModels } from "../tools/generate.mjs";
import { markdownFiles, walk } from "../tools/validate-skills.mjs";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const pluginDir = join(repoRoot, "plugins/pstack");
const skillsDir = join(pluginDir, "skills");
const raw = JSON.parse(readFileSync(join(repoRoot, "plugins/pstack/models.json"), "utf8"));
const models = loadModels();

describe("committed models.json", () => {
  test("the file stays one row per role so a role change is a one-line diff", () => {
    const text = readFileSync(join(repoRoot, "plugins/pstack/models.json"), "utf8");
    expect(text.match(/^\s*\{ "role"/gm)).toHaveLength(raw.roles.length);
  });
});

describe("parseModels", () => {
  const anySkill = () => true;
  const parse = (mutate, skillExists = anySkill) => {
    const policy = structuredClone(raw);
    mutate(policy);
    return () => parseModels(policy, skillExists);
  };
  const role = (policy, label) => policy.roles.find((r) => r.role === label);

  test.each(["default", "fast", "panel", "judges"])("a missing %s tier throws naming it", (tier) => {
    expect(parse((p) => delete p.tiers[tier])).toThrow(`models.json: tiers has no "${tier}"`);
  });

  test("a tier entry outside the Orca sheet grammar throws naming the tier", () => {
    expect(parse((p) => (p.tiers.default = "opus"))).toThrow(
      'models.json: tier "default": "opus" does not start with <agentId>/<modelId>',
    );
    expect(parse((p) => (p.tiers.fast = "inherit-parent"))).toThrow(
      'models.json: tier "fast" must name a target, not inherit the parent',
    );
    expect(parse((p) => (p.tiers.default = "claude/claude-opus-5-5  effort=xhigh"))).toThrow(
      "is not one entry written with single spaces",
    );
  });

  test("a single-model tier holds one entry, and the panel and the judges a list of two families", () => {
    expect(parse((p) => (p.tiers.default = [p.tiers.default]))).toThrow('models.json: tier "default" must be one entry, not a list');
    expect(parse((p) => (p.tiers.judges = p.tiers.judges[0]))).toThrow('models.json: tier "judges" must be a list');
    expect(parse((p) => (p.tiers.panel = ["claude/claude-opus-5-5", "antigravity/claude-sonnet-5-5-high"]))).toThrow(
      'models.json: tier "panel" needs at least two model families',
    );
    expect(parse((p) => (p.tiers.judges = ["claude/claude-opus-5-5"]))).toThrow(
      'models.json: tier "judges" needs at least two model families',
    );
    expect(parse((p) => (p.tiers.panel = ["codex/gpt-6.1-sol", "codex/gpt-6.1-sol"]))).toThrow(
      'models.json: tier "panel" lists an entry twice',
    );
  });

  test("a role naming an undefined tier throws naming the role and the tier", () => {
    expect(parse((p) => (role(p, "bug-fix").tier = "strongset"))).toThrow(
      'models.json: role "bug-fix" names tier "strongset", which tiers does not define',
    );
  });

  test("a duplicate role label or alias throws naming it", () => {
    expect(parse((p) => p.roles.push({ ...role(p, "swarm workers") }))).toThrow('models.json: role "swarm workers" appears twice');
    expect(parse((p) => (role(p, "bug-fix").alias = "hillclimb"))).toThrow(
      'models.json: role "hillclimb" appears twice',
    );
  });

  test("a role whose skill directory does not exist throws naming both", () => {
    expect(parse(() => {}, (skill) => skill !== "swarm")).toThrow(
      'models.json: role "swarm workers" names skill "swarm", which has no SKILL.md',
    );
  });

  test("a retired label that is still a role throws, so a live line is never skipped", () => {
    expect(parse((p) => p.retired.push("swarm workers"))).toThrow('models.json: "swarm workers" is both a role and retired');
    expect(parse((p) => delete p.retired)).toThrow('models.json: "retired" must be a list');
  });
});

describe("role labels reach the prose", () => {
  // The prose may hyphenate a label ("swarm-workers" for the sheet's
  // "swarm workers") and names only the first segment of a comma-joined label.
  const normalize = (text) => text.toLowerCase().replace(/[-\s]+/g, " ");

  function skillProse(skill) {
    return markdownFiles(join(skillsDir, skill))
      .map((file) => {
        const lines = readFileSync(file, "utf8").split("\n");
        const owned = orcaRegions(models)
          .filter((r) => r.file === relative(repoRoot, file))
          .map((r) => r.locate(lines))
          .filter(Boolean);
        return lines.filter((_, i) => !owned.some(([s, e]) => i >= s && i < e)).join("\n");
      })
      .join("\n");
  }

  for (const role of models.roles) {
    test(`"${role.role}" is named by the ${role.skill} skill outside its stamped regions`, () => {
      const needle = normalize(role.role.split(",")[0]);
      expect(normalize(skillProse(role.skill))).toContain(needle);
    });
  }
});

// poteto-mode tells the chat that a sheet without the `# defaults:` line it
// names came from an older setup, and to ask for a /setup-pstack rerun. So
// every number the plugin or a rule's replacement names must be the one
// setup-pstack writes, or every current sheet reads as stale.
describe("the sheet's defaults line", () => {
  const written = sheetBlock(models).find((line) => line.startsWith("# defaults: "));
  const rules = JSON.parse(readFileSync(join(repoRoot, "tools/substitutions.json"), "utf8")).substitutions;
  const named = (where, text) => [...text.matchAll(/# defaults: \d+/g)].map(([line]) => `${where}: ${line}`);

  test("every `# defaults:` line the plugin names is the one setup-pstack writes", () => {
    const names = [
      ...walk(pluginDir).flatMap((file) => named(relative(repoRoot, file), readFileSync(file, "utf8"))),
      ...rules.flatMap((rule, i) => named(`tools/substitutions.json substitutions[${i}].replacement`, rule.replacement)),
    ];
    expect(names.filter((name) => !name.endsWith(`: ${written}`))).toEqual([]);
    expect(names).toContain(`plugins/pstack/skills/poteto-mode/SKILL.md: ${written}`);
    // Every sheet setup-pstack has written since 0.1.0 carries this line, so a
    // new number tells every user to rerun setup: a major release.
    expect(written).toBe("# defaults: 1");
  });
});
