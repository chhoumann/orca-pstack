// The Orca sheet grammar, its check against a detect-models.mjs catalog, and
// the parsers that build that catalog from each CLI's own listing.
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { detect, parseAgyModels, parseClaudeListing, parseCodexCache, parseInstalled } from "../plugins/pstack/skills/setup-pstack/scripts/detect-models.mjs";
import { checkSheet, family, parseEntry, parseSheet, roleEntries, sheetPath, workerArgs } from "../plugins/pstack/skills/setup-pstack/scripts/orca-sheet.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const models = JSON.parse(readFileSync(join(root, "plugins/pstack/models.json"), "utf8"));
const script = join(root, "plugins/pstack/skills/setup-pstack/scripts/orca-sheet.mjs");
const opts = (catalog) => ({ roles: models.roles, defaults: models.tiers, catalog, retired: models.retired });

// The agents and levels this machine measured in docs/SPIKES.md and docs/FEASIBILITY.md.
const CATALOG = {
  agents: [
    { id: "claude", models: [{ id: "claude-opus-5-5", efforts: ["low", "medium", "high", "xhigh", "max"] }, { id: "claude-fable-5-2", efforts: ["low", "medium", "high", "xhigh", "max"] }] },
    { id: "codex", models: [{ id: "gpt-6.2-sol", efforts: ["low", "medium", "high", "xhigh", "max", "ultra"] }] },
    { id: "antigravity", models: [{ id: "gemini-4-neon-xhigh", efforts: [] }, { id: "gemini-4-neon-high", efforts: [] }] },
    { id: "grok", models: null },
  ],
};

describe("parseEntry", () => {
  test("an entry is an agent, a model, and an optional effort", () => {
    expect(parseEntry("claude/claude-opus-5-5 effort=xhigh")).toEqual({ agent: "claude", model: "claude-opus-5-5", effort: "xhigh" });
    expect(parseEntry("antigravity/gemini-4-neon-xhigh")).toEqual({ agent: "antigravity", model: "gemini-4-neon-xhigh", effort: null });
    expect(parseEntry("pi/anthropic/claude-sonnet-5-5")).toEqual({ agent: "pi", model: "anthropic/claude-sonnet-5-5", effort: null });
    expect(parseEntry(" inherit-parent ")).toBeNull();
    expect(parseEntry("auto")).toBeNull();
  });

  test("a T3 target, another option, a level above xhigh, or an Antigravity effort fails naming the entry", () => {
    expect(() => parseEntry("claudeAgent/claude-opus-5-5 effort=xhigh")).toThrow("does not start with <agentId>/<modelId>");
    expect(() => parseEntry("claude/claude-opus-5-5 reasoningEffort=high")).toThrow('"reasoningEffort=high" is not effort=<level>');
    expect(() => parseEntry("codex/gpt-6.2-sol effort=max")).toThrow("no role runs above xhigh");
    expect(() => parseEntry("antigravity/gemini-4-neon effort=xhigh")).toThrow("takes the level in the model ID");
    expect(() => parseEntry("auto effort=high")).toThrow("takes no options");
  });

  test("worker-start flags carry --effort only when the entry has one, and inherit runs on --self", () => {
    expect(workerArgs(parseEntry("claude/claude-fable-5-2 effort=high"))).toEqual(["--agent", "claude", "--model", "claude-fable-5-2", "--effort", "high"]);
    expect(workerArgs(parseEntry("antigravity/gemini-4-neon-xhigh"))).toEqual(["--agent", "antigravity", "--model", "gemini-4-neon-xhigh"]);
    expect(workerArgs(null, "codex/gpt-6.2-sol effort=high")).toEqual(["--agent", "codex", "--model", "gpt-6.2-sol", "--effort", "high"]);
    expect(() => workerArgs(null)).toThrow("inherit-parent needs --self");
  });

  test("a family is the first segment of the model ID's last part, and Fable is its own", () => {
    expect(family("claude-opus-5-5")).toBe("claude");
    expect(family("claude-fable-5-2")).toBe("claude-fable");
    expect(family("gemini-4-neon-xhigh")).toBe("gemini");
    expect(family("claude-sonnet-5-5-high")).toBe("claude");
    expect(family("openrouter/gpt-6.2-sol")).toBe("gpt");
  });
});

describe("checkSheet", () => {
  const setup = readFileSync(join(root, "plugins/pstack/skills/setup-pstack/SKILL.md"), "utf8");
  const defaults = setup.match(/```markdown\n(# pstack model configuration \(Orca\)[\s\S]*?)```/)[1];

  test("the sheet setup-pstack writes with every default dispatches on the measured catalog", () => {
    expect(checkSheet(parseSheet(defaults), opts(CATALOG))).toEqual([]);
  });

  test("an agent Orca has not installed, an unlisted model, or an unlisted level fails naming the role", () => {
    const problems = checkSheet(parseSheet("bug-fix: kiro/claude-opus-5-5\nhillclimb: codex/gpt-9\nperf-issue: codex/gpt-6.2-sol effort=minimal\n"), opts(CATALOG));
    expect(problems).toContain('bug-fix: kiro/claude-opus-5-5: Orca has no installed agent "kiro" (orca agent installed lists claude, codex, antigravity, grok)');
    expect(problems).toContain('hillclimb: codex/gpt-9: "codex" does not list model "gpt-9"');
    expect(problems).toContain("perf-issue: codex/gpt-6.2-sol: effort=minimal is not one of low, medium, high, xhigh, max, ultra for this model");
  });

  test("an agent with no listing passes on to worker-start", () => {
    expect(checkSheet(parseSheet("bug-fix: grok/grok-4.7 effort=high\n"), opts(CATALOG))).toEqual([]);
  });

  test("a panel needs two families, and one family twice is still one", () => {
    const problems = checkSheet(parseSheet("arena runners: claude/claude-opus-5-5 effort=high, claude/claude-opus-5-5 effort=low\n"), opts(CATALOG));
    expect(problems.some((p) => p.includes("a panel needs at least two model families"))).toBe(true);
  });

  test("a role with no line must dispatch its default here", () => {
    const noAgy = { agents: CATALOG.agents.filter((a) => a.id !== "antigravity") };
    const problems = checkSheet(parseSheet(""), opts(noAgy));
    expect(problems).toContain('arena runners (no line, tier default): antigravity/gemini-4-neon-xhigh: Orca has no installed agent "antigravity" (orca agent installed lists claude, codex, grok)');
  });

  test("a misspelled role, a bad hook value, and a duplicate line each fail", () => {
    const problems = checkSheet(parseSheet("bugfix: claude/claude-opus-5-5\nsession hook: maybe\nhillclimb: auto\nhillclimb: auto\n"), opts(null));
    expect(problems).toEqual(['"bugfix" is not a pstack role', 'session hook: "maybe" is not on or off', '"hillclimb" appears twice; only one line may set it']);
  });

  test("a role resolves to its sheet line, else its tier default", () => {
    expect(roleEntries("swarm workers: codex/gpt-6.2-sol effort=high\n", models, "swarm workers").map((e) => e.text)).toEqual(["codex/gpt-6.2-sol effort=high"]);
    expect(roleEntries(null, models, "interrogate reviewers").map((e) => e.text)).toEqual(models.tiers.panel);
    expect(() => roleEntries(null, models, "reviewers")).toThrow('"reviewers" is not a pstack role');
    // A role's name can hold a comma, so the list quotes each one.
    expect(() => roleEntries(null, models, "feature")).toThrow('"feature" is not a pstack role; the roles are "feature, refactoring", "bug-fix",');
  });

  // The checker names a line that is not `<role>: <value>`; until the user
  // fixes it, every role still resolves from the lines that parse.
  test("a line that does not parse is no role's line", () => {
    const sheet = "Feature, refactoring: claude/claude-opus-5-5\nbug-fix:claude/claude-opus-5-5\nswarm workers: codex/gpt-6.2-sol effort=high\n";
    const resolve = (role) => roleEntries(sheet, models, role).map((e) => e.text);
    expect(() => resolve("swarm workers")).not.toThrow();
    expect(resolve("swarm workers")).toEqual(["codex/gpt-6.2-sol effort=high"]);
    expect(resolve("feature, refactoring")).toEqual([models.tiers.default]);
  });

  test("the sheet lives at one path per machine", () => {
    expect(sheetPath({}, "/home/x")).toBe("/home/x/.config/orca-pstack/models.md");
    expect(sheetPath({ XDG_CONFIG_HOME: "/xdg" }, "/home/x")).toBe("/xdg/orca-pstack/models.md");
  });
});

describe("orca-sheet.mjs CLI", () => {
  test("exits 0 on a good sheet and 1 naming each problem", () => {
    const dir = mkdtempSync(join(tmpdir(), "orca-sheet-"));
    try {
      writeFileSync(join(dir, "catalog.json"), JSON.stringify(CATALOG));
      writeFileSync(join(dir, "good.md"), "bug-fix: claude/claude-opus-5-5 effort=high\n");
      writeFileSync(join(dir, "bad.md"), "bug-fix: claude/claude-opus-9\n");
      const good = spawnSync("node", [script, join(dir, "good.md"), join(dir, "catalog.json")], { encoding: "utf8" });
      expect(good.status).toBe(0);
      expect(good.stdout).toContain("ok: every role line parses and dispatches on this Orca");
      const bad = spawnSync("node", [script, join(dir, "bad.md"), join(dir, "catalog.json")], { encoding: "utf8" });
      expect(bad.status).toBe(1);
      expect(bad.stdout).toContain('bug-fix: claude/claude-opus-9: "claude" does not list model "claude-opus-9"');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("detect-models.mjs parsers", () => {
  test("orca agent installed lists each agent ID", () => {
    expect(parseInstalled(JSON.stringify({ ok: true, result: { agents: [{ id: "claude" }, { id: "antigravity", default: true }] } }))).toEqual(["claude", "antigravity"]);
    expect(() => parseInstalled("{}")).toThrow("no agents list");
  });

  test("Claude's list_models counts each model under its alias and its resolved ID", () => {
    const stdout = [
      '{"type":"system","subtype":"init"}',
      JSON.stringify({ type: "control_response", response: { response: { models: [
        { value: "default", resolvedModel: "claude-opus-5-5", supportedEffortLevels: ["low", "high"] },
        { value: "opus", resolvedModel: "claude-opus-5-5", supportedEffortLevels: ["low", "high", "xhigh"] },
        { value: "claude-fable-5-2", resolvedModel: "claude-fable-5-2", supportedEffortLevels: ["high"] },
      ] } } }),
    ].join("\n");
    expect(parseClaudeListing(stdout)).toEqual([
      { id: "claude-opus-5-5", efforts: ["low", "high", "xhigh"] },
      { id: "opus", efforts: ["low", "high", "xhigh"] },
      { id: "claude-fable-5-2", efforts: ["high"] },
    ]);
  });

  test("Codex's model cache gives each slug its reasoning levels", () => {
    const cache = JSON.stringify([{ slug: "gpt-6.2-sol", supported_reasoning_levels: [{ effort: "low" }, { effort: "xhigh" }] }]);
    expect(parseCodexCache(cache)).toEqual([{ id: "gpt-6.2-sol", efforts: ["low", "xhigh"] }]);
    expect(parseCodexCache(JSON.stringify({ models: [{ slug: "gpt-6-luna", supported_reasoning_levels: ["low"] }] }))).toEqual([{ id: "gpt-6-luna", efforts: ["low"] }]);
  });

  test("agy models gives one ID per level and skips its header", () => {
    expect(parseAgyModels("Fetching available models...\ngemini-4-neon-high\tGemini 4 Neon (High)\ngemini-4-neon-xhigh\tGemini 4 Neon (XHigh)\n")).toEqual([
      { id: "gemini-4-neon-high", efforts: [] },
      { id: "gemini-4-neon-xhigh", efforts: [] },
    ]);
  });

  test("an agent whose listing fails stays unchecked, with a note", () => {
    const { agents, notes } = detect({ installed: () => ["claude", "kiro"], listers: { claude: () => { throw new Error("claude: not signed in"); } } });
    expect(agents).toEqual([{ id: "claude", models: null }, { id: "kiro", models: null }]);
    expect(notes).toEqual(["claude: listing failed (claude: not signed in), so its models stay unchecked"]);
  });
});
