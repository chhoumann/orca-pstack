# orca-pstack feasibility study

This study predates the private Antigravity and OpenCode installs. Use the [current settings](../README.md#install-update-and-check) for setup.

Goal: decide whether `t3-pstack` (pstack rewritten for T3 Code) can be ported to Orca as `chhoumann/orca-pstack`, by mapping every T3 tool it depends on against what Orca ships today.

Written 2026-11-28 against:

- `t3-pstack` 2.8.0 at `280a1ef`.
- Orca app and CLI 1.4.281 (`/Applications/Orca.app/Contents/Resources/bin/orca`), and `stablyai/orca` at `6dfc048549b`.

Evidence labels:

- **measured**: ran it on this machine and read the output.
- **source**: read it in Orca or t3-pstack source, CLI help, or a bundled skill guide. Not exercised.
- **inferred**: follows from the above, not checked directly.

## 1. Verdict

A clean port is feasible. Orca's orchestration model is close to T3's: an async child whose completion wakes the parent, cross-provider agents with model and effort flags, worktree-per-writer isolation, and a leaf rule for children. The skill text, the principles, the scripts, and most of the sync and generator tooling carry over unchanged. What changes is a thin layer: the dispatch section of `poteto-mode`, `setup-pstack`, the model sheet grammar, the installer's home discovery, and about 60 substitution rules.

Rough split (counted from the tree, see section 2):

- **Carries over verbatim**: 52 of 67 skill directories, whose text names nothing from T3. That covers all 24 `principle-*` leaves. Also every script (`watch-pr`, `statechart`, `worktree-audit.sh`, `log.sh`, `bootstrap.ts`), and the sync, generator, and validation tooling.
- **Mechanical rewrite**: the other 15 skill directories, 3 of the 4 personas, and the hook text, which together hold 31 files that name a T3 tool. 60 of the 142 substitution rules write that text. The other 82 rules rewrite Cursor terms into host-neutral text and carry over.
- **Rethink**: `setup-pstack` (model discovery), the installer's home discovery, PR watching and thread-bound timers (Orca has them only for bots), and worktree base selection.

There are three real gaps, none of them blocking:

1. No CLI verb lists an agent's models and efforts. The runtime has it (`agentSession.modelCatalog`), only the renderer calls it.
2. PR wake-ups and timers that wake a specific chat exist only for Orca bots (`orca automations watch-pr --bot`, `--runs-in chat:<id>`).
3. Orca plugins cannot ship agent skills yet, so distribution stays on each agent CLI's own plugin system, as it does in t3-pstack.

Each has a workaround that works today and a small upstream Orca PR that would close it (section 3.3).

One finding needs action now, whatever the port does. t3-pstack's session-start hook already fires inside Orca workers and tells them to dispatch through `delegate_task`, which does not exist here (**measured**: this worker's own context opened with `SessionStart:startup hook success: You have t3-pstack, pstack for T3 Code ... goes through delegate_task`). Both plugins' hooks need a host gate (section 4.7).

## 2. What t3-pstack is made of

| Part | Count | Where | T3 dependency |
|---|---|---|---|
| Skill directories | 67 (24 `principle-*`) | `plugins/pstack/skills/` | 31 files name a T3 tool (list below) |
| Agents (personas) | 4 | `plugins/pstack/agents/` | `poteto-agent`, `comment-sicko`, `thermo-nuclear-review-subagent`, `thermo-nuclear-code-quality-review-subagent`. Each is a brief read by path, so it is host-neutral except for the words `delegate_task child` |
| Playbooks | 22 | `skills/poteto-mode/playbooks/` | 10 name a T3 tool |
| Worker rules | 1 | `skills/poteto-mode/worker.md` | Leaf rule, no questions, PR style. Host-neutral apart from one `delegate_task` sentence |
| Model policy | 9 roles, 4 tiers | `plugins/pstack/models.json` | Entries are `<providerInstanceId>/<modelId> <optionId>=<value>` |
| Model sheet | 1 per machine | `~/.config/t3-pstack/models.md` | Written by `setup-pstack` from `orchestrator_capabilities` |
| Sheet checker | 1 | `skills/setup-pstack/scripts/t3-sheet.mjs` | Grammar, family rule, catalog check |
| Session-start hook | 3 hooks files, 2 scripts | `hooks/`, root `hooks.json` | Injects `session-start-context.md`, which names `delegate_task` |
| Scripts | 5 | `poteto-mode/scripts/`, `statechart/scripts/`, `show-me-your-work/scripts/` | None. They use `gh`, `git`, `bun` |
| Sync tooling | `sync.mjs`, `derive-t3.mjs`, `generate.mjs`, `validate-skills.mjs` | `tools/` | `derive-t3.mjs` is named for T3, its logic is generic |
| Substitutions | 142 rules, 22 denylist terms | `tools/substitutions.json` | 60 rules write T3 tool names into the text |
| Forks | 16 | `tools/forks.json` | 1 T3 feature fork (`setup-pstack`), 5 Markdown policy forks in T3 wording (`poteto-mode`, `feature`, `opening-a-pr`, `shipping`, `worktree-cleanup`), and 10 script forks (`watch-pr`, `bootstrap.ts`, `worktree-audit.sh`) that are host-neutral |
| Installer | `install.mjs` + 7 modules | `tools/install/` | `homes.mjs` reads `~/.t3/userdata/settings.json` `providerInstances`, `antigravity.mjs` writes T3's private profile |

Files that name a T3 tool (from `grep -E 'delegate_task|orchestrator_capabilities|watch_pull_request|schedule_task|t3_thread|task_status|task_cancel|preview_|isolation'`):

- `poteto-mode/SKILL.md`, `worker.md`, and playbooks `autonomous-run`, `autopilot-full`, `autopilot-stack`, `babysit`, `bug-fix`, `eval`, `opening-a-pr`, `session-pickup`, `shipping`, `worktree-cleanup`.
- `setup-pstack/SKILL.md` and `t3-sheet.mjs`.
- `arena`, `interrogate`, `swarm`, `thermos`, `no-comments`, `how`, `recall`, `reflect`, `automate-me`, `ketchup`, `show-me-your-work`, `poteto-help`.
- `poteto-agent.md` and both thermo-nuclear personas. `comment-sicko.md` names none.
- `session-start.sh` and `session-start-context.md`.

Use counts of each T3 tool across the plugin: `delegate_task` 39, `orchestrator_capabilities` 20, `providerInstanceId` 19, `isolation` 17, `watch_pull_request` 7, `t3_thread_read` 7, `task_status` 5, `schedule_task` 5, `t3_thread_list` 4, `task_cancel` 3, `t3_thread_search` 3, `childThreadId` 3, `t3_thread_send` 2, `t3_thread_configure` 2, `delete_scheduled_task` 2, `inheritedModel` 2, and one each of `unwatch_pull_request`, `t3_worktree_status`, `preview_snapshot`, `hasPendingChildRuns`, `clientRequestId`, `list_thread_pull_requests`.

## 3. Tooling parity matrix

### 3.1 Clean 1:1 mappings

| t3-pstack uses | Orca equivalent | Evidence |
|---|---|---|
| `delegate_task` with `mode: "async"`, then end the turn, and the child's completion wakes the thread | `orca orchestration worker-start --environment local --spec-file <f> --agent <id> [--model <id> --effort <lvl>] --worktree <placement>`, then end the turn. Orca wakes the coordinator on `worker_done` or an `escalation` | source: `orca skills get orchestration` ("Then **end your turn** ... Orca wakes you") |
| A `delegate_task` child is a leaf and starts no subagent | Orca's worker preamble: "Do only this task, yourself: no subagents or helper workers unless the task asks" | measured: this worker's preamble |
| A child never shows a person a question (`worker.md`) | Preamble: "Never use a local question prompt such as AskUserQuestion". Questions go up with `orca orchestration ask`, the coordinator answers with `reply --id` | measured: preamble. source: `orchestration ask` notes |
| Cross-provider dispatch (Claude, Codex, Grok, Antigravity, Kiro) | `--agent claude\|codex\|antigravity\|grok\|kiro\|cursor\|opencode\|pi\|omp\|amp\|droid\|muse\|devin` | measured: `orca agent installed --json` lists 14 agents here, `antigravity` is the default |
| `task_status` | `orca orchestration worker-show --dispatch <id>`, `worker-list`, `task-list` | measured: `worker-list --json` shows `"agent": "claude/claude-opus-5-5"` for this worker, which gives the dispatch ledger its provider and model |
| `task_cancel`, then confirm the task is terminal with no `hasPendingChildRuns` | `worker-stop --dispatch <id>`, which "stop[s] its supervised worker and its helpers" and exits 1 with `stop_unknown` when it cannot prove the stop | source: `orca --help`, `references/recovery-and-cleanup.md` |
| Follow-up to a live child (`t3_thread_send` to `childThreadId`) | `orca orchestration send --to dispatch:<id>`. A finished worker gets it as a follow-up Task and is reopened | source: orchestration skill |
| Child in the parent's checkout (default, `isolation: "shared"`) | `--worktree current` | source |
| Writer in an existing worktree it does not own | `--worktree path:<abs>` or another worktree selector | source: `worker-start --help` |
| Top-level owner threads for autopilot (`t3_thread_launch`) | `worker-start --worktree new-top-level --repo id:<repoId>` (supervised) or `orca worktree create --no-parent --agent <id> --prompt <brief>` (nothing comes back) | source |
| Answering a stuck owner's question (T3 pending requests) | `ask` / `reply`, plus decision gates: `gate-create --task`, `gate-resolve`, `gate-list` | source |
| Own thread ID (`t3_thread_configure` with no `threadId`) | `$ORCA_AGENT_SESSION_ID` in the environment, and the Orca session ID in the worker preamble | measured: `ORCA_AGENT_SESSION_ID` is set in this worker |
| `t3_worktree_status`, `t3_worktree_list` | `orca worktree current --json`, `orca worktree list`, `orca worktree ps --json` | source |
| `link_pull_request`, `list_thread_pull_requests` | `orca reference add <PR URL> --worktree current`, `orca reference list`, `orca worktree set --pr <n>` | source: `orca skills get orca-cli` |
| Thread history for `recall`, `automate-me`, `session-pickup` (`t3_thread_list`, `t3_thread_search`) | `orca search "<query>" [--agent <id>] [--path <p>] [--since <iso>] [--sort newest] [--cursor <c>] --json`. It searches every agent's sessions on the host and returns each transcript's `source.filePath` and a `resumeCommand` | measured: a search for `t3-pstack` returned Codex and Grok sessions with `.jsonl.zst` paths under `~/.codex/sessions` and `~/.grok/sessions` |
| Reading a child's transcript (`eval`, `show-me-your-work`) | `orca orchestration worker-read --dispatch <id> --source transcript --cursor <c>`. It stays readable after the worker's terminal is released | source: `worker-read` notes |
| Web UI evidence (`preview_*`) | `orca tab create`, `snapshot`, `click`, `fill`, `screenshot`, and the rest of the embedded browser verbs | source: `orca --help` |
| Simulator evidence (`device_*`) | `orca emulator attach/tap/type/gesture` for iOS and Android, and `orca computer` for native windows | source |
| Parallel fan-out in one response | One shell command per group of up to 4 starts, each with its own spec file and receipt file (`references/parallel-start.md`) | source |
| Session-start routing hook on Claude Code | The same plugin hook runs in Orca-launched Claude, chat or terminal | measured: this session's context starts with t3-pstack's hook output |
| Session-start routing hook on Codex | Orca's managed `CODEX_HOME` symlinks `plugins`, `skills`, and `hooks` to `~/.codex`, and mirrors `config.toml` along with the plugin's hook trust | measured: `.../orca/codex-runtime-home/home/plugins -> ~/.codex/plugins`, and both `config.toml` files hold `[hooks.state."t3-pstack@t3-pstack:hooks/codex-hooks.json:session_start:0:0"] trusted_hash = "sha256:ba5a98..."`. source: `CODEX_SYSTEM_RESOURCE_ENTRIES`, and per-account homes get the same sync (`runtime-home-service-managed-home.ts:136`). Corrected in 0.3.4: only the entry hash, `trusted_hash`, was compared. Codex 0.164 and later also trust a hook by `trusted_content_hash`, a hash of the plugin's files, and Orca copies a hook's trust from `~/.codex` only while its own home has none for that hook, so after an update its home kept the old hash and its Codex chats got `hook approval required` (measured on Orca 1.4.304) |
| Asking the user a structured question in the coordinator (`setup-pstack` budget) | Unchanged: `AskUserQuestion` on Claude Code, numbered options elsewhere | inferred |

### 3.2 Behavioral differences and friction

**F1. Reports are short by default.** T3 returns a child's whole reply through `task_status`. Orca's preamble tells each worker that `worker_done --body` is three sentences. A panel seat's findings, such as a thermo review or an interrogate finding list, must go to a file passed as `--report-path`, or the coordinator reads them with `worker-read`. With `--on`, that file is on the remote machine, so the worker pushes it or the coordinator reads the transcript. Source: worker preamble, `send` flags `--report-path` and `--files-modified`.

**F2. Starts are slower and capped per batch.** Each `worker-start` waits for agent readiness, "often about 10 seconds", and the guide caps a batch at about 4 per shell command (source: `references/parallel-start.md`). T3 listed `maxBatchThreads: 20` (source: `docs/t3-tools-upgrade-proposal.md`). A 3-seat panel fits in one batch. A 10-worker swarm takes three waves.

**F3. Effort is one flag, except on Antigravity.** Orca turns `--effort <level>` into each CLI's own flag: `--effort` on Claude and Grok, `-c model_reasoning_effort=` on Codex, `--thinking` on Pi (source: `automation-extra-agent-args.ts`, `agent-session-option-catalog-*.ts`). That is simpler than T3's per-provider option IDs (`effort`, `reasoningEffort`, `thought_level`). Antigravity is the exception:

- `agy` encodes the level in the model ID. Measured: `agy models` lists `gemini-4-neon-low|medium|high|xhigh`.
- Orca's Antigravity effort select offers only `low|medium|high` for a model it does not list, and it lists none (`models: []`). So `--effort xhigh` is refused before launch (source: `checkAgentLaunchModelPreferences`).
- Combining `--effort` with a leveled ID makes `agy` run another model (stablyai/orca#39556, `composeAntigravityLaunchModel`).

So the Gemini seat is `antigravity/gemini-4-neon-xhigh` with no effort option.

Effort ladders Orca accepts (source):

| Agent | Levels |
|---|---|
| Claude | `low`, `medium`, `high`, `xhigh`, `max`, per model from `list_models` |
| Codex | `minimal` through `ultra`. Measured: `~/.codex/models_cache.json` gives `gpt-6.2-sol` `low` through `ultra` |
| Grok | `low` through `xhigh` |
| Pi | `off` through `max` |
| OpenCode | none |

**F4. Model IDs are not checked before launch.** Orca checks `--effort` against its catalog, but it passes an unknown `--model` through as opaque for Claude and Codex (source: `agent-launch-model-preferences.ts`). A stale sheet entry fails at agent start, not at `setup-pstack` time. T3 rejected a bad target at `delegate_task`.

**F5. Provider instances become agent IDs.** T3 targets a provider instance (`claudeAgent`, `codex`, `codex_pool`, `antigravity`). Orca has one agent ID per CLI and one active account per agent (`orca account select`), with no per-worker `--account` (source: `worker-start --help`). A sheet cannot pin a worker to a second account.

**F6. A new child worktree does not start from your HEAD.** T3 `isolation: "worktree"` branches from the parent checkout's `HEAD`. Orca's `--worktree new-child` branches from the requested `--base-branch`, else the repo's `worktreeBaseRef` or default base (source: `resolveWorktreeCreateBase` in `src/main/workspaces/creation/worktree-create-base.ts`). The port must commit first and pass `--base-branch <current branch>`. Whether an unpushed local branch or a bare SHA works as `--base-branch` is untested, and it is Phase 0 spike S2. Uncommitted changes travel in neither system, so `interrogate` still copies them into each worktree.

**F7. Teardown differs.** A worker in `current` closes on its own after `worker_done`. A worker in a new worktree is kept open by default (`keepOpenByDefault` in the receipt), so the port must `worker-release` it and `orca worktree rm` its worktree after the merge (source: `worker-start` notes, `references/worker-teardown.md`). Terminals a worker opened without `--keep-open` close with it. A settled worker can still have a live process, so confirm with `worker-show` before reusing its worktree. That matches pstack's own stop-and-confirm rule in `opening-a-pr.md`.

**F8. Orca's skill guidance overlaps pstack's.** Orca's orchestration skill says "Add `--model` only if the user named one", and it keeps same-workspace "searches, reads and research" on native subagents. The sheet counts as the user naming models. The session-start text must state that precedence once, so a coordinator does not obey two dispatch policies.

**F9. Native subagents are a second path.** On Claude Code, the `Agent` tool (models `sonnet|opus|haiku|fable` plus `effort`) and the `Workflow` tool start Claude-only subagents that return in-context, with no 10-second start and no worktree. They are invisible to Orca's supervision, and Codex and Antigravity have no portable equivalent. pstack panels need several model families, so they must be Orca workers. Same-family read-only leaves (`how`, `recall` slices) could stay native. Open decision D2.

**F10. Nesting is deeper by default.** Orca allows nested workers to depth 4 by default, set in Settings (source: `NESTED_WORKER_MAX_DEPTH_DEFAULT = 4`). pstack keeps children as leaves unless a brief names a sub-agent, so the extra depth never comes into play unless autopilot owners run their own verifiers.

**F11. Antigravity's plugin home depends on how agy signs in.** Signed in with a Google account, Orca runs `agy` on `~/.gemini`, where `~/.gemini/config/plugins/t3-pstack` is installed today (measured). On any other method, Orca runs `agy` with `--gemini-dir` on its own home, which links the skill folders but not `config/plugins` (source: `antigravity-agy-orca-home.ts`, `antigravity-chat-user-skills.ts`). Do not fill that gap by linking orca-pstack's skills into `~/.gemini/config/skills`. T3's Antigravity profile symlinks that folder (measured), so the skills would leak into T3. Non-Google agy sign-ins in Orca simply go without orca-pstack until Orca links plugins too. See `COEXISTENCE.md`.

**F12. Mailbox reads consume mail.** A plain `orca orchestration check` marks its batch handled, so a script that polls it hides mail from the agent (source: `check` notes). Any pstack loop that watches for workers must not call `check`. In practice the coordinator ends its turn and Orca wakes it, which is what pstack already does on T3.

**F13. `agent read` shows only the newest 100 entries.** It has `--limit` (at most 100, newest first) and no cursor. `reflect` reads a whole transcript from its start. Use `worker-read --cursor` for workers, or read the JSONL at the `source.filePath` that `orca search` returns.

**F14. Search is per host, not per project.** pstack must not read other projects' chats. `orca search` filters with a repeatable `--path`, so the port passes each worktree path of the repo from `orca worktree list --repo`. Untested: whether `--path` matches a prefix or only an exact path.

### 3.3 True gaps, with workarounds and upstream PRs

| Gap | Affects | Workaround today | Small upstream Orca PR |
|---|---|---|---|
| **G1. No CLI for an agent's models and efforts.** The runtime exposes `agentSession.modelCatalog` (`structured-agent-session-options-read.ts`), and only the renderer calls it (`model-menu-catalog-read.ts`, `agent-launch-picker-host-reads.ts`) | `setup-pstack` step 1, the sheet checker | Read each CLI's own listing: `agy models` (measured), `~/.codex/models_cache.json` with `supported_reasoning_levels` (measured), and Claude's `list_models` control request over `claude -p --input-format stream-json --output-format stream-json --verbose`, which is the request Orca's own probe sends (source: `claude-model-list-probe.ts`) | `orca agent models --agent <id> [--worktree <sel>] [--relist] --json`, a CLI spec plus a handler over the existing RPC Closed since: Orca 1.4.304 has `orca agent models --agent <id> --json`, and `detect-models.mjs` reads it. |
| **G2. No dry-run of a launch choice.** You cannot check that a model and effort will launch without starting a worker | `setup-pstack` step 4 | Check efforts against the ladders in F3. Probe a doubtful model once with a throwaway `orca agent launch` and remove it | `orca agent models --check <model> [--effort <lvl>]`, reusing `checkAgentLaunchModelPreferences`, or `worker-start --dry-run` |
| **G3. A PR wake for a non-bot chat.** `orca automations watch-pr <owner/repo#n> --bot <name>` fires on `ci_finished`, `pr_conflicted`, `pr_merged`, `pr_closed`, review, and comment events, then deletes itself. It needs a bot and the Orca GitHub app (source: `automations watch-pr --help`, `automations trigger-options`). T3's `watch_pull_request` woke any top-level thread | `babysit`, `shipping`, `autopilot-*` | Keep upstream's own path: the bundled `watch-pr` script as a bounded loop in the turn (`watch-pr --pr <n> --timeout 300`), which pstack already uses where T3's watch is missing. Or a bot runs `watch-pr` and mails the coordinator with `orca orchestration send --to orca_session_id:<id>` | `watch-pr --notify orca_session_id:<id>` (and the same on `--once --on` waits), delivering mail to a non-bot session. Orca's watch fires on merge, which T3's never did, so this would be better than parity |
| **G4. A timer that wakes this chat.** Project automations (`--trigger hourly`) start their own session. `--reuse-session` reuses the automation's previous session, not the caller's. Only bots get `--runs-in chat:<id>` (source: `automations create` notes) | `autonomous-run` heartbeat, the `autopilot-full` hourly audit, the `bug-fix` hunt loop, `autopilot-stack` ticks | Use the agent CLI's native timer where it has one: Claude Code `/loop`, `ScheduleWakeup`, `CronCreate`. Elsewhere, an automation whose prompt is only `orca orchestration send --to orca_session_id:<coordinator> --subject tick`, at the cost of one agent run per tick | `orca automations create --wake <orca_session_id> --trigger <...>`, which delivers mail on schedule without starting an agent |
| **G5. Orca plugins cannot ship agent skills.** The plugin authoring guide says "MCP servers and skills are reserved and not buildable yet". `orca skills install` installs only Orca's bundled skills | Distribution | Each agent CLI's own plugin system, as t3-pstack uses today: the Claude Code marketplace, the Codex marketplace (Orca mirrors it, see the Codex hook row in 3.1), `agy plugin install` into `~/.gemini`, and Kiro skill links | A `contributes.skills` that writes `.agents/skills` and links each agent's folder the way `orca skills install` does. Larger, and not needed for the MVP |

Parity notes that need no work:

- T3's `role: "review"` and `role: "research"` did not enforce read-only either. Read-only was a sentence in the brief, and it stays one.
- T3's `html_render` maps to Orca artifacts (`orca artifacts share`) or the chat visuals skill. pstack only names it in a denylist hint.

## 4. Proposed orca-pstack architecture

### 4.1 Repo and plugin layout

Fork t3-pstack's history into `chhoumann/orca-pstack` and keep its shape:

```text
orca-pstack/
  plugins/pstack/                 # one tree, read by every host
    .claude-plugin/ .codex-plugin/ .antigravity-plugin/   # name: orca-pstack
    agents/                       # the 4 personas, Orca wording
    skills/                       # 67 dirs, Orca form
      poteto-mode/SKILL.md        # "Dispatch on Orca" replaces "Dispatch on T3"
      poteto-mode/worker.md       # merged with Orca's worker preamble rules
      poteto-mode/scripts/fanout  # new lever (4.3)
      setup-pstack/scripts/orca-sheet.mjs
    hooks/                        # same frozen hooks entries, new routing text
    models.json                   # tiers in the Orca entry grammar
  tools/
    sync.mjs  derive-orca.mjs  generate.mjs  validate-skills.mjs
    substitutions.json            # Cursor -> Orca (82 rules reused, 60 rewritten)
    forks.json  upstream.json  frozen-hooks.json
    install.mjs  install/{claude,codex,antigravity,kiro,homes,sheet,common}.mjs
  tests/
```

Derive straight from Lauren's upstream (`cursor/plugins` at the pinned SHA) with the same `sync.mjs`, not from t3-pstack's output. A Cursor-to-T3-to-Orca chain would double the derivation and couple the two ports. Per **Redesign from First Principles**, write the rules as if Orca had been the target from day one.

### 4.2 Model sheet grammar

The sheet lives at `~/.config/orca-pstack/models.md`, separate from T3's so both can live on one machine. Each entry is `<agentId>/<modelId>` plus at most an `effort=<level>`, or `inherit-parent` (alias `auto`). It maps one to one onto `worker-start --agent <agentId> --model <modelId> [--effort <level>]`. The family rule is unchanged. A model's family is the first segment of its ID, and `claude-fable-*` is its own family. Defaults at the `large` budget:

```markdown
# pstack model configuration (Orca). One line per role.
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

On Antigravity, the budget moves the level suffix of the model ID (`-xhigh` to `-high` to `-medium`) instead of an effort option (F3). `orca-sheet.mjs` keeps `t3-sheet.mjs`'s parser, family rule, panel two-family check, and catalog check. Only the entry regex and the option rule change, so most of its tests port with new fixtures.

### 4.3 Dispatch on Orca

This replaces the "Dispatch on T3" section of `poteto-mode` and the `delegate_task` sentences elsewhere. Every rule keeps its intent:

- A delegated step is an Orca worker started from the chat that runs the playbook. Use one Run per playbook run. Create it with `run-create --objective <goal>` and pass `--run <id>` on every later start. Each seat is its own Task, so `worker-list --run <id>` is the dispatch ledger.
- A spec is a file, passed with `--spec-file`, never a heredoc (Orca's rule). Its first line is the `worker.md` pointer, as today. It ends with the `Placement:` line Orca's guide asks for.
- Placement follows **Separate Before Serializing Shared State**:
  - A reader gets `--worktree current`.
  - A single writer, while the coordinator writes nothing, gets `--worktree current`.
  - A writer beside other writers gets `--worktree new-child --name <slug> --base-branch <branch>` after a commit (F6).
  - A child that must start from a PR head gets `new-child --base-branch <pr-branch>`.
- A seat writes its full result to `.audit/<run>/<seat>.md` in its own worktree and finishes with `worker_done --report-path <that file>`. The coordinator reads the files, not the three-sentence bodies (F1).
- After a writer's branch merges, run `worker-release --dispatch <id>`, then `orca worktree rm`. Before a commit, merge, or deploy from a worktree, `worker-stop` every live worker that holds it and confirm each stop with `worker-show`.
- The dispatch ledger lists each step as `<agent>/<model> effort=<lvl>`, read from `worker-show`, or `in-thread: <reason>`.

**Build the Lever**: one small script, `poteto-mode/scripts/fanout`, owns the mechanics that every panel and swarm repeats. It takes a sheet role, a placement, and N spec files. It resolves each entry to flags, starts at most 4 per wave as `references/parallel-start.md` prescribes, keeps a receipt file per start, and prints one JSON line per seat: `dispatchId`, `agent`, `model`, `effort`, `workspace`, or `failedStage`. Skills then say "run `fanout --role "interrogate reviewers" --placement new-child ...` and end your turn" instead of repeating the recipe in six places. It never retries a failed start. It prints the receipt's `next` instead, as Orca requires.

### 4.4 Panels and thermo-nuclear reviews

| Skill | On T3 | On Orca |
|---|---|---|
| `arena` | N `delegate_task` runners in worktrees, then one judge from another vendor, read-only | `fanout --role "arena runners" --placement new-child`. Once every runner has reported, one judge from `arena cross-judge pool` whose family differs from the coordinator's, with `--worktree current` and a brief that names each candidate's worktree path. Pick and graft stay in the coordinator |
| `interrogate` | 3 adversaries with `role: "review"`, each in a worktree with the uncommitted changes copied in | Commit or stash the scope to a temp branch. `fanout --role "interrogate reviewers" --placement new-child --base-branch <temp>`. Each adversary writes its findings with exact commands to its report file. The coordinator reruns each command (Verify) |
| `thermos` | 2 personas on the first two families of `interrogate reviewers` | 2 workers with `--worktree current`. Each spec opens with the persona read (`<plugin root>/agents/thermo-nuclear-*.md` plus the rubric skill), then holds the diff and the changed files gathered by the parent. Reports by `--report-path`, then synthesis |
| `swarm` | N workers, writers with `isolation: "worktree"` | `fanout --role "swarm workers"` in waves of 4. The aggregation rules are unchanged |
| `no-comments`, `how` | One child with a persona or a research role | One worker with `--worktree current`, or a native subagent when D2 allows it |

A DAG (`task-create --deps`) could hold the arena judge until its runners finish, but a Task that succeeds unblocks its dependents even when its report lists problems. arena drops a candidate with no output and continues with N-1. The coordinator starting the judge itself is simpler and keeps that rule, so the port does not use DAGs for panels.

### 4.5 How setup-pstack detects agents, models, and efforts

1. Run `orca status --json` and require a `ready` runtime.
2. Run `orca agent installed --json` to get the agent IDs that can start here (measured: 14).
3. For each agent the defaults or the current sheet name, list its models and levels. Use the per-CLI listings from G1 until `orca agent models` exists. Write them to `catalog.json` as `{agents: [{id, models: [{id, efforts}]}]}`.
4. Ask the budget question (`large`, `medium`, `small`) and apply it as today: move each role's level down the ladder, never above `xhigh`, and on Antigravity move the model suffix.
5. Validate with `node orca-sheet.mjs <candidate> <catalog.json>`.
6. Write `~/.config/orca-pstack/models.md` and report which entries it changed.

The migration logic for old t3-pstack sheets (`# defaults: 2|3`, retired roles, `thinking_level`) is dropped. orca-pstack has no released sheet, so per the backward-compatibility rule nothing needs migrating.

### 4.6 Install and discovery

- **Claude Code**: a stable copy at `~/.local/share/orca-pstack/plugin`, loaded only by Orca. Orca's Claude Environment setting adds it through `CLAUDE_CODE_PLUGIN_DIRS`, and its Arguments setting turns t3-pstack off with `--settings '{"enabledPlugins":{"t3-pstack@t3-pstack":false}}'`. Nothing goes into `~/.claude`, so T3 and plain terminals never see orca-pstack (`COEXISTENCE.md`, section 4).
- **Codex**: the marketplace in `~/.codex`, pinned to the release tag, with the hook trusted the way t3-pstack's `codex.mjs` does it. Orca's managed homes mirror it (measured, section 3.1), except a hook trust they already hold, so the installer trusts the hook in them too (corrected in 0.3.4).
- **Antigravity**: `agy plugin install <copy>` into `~/.gemini/config/plugins/orca-pstack`, replacing the stray t3-pstack copy there. T3 keeps its own copy in its private profile, and nothing links pstack skills into `~/.gemini/config/skills` (F11).
- **Kiro**: reuse `kiro.mjs`. Kiro has no skill namespace, so `orca-pstack` and `t3-pstack` cannot both link `poteto-mode` into one Kiro home. The installer refuses and `doctor` says so.
- **Home discovery**: replace `homes.mjs`'s read of `~/.t3/userdata/settings.json` with `orca agent installed --json`. Install into the agent CLIs Orca can start, plus homes named by flag.
- `doctor` gains three checks: the Orca CLI is reachable, `orca status` is ready, and the sheet checks clean against a fresh catalog.

### 4.7 Session-start hook and coexistence with t3-pstack

Keep the frozen hooks entries and change only `session-start.sh` and the routing text, so Codex trust follows the same pin mechanism. The script stays silent unless it runs under Orca, which it detects from `$ORCA_AGENT_SESSION_ID` or `$ORCA_CLI_COMMAND`. Both are set in this worker's environment (measured). The routing text names Orca workers and the sheet path, and it says the sheet counts as the user naming models (F8).

t3-pstack needs the mirror-image gate in its own `session-start.sh`. Measured: this Orca worker received t3-pstack's T3 routing text. The T3 markers are `T3CODE_THREAD_ID`, `CLAUDE_CODE_ENTRYPOINT=t3-code`, and `CODEX_INTERNAL_ORIGINATOR_OVERRIDE="T3 Code"` (source: t3code, see `COEXISTENCE.md` 1.1).

### 4.8 Coexistence with t3-pstack

Keep two plugins and scope each to its app at launch. On Claude Code, Orca adds orca-pstack with `CLAUDE_CODE_PLUGIN_DIRS` and drops t3-pstack with `--settings enabledPlugins`. On Codex, Orca passes `-c plugins.<name>.enabled=...`. Antigravity is already separate, and Kiro needs a second `KIRO_HOME`. Measured: both disable overrides flip `plugin list` to disabled. The full study, with markers, duplicate counts, the options compared, and the spikes, is in `COEXISTENCE.md`.

## 5. Phased roadmap

### Phase 0: spikes, each ending in a check (1 to 2 days)

| Spike | Check |
|---|---|
| S1. A 3-seat mixed panel through `fanout`: `claude/claude-fable-5-2 effort=high`, `claude/claude-opus-5-5 effort=high`, `antigravity/gemini-4-neon-xhigh` | `worker-list --run` shows each requested model, three wakes arrive, three report files are readable |
| S2. `--worktree new-child --base-branch <local branch>` and `--base-branch <sha>` from a worktree with an unpushed commit | The child's `git rev-parse HEAD` equals the parent's |
| S3. Antigravity effort handling | `--effort xhigh` is refused before launch with `invalid_argument`. The `-xhigh` model ID runs as XHigh in the agent's own status line |
| S4. A Codex worker in Orca's managed `CODEX_HOME` loads the orca-pstack plugin and runs its session hook | The routing text is visible in the worker's first turn (`worker-read`) |
| S5. Both plugins installed, inside Orca and inside T3 | Each hook speaks only on its own host |

### Phase 1: MVP (pstack's core loop on Orca)

- Fork the tooling. Write `derive-orca.mjs`, the 60 rewritten rules, the Orca denylist (`delegate_task`, `orchestrator_capabilities`, `t3_`, `watch_pull_request`, `schedule_task`, `isolation:`), and the `forks.json` entries.
- Write "Dispatch on Orca", `worker.md`, the four personas, `fanout`, `models.json`, `orca-sheet.mjs`, and `setup-pstack` with interim detection.
- Make `poteto-mode` and the code playbooks (feature, refactoring, bug-fix, perf-issue, hillclimb, investigation, prototype, opening-a-pr) work, plus `arena`, `interrogate`, `swarm`, `thermos`, `no-comments`, and `how`.
- Babysit and shipping run on the bundled `watch-pr` loop (G3 workaround). `autonomous-run` and `autopilot-*` work on Claude Code through native timers, and say on other hosts that no timer is available (G4).
- Installer and `doctor` for Claude Code and Codex. Gated hooks.
- CI: `generate.mjs --check`, the sync dry-run fork check, sheet checker tests, hook tests, and the S1 to S5 spikes kept as an opt-in e2e test.

### Phase 2: full parity

- `recall`, `automate-me`, `session-pickup`, `reflect`, `eval`, and `show-me-your-work` on `orca search`, `worker-read`, and transcript files (F13, F14).
- `autopilot-full` and `autopilot-stack` with `new-top-level` owners, per-owner Runs, `orca reference add` for PR links, `ask`/`reply` for stuck owners, and `worker-stop` hygiene. `ketchup` on `worker-list` and `reference list`.
- `worktree-cleanup` on `orca worktree ps`, `workspace cleanup preview`, and `worktree rm`.
- UI evidence on `orca tab ... snapshot/screenshot` and `orca emulator`.
- Antigravity and Kiro installs. `--on <server>` placement for panels, with the report coming home by transcript or by pushed branch (F1).

### Phase 3: upstream Orca PRs that remove the workarounds

In order of value per line of code:

1. G1 `orca agent models`.
2. G4 `automations create --wake`.
3. G3 `watch-pr --notify`.
4. G2 `--check` / `--dry-run`.
5. G5 `contributes.skills`, only if Orca wants third-party skill bundles.

Each one replaces a workaround in one skill, and the skill text then shrinks.

## 6. Open design decisions before coding

**D1. Repo strategy.** A separate `orca-pstack` repo forked from t3-pstack's history, or one repo that generates a T3 form and an Orca form. Recommendation: a separate repo, as the task names it. It keeps each port's substitutions and forks readable, each release cadence independent, and each test matrix at one host. The cost is that a fix to shared tooling (`sync.mjs`, `generate.mjs`) lands twice. Per the **Laziness Protocol**, extract shared tooling only if that cost shows up in practice.

**D2. Orca workers or native subagents for same-family steps.** Option A makes every pstack-delegated step an Orca worker. That path is uniform, visible in Orca, and the same from Codex and Antigravity, and it costs about 10 seconds per start. Option B keeps Orca workers for panels, writers, and other-family roles, and uses native subagents for read-only same-model leaves (`how`, `recall` slices). Orca's own guide prefers B. Recommendation: A for the MVP, because one dispatch path is simpler to state and to verify. Revisit B if the start latency hurts `recall`'s fan-out.

**D3. Writer placement default.** `new-child` with `--base-branch` after a commit, which matches T3's behavior and needs spike S2. Or `current` with writers serialized. Recommendation: `new-child`, with the coordinator committing first and releasing each worktree after the merge. Parallel writers in one checkout are the sharing pstack's principles forbid.

**D4. PR waits and timers in the MVP.** Ship the script loop and native timers now and file G3 and G4 upstream, or require an Orca bot with the GitHub app for babysit and autopilot. Recommendation: no bot dependency. The loop is upstream pstack's own path and works on every host. A bot adds setup and Orca Cloud requirements that the core loop does not need.
