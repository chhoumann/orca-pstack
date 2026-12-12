# OpenCode as a host

Goal: an Orca chat on OpenCode gets orca-pstack's skills and its session-start routing text, the way Claude Code, Codex, and Antigravity chats do. It is the Orca counterpart of t3-pstack issue 77 (`https://github.com/chhoumann/t3-pstack/issues/77`), which asks the same for T3 Code.

Run on a Linux host with Orca 1.4.290 (`orca --version` prints `1.4.290`) and two OpenCode majors:

- **OpenCode 1.19.6**, on 2026-12-06. `opencode --version` prints `1.19.6`. It is npm's `opencode-ai` latest (`npm view opencode-ai dist-tags` prints `latest 1.19.6`), and Orca runs it as its `opencode` agent.
- **OpenCode 2.4.5**, on 2026-12-07. Orca runs OpenCode 2 as its separate `opencode2` agent, and t3-pstack issue 77 tested 2.3.0. npm has no 2.x release, so this is the `opencode-linux-x64.tar.gz` asset of the `v2.4.5` release of `anomalyco/opencode`, whose SHA-256 matched the release's `SHA256SUMS` line (`51a439e5...40fdff`, `sha256sum -c` printed `OK`). It ran from `/tmp`, never on this host's `PATH`, and `opencode --version` prints `opencode v2.4.5`. Section 5 holds its findings. 2.3.0 was not tested.

Evidence labels, as in [COEXISTENCE.md](COEXISTENCE.md):

- **measured**: ran here and read the output.
- **source**: read in code, in Orca's server bundle, or in OpenCode's built-in documentation.
- **inferred**: follows from the above.

## Method

Every spike ran in a throwaway home, with none of the spiking worker's own markers:

```text
env -i PATH="$PATH" HOME=/tmp/oc-spike/home XDG_CONFIG_HOME=/tmp/oc-spike/home/.config \
  XDG_DATA_HOME=... XDG_CACHE_HOME=... XDG_STATE_HOME=... OPENCODE_DISABLE_AUTOUPDATE=true <command>
```

OpenCode talked to a stand-in OpenAI-compatible provider on `127.0.0.1` that wrote each request body to a file and replied `OK`, or with one scripted tool call. Each finding about a session therefore reads the exact system prompt, skill list, and tool results the session sent. `tests/opencode-e2e.test.mjs` serves the same provider. `opencode run` reads stdin when it is not a terminal and waits for its end, so each run had `< /dev/null`.

The only spike outside the throwaway home is O2, the Orca worker that recorded its environment. It ran on the real home. It changed no file under `~/.config/opencode` (a `stat` listing before and after was identical). OpenCode's data folder took the session: `opencode.db` grew from 270,336 to 331,776 bytes, and a `snapshot` folder appeared.

## Results

| Spike | Result | Evidence |
| --- | --- | --- |
| O1. An Orca chat before OpenCode support | No pstack | measured: `opencode debug skill` on this host lists 11 skills, from `~/.claude/skills`, `~/.agents/skills`, `~/.config/opencode/skills`, and OpenCode's built-in, and none is orca-pstack's. The installer then had no OpenCode target |
| O2. What Orca sets on an OpenCode agent | `ORCA_AGENT_SESSION_ID`, and Orca's own `instructions` | measured: a worker started with `--agent opencode` ran `opencode acp` with the variables in [section 2](#2-what-orca-sets-on-an-opencode-agent) |
| K1. The whole plugin linked into `<config>/opencode/skills/orca-pstack` | Loads all 68, nested | measured: `opencode debug skill` lists 69 (68 plus the built-in), `poteto-mode` at `.../skills/orca-pstack/skills/poteto-mode/SKILL.md` |
| K2. `skills.paths` | Loads all 68 from an absolute path | measured: 69 through an `OPENCODE_CONFIG` file and through `OPENCODE_CONFIG_CONTENT`. A relative path (`./skills` or `skills`) in an `OPENCODE_CONFIG` file loads none: 1 |
| K3. Two plugins with the same skill name | One loads | measured: `WARN ... message="duplicate skill name" name=poteto-mode existing=.../skills/t3-pstack/skills/poteto-mode/SKILL.md duplicate=/tmp/oc-spike/copy/skills/poteto-mode/SKILL.md`, and the `skills.paths` copy is the one listed |
| K4. The skill tool | Names the base directory | measured: the tool result opens `<skill_content name="poteto-mode">` and holds `Base directory for this skill: /tmp/oc-spike/copy/skills/poteto-mode` |
| K5. A namespaced skill name | Refused | measured: `skill` with `orca-pstack:poteto-mode` returns `Skill "orca-pstack:poteto-mode" not found. Available skills: architect, arena, ...` |
| I1. An `instructions` entry | Static | measured: with no Orca marker and a sheet of `session hook: off`, the routing text is still in the system prompt |
| P1. A plugin's `experimental.chat.system.transform` | Gated, and honours the sheet | measured: five cases in [section 3](#3-session-start) |
| P2. A transform that throws | Fails the turn | measured: `opencode run` exits 1 with `Error: spike: hook failed`, and no request reaches the provider |
| D1. `fanout` and the sheet with `opencode/<model>` | Accepted | measured: section 4 |
| D2. Orca's OpenCode model selection | `current` placement only, and effort depends on the model | measured: section 4 |
| V1. The 0.3.0 draft's plugin on OpenCode 2.4.5 | Fails to load | measured: `level=WARN message="failed to load plugin" target=.../plugins/orca-pstack.js ... PluginModule.LoadError: Plugin must export a default definition with an id and an effect or setup function. (cause: SchemaError(Missing key at ["default"]))`, and the turn completed with neither skills nor text. [Section 5](#5-opencode-2) |
| V2. One module for both majors | `default { id, server, setup }` | measured: 1.19.6 calls `server` and `setup`, and its `setup` ctx has no `session`. 2.4.5 calls only `setup` |
| V3. Skills on 2.4.5 | One `Skill.Info` per skill, through `ctx.skill.transform` | measured: `editor.add` lists a skill, and `autoinvoke: false` keeps one out of the list |
| V4. Text on 2.4.5 | `ctx.session.hook("context")` | measured: an appended system part reaches the request with tools, not the title request |
| V5. The fixed plugin on 2.4.5 inside Orca's environment | Text and skills | measured: the routing text, and 10 skills listed, the 8 of ours without `disable-model-invocation` (`poteto-mode` among them) and OpenCode's `opencode` and `report`. Orca's own text stays |
| V6. Option ids per major | Variants, given two ways | measured and source: section 5 |
| V8. A file in the copy's `skills/`, such as Finder's `.DS_Store` | Ignored | measured on 0.3.1: 2.4.5 and 2.5.1 logged `disabled plugin after transform failure` with `ENOTDIR: not a directory, open '.../skills/.DS_Store/SKILL.md'`, and the turn completed with neither skills nor text. 1.19.6 was unaffected. [Section 5](#5-opencode-2) |

## 1. Skill loading

Sections 1 to 4 ran on 1.19.6. [Section 5](#5-opencode-2) has what differs on 2.4.5.

OpenCode reads skills from `~/.config/opencode/skills`, `~/.claude/skills`, `~/.agents/skills`, the project's `.opencode/skills`, `.claude/skills`, and `.agents/skills`, and any `skills.paths` in its config, scanning each for `**/SKILL.md` (source: the built-in `customize-opencode` skill that `opencode debug skill` prints; measured for the three home folders in O1).

- **Not `~/.claude/skills` or `~/.agents/skills`.** Claude Code reads the first and Codex the second, so each skill would load twice there, and outside Orca.
- **Not `~/.config/opencode/skills`.** It is OpenCode's alone, but every OpenCode session loads it, T3 Code's and a plain terminal's included. OpenCode skills have no namespace (K5), and a second skill of the same name loads once (K3). So if t3-pstack later installed its own `poteto-mode` the same way, the two would collide by name in every session.
- **`skills.paths`, added only in Orca's sessions.** An absolute path loads the nested tree whole (K2). A plugin's `config` hook can add it at startup, after checking the session's markers (P1 shows that, measured). A copy kept at `<config>/opencode/orca-pstack`, outside every scanned folder, loads nothing on its own: `opencode debug skill` lists 1 skill outside Orca and 69 inside, all from the copy (measured).

`<plugin root>` and `scripts/fanout` resolve. The skill tool names the skill's folder (K4), as Claude Code's does. poteto-mode's `scripts/fanout` sits there, and the plugin root is two levels up. Measured from the installed copy: `Base directory for this skill: <config>/opencode/orca-pstack/skills/poteto-mode`, and `<that>/scripts/fanout` printed `usage: fanout <start|ledger|cleanup> ...`. Run `<that>/scripts/fanout --help` for the current commands and roles.

The skill list costs context. OpenCode 1.19.6 ignores `disable-model-invocation`, so all 68 skills are listed, the 24 `principle-*` leaves among them: `<available_skills>` is 25,532 bytes, and the system text grows from 9,555 to 36,553 characters (measured). Codex lists all 67 as well (COEXISTENCE.md 1.2). OpenCode 2.4.5 honours the flag and lists 8 (V3).

## 2. What Orca sets on an OpenCode agent

Orca 1.4.290 started that worker with `orca orchestration worker-start --agent opencode --model opencode/big-pickle --worktree current` in structured mode. The worker ran `env | sort`. Its version file read `1.19.6`. The relevant lines, with tokens left out:

| Variable | Value |
| --- | --- |
| `ORCA_AGENT_SESSION_ID` | set |
| `ORCA_STRUCTURED_SESSION` | `1` |
| `ORCA_CLI_COMMAND`, `ORCA_TERMINAL_HANDLE`, `ORCA_CHAT_SCRATCH_DIR` | set |
| `OPENCODE_CLIENT` | `acp` |
| `OPENCODE_CONFIG_CONTENT` | `{"instructions":["<Orca data folder>/acp-instructions/<id>.md"]}` |
| `OPENCODE_ENABLE_QUESTION_TOOL` | `false` |
| `T3CODE_TELEMETRY_ENABLED`, `T3CODE_OTEL_SDK_DISABLED` | `false`, `true` |

No T3 marker and no `ORCA_PANE_KEY`. So the hook's existing gate reads an Orca OpenCode chat correctly. Orca's own `instructions` file holds its `## Inline visuals` text, so Orca already delivers static text to OpenCode through an `instructions` entry, merged into any `OPENCODE_CONFIG_CONTENT` the launch already has (source: the server bundle's `S9l`, which appends to `instructions`). For OpenCode 2.0.14 and later, Orca also adds its own skill folders to `skills.paths` the same way (source: `R9l`, `w1y="2.0.14"`). Orca installs its OpenCode status plugin as `~/.config/opencode/plugins/orca-opencode-status.js` (measured on this host, dated 2026-11-28), and its OpenCode 2 one through an overlay config folder, `opencode2-config-overlays` (source). An Orca terminal pane running OpenCode carries `ORCA_PANE_KEY`, which that status plugin reads (source: the plugin file).

## 3. Session start

| | `instructions` entry | Plugin, `experimental.chat.system.transform` |
| --- | --- | --- |
| Speaks only inside Orca, never under a T3 marker | Only by where the config is delivered | Yes, measured |
| Honours `session hook: off` | No, unless `/setup-pstack` edits OpenCode's config | Yes, measured |
| Shows the sheet's role lines | No | Yes, measured |
| API | Documented config key | On 1.x a hook named `experimental`. On 2.x the `context` session hook (section 5) |

Measured with the plugin on 1.19.6, each a real `opencode run` against the capture provider. `tests/opencode-e2e.test.mjs` runs the same cases on 2.4.5 except the pane marker, with the same results, except that 2.4.5 lists none of the 60 skills marked `disable-model-invocation`:

| Case | Routing text | `poteto-mode` listed |
| --- | --- | --- |
| No marker | absent | absent |
| `ORCA_AGENT_SESSION_ID` | present | present |
| `ORCA_PANE_KEY` | present | present |
| `ORCA_AGENT_SESSION_ID` and `T3CODE_THREAD_ID` | absent | absent |
| Orca, sheet with `session hook: off` | absent | present |
| Orca, sheet with a role line | present, followed by `Model sheet (...)` and the line | present |

The `instructions` entry fails two of the hook's three duties (I1), so the plugin is the only option that meets them. Its one cost on 1.x is the `experimental` name: a later OpenCode may rename the hook. `tests/opencode-e2e.test.mjs` runs the plugin in each real CLI it finds, so a rename shows the next time it runs.

A throwing transform fails the turn (P2). The plugin catches a failure of the hook script, prints it to stderr, and adds no text, the way a failed hook on the other agents leaves the session running.

On 1.19.6 the transform runs for every request, title generation included, so the small model's title request carries the text too (measured: the title request, with no tools, had it). On 2.4.5 it does not (V4). The plugin reads the text once per session, so a sheet edited mid-session reaches the next session, as on the other agents.

## 4. Dispatch from and to OpenCode

The sheet grammar already reads `opencode/<provider>/<model>`. It splits at the first `/` (measured: `parseEntry("opencode/opencode/big-pickle")` returns `{"agent":"opencode","model":"opencode/big-pickle","effort":null}`). A model's family is the first segment of its ID's last `/` part, so `anthropic/claude-sonnet-4-6` counts as `claude` and `openai/gpt-5.4` as `gpt` (measured), and the `panel` and `judges` two-family rule holds for OpenCode seats unchanged. `models.json` needs no change: its tiers name no OpenCode entry, and a user adds one in the sheet. `detect-models.mjs` now asks `orca agent models --agent opencode --json` for models and effort levels. If Orca returns no list, the checker warns that it could not check the entry.

`fanout` passes the entry through (measured with a stand-in `orca` that records its arguments): `orchestration worker-start ... --worktree current --agent opencode --model opencode/big-pickle --json`, and with `effort=high` it adds `--effort high`.

Orca's own rules, measured with `worker-start`:

- `--worktree current --agent opencode --model opencode/big-pickle`: started, ran, and reported.
- The same with `--effort high`: `invalid_argument`, `Agent opencode model opencode/big-pickle does not support effort high.` Orca reads an OpenCode model's efforts from its variants (source: `pIy`), so a model with variants may take one.
- `--worktree new-child ... --agent opencode --model opencode/big-pickle`: refused before it created anything, `OpenCode model selection requires an existing worktree. Use --worktree current or an existing worktree selector, or omit --model.`

So an OpenCode seat on the sheet works for readers on `current` placement. A writer on `new-child` is refused. That concerns OpenCode as a worker, not as a host, and this change leaves it alone. `fanout` would need to create the worktree first and start the worker in it by path.

An OpenCode chat dispatches the same way as any other: `fanout` runs Orca's CLI, which the chat reaches through `ORCA_CLI_COMMAND`, and an `inherit-parent` role runs on `--self opencode/<model>`.

## 5. OpenCode 2

Everything in this section ran on 2.4.5 in a throwaway home, with the stand-in provider, and `--standalone` on every run. Without it OpenCode 2 connects to a background service (`--standalone  Run with a private server instead of the background service`), and Orca starts its `opencode2` agent with it too (source: `launchCmd:"opencode2 --standalone"`). OpenCode 2 has no `opencode debug skill`, so its skill list was read from the `<available_skills>` block of the captured system prompt, where it names each skill by `<id>`.

**The 0.3.0 draft's plugin does not load (V1).** Installed with the installer at `24d7fc3`, it logged `failed to load plugin ... Plugin must export a default definition with an id and an effect or setup function`. The turn completed, with no routing text and no skill of ours. OpenCode 2 reads a module's `default` export as `{ id, setup }` or `{ id, effect }` and refuses any other module (source: `packages/core/src/plugin/module.ts` at `v2.4.5`). OpenCode 1 reads `default` as `{ id, server }` (source: t3-pstack's record of `readV1Plugin`).

**One module serves both (V2).** A probe that exported `default { id, server, setup }` and logged each call, measured:

| | 1.19.6 | 2.4.5 |
| --- | --- | --- |
| Loads from `<config>/opencode/plugins/` | yes | yes |
| Calls `server` | yes, then its `config` hook and its system transform | no |
| Calls `setup` | yes, with ctx keys `agent, aisdk, catalog, command, integration, options, plugin, reference, skill` and no `session` | yes, with `session`, `skill`, and 24 other keys |
| Runtime | Bun 1.4.4, with `Bun.YAML.parse` | Bun 1.4.4, with `Bun.YAML.parse` |

So `setup` returns when `ctx.session` is missing and leaves 1.x to `server`. Otherwise 1.19.6 would get the skills twice.

**Skills (V3).** A 2.x plugin gets no config hook. It hands over skills with `ctx.skill.transform`, whose editor takes `Skill.Info`, `{ id, name, description?, autoinvoke?, path, content }` (source: `packages/schema/src/skill.ts`). OpenCode 2's own loader reads a SKILL.md into the body after its frontmatter, and sets `autoinvoke: false` when the frontmatter sets `disable-model-invocation` (source: `packages/core/src/config/plugin/skill-file.ts`). The probe measured both: an added skill was listed, and one with `autoinvoke: false` was not. The plugin reads each SKILL.md the same way, with `Bun.YAML.parse`. So on 2.4.5 the model sees the 8 skills of ours that Claude Code shows it, where 1.19.6 lists all 68.

**Text (V4).** `ctx.session.hook("context", ...)` gets each request's `system` as `{ type: "text", text }` parts, and a pushed part reached the request that offered tools (measured). The title request did not carry it, where 1.19.6's title request does.

**Inside Orca's environment (V5).** The fixed plugin, installed by the installer, with the environment the O2 worker had, including Orca's `OPENCODE_CONFIG_CONTENT`. No plugin failed to load. The request with tools carried 0.3.0's routing text, with its OpenCode sentence. It listed 10 skills: `deslop`, `fix-ci`, `fix-merge-conflicts`, `get-pr-comments`, `make-pr-easy-to-review`, `poteto-mode`, `setup-pstack`, `what-did-i-get-done`, and OpenCode's `opencode` and `report`. It also kept Orca's `## Inline visuals` text. A scripted `skill` call (OpenCode 2 takes `{ "id": "poteto-mode" }`, 1.x `{ "name": ... }`) returned `Base directory for this skill: <config>/opencode/orca-pstack/skills/poteto-mode`, so `<plugin root>` resolves on both majors.

**Option ids (V6).** Both majors pick a reasoning level by the model's own variant names, given in two ways:

- 1.19.6 takes `--variant`. `opencode models opencode --verbose` lists `high, low, max` for `opencode/deepseek-v4.1-flash-free` (measured).
- 2.4.5 takes the level in the model id, `--model provider/model#variant` (measured, `opencode run --help`).
- Orca maps `--effort` to `--variant` for its `opencode` agent and to `#<level>` for `opencode2` (source: the server bundle's agent table, `effortFlag:[{aliases:["--variant"]}]` against `effortFlag:[{aliases:["--model","-m"],modelVariant:!0}]`).

On OpenCode 1 a sheet's `effort=` must name one of the model's variants.

Corrected later, measured on Orca 1.4.304: no `opencode2` seat runs at all. `orca agent models --agent opencode2` answers "Agent opencode2 does not support --model at launch", and `orca orchestration worker-start --agent opencode2 --model opencode/big-pickle` is refused with "Agent opencode2 does not support launch-time model selection. Omit --model to run the model from its own config." Every sheet entry names a model, and `fanout` passes it, so an `opencode2` entry, and `inherit-parent` from an OpenCode 2 chat, cannot start a worker. The `#<level>` mapping above is in Orca's agent table, but no launch reaches it. `fanout` fails such a seat naming this, and the sheet checker fails the entry. OpenCode 2 still works as the host chat, and `opencode/<provider>/<model>` entries run on OpenCode 1.

**A same-name skill outside the plugin (V7).** Measured on 2.5.1 and 1.19.6, after 0.3.1, in a throwaway home with a real model, in an Orca session (`ORCA_AGENT_SESSION_ID` set). A `poteto-mode/SKILL.md` from an older release sat in one folder OpenCode scans, and the turn asked the skill tool for `poteto-mode`. On 2.5.1 the tool's `Base directory` named that folder, for each of `~/.config/opencode/skills`, `~/.claude/skills`, and `~/.agents/skills`. So the stale skill replaced the plugin's. With no such folder it named the copy's `skills/poteto-mode`. The editor's `add` sets an entry by ID, so the last transform to add one wins, and OpenCode's own skill loaders added theirs after the plugin did (source: `packages/core/src/skill.ts` and `packages/core/src/state.ts` at `v2.5.1`). On 1.19.6 the tool named the copy's folder in every case, since `skills.paths` loads last. `doctor` fails a plain copy of a plugin skill in any of those folders and warns of another version there.

**A file in `skills/` (V8).** Finder writes a `.DS_Store` into each folder it shows, so an installed copy's `skills/` can hold one. On 0.3.1, the plugin read every entry of `skills/` as a skill folder, and its skill transform threw on `skills/.DS_Store/SKILL.md`. OpenCode 2.4.5 and 2.5.1 then logged `disabled plugin after transform failure` and ran the turn with neither skills nor text (measured, with the installer and `opencode run --standalone` in a throwaway home, on 2026-12-11). 2.5.1 is the same asset of the `v2.5.1` release, checked against its `SHA256SUMS` like 2.4.5. 1.19.6 reads the folder through `skills.paths` with its own loader and kept both. The plugin now hands over only the entries that hold a `SKILL.md`.

## 6. The design

One OpenCode plugin, `plugins/pstack/hooks/opencode.mjs`, carries both halves, as one `default { id, server, setup }` export that both majors load (V2):

- **Skills.** On 1.x its `config` hook appends the copy's `skills` folder to `skills.paths`. On 2.x `setup` hands each skill to `ctx.skill.transform` as OpenCode 2 reads a SKILL.md.
- **Session start.** It appends `session-start.sh opencode` (`session-start.ps1 opencode` on Windows) to each new session's system prompt, through `experimental.chat.system.transform` on 1.x and the `context` session hook on 2.x. A session with a parent, which the 1.x `task` and 2.x `subagent` tools start, gets none, as a Claude Code subagent gets no SessionStart text. The plugin reads the parent with `client.session.get` on 1.x and `ctx.session.get({ sessionID })` on 2.x, which return `parentID` for such a session on 1.19.6 and 2.5.1 (measured).

Both act only in an Orca session that no T3 Code marker claims, with the gate `session-start.sh` uses, which a test keeps identical. The plugin loads in every OpenCode session from `<opencode-config>/plugins/`, as Orca's own status plugin does, so it needs no Orca setting. The `opencode` case of the hook prints the routing text with every `orca-pstack:` namespace removed, so it says "Invoke the `poteto-mode` skill" and "still enter through `poteto-mode`" (K5).

| Installer | What |
| --- | --- |
| Installs | A copy of the plugin at `<opencode-config>/orca-pstack` and `<opencode-config>/plugins/orca-pstack.js`, one line that re-exports the copy's plugin. The installer replaces only copies with its `.orca-pstack-install.json` record and entries in its re-export form. `<opencode-config>` is `--opencode-config`, else `$XDG_CONFIG_HOME/opencode` or `~/.config/opencode`. It installs when `opencode` or `opencode2` is on `PATH`, since Orca runs OpenCode 2 by the second name |
| Checks | `installed`: the copy is orca-pstack's, at this version, with every skill and plugin file intact. `plugin entry`: the entry loads this copy |
| Removes | Nothing in other folders. Uninstalling is deleting those two paths |

It changes none of the files the owner reserves: `hooks/hooks.json`, `hooks/codex-hooks.json`, `tools/frozen-hooks.json`, and `models.json` are untouched.

### The option not taken

Orca's agent settings could scope the plugin instead, as they do for Claude Code: `OPENCODE_CONFIG=<copy>/opencode.json` in Settings > Agents > OpenCode, with the file naming `skills.paths` and the plugin. T3 Code and plain sessions would then never load orca-pstack's code. It needs a manual setting, `doctor` could check it only from inside an Orca OpenCode chat, and whether Orca passes a user's `OPENCODE_CONFIG` to `opencode acp` is unverified without changing Orca's global settings. The self-gated plugin gives the same result in every session: a plain or T3 Code session gets no skill and no text, measured. And it has a precedent in Orca's own status plugin.

## 7. Not checked

- **Other OpenCode 2 versions.** Only 2.4.5 ran. The issue's 2.3.0 did not. 2.5.1 has since been checked: the installer and an Orca chat on it, below.
- **A live Orca chat with the plugin installed.** This has since been checked, in throwaway homes on Linux: in Orca 1.4.304, chats on OpenCode 1.19.6 and 2.5.1 got the routing text, and the skill tool's `Base directory` named the copy's `skills/poteto-mode`; in Orca 1.4.305, a chat on 1.19.6 quoted the routing text and loaded `# Poteto mode`. At the time, it needed the plugin in this host's real `~/.config/opencode`, and for OpenCode 2 an `opencode2` that Orca finds, neither of which this work wrote. The e2e runs replay the environment Orca gave the O2 worker, including its `OPENCODE_CONFIG_CONTENT`. On 1.19.6 that gave 69 skills from the copy, and on 2.4.5 the 10 in V5. On both, the system prompt carried the routing text and Orca's own `## Inline visuals` text.
- **OpenCode's subagent sessions** (1.x `task`, 2.x `subagent`). Since checked, in Orca 1.4.304 on 0.3.4: a 1.19.6 `task` subagent got the routing text. Asked to hand one multi-file job to one subagent, 3 of 3 OpenCode 1 chats did, and all 3 subagents entered `poteto-mode`. One started an Orca worker of its own with `fanout`, waited on it with `sleep`, and cleaned it up. Its chat then told the user the subagent had done the work, and the worker's report woke the chat after it had answered. With the hook skipping sessions that have a parent, a chat on 1.19.6 and one on 2.5.1 each said its system prompt had the routing text and its subagent said its own did not. On the same job, 0 of 3 subagents called a skill or started a worker.
- **Windows.** No PowerShell or OpenCode on Windows here. CI's Windows job runs `session-start.ps1 opencode`, and the plugin's 1.x and 2.x paths through the test driver.
