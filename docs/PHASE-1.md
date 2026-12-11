# Phase 1 MVP: what is built and how it was checked

Goal: the Phase 1 MVP from [FEASIBILITY.md](FEASIBILITY.md) section 5, coexistence-safe per [COEXISTENCE.md](COEXISTENCE.md), with the [SPIKES.md](SPIKES.md) findings built in. Branch `chhoumann/phase-1-mvp`, merged to `main` as `9fd152e` in [#1](https://github.com/chhoumann/orca-pstack/pull/1) and tagged `v0.1.0`. The installer has since run against a live home.

## What is built

| Part | Where | State |
| --- | --- | --- |
| Pipeline | `tools/sync.mjs`, `tools/derive-orca.mjs`, `tools/generate.mjs`, `tools/validate-skills.mjs`, `tools/plugin.mjs` | Re-targeted from t3-pstack 2.8.0. Derives straight from `cursor/plugins` at `9e278fe` |
| Rules | `tools/substitutions.json` | 149 rules: 70 rewritten from T3 to Orca, 8 policy inserts that replace t3-pstack's 5 Markdown policy forks, 1 dropped. The denylist (24 entries) also rejects T3 tools and names |
| Forks | `tools/forks.json` | 11: `setup-pstack/SKILL.md` (Orca sheet), 8 watch-pr files, `bootstrap.ts`, `worktree-audit.sh` |
| Plugin | `plugins/pstack/` | 67 skill directories (24 `principle-*`), 4 agents, all in Orca form. Manifests for Claude Code, Codex, and Antigravity at 0.1.0 |
| Dispatch | `poteto-mode` "Dispatch on Orca", `worker.md`, the 4 personas, `arena`, `interrogate`, `swarm`, `thermos`, `no-comments`, `how`, babysit and shipping on the bundled `watch-pr`, timers on the agent's own (`loop` skill, `ScheduleWakeup`, `CronCreate`) | Derived from upstream through the rules |
| `fanout` | `skills/poteto-mode/scripts/fanout` (+ `fanout.mjs`) | `start` (role or entries, waves of 4, `--base-branch` = HEAD for `new-child`), `ledger` (from `launch.effective`), `cleanup` (release, `orca worktree rm`, `git branch -d`) |
| Sheet | `models.json`, `setup-pstack/scripts/orca-sheet.mjs`, `detect-models.mjs` | `~/.config/orca-pstack/models.md`, no legacy links. Antigravity levels in the model ID (`antigravity/gemini-4-neon-xhigh`) |
| Hooks | `hooks/session-start.sh`, `hooks/session-start.ps1`, routing text | Speak only with `ORCA_AGENT_SESSION_ID` or `ORCA_PANE_KEY` and none of `T3CODE_THREAD_ID`, `T3_ACP_MCP_ENDPOINT`, `CLAUDE_CODE_ENTRYPOINT=t3-code`, `CODEX_INTERNAL_ORIGINATOR_OVERRIDE="T3 Code"`, or a T3 `GEMINI_HOME`. Never a `T3CODE_` prefix |
| Installer | `tools/install.mjs`, `tools/install/` | Claude Code copy, Codex marketplace (pinned, hook trusted, off in `config.toml`), Antigravity copy. Prints the Orca settings; `doctor` checks them from inside an Orca Claude chat |
| CI | `.github/workflows/ci.yml`, `security.yml` | t3-pstack's jobs, plus a full-history checkout for the generator job and shellcheck of `fanout` |

## Verification (measured on 2026-11-29)

| Check | Command | Result |
| --- | --- | --- |
| Generated files and plugin invariants | `bun tools/generate.mjs --check` | `ok: 14 generated files current`, every invariant passes |
| Fork registry at the pin | `bun tools/sync.mjs <pstack\|cursor-team-kit\|thermos> 9e278fe... --dry-run --clone <clone>` | exit 0 for each: 506, 6, and 5 files unchanged, no undeclared fork, no unused rule |
| Test suite | `GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null bun test tests/ --timeout 120000` | 438 pass, 12 skip, 0 fail, 450 tests in 18 files. The skips are 9 PowerShell runs and the CI-only check that PowerShell exists (no PowerShell on this Mac; CI's Windows job runs them), the opt-in e2e (next row), and one sync case that needs a case-sensitive filesystem |
| Installer against real Codex | `ORCA_PSTACK_E2E=1 GIT_CONFIG_GLOBAL=/dev/null bun test tests/install-e2e.test.mjs --timeout 300000` | 1 pass: throwaway `HOME` gets `[plugins."orca-pstack@orca-pstack"] enabled = false`, the trusted hook hash, and a rerun prints `Nothing to change.` |
| watch-pr | `bun run typecheck`, `bun test watch-pr`, `bunx prettier@3.6.2 --check ...` in `plugins/pstack/skills/poteto-mode/scripts` | typecheck clean, 106 pass, formatting clean |
| Lint | `shellcheck` (all `*.sh` and `fanout`), `actionlint`, `markdownlint-cli2@0.18.1 '**/*.md'`, lychee 0.24.2 `--offline` (CI's image digest), `zizmor@1.29.0 --persona pedantic` | all clean: markdownlint 0 errors in 148 files, lychee 0 errors, zizmor no findings |
| Mutants | gate on a `T3CODE_` prefix; `ledger` on `launch.requested`; `cleanup` without `git branch -d`; `start` without a default `--base-branch` | each fails its tests (4, 1, 2, and 1 failures), and the restored code passes |
| Live homes untouched | `stat ~/.codex/config.toml` | still `Nov 28 23:05:18 2026`, from the spikes |

## Not checked, and why

- Orca applying its own agent settings to a chat: `CLAUDE_CODE_PLUGIN_DIRS` through Settings > Agents > Claude Code, and the Codex `-c` arguments through Settings > Agents > Codex. The spikes ran each CLI directly (SPIKES.md C1, C2), and Orca's source shows chats use those settings. Testing it meant changing Orca's global settings, which waited for review. The Claude half has since been checked: `doctor`, run from an Orca Claude chat on 2026-12-05, reports `Claude Code environment: CLAUDE_CODE_PLUGIN_DIRS=~/.local/share/orca-pstack/plugin` as ok. `doctor` has no check of the Codex half from an Orca chat. That half has since been checked too: in Orca 1.4.305, with the argument typed into Settings > Agents > Codex, Orca launched `codex ... -c plugins.orca-pstack@orca-pstack.enabled=true app-server`, and the chat's rollout held the routing text and listed `orca-pstack:poteto-mode`.
- The PowerShell hook on Windows: no PowerShell here. CI's Windows job runs it, and the marker-parity test runs everywhere.
- Kiro: out of Phase 1.
- The Phase 2 skills (`recall`, `reflect`, `session-pickup`, `eval`, `show-me-your-work`, `autopilot-*`): their Orca text is derived and lint-clean, and none has run live.
- On the Mac that built Phase 1, git's osxkeychain helper stalled the generator's fetch of this repository, which needed credentials. The generator bounds that fetch to 60 seconds and falls back to the `origin/main` fetched before. In CI, whose checkout keeps no credentials, the fetch failed at once, and the check used the full-history `origin/main`.

## Commands once you approve

Push and open a pull request. Done: the branch merged to `main` as `9fd152e` in [#1](https://github.com/chhoumann/orca-pstack/pull/1).

```shell
cd ~/orca/workspaces/orca-pstack/feasibility-study
git push -u origin chhoumann/phase-1-mvp
gh pr create --base main --head chhoumann/phase-1-mvp --title "feat: orca-pstack 0.1.0" --body-file docs/PHASE-1.md
```

After it merges, tag the release, since the installer pins Codex homes to `v<version>`. Done: `v0.1.0` points at `9fd152e`.

```shell
git fetch origin && git tag v0.1.0 origin/main && git push origin v0.1.0
```

Install, then check:

```shell
npx -y github:chhoumann/orca-pstack#v0.1.0 install
npx -y github:chhoumann/orca-pstack#v0.1.0 doctor
```

To try it before pushing, run the installer from this checkout: `node tools/install.mjs install --source ~/orca/workspaces/orca-pstack/feasibility-study`. Then add the Orca settings the installer prints, start a new Orca chat, and run `/orca-pstack:setup-pstack`.
