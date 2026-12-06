# Changes

## 0.2.5 - A coordinator that leaves unblocked units unassigned reports a stop

poteto-mode's Dispatch on Orca told a coordinator chat that "a worker's report wakes this chat, so end the turn instead of polling". That holds only while a worker runs. Orca wakes a coordinator chat when one of its workers reports, and its automations start new sessions rather than wake a chat. So a turn that ends with unblocked units and no worker running sleeps until the user writes. t3-pstack issue 74 reports this on T3, where a coordinator closed a round and sat idle for five hours with units ready to start. On 0.2.4, headless Claude Code coordinators did the same on Orca. Given a program and a round-scoped ask, 5 of 6 landed the round's unit, started nothing for the two units it unblocked, and ended with lines such as "Round 2 is finished." and "U3 and U4 can start next round."

**The fix.** The Dispatch on Orca insert gains a paragraph before the dispatch ledger:

> **End a turn only when every unblocked unit has a worker or a recorded wake.** Orca wakes this chat when a worker reports, so once no worker runs, only the user or the agent's own timer wakes it. Before you end a turn, start a worker for every unblocked unit, or note in the todolist or tracker why it waits and what will wake this chat for it. A turn that leaves an unblocked unit waiting on the user alone is a stop. Report it to the user as a stop, never as a finished round.

On this release, all 6 runs of the same case told the user that the unblocked units wait on them, such as "Nothing is running, so round 3 waits for your go."

The Orchestrate playbook that the issue names is not in this port. Lauren deleted it upstream at cursor/plugins `2f87c85`, before 0.1.0, and upstream has changed nothing in the synced components since the pin. The gap is in the port's own wake sentence, which every playbook that delegates reads, so the rule sits next to it.

This is a port release. It syncs nothing from Lauren's pstack, so all three components stay pinned at cursor/plugins `aa9d1df`, pstack 0.15.51. It is a patch release, since it fixes skill text. Rerun the installer after it, as after every release, so Codex trusts the session-start hook again.

Verification, on Linux with Orca 1.4.290 and Claude Code 2.1.337:

- Each run was a two-turn headless `claude -p` chat on Opus 5.5 at xhigh effort, with the plugin at its installed path, the user's own instructions, and a stand-in `orca` that answers in Orca's receipt shapes and starts no real worker. Turn 1 handed over a program tracked in `notes.md` and asked for one round. Turn 2 was the round's `worker_done` in Orca's wake format, after which two units were unblocked.
- With the ask scoped to the round, 0.2.4 ended 5 of 6 runs with unblocked units, no worker running, and no word that they wait on the user. The sixth still had a verifier running. This release ended 0 of 6 that way, and all 6 reported the stop. That is a Fisher exact two-sided p of 0.015.
- With "Drive it until every unit is merged" in the ask, neither version stalled. 0.2.4 started both units in 4 of 6 runs and had a redo worker running in 2. This release started both units in 6 of 6.
- The dry run of each component at `aa9d1df` exits 0, and `bun tools/generate.mjs --check` reports 14 generated files current. `bun test tests/` passes 455, skips 81, and fails 0, on 536 tests.

No Orca chat with real workers was run on the new text.

## 0.2.4 - Three skills name Orca's mechanisms where they named T3's

Three substitutions came from t3-pstack 2.8.0 with T3's replacement unchanged, so three skills sent an Orca chat to things that exist only in T3 Code:

- **worktree-cleanup**, step 3, said a worktree can be in use "even when their names never show in the thread list". Orca has no thread list. It now reads "never show in `orca worktree ps`", the list step 2 already reads.
- **recall**, step 3, had each block cite "the thread ID". An Orca chat is named by its Orca session ID, the ID `orca agent read` takes, so each block now cites "the chat's Orca session ID".
- **ketchup** drew numbers as "an `html_render` chart", a T3 tool. It now says "a chart for numbers, shown inline with the chat's own visuals tool where it has one", as its other visuals sentence already did.

Two new denylist entries, `\bthread (?:list|IDs?)\b` and `\bhtml_(?:render|preview)\b`, fail a sync that writes these terms again. The rule rationales also no longer cite sections of t3-pstack's `t3-tools.md`, which this repo never had. That change is to rationales only.

This is a port release. It syncs nothing from Lauren's pstack, so all three components stay pinned at cursor/plugins `aa9d1df`, pstack 0.15.51. It is a patch release, since it fixes skill text. Rerun the installer after it, as after every release, so Codex trusts the session-start hook again.

Verification, on Linux with Orca 1.4.290:

- With the two denylist entries and the old rules, the pstack dry run at `aa9d1df` failed on exactly `ketchup/SKILL.md:43`, `poteto-mode/playbooks/worktree-cleanup.md:5`, and `recall/SKILL.md:19`, and the other two components passed. With the new rules, all three dry runs exit 0.
- `orca --help` lists no thread list. `orca agent read` read a chat by the `structuredSession.sessionId` that `orca search` returned, and it refused the hit's other UUID. A worktree added outside Orca did not show in `orca worktree ps` for this repo, whose non-Orca worktree visibility is `hide`.
- `bun tools/generate.mjs --check` reports 14 generated files current. `bun test tests/` passes 455, skips 81, and fails 0, on 536 tests.

No headless or Orca chat was run on the new text.

## 0.2.3 - poteto-mode treats the sheet setup-pstack writes as current

poteto-mode told a chat that a model sheet without a `# defaults: 3` line came from an older setup, and to tell the user once per session to rerun `/setup-pstack`. orca-pstack numbers its sheet's defaults from 1. `/setup-pstack` has written `# defaults: 1` since 0.1.0, and no orca-pstack setup ever wrote 3, so a chat that followed the text called every sheet stale. Since 0.2.2 the session-start hook shows the `# defaults:` line to every Orca chat. On the 0.2.2 plugin, with the sheet `/setup-pstack` writes, a headless Claude Code chat told the user that the sheet "has `# defaults: 1`, but the current format needs `# defaults: 3`" and to rerun `/setup-pstack`. On this release, the same chat with the same sheet and prompt said the sheet is up to date. That is one run of each.

**The cause.** The substitution that rewrites upstream's "If the rule has no `# defaults: 3` line" came from t3-pstack 2.8.0's rules. It changed "rule" to "model sheet" and kept 3, the number that t3-pstack and Lauren's pstack write. orca-pstack started its own numbering at 1 and did not change that rule. A second rule carried 3 into setup-pstack's derived text, the base that its fork merges against. The fork itself already said 1.

**The fix.** Both rules now name `# defaults: 1`, and poteto-mode reads "If the model sheet has no `# defaults: 1` line, an older setup wrote it." A sheet that already carries `# defaults: 1` is current, and no user has to act. `models.json`, the hooks, and Lauren's skill text do not change. A new test in `tests/models.test.mjs` reads the number from the sheet block that setup-pstack writes. It fails when any file under `plugins/pstack`, or any substitution's replacement, names another number.

**Also in this tag: the installer fixes from [#9](https://github.com/chhoumann/orca-pstack/pull/9).** These merged without a version bump and reached `npx -y github:chhoumann/orca-pstack` from `main` when they merged. This is the first tag that carries them. For a folder at the Claude Code or Antigravity install path that is not an orca-pstack copy, `doctor` now says to move the folder and then rerun, as `install` does. When a managed Codex config turns the plugin off, `install` no longer prints an "enabled it" step, because that step never turned the plugin on. `writeAtomic`, which nothing called, is gone.

This is a port release. It syncs nothing from Lauren's pstack, so all three components stay pinned at cursor/plugins `aa9d1df`, pstack 0.15.51. It is a patch release, since it fixes skill text and installer output. Rerun the installer after it, as after every release, so Codex trusts the session-start hook again.

Verification, on Linux:

- On 0.2.2's rules, the new test failed, listing `plugins/pstack/skills/poteto-mode/SKILL.md: # defaults: 3` and substitutions 3 and 52. `tests/models.test.mjs` passed 20 and failed 1. On this release, it passes 21 and fails 0.
- The dry run of each component at `aa9d1df` exits 0, and `bun tools/generate.mjs --check` reports 14 generated files current. `bun test tests/` passes 454, skips 81, and fails 0, on 535 tests. The installer's end-to-end test was not rerun for this tag. #9 ran it at `4cd2847`.
- The two `claude -p` runs used `--plugin-dir` on the checkout, and `XDG_CONFIG_HOME` pointed at a throwaway directory. Its sheet was the one setup-pstack's step 5 writes when every default is kept.

No run was in an Orca chat that starts workers.

## 0.2.2 - The session-start hook shows the model sheet's role lines

The session-start hook now appends the model sheet's role lines after the routing text. This ports the hook change of t3-pstack 2.10.1 ([t3-pstack #104](https://github.com/chhoumann/t3-pstack/issues/104)). There, T3 chats picked a tool for their subagents before they had read the sheet. In t3-pstack's count, 11 of 25 T3 poteto-mode chats with subagents ran real work on the host's native `Agent` tool, outside the sheet.

The routing text asked the chat to read the sheet before its first subagent or panel, but the hook injected only that instruction. A chat could start its first worker without each role's agent, model, and effort in front of it.

This release claims no misroute rate for Orca. On the Linux agent host, 33 sessions received orca-pstack's routing text, 29 on Claude Code and 4 on Codex. Of those, 28 were dispatched Orca workers, which are leaves, and 5 were one-prompt smoke tests. None called a native subagent tool, and none started an Orca worker. The chats that start workers run on the coordinating machine, and their transcripts were not measured. The port is for parity with t3-pstack.

**The hook shows the sheet.** `session-start.sh` already decoded the sheet to check `session hook: off`. When the hook speaks and the sheet has a role line, it now appends the sheet's path and its role lines. It keeps the `# defaults:` and `# budget:` lines, and it leaves out other comments, blank lines, and the `session hook:` line:

```text
Model sheet (/home/you/.config/orca-pstack/models.md):
# defaults: 1
# budget: large (xhigh)
feature, refactoring: claude/claude-opus-5-5 effort=xhigh
...
```

The lines take the same output path as the routing text. Claude Code and Codex get them as plain text, and Antigravity and Devin get them inside the same JSON string. `session-start.ps1` writes the same bytes on Windows.

**The routing text says where the sheet is.** Its Orca paragraph now says that the role lines follow it. The chat reads the sheet file only when no lines are shown. The paragraph's worker rules do not change. A step that the playbook delegates runs as an Orca worker on its role's sheet entry, started with `scripts/fanout`, and an Orca worker is a leaf.

**What is not ported.** t3-pstack 2.10.1 also names each host's native subagent tool (`Agent`, `spawn_agent`, `invoke_subagent`) in its routing text and keeps that tool for read-only searches. orca-pstack does not take that text. On Orca every subagent is an Orca worker, as poteto-mode's Dispatch on Orca section says, and the routing text agrees with that section.

| Session | 0.2.1 | 0.2.2 |
| --- | --- | --- |
| Orca chat, sheet with role lines | Routing text, 1942 bytes | Routing text, 2021 bytes, and the sheet's lines |
| Orca chat, no sheet, or no role line | Routing text, 1942 bytes | Routing text, 2021 bytes |
| Sheet turns the hook off, outside Orca, or claimed by T3 | Nothing, or `{}` on Antigravity and Devin | The same |

Neither `hooks/hooks.json` nor `hooks/codex-hooks.json` changes, and both pins in `tools/frozen-hooks.json` stay. `models.json` and Lauren's skill text do not change. Every changed file is port-only: the two session-start scripts, the routing text, both READMEs, and the tests.

This is a port release. It syncs nothing from Lauren's pstack, so all three components stay pinned at cursor/plugins `aa9d1df`, pstack 0.15.51. It is a patch release, since it changes what the hook prints and adds no skill, capability, or harness. No user has to act. Rerun the installer after it, as after every release, so Codex trusts the session-start hook again.

Verification, on Linux:

- On 0.2.1's hook scripts and routing text, `tests/session-hook.test.mjs` and `tests/session-hook-windows.test.mjs` ran 102 tests. 78 passed, 1 skipped, and 23 failed, each failure with the `Model sheet (<sheet>):` lines missing. On this release's scripts, the same 102 tests pass 101, skip 1, and fail 0. The skip is the presence check that only CI's Windows job requires. PowerShell 7.7.0 ran the Windows file.
- With this machine's real sheet, which has nine role lines, `session-start.sh` and `session-start.ps1` wrote the same bytes by `cmp`: 2794 for Codex and 2883 for Antigravity's JSON reply. mawk, gawk, `gawk --posix`, and busybox awk print the same sheet lines.
- `tools/install.mjs install --source <checkout>` installed the plugin into a throwaway `HOME`. A `claude -p` session (Claude Code 2.1.337) with `CLAUDE_CODE_PLUGIN_DIRS` on the installed copy, and a `codex exec` session (codex-cli 0.174.0) with Orca's `-c plugins.orca-pstack@orca-pstack.enabled=true`, each recorded the routing text and then the sheet's path and 11 lines in its transcript. Each model quoted the `Model sheet` and `bug-fix:` lines back.
- `bun tools/generate.mjs --check` reports 14 generated files current. `bun test tests/` passes 452, skips 81, and fails 0. With PowerShell on `PATH` and `PSTACK_REQUIRE_WINDOWS_HOOK=1`, it passes 485, skips 48, and fails 0. The dry run of each component at `aa9d1df` exits 0, and shellcheck passes on `session-start.sh`.

No run was on macOS or Windows, and none was in an Orca chat that starts workers.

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
