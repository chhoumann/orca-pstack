---
name: interrogate
description: "Use for \"interrogate\", \"adversarial review\", \"multi-model review\", \"challenge this\", \"stress test this code\", \"find blind spots\", or \"tear this apart\". Adversaries try to break a change or design, and only findings proven by a run survive."
disable-model-invocation: true
---

# Interrogate

Adversaries try to break a change or a design. A finding survives only when a run proves it. Report the findings. Do not apply fixes.

## Frame

The scope is what the user names. Otherwise it is the branch diff from its merge base with the base branch, through the working tree. State the intent with the **in-your-own-words** skill, from the user's message, the commits, and the PR description. Ask the user when the intent is unclear.

## Fan out

Run Phase A steps 3 and 4 and Phase B of the **arena** skill, with four changes. Read the `interrogate reviewers` line in place of `arena runners`. Base each worktree on the scope: from the repository root, `GIT_INDEX_FILE=$(mktemp -u) sh -c 'git read-tree HEAD && git add -A && git commit-tree "$(git write-tree)" -p HEAD -m interrogate-scope'` prints a commit that holds HEAD and every uncommitted change, and leaves your files, index, and branches as they were. Pass it to `fanout` as `--base`. A copy made after `fanout` returns races the adversary it already started. Spawn each adversary as an Orca worker with no persona brief. In place of the arena task and rationale, give each adversary the scope, the intent, and this brief:

> Break this change. Prove each finding with a run against the real code, such as a failing test, a repro script, or command output that shows the wrong behavior. For a design or plan, run a prototype or probe the current tree. Keep repros in your own worktree. Report each finding with a title, the exact command, the output it printed, and the output the intent requires. Leave out anything you did not run. That covers style, naming, structure, and risks that need a future change to matter. No findings is a valid result.

## Verify

Verify each finding per arena Phase F by rerunning its command. Keep a finding when the output shows the failure and the failure breaks the intent. Drop the rest. Merge findings that share a root cause.

Skip arena Phases C, D, and E. Adversaries find different failures, so the verdict keeps every verified finding, not one adversary's list.

## Output

- **Intent**: the restatement.
- **Findings**: for each verified finding, the command, its output, how it breaks the intent, and the adversaries that found it. Say "no verified findings" when none survive.
- **Dropped**: for each adversary, the count of dropped findings and why.

## Models

Role defaults on Orca, stamped from `plugins/pstack/models.json`. A role line in the model sheet overrides each one. The sheet is `~/.config/orca-pstack/models.md` (`$XDG_CONFIG_HOME/orca-pstack/models.md` when that is set), one per machine, and `/setup-pstack` writes it. Use poteto-mode's `scripts/fanout start --role <role> --spec <file>` for each dispatch. It reads the current sheet, even in an open chat. Reread the sheet before selecting seats or adjusting effort. An entry is `<agentId>/<modelId>` plus an optional `effort=<level>`. It splits at its first `/`, so a model ID with its own `/`, such as Pi's `<provider>/<model>`, is written whole after it. Antigravity takes the level in the model ID, such as `antigravity/gemini-4-neon-xhigh`, and no `effort`. `inherit-parent` or `auto` runs the role on your own agent and model.

- interrogate reviewers: `claude/claude-fable-5-2 effort=high`, `claude/claude-opus-5-5 effort=high`, `antigravity/gemini-4-neon-xhigh`
