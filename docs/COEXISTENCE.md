# Running t3-pstack and orca-pstack side by side

For current installs use the [Orca settings](../README.md#install-update-and-check) and t3-pstack 3.0.0 or later. Each app supplies its own private plugin paths. Orca now passes Antigravity an extra workspace and both OpenCode majors an extra config file. The earlier global installs in this study are historical.

Question: can t3-pstack, in T3 Code, and orca-pstack, in Orca, both live on one Mac without interfering?

Yes. Keep two plugins, and have each app load only its own plugin at launch time. Both apps already have the per-agent settings this needs, and every agent CLI involved can scope plugins per launch:

- Claude Code takes an env var that adds a plugin folder, and a `--settings` flag that turns one off.
- Codex takes `-c` overrides that turn plugins on and off.
- T3 already runs Antigravity in a private profile.
- Kiro is the one agent CLI that needs a second home.

Add a host check to both session-start hooks as a backstop. A single host-adaptive plugin also works, but it costs more than it saves (section 3).

Checked on 2026-11-28 against:

- Claude Code 2.1.332 and Codex CLI 0.172.0.
- Orca 1.4.281, with source at `6dfc048549b`.
- t3code source at `1ea4b8a088`.
- t3-pstack 2.8.0.

Evidence labels:

- **measured**: ran here and read the output.
- **source**: read in code or in a binary's strings.
- **inferred**: follows from the above.

## 1. Where two installed plugins interfere today

### 1.1 Session-start hooks

t3-pstack's `hooks/session-start.sh` has no host check. It prints the T3 routing text whenever the session sheet says `session hook: on`. Measured: this Orca worker's context opened with `SessionStart:startup hook success: You have t3-pstack, pstack for T3 Code ... goes through delegate_task`. Today every Claude Code and Codex session gets the T3 dispatch rules: T3, Orca, and a plain terminal alike.

The env each app sets on the agent process gives a reliable gate:

| Host and agent CLI | Marker | Where it is set |
|---|---|---|
| T3, Claude | `CLAUDE_CODE_ENTRYPOINT=t3-code` and `T3CODE_THREAD_ID=<thread>` | source: `apps/server/src/provider/Drivers/ClaudeHome.ts` (`mergeClaudeProcessEnvironment`), `apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts:1795` |
| T3, Codex | `CODEX_INTERNAL_ORIGINATOR_OVERRIDE="T3 Code"` on the app-server process. `T3CODE_THREAD_ID` reaches only shell commands (`shell_environment_policy.set.T3CODE_THREAD_ID`), because "one app-server serves many threads" | source: `apps/server/src/provider/CodexProvider.ts:607-611`, `CodexAdapterV2.ts:1736-1740, 1992`. measured: a T3 Codex rollout records `"originator":"T3 Code"` |
| T3, Antigravity and Kiro (ACP) | `T3CODE_THREAD_ID`, `T3_ACP_MCP_ENDPOINT`. Antigravity also gets `GEMINI_HOME=~/.t3/userdata/providers/antigravity/<sha256>` | source: `packages/provider-acp/src/server/adapter.ts:1234-1241`, `apps/server/src/provider/antigravityAuthSupport.ts:235` |
| Orca chat (any agent CLI) | `ORCA_AGENT_SESSION_ID`, `ORCA_STRUCTURED_SESSION=1`, `ORCA_CLI_COMMAND` | source: `src/main/runtime/agent-session/environment/structured-session-child-env.ts:72-77`. measured: all three are set in this worker |
| Orca terminal pane | `ORCA_PANE_KEY`, `ORCA_TAB_ID`, `ORCA_WORKTREE_ID`. Orca's own Claude status hooks gate on `ORCA_PANE_KEY` | source: `src/main/providers/local-pty/local-pty-launch-context.ts:11-15`, `~/Library/Application Support/orca/claude-hook-plugin/orca-status-hooks/hooks/hooks.json` |
| Plain terminal outside both apps | none of the above | inferred |

Two things in this table are not proven:

- Whether a Codex hook process inherits the app-server env or the shell policy env is not shown in the source I have. It must see one of `CODEX_INTERNAL_ORIGINATOR_OVERRIDE` or `T3CODE_THREAD_ID`, so the gate checks both.
- If a T3 server is ever started from an Orca terminal pane, its agents inherit `ORCA_PANE_KEY`. A T3 marker therefore wins over an Orca pane marker (inferred).

### 1.2 Duplicate skills, commands, and agents

| Agent CLI | What each plugin adds to every session | With both installed in one home |
|---|---|---|
| Claude Code | 8 model-visible skills, because 59 of the 67 carry `disable-model-invocation: true`. Also 4 subagent types, all namespaced (`t3-pstack:poteto-mode`, `t3-pstack:poteto-agent`). All 67 appear namespaced in the `/` menu | 16 near-identical skill entries and 8 agent types. The model can pick `t3-pstack:poteto-mode` inside Orca and follow `delegate_task` rules. measured: this session's skill list holds exactly those 8 t3-pstack skills and its agent list holds the 4 `t3-pstack:` agents |
| Codex | All 67 skills, `disable-model-invocation` ignored. That is 16,070 characters of `- t3-pstack:<name>: <description>` lines in the developer message | 134 entries and about 32 KB per session. measured: rollout `2026-11-28T18-18-47-01a2232a...` (originator `T3 Code`) lists all 67 |
| Antigravity | Plugins load from `$GEMINI_HOME/config/plugins` | T3 already runs agy on a private profile per instance. That profile has its own `config/plugins/t3-pstack` and a symlink `config/skills -> ~/.gemini/config/skills` (measured). Orca runs agy on `~/.gemini` for Google sign-in (source: `antigravity-agy-orca-home.ts`). `~/.gemini/config/plugins/t3-pstack` 2.8.0 is also installed and enabled there today (measured), so Orca's and plain agy sessions load t3-pstack. T3 never reads `~/.gemini/config/plugins` (source: `linkAntigravityUserConfig` links only the two skill folders and `AGENTS.md`, `GEMINI.md`, `skills.json`) |
| Kiro | Skills are linked by bare name into `<KIRO_HOME>/skills` with no namespace | Impossible in one home. measured: `~/.kiro/skills` holds 68 entries linking into `~/.kiro/t3-pstack`. t3-pstack's installer leaves a same-name entry in place and skips that skill (README), so a second plugin loses every collision |
| OpenCode | Skills from `~/.config/opencode/skills`, `~/.claude/skills`, `~/.agents/skills`, and `skills.paths`, with no namespace | One skill per name. measured on 2026-12-06: a second `poteto-mode` logs `duplicate skill name` and only one loads ([OPENCODE.md](OPENCODE.md) K3). orca-pstack's plugin adds its skills only in an Orca session no T3 marker claims |

### 1.3 Model sheets

No collision. t3-pstack reads `~/.config/t3-pstack/models.md` and keeps legacy links named `t3-pstack-models.md` in host homes. measured: `~/.codex-pool/t3-pstack-models.md -> ~/.config/t3-pstack/models.md`. orca-pstack would read `~/.config/orca-pstack/models.md` and should create no legacy links. The entry grammars differ (`claudeAgent/...` against `claude/...`), so the files must stay separate.

## 2. What each app lets you configure per agent CLI

| Lever | T3 Code | Orca |
|---|---|---|
| Separate config home | Claude `homePath` sets `CLAUDE_CONFIG_DIR` ("Changing HOME hides macOS Keychain credentials; use CLAUDE_CONFIG_DIR", `ClaudeHome.ts`). Codex `homePath` sets `CODEX_HOME` (`CodexAdapterV2.ts:1993`), and Christian's `codex_pool` instance already uses `~/.codex-pool` (measured). Codex `shadowHomePath` shares `plugins` and `skills` with the main home (`CodexHomeLayout.ts` `KNOWN_SHARED_DIRECTORIES`), so it does not isolate plugins. Antigravity is always a private profile. Kiro takes `KIRO_HOME` in the instance env | `agentDefaultEnv` per agent CLI applies to terminal launches and to chats (source: `structured-agent-launch-env.ts:36-40`). Codex runs on Orca's managed home, which symlinks `~/.codex/plugins` and mirrors `config.toml` (measured). Kiro reads `KIRO_HOME` (`kiro-acp-launch-spec.ts`) |
| Extra launch arguments | Per-instance `launchArgs` for Claude, including `--plugin-dir` and `--settings` (`ClaudeAdapterV2.ts:2618-2645`), and for Codex (`codexHomeLaunchArgs`) | `agentDefaultArgs` per agent CLI, which chats use too (source: `structured-agent-configured-args.ts`, `target: 'structured'`). Orca merges its own `fastMode` into a user `--settings` (`lift: 'merged-json'`) |
| Extra env | Per-instance `environment` list, merged over T3's env (`instanceEnvironment.ts`) | `agentDefaultEnv` |

Three agent CLI facts make per-launch scoping possible without separate homes:

1. **Claude Code loads extra plugin folders from `CLAUDE_CODE_PLUGIN_DIRS`.** source: the Claude Code 2.1.332 binary reads it. Orca already relies on it: its `claude` shell wrapper adds `orca-status-hooks` to `CLAUDE_CODE_PLUGIN_DIRS` and keeps any value already set (`src/shared/shell/launch/agents/claude-shell-function.ts:17-35`). Orca's chats load `orca-native-chat` through `--plugin-dir` (`claude-discovery-options.ts:37,51`), and that plugin's skill shows in this session as `orca-native-chat:orca-chat-visuals` (measured).
2. **Claude Code's `--settings` can turn off a marketplace plugin for one launch.** measured: `claude --settings '{"enabledPlugins":{"t3-pstack@t3-pstack":false}}' plugin list` prints `t3-pstack@t3-pstack ... Status: ✘ disabled`, against `✔ enabled` without the flag. The same holds with a settings file path.
3. **Codex's `-c` turns plugins off and on per launch.** Use the unquoted key; the quoted form `plugins."t3-pstack@t3-pstack".enabled` stays enabled.
   - measured: `codex -c 'plugins.t3-pstack@t3-pstack.enabled=false' plugin list` prints `t3-pstack@t3-pstack  installed, disabled`.
   - measured: `codex -c 'plugins.chrome@openai-bundled.enabled=true' plugin list` turns a config-disabled plugin to `installed, enabled`.

All of these were measured through `plugin list`, not inside a running session. Section 4 spike C1 checks a real session.

Claude Code's login and separate homes: Claude Code keys its stored login by config directory whenever `CLAUDE_CONFIG_DIR` is set (source: the Claude Code 2.1.332 binary). A second Claude home therefore means a second `/login` by default.

## 3. The three architectures

### Option 1: separate agent homes per app

It works, and it is the heaviest option:

- **Claude.** A second `CLAUDE_CONFIG_DIR` needs its own login (section 2) and splits everything else that lives in the home:
  - the global `CLAUDE.md`, `settings.json` (hooks, permissions, `enabledPlugins`), `skills/`, and `agents/`;
  - `.claude.json`, with its MCP servers (colocated when `CLAUDE_CONFIG_DIR` is set, Orca `claude-accounts/runtime-auth/runtime-paths.ts`);
  - and `projects/`, the transcripts that `recall` and `orca search` read.

  Keeping those in sync is a symlink farm.
- **Codex.** A T3-only home already exists (`~/.codex-pool`). Pointing Orca at another system Codex home fights its managed-home mirroring.
- **Antigravity.** Already separate.
- **Kiro.** This is the one place a second home is the only fix, because Kiro has no namespaces.

Use Option 1 for Kiro only.

### Option 2: one host-adaptive plugin

One install per home, 67 skills instead of 134, and a hook that picks T3 or Orca routing from the markers in 1.1. The cost:

- **Rewriting released text.** t3-pstack's 60 T3 substitution rules write 18,161 characters of T3 calls inline into 31 files. One plugin has to turn each into a host-neutral pointer plus two adapters, or carry both forms inline. Either way t3-pstack's released text changes (its plugin name, `/t3-pstack:` commands, and sheet path are public), and every dispatching skill gains a step: open the right adapter first.
- **Coupled hosts.** `setup-pstack` needs two catalog sources (`orchestrator_capabilities` against Orca CLI listings), two grammars, and two sheets. Every release must pass on both hosts. The frozen hooks pins are shared, so a hook change for one host also re-breaks Codex trust for the other.
- **Bigger bodies.** `poteto-mode/SKILL.md` is already 19,270 bytes and must be read whole on Codex. Adding the Orca dispatch section to it grows the one file that already strains Codex's read budget.

Its main benefit is no duplicate listings, and Option 3 gets the same result without merging. Revisit Option 2 only if two upstream syncs per release turn out to cost more than this.

### Option 3: two plugins, scoped per app, with gated hooks (recommended)

Each plugin keeps one mechanism per host, which matches pstack's own "one name per thing" writing rule. T3 needs no change except the hook gate. Orca carries all of its own scoping in Settings. Gated hooks alone, with duplicates left in place, are not enough: Codex would still carry 134 skills, and Claude would still offer `t3-pstack:poteto-mode` inside Orca.

## 4. Original recommendation for this Mac

| Agent CLI | T3 Code | Orca | Plain terminal |
|---|---|---|---|
| Claude Code | No change. t3-pstack stays in `~/.claude` (marketplace, auto-update) | Don't install orca-pstack in `~/.claude`. Settings > Agents > Claude, Environment: `CLAUDE_CODE_PLUGIN_DIRS=$HOME/.local/share/orca-pstack/plugin`. Arguments: `--settings '{"enabledPlugins":{"t3-pstack@t3-pstack":false}}'` | t3-pstack is loaded. With the hook gate it stays silent |
| Codex | No change. t3-pstack stays enabled in `~/.codex` and `~/.codex-pool` | Install orca-pstack in `~/.codex` with `enabled = false` in `config.toml`, with its hook trusted by the installer. Settings > Agents > Codex, Arguments: `-c plugins.orca-pstack@orca-pstack.enabled=true -c plugins.t3-pstack@t3-pstack.enabled=false` | t3-pstack only, silent with the gate |
| Antigravity | No change. The private profile keeps its own t3-pstack copy | Replace the stray `~/.gemini/config/plugins/t3-pstack` with orca-pstack. Never link pstack skills into `~/.gemini/config/skills`, because T3's profile symlinks that folder (measured) | orca-pstack, silent outside Orca with the gate |
| Kiro | Give the `kiro` instance `KIRO_HOME=$HOME/.kiro-t3` and rerun the t3-pstack installer, which reads instance `KIRO_HOME` | orca-pstack in `~/.kiro`, or skip Kiro until it is needed | whichever lives in `~/.kiro` |
| OpenCode | t3-pstack has no OpenCode install today (t3-pstack issue 77) | orca-pstack's plugin in `~/.config/opencode/plugins`, which loads the skills and the routing text only into Orca's sessions ([OPENCODE.md](OPENCODE.md)) | the plugin loads and adds nothing |

Hook gates, both small:

- **t3-pstack's `session-start.sh`.** Print only when `T3CODE_THREAD_ID` is set, or `CLAUDE_CODE_ENTRYPOINT=t3-code`, or `CODEX_INTERNAL_ORIGINATOR_OVERRIDE="T3 Code"`, or `GEMINI_HOME` sits under T3's state directory. This edits the script, not the frozen hooks JSON. Like every Codex release since 0.164, it still needs `update` to trust the hook again (t3-pstack README). t3-pstack is released, so the change ships as a normal release with a `CHANGES.md` note.
- **orca-pstack's `session-start.sh`.** Print only when `ORCA_AGENT_SESSION_ID` or `ORCA_PANE_KEY` is set, and no T3 marker is.

orca-pstack's installer replaces the marketplace install on Claude Code. It keeps a stable copy at `~/.local/share/orca-pstack/plugin`, refreshes it on `update`, and has `doctor` check that Orca's Claude and Codex agent settings carry the lines above. It never writes `~/.gemini/config/skills` or legacy sheet links.

Maintenance cost: two repos and two upstream syncs, but each sync touches one host's rules. No user-facing change to t3-pstack beyond the gate.

Spikes to run before relying on this. Each ends in a check.

| Spike | Check |
|---|---|
| C1. An Orca Claude chat with the two settings above | The session's skill list shows `orca-pstack:` skills and no `t3-pstack:` skills, and orca-pstack's SessionStart hook output is present |
| C2. An Orca Codex chat with the two `-c` arguments | The developer message lists 67 `orca-pstack:` skills and no `t3-pstack:` skills (read the rollout as in 1.2) |
| C3. A T3 Claude thread and a T3 Codex thread after the gate lands | Each gets T3 routing text. A plain `claude` and a plain `codex` get none. An Orca chat gets only Orca text |
| C4. `KIRO_HOME=$HOME/.kiro-t3 kiro-cli` | Unverified: whether it needs its own `kiro-cli login`. Run it once and see |

## 5. Corrections to FEASIBILITY.md

- F11 and 4.6 suggested linking orca-pstack's skills into `~/.gemini/config/skills` for non-Google agy sign-ins. That folder is symlinked into T3's Antigravity profile (measured), so it would leak orca-pstack into T3. Don't do it.
- 4.6 installed orca-pstack through the Claude Code marketplace in `~/.claude`. Use Orca's `CLAUDE_CODE_PLUGIN_DIRS` instead, so T3 and plain terminals never see it.
- 4.7 said the T3 marker was not identified. It is in 1.1 above.
