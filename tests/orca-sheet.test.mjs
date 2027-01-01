// The Orca sheet grammar, its check against a detect-models.mjs catalog, and
// the parsers that build that catalog from each CLI's own listing.
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { detect, parseInstalled, parseOrcaModels } from "../plugins/pstack/skills/setup-pstack/scripts/detect-models.mjs";
import * as orcaSheet from "../plugins/pstack/skills/setup-pstack/scripts/orca-sheet.mjs";
import { checkSheet, family, parseEntry, parseSheet, readSheet, roleEntries, sheetPath, withEffort, workerArgs } from "../plugins/pstack/skills/setup-pstack/scripts/orca-sheet.mjs";
import { sheetCases } from "./session-hook-sheets.mjs";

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

  // fanout passes the model ID to worker-start as the value after --model.
  test("a model ID part that starts with a dash is no model ID, so it never reaches worker-start as a flag", () => {
    expect(() => parseEntry("claude/--worktree")).toThrow("does not start with <agentId>/<modelId>");
    expect(() => parseEntry("pi/anthropic/-x")).toThrow("does not start with <agentId>/<modelId>");
  });

  // Orca lists some Claude models with a 1M context suffix, such as claude-fable-5-1[1m].
  test("a model ID may end in one [1m], which worker-start gets whole, and brackets anywhere else fail", () => {
    const entry = parseEntry("claude/claude-opus-5-6[1m] effort=xhigh");
    expect(entry).toEqual({ agent: "claude", model: "claude-opus-5-6[1m]", effort: "xhigh" });
    expect(workerArgs(withEffort(entry, "low").entry)).toEqual(["--agent", "claude", "--model", "claude-opus-5-6[1m]", "--effort", "low"]);
    for (const target of ["claude/[1m]", "claude/opus[1m", "claude/opus[1m]/other", "claude/opus[1m][1m]", "claude/opus[2m]"]) {
      expect(() => parseEntry(target)).toThrow("does not start with <agentId>/<modelId>");
    }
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
    expect(family("route[1m]")).toBe("route");
    expect(family("openrouter/anthropic/claude-fable[1m]")).toBe("claude-fable");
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

  test("the same target twice is a duplicate however the entries are spaced", () => {
    const sheet = "arena runners: claude/claude-opus-5-5 effort=high, claude/claude-opus-5-5  effort=high, antigravity/gemini-4-neon-xhigh\n";
    expect(checkSheet(parseSheet(sheet), opts(CATALOG))).toEqual(["arena runners: lists the same target twice"]);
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

  // A line the checker cannot read may be the one the user meant for any role,
  // so the default would run a model they did not choose. One bad line used to
  // stop every role with a TypeError (#28); now it stops them naming the line.
  test("a sheet the checker refuses resolves no role, and the error names each problem", () => {
    const sheet = "Feature, refactoring: codex/gpt-6.2-sol\nbug-fix: codex/gpt-6.2-sol effort=high \nswarm workers: codex/gpt-6.2-sol effort=high\n";
    for (const role of ["feature, refactoring", "bug-fix", "swarm workers"]) {
      expect(() => roleEntries(sheet, models, role)).toThrow('line 1: not a "<role>: <value>" line');
      expect(() => roleEntries(sheet, models, role)).toThrow('line 2: not a "<role>: <value>" line');
    }
    expect(() => roleEntries("bug-fix: codex/gpt-6.2-sol\nhillclimb: claude/--x\n", models, "bug-fix")).toThrow("hillclimb:");
  });

  test("a retired role's line leaves the sheet's other lines in force", () => {
    const sheet = `${models.retired[0]}: claude/claude-opus-5-5\nbug-fix: codex/gpt-6.2-sol effort=high\n`;
    expect(roleEntries(sheet, models, "bug-fix").map((e) => e.text)).toEqual(["codex/gpt-6.2-sol effort=high"]);
  });

  // Windows PowerShell 5.1's `>` writes UTF-16 LE with a byte-order mark, and
  // the session-start hooks read such a sheet.
  test("a sheet in UTF-16 LE after a byte-order mark reads as its text", () => {
    const dir = mkdtempSync(join(tmpdir(), "orca-sheet-"));
    try {
      const text = "# defaults: 1\r\nbug-fix: codex/gpt-6.2-sol effort=high\r\n";
      writeFileSync(join(dir, "utf16.md"), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, "utf16le")]));
      writeFileSync(join(dir, "utf8.md"), `\uFEFF${text}`);
      for (const file of ["utf16.md", "utf8.md"]) {
        expect(readSheet(join(dir, file))).toBe(text);
        expect(roleEntries(readSheet(join(dir, file)), models, "bug-fix").map((e) => e.text)).toEqual(["codex/gpt-6.2-sol effort=high"]);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("the sheet lives at one path per machine", () => {
    expect(sheetPath({}, "/home/x")).toBe("/home/x/.config/orca-pstack/models.md");
    expect(sheetPath({ XDG_CONFIG_HOME: "/xdg" }, "/home/x")).toBe("/xdg/orca-pstack/models.md");
  });
});

// Claude Code's model list is its picker's short list. On Claude Code 2.1.341
// it named claude-fable-5-1 and not claude-fable-5-2, and the CLI ran
// claude-fable-5-2, claude-sonnet-5-5, claude-haiku-5-5, and claude-opus-5,
// none of them listed. Codex refused gpt-5.4, gpt-5.5, and gpt-9-nope, which
// its cache does not list, with "unknown provider for model".
describe("a model the agent's own list leaves out", () => {
  const MEASURED = {
    agents: [
      { id: "claude", models: [{ id: "claude-opus-5-5", efforts: ["low", "medium", "high", "xhigh", "max"] }, { id: "claude-fable-5-1", efforts: ["low", "medium", "high", "xhigh", "max"] }] },
      { id: "codex", models: [{ id: "gpt-6.2-sol", efforts: ["low", "medium", "high", "xhigh", "max", "ultra"] }] },
      { id: "antigravity", models: [{ id: "gemini-4-neon-xhigh", efforts: [] }, { id: "gemini-4-neon-high", efforts: [] }] },
    ],
  };
  const sheetOf = (file) => readFileSync(join(root, file), "utf8").match(/```markdown\n([\s\S]*?)```/)[1];

  test("on Claude Code is a warning, so the shipped defaults pass on a machine whose list omits them", () => {
    const defaults = sheetOf("plugins/pstack/skills/setup-pstack/SKILL.md");
    expect(checkSheet(parseSheet(defaults), opts(MEASURED))).toEqual([]);
    expect(checkSheet(parseSheet(""), opts(MEASURED))).toEqual([]);
    const { warnings } = orcaSheet.checkSheetFull(parseSheet(defaults), opts(MEASURED));
    expect(warnings).toEqual([
      'arena runners: claude/claude-fable-5-2: Claude Code\'s model list does not name "claude-fable-5-2", and that list leaves out models Claude Code runs, so this entry is not checked here',
      'interrogate reviewers: claude/claude-fable-5-2: Claude Code\'s model list does not name "claude-fable-5-2", and that list leaves out models Claude Code runs, so this entry is not checked here',
    ]);
  });

  test("on Codex still fails, since Codex runs only the models its list names", () => {
    expect(checkSheet(parseSheet("bug-fix: codex/gpt-9-nope effort=high\n"), opts(MEASURED))).toEqual(['bug-fix: codex/gpt-9-nope: "codex" does not list model "gpt-9-nope"']);
  });
});

// The session-start hooks show the chat a sheet's role lines by patterns of
// their own, in sh and PowerShell, and tests/session-hook*.test.mjs hold each
// hook to these cases. The parser must take exactly the same lines, so the
// chat never reads a line fanout would not run, and never misses one it would.
describe("the hooks' sheet cases", () => {
  const keys = new Set(models.roles.flatMap((r) => [r.role, r.alias].filter(Boolean)));
  const parses = (text) => {
    try {
      parseEntry(text);
      return true;
    } catch {
      return false;
    }
  };
  const cases = sheetCases.filter((c) => !c.off && (typeof c.sheet === "string" || Buffer.isBuffer(c.sheet)));
  test.each(cases.map((c) => [c.name, c]))("%s: the parser takes exactly the role lines the hooks show", (_, { sheet, shown }) => {
    const dir = mkdtempSync(join(tmpdir(), "orca-sheet-"));
    try {
      writeFileSync(join(dir, "models.md"), sheet);
      const taken = parseSheet(readSheet(join(dir, "models.md")))
        .filter((l) => keys.has(l.key) && l.value.split(",").every(parses))
        .map((l) => `${l.key}: ${l.value}`);
      expect(taken).toEqual(shown.filter((line) => !line.startsWith("#")));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("orca-sheet.mjs CLI", () => {
  test("exits 0 on a good sheet, 0 with a warning for a model Claude Code's list leaves out, and 1 naming each problem", () => {
    const dir = mkdtempSync(join(tmpdir(), "orca-sheet-"));
    try {
      writeFileSync(join(dir, "catalog.json"), JSON.stringify(CATALOG));
      writeFileSync(join(dir, "good.md"), "bug-fix: claude/claude-opus-5-5 effort=high\n");
      writeFileSync(join(dir, "bad.md"), "bug-fix: codex/gpt-9\n");
      writeFileSync(join(dir, "unlisted.md"), "bug-fix: claude/claude-opus-9\n");
      const good = spawnSync("node", [script, join(dir, "good.md"), join(dir, "catalog.json")], { encoding: "utf8" });
      expect(good.status).toBe(0);
      expect(good.stdout).toContain("ok: every role line parses and dispatches on this Orca");
      const bad = spawnSync("node", [script, join(dir, "bad.md"), join(dir, "catalog.json")], { encoding: "utf8" });
      expect(bad.status).toBe(1);
      expect(bad.stdout).toContain('bug-fix: codex/gpt-9: "codex" does not list model "gpt-9"');
      const unlisted = spawnSync("node", [script, join(dir, "unlisted.md"), join(dir, "catalog.json")], { encoding: "utf8" });
      expect(unlisted.status).toBe(0);
      expect(unlisted.stdout).toContain(`warning: bug-fix: claude/claude-opus-9: Claude Code's model list does not name "claude-opus-9"`);
      writeFileSync(join(dir, "utf16.md"), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("bug-fix: claude/claude-opus-5-5 effort=high\r\n", "utf16le")]));
      const utf16 = spawnSync("node", [script, join(dir, "utf16.md"), join(dir, "catalog.json")], { encoding: "utf8" });
      expect(utf16.stdout).toBe("ok: every role line parses and dispatches on this Orca\n");
      expect(utf16.status).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("detect-models.mjs, on Orca's own catalog", () => {
  test("orca agent installed lists each agent ID", () => {
    expect(parseInstalled(JSON.stringify({ ok: true, result: { agents: [{ id: "claude" }, { id: "antigravity", default: true }] } }))).toEqual(["claude", "antigravity"]);
    expect(() => parseInstalled("{}")).toThrow("no agents list");
  });

  // Shapes `orca agent models --agent <id> --json` printed on Orca 1.4.304.
  test("orca agent models gives each model its levels, and an alias the model it resolves to", () => {
    const reply = { ok: true, result: { models: [
      { id: "claude-opus-5-5", resolvedModel: "claude-opus-5-5", efforts: [{ value: "high", label: "High" }, { value: "xhigh", label: "Extra high" }] },
      { id: "haiku", resolvedModel: "claude-sonnet-4-6", efforts: [{ value: "low", label: "Low" }] },
      { id: "opencode/big-pickle", efforts: [] },
    ] } };
    expect(parseOrcaModels(JSON.stringify(reply))).toEqual({ models: [
      { id: "claude-opus-5-5", efforts: ["high", "xhigh"] },
      { id: "haiku", efforts: ["low"], resolvedModel: "claude-sonnet-4-6" },
      { id: "opencode/big-pickle", efforts: [] },
    ] });
  });

  test("no list, an empty list, or an agent that takes no model leaves the agent unchecked, with the reason", () => {
    expect(parseOrcaModels(JSON.stringify({ ok: true, result: { models: [] } }))).toEqual({ models: null, reason: "Orca lists no models for it" });
    expect(parseOrcaModels(JSON.stringify({ ok: false, error: { code: "model_catalog_unavailable", message: "cursor: The provider account is signed out." } }))).toEqual({ models: null, reason: "cursor: The provider account is signed out." });
    expect(parseOrcaModels(JSON.stringify({ ok: false, error: { code: "capability_unsupported", message: "Agent opencode2 does not support --model at launch." } }))).toEqual({
      models: null,
      reason: "Agent opencode2 does not support --model at launch.",
      takesModel: false,
    });
  });

  test("detect asks Orca once per installed agent", () => {
    const calls = [];
    const run = (args) => {
      calls.push(args.join(" "));
      if (args[1] === "installed") return JSON.stringify({ ok: true, result: { agents: [{ id: "codex" }, { id: "amp" }] } });
      if (args[3] === "codex") return JSON.stringify({ ok: true, result: { models: [{ id: "gpt-6.2-sol", efforts: [{ value: "high" }] }] } });
      return JSON.stringify({ ok: false, error: { code: "capability_unsupported", message: "Agent amp does not support --model at launch." } });
    };
    expect(detect({ run })).toEqual({ agents: [
      { id: "codex", models: [{ id: "gpt-6.2-sol", efforts: ["high"] }] },
      { id: "amp", models: null, reason: "Agent amp does not support --model at launch.", takesModel: false },
    ] });
    expect(calls).toEqual(["agent installed --json", "agent models --agent codex --json", "agent models --agent amp --json"]);
  });
});

describe("checkSheet on Orca's catalog", () => {
  const ORCA = {
    agents: [
      { id: "claude", models: [
        { id: "claude-opus-5-5", efforts: ["high", "xhigh"] },
        { id: "opus", efforts: ["high", "xhigh"], resolvedModel: "claude-opus-5-5" },
        { id: "sonnet", efforts: ["high"], resolvedModel: "claude-sonnet-4-6" },
      ] },
      { id: "antigravity", models: [{ id: "gemini-4-neon", efforts: ["low", "medium", "high", "xhigh"] }, { id: "gemini-4-carbon", efforts: ["low", "medium", "high"] }] },
      { id: "grok", models: null, reason: "Orca lists no models for it" },
      { id: "opencode2", models: null, reason: "Agent opencode2 does not support --model at launch.", takesModel: false },
    ],
  };

  test("two Claude aliases are one family", () => {
    expect(checkSheet(parseSheet("arena runners: claude/opus effort=high, claude/sonnet effort=high\n"), opts(ORCA))).toContain(
      "arena runners: a panel needs at least two model families among its targets (inherit-parent does not count), got claude",
    );
  });

  // The reply Orca 1.4.327 gave for Claude's Fable row, cut to the fields read.
  test("a [1m] model is looked up by its whole ID, and counts as its own family on a panel", () => {
    const { models: listed } = parseOrcaModels(JSON.stringify({ ok: true, result: { models: [{ id: "claude-fable-5-1[1m]", resolvedModel: "claude-fable-5-1", efforts: [{ value: "high" }] }] } }));
    const catalog = { agents: [{ id: "claude", models: listed }, ...ORCA.agents.slice(1)] };
    const sheet = (effort) => parseSheet(`arena runners: claude/claude-fable-5-1[1m] effort=${effort}, antigravity/gemini-4-neon-xhigh\n`);
    const found = (effort) => {
      const { problems, warnings } = orcaSheet.checkSheetFull(sheet(effort), opts(catalog));
      return [...problems, ...warnings].filter((p) => p.startsWith("arena runners:"));
    };
    expect(found("high")).toEqual([]);
    expect(found("low")[0]).toBe("arena runners: claude/claude-fable-5-1[1m]: effort=low is not one of high for this model");
  });

  test("an Antigravity level in the model ID is checked against the base model's levels", () => {
    const sheet = "arena runners: claude/claude-opus-5-5 effort=high, antigravity/gemini-4-neon-xhigh\nswarm workers: antigravity/gemini-4-carbon-xhigh\n";
    expect(checkSheet(parseSheet(sheet), opts(ORCA)).filter((p) => !p.includes("tier default"))).toEqual(['swarm workers: antigravity/gemini-4-carbon-xhigh: "antigravity" does not list model "gemini-4-carbon-xhigh"']);
  });

  test("an agent with no list is a warning, and one that takes no model is a problem", () => {
    const { problems, warnings } = orcaSheet.checkSheetFull(parseSheet("bug-fix: grok/grok-4.7 effort=high\nhillclimb: opencode2/opencode/big-pickle\n"), opts(ORCA));
    expect(problems.filter((p) => !p.includes("tier default"))).toEqual([
      'hillclimb: opencode2/opencode/big-pickle: Orca starts "opencode2" only on the model in its own config (Agent opencode2 does not support --model at launch.), so no sheet entry can name one',
    ]);
    expect(warnings).toContain('bug-fix: grok/grok-4.7: Orca has no model list for "grok" (Orca lists no models for it), so this entry is not checked here');
  });
});
