# Changes

## 0.2.1 - The Eval playbook and poteto-mode name Orca entries, not T3 targets

Two rules carried over from t3-pstack 2.8.0 still wrote T3 Code's form into the derived skills, and Orca refused what they told the chat to pass.

- The Eval playbook's step 4 said an agent that only dispatches, polls, or packs results runs on `claudeAgent/claude-opus-5-5 effort=medium`. `claudeAgent` is T3's agent ID, and Orca's is `claude`. `fanout start --entry` and the sheet checker both refused the value with "does not start with <agentId>/<modelId>". The step now says that agent runs on the `swarm workers` entry at the `medium` level. The port already sends mechanical work and verification to that role, so the agent follows the user's sheet and `models.json` instead of a model pinned in the skill body.
- poteto-mode's "Match the model to the job" told the chat to set a level with T3's provider options, `reasoningEffort` on Codex and Grok and `thought_level` on Antigravity. An Orca entry takes only `effort=<level>`, and `fanout` refused both options. Antigravity carries the level in its model ID. The sentence now says so.
- Two new denylist entries fail a sync on a `claudeAgent/<model>` target or on either T3 option ID, so neither can come back. setup-pstack's `claudeAgent/...` example of a target from another host does not match the first.

No skill changes behavior beyond those two sentences. The 11 declared forks, both hooks files, and `models.json` are unchanged.

Verification, on Linux:

- With the denylist entries and the old rules, the pstack dry run at `aa9d1df` fails on `poteto-mode/playbooks/eval.md:20` and `poteto-mode/SKILL.md:96` and nothing else. With the new rules and `bun tools/sync.mjs pstack aa9d1df --bootstrap`, the dry run of each component at `aa9d1df` exits 0: pstack leaves 595 files unchanged with the 11 declared forks, cursor-team-kit leaves 6 unchanged, and thermos leaves 5 unchanged.
- `bun tools/generate.mjs --check` reports 14 generated files current, and `bun test tests/` passes 425, skips 25, and fails 0.

No run was in a live Orca session.

## 0.2.0 - A /no-prose skill, /statechart charts Lean 4 proofs, and the Eval playbook preregisters its controls

orca-pstack moves to Lauren Tan's pstack at cursor/plugins `aa9d1df` for all three components, and pstack's version moves from 0.15.48 to 0.15.51. The range holds three upstream pull requests, all to pstack: [#1366](https://github.com/cursor/plugins/pull/1366) (0.15.49), [#1389](https://github.com/cursor/plugins/pull/1389) (0.15.50), and [#1422](https://github.com/cursor/plugins/pull/1422) (0.15.51). cursor-team-kit and thermos have no change between `9e278fe` and `aa9d1df`, and their pins move with pstack's.

What changed upstream:

- `/statechart` takes a Lean 4 proof as well as a TLA+ model, and the first argument picks the workflow. `scripts/statechart FILE.lean THEOREM [--view FILE] [--tactics] [--out DIR]` elaborates the file once with Lean v4.34.1 and writes a lemma graph, a proof tree, a report with the shortest path to each unproven gap, and the extracted facts. It exits 1 for a `sorry`, a failing step, an open goal, native code, or a custom axiom. Lean comes from `LEAN_SYSROOT`, then `PATH`, then a pinned mise install. The compiler is the new `scripts/lean/` tree, covered by seven new test files and a corpus of ten proofs. `lean-live.test.ts` runs Lean and skips unless `LEAN_SYSROOT` is set. #1389 then tightened the skill's prose.
- `/no-prose` is a new skill that runs when the user types it. It inventories the agent-facing prose in scope, deletes claims that code or an existing check already enforces, turns other enforceable claims into types, lints, or tests, and prunes what survives by a blinded ablation that follows the Eval playbook.
- The Eval playbook scales the experiment to the change. It preregisters variants, tasks, checks, and the promote threshold, pairs the variant with an unmodified control, grades deterministically before any judge, swaps pairwise order to cancel position bias, and audits each run's transcript for adherence and contamination.
- poteto-help gains a `/no-prose` row, a close call that splits it from `/correct`, and the `/no-prose` and `/reframe` recipes. Its `/statechart` row names Lean 4 proofs.

What the port adapted:

- One new substitution. `/no-prose`'s inventory names `.cursor/rules/**` and `.cursor/skills/**`, which the denylist stops. The rule replaces only those two paths with `GEMINI.md` and every other instruction, rule, or skill file a harness used in the repo loads, with paths such as `AGENTS.override.md`, `.claude/rules/`, and `.agents/rules/` as examples. It names every harness, not only the one running, because the audit covers a repository other agents also work in. The rest of the skill is Lauren's text.
- The Eval playbook needed no new rule. Its existing rules anchor on sentences Lauren kept, so step 6 still reads each candidate's transcript with `orca orchestration worker-read`.
- `/statechart` needed no rule, since its new text and scripts name no Cursor mechanism. The skill script tests job already globs every skill's `scripts/test/`, so it runs the new Lean tests, and its comment now says the runner has no Lean either.
- The README's skill count moves to 68. The 11 declared forks, both hooks files, and `models.json` are unchanged.

This is a minor release, since it adds a skill and a capability. No user has to act, and neither hooks file changes. Rerun the installer after it, as after every release, so Codex trusts the session-start hook again.

Verification, on Linux:

- Before the new rule, the pstack dry run at `aa9d1df` failed on one denylist hit, `.cursor/` in `no-prose/SKILL.md`, and the other two components passed. With it, the dry run of each component at `aa9d1df` exits 0: pstack leaves 595 files unchanged with the 11 declared forks and 613 changed lines, as at `9e278fe`, cursor-team-kit leaves 6 unchanged, and thermos leaves 5 unchanged.
- `bun tools/generate.mjs --check` reports 14 generated files current, and `bun test tests/` passes 425, skips 25, and fails 0.
- The `statechart` directory matches `git archive aa9d1df pstack/skills/statechart` by `diff -r`, 498 files with the same two executables.
- The skill script tests as CI runs them, on Node 22.23.4 without TLC or Lean, pass 403, skip 88, and fail 0. The Lean files pass 94 and skip 18, all of them lean-live's.
- markdownlint-cli2 0.18.1, lychee 0.24.2's offline link check, actionlint 1.7.12, and zizmor 1.29.0 pass.

No run was on macOS or Windows, none ran Lean, and none was in a live Orca session.

## 0.1.0 - pstack on Orca

The first release of orca-pstack: Lauren Tan's pstack, synced from `cursor/plugins` at `9e278fe`, with its Cursor mechanics rewritten in place for Orca.

- Every subagent, panel, and fan-out runs as an Orca worker. `poteto-mode`'s Dispatch on Orca section states the rules, and `skills/poteto-mode/scripts/fanout` starts workers from a role's sheet line at most four at a time, prints the dispatch ledger from each worker's effective launch, and cleans up each worker, its worktree, and its branch.
- `/setup-pstack` writes the Orca model sheet, `~/.config/orca-pstack/models.md`, from the agents and models `detect-models.mjs` finds, and checks it with `orca-sheet.mjs`. An entry is `<agentId>/<modelId>` plus an optional `effort=<level>`. Antigravity carries the level in its model ID, such as `antigravity/gemini-4-neon-xhigh`.
- The session-start hook speaks only inside Orca, and stays silent wherever T3 Code's own markers show that t3-pstack routes the session, so both plugins can live on one machine.
- `npx -y github:chhoumann/orca-pstack install` installs the plugin for Claude Code (a copy Orca loads through `CLAUDE_CODE_PLUGIN_DIRS`), Codex (the `orca-pstack` marketplace, disabled in `config.toml` and enabled by Orca's Codex arguments), and Antigravity (`~/.gemini/config/plugins/orca-pstack`), and prints the Orca agent settings that scope it. `doctor` checks the result. Rerun the installer after each release, because Codex trusts the session-start hook only once the installer records its hash.
