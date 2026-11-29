# Live spikes for orca-pstack

Goal: run the Phase 0 spikes from `FEASIBILITY.md` (S1 to S4) and `COEXISTENCE.md` (C1, C2, C4) on this machine, and record what was measured.

Run on 2026-11-28 with Orca 1.4.281, Claude Code 2.1.332, Codex CLI 0.172.0, and kiro-cli 3.5.0. Every spike worker ran in Run `run_8f9ed5a92d90`.

## Results

| Spike | Result | One-line evidence |
|---|---|---|
| S1. 3-seat mixed panel | PASS | 3 receipts `ok`, 3 `worker_done` wakes, 3 report files read back, and `worker-list --run` recorded `claude/claude-fable-5-2`, `claude/claude-opus-5-5`, `antigravity/gemini-4-neon` |
| S2. `--base-branch` from an unpushed commit | PASS | Both children's `HEAD` = parent `HEAD` `3b0cda4`. The control with no `--base-branch` started at `b6ca809` (`origin/main`) |
| S3. Antigravity effort | PASS | `--model gemini-4-neon --effort xhigh` refused with `invalid_argument` before launch. `--model gemini-4-neon-xhigh` ran, and agy logged `"model":"gemini-4-neon-xhigh"` |
| S4. Codex on Orca's managed home | PASS | The rollout under `.../orca/codex-runtime-home/home/sessions` lists 67 `t3-pstack:` skills and the hook text `You have t3-pstack` |
| C2. Codex `-c` plugin scoping | PASS | The same home with `-c plugins.t3-pstack@t3-pstack.enabled=false`: 0 `t3-pstack:` skills, no hook text, the 5 other plugins kept, and a config-disabled plugin enabled with `-c` |
| C1. Claude per-launch scoping | PASS | A live `claude -p` with `CLAUDE_CODE_PLUGIN_DIRS` plus `--settings enabledPlugins`: `orca-pstack:spike-hello` and its hook loaded, 0 `t3-pstack` skills, agents, or hook, and `codex` and `frontend-design` kept |
| C4. Kiro second home | PASS | `KIRO_HOME=/tmp/kiro-spike-test kiro-cli whoami` prints `Logged in with Google`, the same as the default home, so no second login is needed |

## S1. 3-seat mixed panel

Command: three `worker-start` calls from one shell command, each with its own spec file and receipt file, as `references/parallel-start.md` prescribes:

```text
orca orchestration worker-start --environment local --run run_8f9ed5a92d90 --spec-file s1-seat1.md --worktree current --agent claude --model claude-fable-5-2 --effort high --json
orca orchestration worker-start ... --spec-file s1-seat2.md --agent claude --model claude-opus-5-5 --effort high
orca orchestration worker-start ... --spec-file s1-seat3.md --agent antigravity --model gemini-4-neon-xhigh
```

Measured:

- All three exited 0. Receipts: `ctx_42ae16c3955f` (`model: claude-fable-5-2, effort: high`), `ctx_686c64a60ef6` (`claude-opus-5-5, high`), `ctx_2f724af00e77` (`model: gemini-4-neon, effort: xhigh`).
- Three `worker_done` messages woke this chat, each with `reportPath` set. The files read `seat 1 done`, `seat 2 done`, and `seat 3 done`. The Gemini seat reported first.
- `worker-list --run run_8f9ed5a92d90` showed all three as `succeeded`, with agents `claude/claude-fable-5-2`, `claude/claude-opus-5-5`, and `antigravity/gemini-4-neon`.

Design adjustment: for a leveled Antigravity ID, `worker-list` shows the base model, and the level moves to effort. `worker-show --full` has both forms: `launch.requested.model = gemini-4-neon-xhigh`, and `launch.effective.model = gemini-4-neon, effort = xhigh`. The dispatch ledger in `fanout` should print `launch.effective` model and effort, not the `agent` string from `worker-list`.

## S2. `--base-branch` from an unpushed commit

The parent `chhoumann/feasibility-study` was at `3b0cda4`, with no upstream (`fatal: no upstream configured`). The remote has only `main` at `b6ca809`.

```text
orca orchestration worker-start ... --worktree new-child --name spike-s2-branch --base-branch chhoumann/feasibility-study --setup skip --agent claude --model claude-sonnet-5-5 --effort low
orca orchestration worker-start ... --worktree new-child --name spike-s2-sha --base-branch 3b0cda42f7f16fc84e97a3e93158d3f21d648e21 --setup skip ...
orca worktree create --name spike-s2-default --parent-worktree active --setup skip   # control, no base branch
```

Measured with `git -C <child> rev-parse HEAD`, and confirmed by each worker's report:

| Child | HEAD |
|---|---|
| `spike-s2-branch` (local branch) | `3b0cda42f7f16fc84e97a3e93158d3f21d648e21`, same as the parent |
| `spike-s2-sha` (bare SHA) | `3b0cda42f7f16fc84e97a3e93158d3f21d648e21`, same as the parent |
| `spike-s2-default` (no flag) | `b6ca809ca2ccf1add6bcfdb2551638095da3e838`, which is `origin/main`, not the parent |

Design adjustments:

- FEASIBILITY.md F6 is confirmed, and decision D3 is unblocked. Writers get `new-child --base-branch <current branch or SHA>` after a commit. Unpushed commits work.
- `orca worktree rm` removed each worktree but left its branch (`chhoumann/spike-s2-*`). `fanout` cleanup must also run `git branch -d <branch>` after `worktree rm`.

## S3. Antigravity effort handling

```text
orca orchestration worker-start --environment local --run run_8f9ed5a92d90 --spec-file s3-refusal.md --worktree current --agent antigravity --model gemini-4-neon --effort xhigh --json
```

Measured: exit 1, and no worker was created.

```text
{"ok":false,"error":{"code":"invalid_argument","message":"Agent antigravity model gemini-4-neon does not support effort xhigh. ..."}}
```

The leveled ID is seat 3 of S1. It launched cleanly as `agy acp --dangerously-skip-permissions`; the model goes over ACP, not argv. agy's own transcript, `~/.gemini/antigravity-cli/brain/6a5b97e8-.../.system_generated/logs/transcript.jsonl`, records `"model":"gemini-4-neon-xhigh"` on both turns and the label `XHigh`. The sheet entry `antigravity/gemini-4-neon-xhigh` in FEASIBILITY.md 4.2 is correct.

## S4. Codex worker on Orca's managed home

```text
orca orchestration worker-start --environment local --run run_8f9ed5a92d90 --spec-file s4-codex.md --worktree current --agent codex --model gpt-6-luna --effort low --json
```

Measured:

- The worker's `printenv CODEX_HOME` was `/Users/christian/Library/Application Support/orca/codex-runtime-home/home`.
- Its rollout, `.../codex-runtime-home/home/sessions/2026/11/28/rollout-2026-11-28T23-05-21-01a22430-....jsonl`, holds:
  - 67 `- t3-pstack:<name>:` skill entries;
  - the hook text `You have t3-pstack`, so the session-start hook ran under Orca's managed home;
  - 5 other plugin skills (`documents`, `pdf`, `spreadsheets`, `template-creator`, `visualize`);
  - `"originator":"orca_desktop"` and `"model":"gpt-6-luna"`.

Side effect, not reverted: at worker start, Orca wrote `[projects."/Users/christian/orca/workspaces/orca-pstack/feasibility-study"] trust_level = "trusted"` into `~/.codex/config.toml` and into the managed `config.toml`. That is Orca's normal trust step for any Codex launch in a workspace (`agent-workspace-trust.ts`). Plugin state is unchanged: `codex plugin list` still shows `t3-pstack@t3-pstack installed, enabled` and `chrome@openai-bundled installed, disabled`.

## C2. Codex `-c` plugin scoping in a live session

I ran the session directly on Orca's managed home, the same `CODEX_HOME` the S4 worker used:

```text
CODEX_HOME="/Users/christian/Library/Application Support/orca/codex-runtime-home/home" codex exec --skip-git-repo-check --json -m gpt-6-luna -c model_reasoning_effort=low -c 'plugins.t3-pstack@t3-pstack.enabled=false' -c 'plugins.chrome@openai-bundled.enabled=true' "Reply with exactly: OK"
```

Measured: exit 0, reply `OK`, `input_tokens: 24599`. Rollout `rollout-2026-11-28T23-06-14-01a22431-....jsonl`:

- 0 `t3-pstack:` skill entries, 0 occurrences of the string `t3-pstack`, and no hook text.
- 6 other plugin skills: the same 5 as S4, plus `chrome:control-chrome` from the config-disabled `chrome@openai-bundled`, which `-c` enabled.

No config file was changed for this. The quoted key form `plugins."t3-pstack@t3-pstack".enabled` does not work (measured in COEXISTENCE.md section 2), so use the unquoted form.

Not covered: this ran `codex exec` by hand, not an Orca chat with the arguments set in Orca's Codex agent settings. Testing that needs a temporary change to Orca's global agent settings. That Orca passes those arguments to chats is source-verified only (`structured-agent-configured-args.ts`).

## C1. Claude Code per-launch plugin scoping in a live session

The dummy plugin `/tmp/orca-pstack-spike-plugin` had a manifest named `orca-pstack`, the skill `spike-hello`, and a `SessionStart` hook. The hook wrote `/tmp/orca-pstack-spikes/c1/hook-ran.txt` and printed `ORCA-PSTACK-SPIKE-HOOK-CONTEXT`. Both runs used `env -u` to strip this worker's nested-session variables (`CLAUDECODE`, `CLAUDE_CODE_SESSION_ID`, `CLAUDE_CODE_MESSAGING_*`, and the rest) and kept the `ORCA_*` env.

```text
# control
CLAUDE_CODE_PLUGIN_DIRS=/tmp/orca-pstack-spike-plugin claude -p --model claude-haiku-5-5 --output-format stream-json --verbose "Reply with exactly: OK"
# test
CLAUDE_CODE_PLUGIN_DIRS=/tmp/orca-pstack-spike-plugin claude -p --model claude-haiku-5-5 --settings '{"enabledPlugins":{"t3-pstack@t3-pstack":false}}' --output-format stream-json --verbose "Reply with exactly: OK"
```

Measured from the stream-json `system/init` message and the `hook_response` events:

| | Control | Test |
|---|---|---|
| `plugins` | `orca-pstack`, `frontend-design`, `codex`, `t3-pstack`, plus 4 `cc-plugin-*` | `orca-pstack`, `frontend-design`, `codex`, plus 4 `cc-plugin-*`. No `t3-pstack` |
| `t3-pstack:` skills, agents, and slash commands | 67, 4, 67 | 0, 0, 0 |
| `orca-pstack:spike-hello` skill and slash command | present | present |
| `codex:` slash commands, `codex:codex-rescue` agent, `frontend-design:frontend-design` | 8, present, present | 8, present, present |
| t3-pstack hook output (`You have t3-pstack`) | present | absent |
| Spike hook output and marker file | present (`2026-11-28T22:07:26Z`) | present (`2026-11-28T22:07:30Z`) |
| Result | `OK` | `OK` |

Not covered: this ran `claude -p` by hand, not an Orca chat with the env and arguments set in Orca's Claude agent settings. Orca applying those settings to chats is source-verified only (`structured-agent-launch-env.ts`, `structured-agent-configured-args.ts`).

Side finding: Orca's Claude chats run with `CLAUDE_CODE_ENTRYPOINT=orca` (measured in this worker's env). That gives orca-pstack's hook gate one more marker, next to `ORCA_AGENT_SESSION_ID` and `ORCA_PANE_KEY`.

## C4. Kiro second home

```text
kiro-cli whoami                                  # default ~/.kiro
KIRO_HOME=/tmp/kiro-spike-test kiro-cli whoami   # empty second home
```

Measured: both print `Logged in with Google` and the same account email (redacted here). The second home was honored: kiro-cli created `/tmp/kiro-spike-test/settings/cli.json` there. The login is not stored under `KIRO_HOME`, so T3's Kiro instance can take a second home with no new login.

Not covered: loading skills from the second home in a real Kiro session.

## Cleanup

- **Workers.** All 6 spike workers were released with `worker-release`. `worker-list --run run_8f9ed5a92d90` shows each as `exited`, `released`, and all 6 Tasks are `completed`. The S3 probe created no worker.
- **Worktrees.** The 3 temporary worktrees were removed with `orca worktree rm`, and their 3 branches with `git branch -d`. `git worktree list` shows only `main` and `feasibility-study`. `orca worktree list` shows 33 worktrees, the same as the baseline.
- **Temp files.** `/tmp/orca-pstack-spikes`, `/tmp/orca-pstack-spike-plugin`, and `/tmp/kiro-spike-test` were deleted.
- **Left in place on purpose.** The empty Run record `run_8f9ed5a92d90`, because `orchestration reset` deletes coordination state. The two test session rollouts in Orca's managed Codex home. The Codex project trust entry described under S4.
