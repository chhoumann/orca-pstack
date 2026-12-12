---
name: setup-pstack
description: Configure which Orca agent and model pstack uses per role and at what reasoning budget. Detects the agents and models Orca can run and writes the model sheet that overrides the skill defaults. Use for /setup-pstack, "configure pstack models", "pstack budget", or changing pstack's model choices.
---

# Setup pstack

Write the model sheet, `~/.config/orca-pstack/models.md` (`$XDG_CONFIG_HOME/orca-pstack/models.md` when that is set), one per machine. It sets pstack's Orca agent and model per role, and every pstack skill reads it before it dispatches. `<plugin root>` below is the directory that holds this plugin's `skills/`.

## Steps

### 1. Detect available models

Run `node <plugin root>/skills/setup-pstack/scripts/detect-models.mjs > <catalog.json>`. It reads the agents `orca agent installed --json` lists, and for each the models and effort levels `orca agent models --agent <id> --json` reports. An agent Orca has no list for gets `models: null` with the reason, and the checker leaves its entries unchecked and says so; one Orca starts only on the model in its own config, such as `opencode2`, cannot be named on the sheet at all. Claude Code's list is its model picker's short list and leaves out models Claude Code runs, such as `claude-fable-5-2`, so a Claude model the catalog does not name is unchecked, not missing. Never write an entry for an agent the catalog does not list. Note what each agent takes. Claude Code and Codex take `effort=<level>`. Antigravity takes the level in the model ID, such as `antigravity/gemini-4-neon-xhigh`, and refuses `effort` above `high`, so its entries carry no `effort`. The aliases `inherit-parent` and `auto` are always valid.

### 2. Load current state

The default role-to-entry mapping is the sheet shape in step 5 below. If the sheet already exists, read it and treat its `# budget` line and its role values as the current choices. Otherwise start from those defaults. A line whose role is not in step 5 is from a retired role. Drop it, and drop any value that is not an Orca entry, such as a `claudeAgent/...` target from another host or a bare family name. Tell the user which lines you dropped.

### 3. Budget, map, and confirm

**(a) Ask for a budget.** Ask a structured multiple-choice question (`AskUserQuestion` on Claude Code, numbered options in plain text elsewhere). Offer these three options with these exact labels, and name the current budget when the sheet records one. With no sheet, say that `large` matches the skill defaults.

- `large - xhigh reasoning`
- `medium - high reasoning`
- `small - medium reasoning`

**(b) Apply it.** Build the working table from the defaults, and on a re-run keep any role you changed by agent, family, list, or alias (`inherit-parent`, `auto`). Families are the ones Phase A of the **arena** skill defines, so Fable is its own family. Each role has a target level, which is its default's level moved by the budget. `large` keeps it, `medium` lowers it one step, and `small` lowers it two steps, on the ladder `xhigh` > `high` > `medium` > `low`. No role runs above `xhigh`, and a target at the bottom of the ladder stays there. Set the level of every entry in the role, panel entries included, to the role's target. On Claude Code and Codex the level is `effort=<level>`, so `medium` turns `effort=xhigh` into `effort=high` and `effort=high` into `effort=medium`. On Antigravity the level is the model ID's last part, so `medium` turns `antigravity/gemini-4-neon-xhigh` into `antigravity/gemini-4-neon-high`, and `small` into `antigravity/gemini-4-neon-medium`. If the catalog does not list that level for the model, use its highest listed level at or below the target, else mark the role as needing a choice. A Claude model the catalog does not name at all keeps its entry, with the target level. `inherit-parent` and `auto` do not change. Opus 5.5 runs at standard speed, so never add a fast-mode setting.

**(c) Show the roles and confirm.** Show every role with its entry, marking any entry the checker in step 4 fails as needing a choice. Keep an entry it only warns about, such as a default Claude model that Claude Code's list leaves out, and show the user that warning. Also list each line step 2 dropped. Ask whether to accept as-is or change specific roles, offering the detected entries at `xhigh` or below plus `inherit-parent` and `auto` (both mean: this role runs on the dispatching chat's own agent and model) as the options. For panel roles (`arena runners`, `interrogate reviewers`) the value is a list, and one worker runs per entry, alias entries included, so the list length sets the count. Each panel list, and the cross-judge pool, needs at least two model families among its entries. A model's family is the first segment of its ID's last `/` part, such as `claude`, `gpt`, or `gemini`, except that Fable (`claude-fable-*`) is its own family. `arena cross-judge pool` is also a list, but Arena runs one judge. It tries only values from a vendor other than the dispatching chat's, in list order, so order it by preference. Fable and the other Claude models are one vendor. An `inherit-parent` or `auto` value never judges. `swarm workers` is the default entry for every worker unless a race or comparison assigns another per arm.

**(d) Ask about the session-start hook.** Ask whether orca-pstack's session-start hook should keep telling new Orca chats when to enter `/poteto-mode`. Write `session hook: on` or `session hook: off`. The hook stays silent outside Orca either way.

### 4. Validate

Write the candidate to a temp file and run `node <plugin root>/skills/setup-pstack/scripts/orca-sheet.mjs <candidate> <catalog.json>`. Fix every problem it prints. A line that starts with `warning:` is not a problem: keep that entry, never swap it for another model on a warning alone, and tell the user the entry could not be checked here. Every entry's level must be at `xhigh` or below. If `node` is missing, check each entry against the catalog by reading, and say so. A role with no line runs on its default, so add a line for any role whose default this machine cannot run.

### 5. Write the sheet

Overwrite the sheet with the candidate, creating its directory and writing through any symlink at its path (resolve it with `realpath`). The candidate carries the `# defaults: 1` line and a `# budget` line with the chosen label and the level that label names. If a different file is already there, run the checker on it and ask before you replace it. Overwrite the whole file so re-runs stay idempotent. Write no copy or link of the sheet anywhere else. With every default kept, the sheet reads:

```markdown
# pstack model configuration (Orca). One line per role. Delete a line to fall back to the skill default.
# `inherit-parent` or `auto` as a value: the role runs on the dispatching chat's own agent and model. Alias entries in a panel list still count toward its fan-out.
# defaults: 1
# budget: large (xhigh)
feature, refactoring: claude/claude-opus-5-5 effort=xhigh
bug-fix: claude/claude-opus-5-5 effort=xhigh
perf-issue: claude/claude-opus-5-5 effort=xhigh
hillclimb: claude/claude-opus-5-5 effort=xhigh
judgment and prose: claude/claude-opus-5-5 effort=xhigh
arena runners: claude/claude-fable-5-2 effort=high, claude/claude-opus-5-5 effort=high, antigravity/gemini-4-neon-xhigh
arena cross-judge pool: claude/claude-opus-5-5 effort=high, antigravity/gemini-4-neon-xhigh
swarm workers: claude/claude-opus-5-5 effort=high
interrogate reviewers: claude/claude-fable-5-2 effort=high, claude/claude-opus-5-5 effort=high, antigravity/gemini-4-neon-xhigh
session hook: on
```

### 6. Confirm

Tell the user the sheet was written. Role changes apply to the next dispatch. The session hook setting applies to new sessions. Re-running this skill updates it.

### 7. Offer a verification skill (optional)

Check whether the project has a way to drive the real app for proof (a `verify-*` skill, or an existing harness). If not, offer once: "want a project-local verification skill, so agents can drive the app the way a user does and prove changes work? I can generate one with /create-verification-skill." On yes, read [`../create-verification-skill/SKILL.md`](../create-verification-skill/SKILL.md) from this file and follow it. Do not call the Skill tool for it, since that tool refuses a skill only the user may invoke. On no, move on without pushing.

### 8. Offer a formal verification skill (optional)

Check whether the project already has a formal verification skill (a project skill that runs a model checker, a proof, or another verifier against the code). If not, offer once: "want a formal verification skill, so agents can prove a key property of your code holds in every case in scope, not only the cases tests reach? I can generate one with /create-formal-verification-skill." On yes, read [`../create-formal-verification-skill/SKILL.md`](../create-formal-verification-skill/SKILL.md) from this file and follow it. Do not call the Skill tool for it, since that tool refuses a skill only the user may invoke. On no, move on without pushing.
