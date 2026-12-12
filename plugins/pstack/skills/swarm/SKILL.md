---
name: swarm
description: "Fan out N parallel workers, drain them, and return one report. Use for /swarm, 'swarm this', or parallel coverage, races, gauntlets, and exploration."
disable-model-invocation: true
---

# Swarm

## Start

Open a todolist with one entry per phase before launching anything.

1. Frame
2. Fan out
3. Aggregate
4. Report

## Phase A: Frame

1. State the done predicate and the artifact or report the swarm must return.
2. Choose the shape. Partition into slices, race N workers on identical briefs, or mix both. For a race or mixed shape, declare `first pass`, `rank all`, or `best-of` before spawning.
3. Pick the worker model from the `swarm workers` line in the model sheet. If the sheet or that line is missing, use the default in [Models](#models). For `auto` or `inherit-parent`, give `fanout` your own `--self <agent>/<model>` so the workers run on the parent model. If `worker-start` refuses an entry, use the default and say so. If it refuses the default, use another model of the same family that the agent lists. For a model race, name each arm's model up front. Pick each subagent's reasoning level for the job, per the Subagents section of the **poteto-mode** skill.
4. Give each worker its own writable output when it writes. When workers verify or measure commits, each brief names the exact SHAs. A measurement brief also names the method (sample count, what one sample is, order). The worker records both in its result.

## Phase B: Fan out

Spawn all N workers in one response with `scripts/fanout`, which starts them at most four at a time, per poteto-mode's Dispatch on Orca, on the step 3 entry, `inherit-parent` for `auto` or `inherit-parent`. Every worker runs on this machine, so a worker that writes gets its own worktree with `--placement new-child`, per poteto-mode's Dispatch on Orca.

When a worker must start from a non-default branch, it starts from that branch's head commit, per poteto-mode's Dispatch on Orca.

Every brief stands alone. Include the goal, scope, exact slice or race arm, how to verify, and what to report. Reports use `PASS`, `ISSUES`, or `BLOCKED` with evidence. A worker that can prove a defect reports `ISSUES` and lists every issue it can prove, not only the first.

If a worker drops out, proceed with N-1 and note it.

## Phase C: Aggregate

Read the terminal results. Drop a result that does not record the SHAs and method its brief names, and respawn that worker once. After a second miss, record a gap. A gap does not count as a pass. For coverage, every required slice needs a result. For a race, apply the selection rule declared up front. Use first pass, rank all, or best-of. Do not paste raw worker dumps.

## Phase D: Report

Return one consolidated in-chat report with a result table, issue one-liners, gaps or dropouts, and the race rule when used.

## Models

Role defaults on Orca, stamped from `plugins/pstack/models.json`. A role line in the model sheet overrides each one. The sheet is `~/.config/orca-pstack/models.md` (`$XDG_CONFIG_HOME/orca-pstack/models.md` when that is set), one per machine, and `/setup-pstack` writes it. Use poteto-mode's `scripts/fanout start --role <role> --spec <file>` for each dispatch. It reads the current sheet, even in an open chat. Reread the sheet before selecting seats or adjusting effort. An entry is `<agentId>/<modelId>` plus an optional `effort=<level>`. It splits at its first `/`, so a model ID with its own `/`, such as Pi's `<provider>/<model>`, is written whole after it. Antigravity takes the level in the model ID, such as `antigravity/gemini-4-neon-xhigh`, and no `effort`. `inherit-parent` or `auto` runs the role on your own agent and model.

- swarm workers: `claude/claude-opus-5-5 effort=high`
