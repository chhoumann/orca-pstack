# Changes

## 1.1.5 - Keep reviews and judges on the models in your sheet

`poteto-mode`'s second opinion, `no-prose`'s judge and `show-me-your-work`'s trail review ask for a model from another vendor, but did not say to take it from your model sheet. A chat could pick an agent you had left out. They now use the same pick as arena's judge.

- With a sheet, the reviewer comes from it. If the list arena's judge uses has only the chat's own vendor, the judge or review is skipped and the reply says so. A skipped trail review reads `reviewed by none` and why. A required review still stays `BLOCKED: independent review` when the sheet has no reviewer from another model family.
- With no sheet, any other vendor Orca offers can still review.

A chat can still miss the sheet and pick an agent you left out, most often with `session hook: off`, because then it doesn't see the sheet when it starts.

Run `npx -y github:chhoumann/orca-pstack update` from your home folder and start a new chat.

## 1.1.4 - Keep a run with a throwaway HOME out of your real folders

Running the installer from an Orca chat with a throwaway `HOME` could still change the plugin in Orca's real Codex homes, because Orca's environment led it there. When `HOME` is not your account's own home folder, every command, including `doctor` and `status`, now leaves folders outside it alone. The output lists each one with the flag that includes it, such as `--codex-home`. Runs with your normal `HOME` work as before.

## 1.1.3 - Accept Claude model IDs ending in [1m]

Orca lists some Claude models with a `[1m]` suffix, such as `claude-fable-5-1[1m]`. A model sheet that used one failed `doctor`, `update` and `fanout start --role`, and new chats did not see that line. The sheet now accepts one `[1m]` at the end of a model ID and passes it to Orca unchanged. This ports [PohTeyToe's t3-pstack fix](https://github.com/chhoumann/t3-pstack/pull/134).

Run `npx -y github:chhoumann/orca-pstack update` from your home folder and start a new chat.

## 1.1.2 - Clear the Codex hook approval when turning pstack off

A Codex marketplace refresh during `disable` could put the plugin back in the cache. `disable` now removes the trusted Git marketplace first and clears the session-start hook approval that Codex leaves behind.

If pstack is already off, run `npx -y github:chhoumann/orca-pstack update` from your home folder to clear the old approval and any remaining plugin cache. Pstack stays off.

## 1.1.1 - Restore session instructions after Git line ending conversion

On Linux with `core.autocrlf=true`, new Codex chats could miss pstack's routing instructions even when `doctor` reported a trusted session hook. Git had converted the hook's first line to CRLF, so Linux could not start it. Git now preserves the release's line endings on checkout.

Run `npx -y github:chhoumann/orca-pstack update` from your home folder and start a new chat.

## 1.1.0 - Verify a UI with control-ui

Use `control-ui` to reproduce a UI bug or capture before and after screenshots. If you or your project specify a tool, `control-ui` uses it. Otherwise it drives web pages in Orca's built-in browser and targets each action and screenshot by tab ID. It also covers Playwright and isolated Electron sessions.

`poteto-mode` still uses the project's verify skill first.

- The installer reads large Codex marketplace replies faster by scanning each chunk once (#98, [t3-pstack#120](https://github.com/chhoumann/t3-pstack/issues/120)).
- The Windows hook and CLI test suites now set their own two-minute limit so Bun's five-second default no longer cuts off slow PowerShell starts (#97).

Run `npx -y github:chhoumann/orca-pstack update` from your home folder and start a new chat to pick up the skill.

## 1.0.1 - Use the current model sheet for every role dispatch

A long-lived chat could copy a model from its startup snapshot into `--entry`, overriding even a newer sheet passed to `fanout start --role`. Fanout now checks every selected entry against the current role before starting any worker. If a seat changed, it stops and lists the current choices. Use `--role` alone for the role's normal lineup or add `--effort <level>` to adjust a single model's level. Explicit targets without a role still use `--entry`.

After updating the plugin, start a new chat to load the revised instructions. Subsequent role edits take effect on the next dispatch in that chat.

## 1.0.0 - Load pstack only inside Orca

**Upgrading requires a one-time change to Orca settings for Antigravity and OpenCode.**

1. Move any notes or other files you want to keep out of the installed plugin copies. From your home folder run `npx -y github:chhoumann/orca-pstack update`. It retires marked global copies and the old OpenCode loader. Review and move aside any unrecognized files it names, then rerun the command.
2. In **Settings > Agents**, add `--add-dir ~/.local/share/orca-pstack/agy` to Antigravity's Arguments. Add `OPENCODE_CONFIG=~/.local/share/orca-pstack/opencode.json` to Environment for each OpenCode major you use. Keep the existing Claude Code and Codex settings. Repeat on each machine that runs agents.
3. Restart agent servers and open new chats. Until you add the settings, Antigravity and OpenCode will start without pstack in Orca.

Use `npx -y github:chhoumann/orca-pstack disable`, `enable` or `status` from your home folder. Updates respect the switch. Repeat custom home flags each time. The model sheet still controls routing independently. Codex stages plugin installation in an empty home so an interrupted add cannot enable the standalone plugin.

## 0.4.0 - Safer updates and consistent model sheet handling

### Upgrading from 0.3.4 or earlier

**Run `npx -y github:chhoumann/orca-pstack update` from your home folder.** The session-start hook text changed. Codex hashes every file in the plugin, so it needs `update` to trust the hook again (#59, #60, #62, #63).

A copy installed by 0.3.4 or earlier has no `.orca-pstack-install.json` ownership record. The installer refuses to replace it and names the folder (#81). Move each flagged folder aside once. These are the default locations.

- `~/.local/share/orca-pstack/plugin` for Claude Code
- `~/.gemini/config/plugins/orca-pstack` for Antigravity
- `~/.config/opencode/orca-pstack` for OpenCode

Leave Codex's home and OpenCode's `plugins/orca-pstack.js` in place. Run `npx -y github:chhoumann/orca-pstack update` again, then `npx -y github:chhoumann/orca-pstack doctor`. Keep your own files outside the new copies. An update replaces a damaged copy in full.

If `doctor` names a problem in your sheet, fix the line or run `setup-pstack` as it suggests. `fanout start --role` now stops on a bad sheet. It used to run a default model when it could not read your choice (#59, #65).

### Security and file safety

- If the installer is older than your install, it now keeps the newer copy or Codex release pin. Pass `--allow-downgrade` to replace it. This protection starts with the 0.4.0 installer. Update any job pinned to an earlier one (#46).
- Before trusting a Codex hook, the installer checks every plugin file against a fresh copy of the release tag or your local source. If it cannot fetch the tag, it leaves the old pin in place and installs nothing there. A failed trust leaves the plugin off and preserves other approvals (#75, #79).
- A remote `--source` must name the installer's own repository. A cleartext HTTP URL no longer counts as a trusted GitHub source. Use a fork's own installer or pass a local checkout (#73, #78, #86).
- The installer refuses plugins containing symlinks or special files. It leaves a symlink or an unrelated file at the OpenCode entry path alone (#74, #76).
- The installer skips relative paths and `node_modules/.bin` when looking for CLIs. It starts them in an empty folder. Run `npx` from home because npm reads a project's `.npmrc` before the installer starts (#82).
- With `--codex-home`, the installer touches only the Codex homes you name. Text and JSON reports strip credentials from URLs (#77, #83).
- The hooks show the chat only current role lines whose entries parse, plus the `# defaults:` and `# budget:` lines in setup-pstack's format. With no such role line, they show nothing from the sheet. Free text, retired roles, and other comments stay out (#60).
- `fanout` uses the local Orca for every command. Cleanup checks the worktree against Orca's record of the start, reports files it would lose, and deletes the worker's branch only once this checkout holds its commits (#53).

### Behaviour fixes

- `doctor` checks every file of a Claude Code, Antigravity, or OpenCode copy, including execute bits. It names the first difference and `update` repairs it (#80).
- The sheet checker, `doctor`, and `fanout` read UTF-16 LE sheets with a byte-order mark as the hooks do. A missing explicit `--sheet` fails. With no machine sheet, defaults still apply (#59).
- `setup-pstack` asks Orca for models and effort levels. It warns when it cannot check an entry and keeps Claude models missing from the picker's short list. Thanks to the newcomer whose first setup exposed the swap of Fable 5.2 for 5.1 (#45).
- An OpenCode 2 chat can coordinate, but Orca refuses a model at launch for an `opencode2` worker. The checker and `fanout` explain why. Use an `opencode/<provider>/<model>` entry for OpenCode 1 (#51).
- OpenCode subagents no longer get routing text that could send them into `poteto-mode` and start workers of their own (#90).
- The hooks now return valid JSON to Antigravity and Devin even with BusyBox awk or control characters in the text. The shell hook stays silent on a Windows-style T3 Antigravity profile path (#62, #63).
- `fanout start` checks every seat's arguments before starting any worker and prints each receipt as it arrives. `--help` shows the commands and quotes each role name (#49, #52).
- `doctor` expands `~` in each Claude Code plugin folder and splits the list on `;` on Windows. Suggested shell commands quote paths, and Codex can trust a hook under a path containing `$'` (#56, #84, #85).
- With settling on, `watch-pr` retries a snapshot if the head changes while it reads the PR (#58).

### Skills and tooling

- `poteto-mode` treats a first-turn failure that names the worker's model as a refused entry (#47).
- Skills that search sessions check whether Orca's Agent Session History is on first (#48).
- `no-comments` lets Comment Sicko edit comments in the coordinator's checkout (#55).
- The worktree audit drops the transcript column it could never fill on Orca (#57).
- Help covers automatic routing and OpenCode, and workers know where to find OpenCode's copy (#67).
- `interrogate` snapshots uncommitted changes before reviewers start, `reflect` avoids installed copies, and `recall` cites Orca session IDs (#70).
- The watcher drops a redundant status timeout and documents its remaining limits (#68).
- Sync fails on symlinks, and the generator checks the Codex marketplace name and plugin path (#50, #88).
- Tests check the routing instructions, the files Bun loads, and the requests OpenCode sends when it offers tools (#64, #66).
- CI checks the installer on Node 18.11 and verifies actionlint and lychee downloads by SHA-256 (#71, #72).
- The contributor guide records the release checks, and test time limits now cite their measurements (#69, #89).

All three upstream components stay at cursor/plugins `aa9d1df`. `hooks/hooks.json`, `hooks/codex-hooks.json`, `tools/frozen-hooks.json`, and `models.json` are unchanged.

## 0.3.4 - Fixes from running every skill path live on Orca 1.4.304

This release collects the fixes found while running orca-pstack's skills live on Orca 1.4.304 and installing it on clean machines. It syncs nothing from Lauren's pstack, so all three components stay pinned at cursor/plugins `aa9d1df`. It is a patch release: it fixes scripts, the installer, the OpenCode plugin, and one sentence of skill text, and adds no skill, capability, or harness. `hooks/hooks.json`, `hooks/codex-hooks.json`, `tools/frozen-hooks.json`, and `models.json` do not change. **Rerun the installer after it**, as after every release. This time it also trusts the session-start hook in Orca's own Codex home, which fixes Codex chats that lost the routing text after an update.

### Orca's Codex chats keep the routing hook after an update (#26, #23, #30)

Orca's Codex chats run on Orca's own Codex home in its data folder, not on `~/.codex`. That home links `~/.codex/plugins` and copies `~/.codex/config.toml` at each Codex launch, but it keeps a hook's trust that it already holds. Codex 0.164 and later trust a plugin hook by a hash of the plugin's files, so after each update the installer trusted the new files in `~/.codex` while Orca's home kept the old hash, and every Orca Codex chat started with `Codex SessionStart hook failed: plugin contents changed; hook approval required` and no routing text. The installer and `doctor` now add Orca's Codex homes, the system account's and one per account added in Orca, found where Orca's server and CLI find its data folder: `$ORCA_USER_DATA_PATH`, which Orca sets in its own terminals and chats, else `~/Library/Application Support/orca`, `%APPDATA%\orca`, or `~/.config/orca`. `doctor` fails a stale trust there, and `update` trusts the hook again. If Orca keeps its data elsewhere, run the installer from an Orca terminal. The README and FEASIBILITY.md said Orca's homes mirror the hook trust; FEASIBILITY.md had compared only the entry hash, which never changes.

On a Codex signed in to ChatGPT, `plugin/list` also returns OpenAI's remote plugin catalog: 20,973 plugins in about 84 MB, which took 55.8 seconds to more than 150 seconds, so the installer's 60-second cap on each app-server request failed `install` and `doctor` with `plugin/list: no reply from codex app-server in 60s`. The installer now asks only for local marketplaces (`marketplaceKinds: ["local"]`, Codex 0.129.0 and later; older ones ignore the field), which answered in 0.1 seconds on the same home (#30), and a request waits for its reply however long Codex takes, while an app-server that exits still fails every request (#23).

Measured on Linux with Orca 1.4.304 and codex-cli 0.177.1: after 0.3.3's `update`, a new Orca Codex chat showed the error and no routing text; after this release's `update`, the row for Orca's home read `trusted hook orca-pstack@orca-pstack:hooks/codex-hooks.json:session_start:0:0 (was modified)` and a new chat quoted the routing text. With Orca's entry removed, Orca's next Codex launch copied the one from `~/.codex`; with an entry present, it kept its own. A new end-to-end case builds an Orca home as Orca does and fails on 0.3.3's installer at `toContain(orcaHome)`; a fake-timer test fails on 0.3.3 with the 60-second message.

### fanout's ledger and cleanup work on Orca 1.4.304 (#18, #39)

On Orca 1.4.304, `fanout ledger` and `fanout cleanup` failed for every worker, so no playbook could print its dispatch ledger, and cleanup released no worker, removed no worktree, and deleted no branch. `worker-show --full --json` and `worktree rm --json` now print indented JSON, and fanout parsed only the last line that starts with `{`; and for a worker in a new worktree, `startOptions.resolvedWorktreeId` is null and the worktree is in `worker.worktreeId`. fanout parses each receipt whole and reads `worker.worktreeId`. Live, swarm, arena, interrogate, and thermos coordinator chats on 0.3.3 all hit the failure and deleted their workers' branches by hand; with this release, `fanout ledger` printed each launch and `fanout cleanup` removed three reviewers' worktrees and branches. Cleanup then deleted a worker's branch with `git branch -d` against the main checkout's `HEAD`, so it refused every branch a chat had merged into its own branch, since Orca starts each chat in a worktree of its own; it now runs `git branch -d` in the coordinator's checkout, and a live swarm chat's cleanup printed `"branchDeleted":"rename-topn-1"`. `orca worktree rm` still refuses a worktree that holds untracked files, such as a worker's report, and cleanup reports that.

### One mistyped sheet line no longer stops every fan-out (#28)

A model sheet line that is not `<role>: <value>`, such as `Feature, refactoring: ...` or `bug-fix:claude/...`, became the line of every role without an alias, and `fanout start --role` failed for every role with `Cannot read properties of undefined (reading 'split')`. Only a line that parses can be a role's line now. `/setup-pstack`'s checker already names the bad line.

### Feature's code-writing step goes to a worker, as upstream says (#33)

poteto-mode's Dispatch on Orca insert let a coordinator keep any delegated step "unless you state a reason such as a step too small to brief", which overrode upstream Feature's "Mandatory: no skip-with-reason escape". The insert now adds: "A step the playbook makes mandatory, such as Feature's code-writing step, takes no such reason." On three small independent changes with a drive-to-done ask, Claude Code coordinator chats on 0.3.3 started a worker for the code in 0 of 4 runs; on this text, in 3 of 3 (Fisher exact two-sided p = 0.029).

### OpenCode 2 keeps the plugin when skills/ holds a .DS_Store (#21)

A file in the installed copy's `skills/`, such as the `.DS_Store` Finder writes, made the plugin's skill transform throw on OpenCode 2, which then disabled the plugin and ran each Orca session with neither the skills nor the routing text. The plugin hands OpenCode 2 only the entries of `skills/` that hold a `SKILL.md`. Measured on OpenCode 2.4.5 and 2.5.1; OpenCode 1 was not affected. [docs/OPENCODE.md](docs/OPENCODE.md) records it as V8. Thanks to @vibecodooor, who reported the same bug in t3-pstack's copy of this plugin ([t3-pstack#112](https://github.com/chhoumann/t3-pstack/pull/112)).

### A first install that reads as clean, and a README that covers it (#37, #43)

`package.json` now declares `engines.node` `>=18.11`, the real floor, bisected on nodejs.org builds (Node added `parseArgs` default values in 18.11.0, and 18.10.0 fails with `Cannot read properties of undefined (reading 'length')`), so npm warns below it, and a `files` list of what the installer reads, which ends the `npm warn gitignore-fallback` line every first `npx` run printed on npm 11. The README gains the prerequisites, where Orca's agent settings sit, an Uninstall section for each agent, including the hook trust Codex leaves and Orca's own Codex homes, and a Status section of what was measured on which platform.

### Installer, doctor, generator, and test fixes already on main (#22, #24, #25, #27, #29, #31, #32, #35)

These merged without a version bump and reach installed copies with this release.

- **A symlink at either end of a copy's swap (#22).** A link at a copy's path whose target was gone made every install fail with `ENOTDIR` and leave another temp copy behind, and a `--source` whose `plugins/pstack` was a link made each copy a link to the source, so the Antigravity install wrote over the source's own `hooks.json`. The swap now moves such a link aside and copies the source's real path. Thanks to @vibecodooor, who reported both against t3-pstack's installer ([t3-pstack#111](https://github.com/chhoumann/t3-pstack/pull/111)).
- **doctor names same-name skills that Claude Code, Antigravity, and OpenCode load (#24).** A stale skill with a plugin skill's name in `~/.claude/skills`, Antigravity's `config/skills` or `~/.agents/skills`, or OpenCode's skill folders replaced the plugin's skill there, and `doctor` passed. Each copy's row now fails a plain copy of a plugin skill and warns of another version.
- **The generator reads origin/main's files relative to the copy (#25).** A repository that keeps orca-pstack as a git subtree could not pass `bun tools/generate.mjs --check`, which failed with `fatal: path 'vendor/orca-pstack/VERSION' exists, but not 'VERSION'`. Thanks to @Upd4ting, who reported it against t3-pstack's generator ([t3-pstack#113](https://github.com/chhoumann/t3-pstack/pull/113)).
- **doctor reads a Codex home that does not exist as not installed (#27)**, with that reason, instead of `codex app-server exited with 1`.
- **The installer lists only the `skills/` folders that hold a SKILL.md (#29)**, so `install --source` from a checkout with a leftover skill folder no longer exits 2 with `ENOENT`.
- **The installer installs for OpenCode when only `opencode2` is on PATH (#32)**, which is how Orca runs OpenCode 2, instead of skipping it.
- **doctor finds Orca's CLI as `orca-ide` on Linux (#35).** Orca's Linux packages install the CLI as `orca-ide`, and an `orca` command exists only inside Orca's own sessions, so `doctor` from a plain terminal said to install Orca. It now asks `ORCA_CLI_COMMAND`, else the first of `orca` and `orca-ide` on `PATH`.
- **The OpenCode plugin tests pass on macOS (#31).** macOS's temporary folder is a symlink, and four tests built their expected paths from the unresolved folder; the fixture takes its real path. Only a test changed.

The plugin's own README said every skill appears as `/orca-pstack:<name>`; that holds on Claude Code and Antigravity, and it now also names `$orca-pstack:<name>` on Codex and the bare name on OpenCode.

Docs and CI only, with nothing a user installs: the Windows hook tests drop time limits that had no reason and failed on cold runners (#36), CI comments and records are worded to hold before and after the repository goes public (#38), CONTRIBUTING and SECURITY cover contributions from forks and outside reports (#41), and the glossary and design records name what was since measured (#42).

Verification: each PR above records its own failing-then-passing test and live run. On this release, `bun tools/generate.mjs --check` reports the generated files current, `bun test tests/` passes 514, skips 93, and fails 0 on 607 tests, against 495, 86, and 0 on 581 for 0.3.3, and the sync dry runs at `aa9d1df` exit 0 for all three components.

## 0.3.3 - LICENSE carries jutsu's copyright line

The worktree-cleanup playbook's prune rule, and the playbook check in `tools/generate.mjs`, come from [sergchil/jutsu](https://github.com/sergchil/jutsu/commit/da9442422c72cc99442c1ce3500d2f2485234a31) by way of t3-pstack, under MIT, (c) 2026 Sergey Chilingaryan. `NOTICE.md` and the installed plugin's notice both credit him and point at `LICENSE` for the terms, but `LICENSE` named only Lauren Tan, Michael Denyer, and Christian Bager Bach Houmann. MIT asks that the copyright notice travel with every copy, so `LICENSE` now carries his line, and the installed plugin's `skills/poteto-mode/references/licenses/LICENSE` with it. The README's license list names jutsu beside the other upstreams.

This is a port release. It syncs nothing from Lauren's pstack, so all three components stay pinned at cursor/plugins `aa9d1df`. It is a patch release, since only the license text in the installed copy changes. No skill, hook, or installer behaviour changes, and `hooks/hooks.json`, `hooks/codex-hooks.json`, `tools/frozen-hooks.json`, and `models.json` do not change. Rerun the installer after it, as after every release, so Codex trusts the session-start hook again.

Verification, on Linux with Bun 1.4.4:

- Before regenerating, `bun tools/generate.mjs --check` failed with `write: plugins/pstack/skills/poteto-mode/references/licenses/LICENSE`, so the line reaches the installed copy. After it, the check reports 14 generated files current.
- `bun test tests/` passes 495, skips 86, and fails 0, on 581 tests, the same counts as 0.3.1.

## 0.3.1 - OpenCode's routing text names poteto-mode bare

0.3.0's routing text named `orca-pstack:poteto-mode` twice, and its OpenCode sentence, "On OpenCode, skill names carry no `orca-pstack:` prefix, so the skill is `poteto-mode`.", followed only the first. The second, "still enter through `orca-pstack:poteto-mode`", went to OpenCode uncorrected, since the `opencode` case of `session-start.sh` printed the text as it is. OpenCode skills have no namespace, and OpenCode 1.19.6 and 2.4.5 both refuse the prefixed name ([docs/OPENCODE.md](docs/OPENCODE.md), K5).

**The fix.** The `opencode` case of `session-start.sh` prints the routing text with every `orca-pstack:` removed, and `session-start.ps1 opencode` does the same on Windows. So OpenCode reads "Invoke the `poteto-mode` skill" and "still enter through `poteto-mode`". The OpenCode sentence leaves the text the other agents share, and their text is otherwise unchanged. This ports t3-pstack 2.11.0's `0409c73c7`, which fixed the same gap in t3-pstack.

This is a port release. It syncs nothing from Lauren's pstack, so all three components stay pinned at cursor/plugins `aa9d1df`. It is a patch release, since it fixes the routing text. `hooks/hooks.json`, `hooks/codex-hooks.json`, `tools/frozen-hooks.json`, and `models.json` do not change. Rerun the installer after it, as after every release, so Codex trusts the session-start hook again and OpenCode gets the new copy.

Verification, on Linux with Bun 1.4.4, OpenCode 1.19.6 from npm, and OpenCode 2.4.5, the binary 0.3.0's checks ran:

- On 0.3.0, `session-start.sh opencode` with an Orca chat's environment printed `orca-pstack:poteto-mode` on lines 4 and 12, and the OpenCode sentence on line 10.
- A new test runs the hook through the OpenCode plugin on each major and expects no `orca-pstack:` in the text. On 0.3.0's hook it failed 2 of 2, on `expect(text).not.toContain("orca-pstack:")`. On this release it passes 2 of 2.
- `tests/opencode-e2e.test.mjs`, with `ORCA_PSTACK_E2E=1` and both CLIs on `PATH`, now also expects "Invoke the `poteto-mode` skill" and no `orca-pstack:poteto-mode` in a real session's system prompt. On 0.3.0's hook it passed 9 and failed 2, one per major, on ``Expected to contain: "Invoke the `poteto-mode` skill"``. On this release it passes 11 of 11.
- `bun tools/generate.mjs --check` reports 14 generated files current. `bun test tests/` passes 495, skips 86, and fails 0, on 581 tests, against 493, 86, and 0 on 579 for 0.3.0. The sync dry runs at `aa9d1df` exit 0 for all three components. shellcheck passes on `session-start.sh`.
- No PowerShell was on the Linux host. CI's Windows job ran `tests/session-hook-windows.test.mjs` under PowerShell, passing 37 of 37, among them OpenCode's runtime and both majors' plugin on `session-start.ps1`.

No live Orca chat on OpenCode was run.

## 0.3.0 - OpenCode as a host

An Orca chat on OpenCode now gets orca-pstack's skills and its session-start routing text, as Claude Code, Codex, and Antigravity chats do. That holds on OpenCode 1 and OpenCode 2, which Orca runs as its `opencode` and `opencode2` agents. Until now it got neither: on this host OpenCode listed 11 skills, none of them orca-pstack's.

The installer has an OpenCode target. It copies the plugin to `~/.config/opencode/orca-pstack` (`$XDG_CONFIG_HOME/opencode`, or `--opencode-config <dir>`) and writes `plugins/orca-pstack.js` there, one line that loads the copy's new `hooks/opencode.mjs`. That module's one `default { id, server, setup }` export loads on both majors: OpenCode 1 runs `server`, and OpenCode 2 runs `setup`. OpenCode runs the plugin in every session, and it acts only in an Orca session that no T3 Code marker claims, with the gate `session-start.sh` uses:

- **Skills.** On OpenCode 1 it adds the copy's skills through `skills.paths`. On OpenCode 2 it hands each skill over as OpenCode 2 reads a SKILL.md, so that major shows the model only the 8 skills not marked `disable-model-invocation`, as Claude Code does. No folder OpenCode scans on its own holds them. Claude Code and Codex read two of those folders, and OpenCode skills have no namespace, so a second plugin with the same skill names would collide.
- **Session start.** It appends `session-start.sh opencode` (`session-start.ps1 opencode` on Windows) to each session's system prompt, read once per session. The sheet's `session hook: off` silences the text and keeps the skills, as on the other agents. A failing hook script adds no text and leaves the session running.

OpenCode needs no Orca setting, so there is nothing to add in Settings > Agents. `doctor` checks the copy and the plugin entry. The routing text gains one sentence: on OpenCode the skill is `poteto-mode`, with no `orca-pstack:` prefix, since OpenCode refuses the prefixed name. Claude Code's `doctor` now names the copy's path when its files are damaged, as Antigravity's did.

[docs/OPENCODE.md](docs/OPENCODE.md) records the spikes behind each choice: the `instructions` entry and the Orca-setting alternative it rejected, and what each major calls. It also lists what is not checked: OpenCode 2 versions other than 2.4.5, a live Orca chat with the plugin installed in a real home, and OpenCode's subagent sessions. An OpenCode seat on the model sheet works on `current` placement only, because Orca refuses OpenCode model selection in a new worktree. Its `effort=` must name one of the model's own variants. Both limits concern OpenCode as a worker, and this release leaves them alone.

This is a port release. It syncs nothing from Lauren's pstack, so all three components stay pinned at cursor/plugins `aa9d1df`. It is a minor release, since it adds a harness. `hooks/hooks.json`, `hooks/codex-hooks.json`, `tools/frozen-hooks.json`, and `models.json` do not change. Rerun the installer after it, as after every release, so Codex trusts the session-start hook again and OpenCode gets its copy.

Verification, on Linux with Orca 1.4.290, OpenCode 1.19.6 from npm, and OpenCode 2.4.5 from the `anomalyco/opencode` release archive, checked against its `SHA256SUMS`:

- An Orca worker on OpenCode 1.19.6 ran `opencode acp` with `ORCA_AGENT_SESSION_ID` set and no T3 marker.
- The real installer, then real OpenCode sessions in a throwaway home against a stand-in provider that recorded each request. With the environment that worker had, on 1.19.6, OpenCode loaded 69 skills, 68 of them from the copy. The system prompt held the routing text beside Orca's own instructions. On 2.4.5 the same environment gave the routing text and 10 listed skills, our 8 and OpenCode's 2. With no marker, or with a T3 marker, neither major got a skill of ours or the routing text. A sheet with `session hook: off` kept the skills and dropped the text. On both majors the skill tool named the copy's `skills/poteto-mode` as its base directory, from which `scripts/fanout` runs.
- An earlier draft of this release exported only OpenCode 1's plugin shape. OpenCode 2.4.5 refused it with `Plugin must export a default definition with an id and an effect or setup function`. `tests/opencode-e2e.test.mjs`, with `ORCA_PSTACK_E2E=1`, runs once per OpenCode CLI on `PATH`, as `opencode` and `opencode2`. On that draft, the 2.4.5 suite failed 5 of 5 on that line, and the 1.19.6 suite passed 5 of 5. On this release both pass 5 of 5.
- Fourteen mutants, each failing the test that names its behaviour. Seven are in the plugin's gate, skills, per-session text, and error handling, and in the installer's target and entry. Seven cover OpenCode 2: no `setup`, a `setup` that also runs on OpenCode 1, no gate in `setup`, skills with their frontmatter, `disable-model-invocation` ignored, no text from the `context` hook, and the old entry.
- `bun tools/generate.mjs --check` reports 14 generated files current. `bun test tests/` passes 493, skips 86, and fails 0, on 579 tests, against 455, 82, and 0 on 537 for 0.2.5. The 4 new skips are the opt-in OpenCode e2e and the PowerShell runs, which CI's Windows job runs. The sync dry runs at `aa9d1df` exit 0 for all three components.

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
