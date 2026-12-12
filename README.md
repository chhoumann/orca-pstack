# orca-pstack

pstack for [Orca](https://github.com/stablyai/orca). It is Lauren Tan's (poteto's) [pstack](https://github.com/cursor/plugins/tree/main/pstack), with its Cursor mechanics rewritten in place for Orca. Every subagent, panel, and fan-out runs as an Orca worker, so an `interrogate` or `arena` panel can run Claude, Gemini, GPT, and Grok reviewers side by side from a Claude Code, Codex, Antigravity, or OpenCode chat.

The skill text is Lauren's. A generated set of substitutions rewrites only what names Cursor (its `Task` tool, its model slugs, its `.mdc` rule, its cloud agents, `/loop`), and a few declared forks carry what a substitution cannot. orca-pstack works only inside Orca, and it can live beside [t3-pstack](https://github.com/chhoumann/t3-pstack) on one machine (see [Coexistence](#coexistence)).

## Install, update, and check

Install Orca and the agent CLIs you use in it first. The installer looks for the four supported CLIs on your PATH. It ignores relative paths and `node_modules/.bin` folders. It skips missing CLIs with a warning, so run it again after you add one. It needs Node 18.11 or later, the first Node 18 whose `util.parseArgs` takes default values, and git, which npm uses to fetch a `github:` package. The skills that read and update pull requests use the GitHub CLI, `gh`, and the pull request watcher in poteto-mode's Babysit playbook runs on [Bun](https://bun.sh).

```shell
npx -y github:chhoumann/orca-pstack install
npx -y github:chhoumann/orca-pstack update
npx -y github:chhoumann/orca-pstack doctor
```

Run them from your home folder, not from inside a project. npm reads the `.npmrc` of the folder it runs in before the installer starts, and a project's `.npmrc` can name the program npm runs to fetch the package.

`npx -y github:chhoumann/orca-pstack` runs the installer from the latest commit on `main`. To run one release's installer, name its tag, as in `npx -y github:chhoumann/orca-pstack#v0.3.4 doctor`. `install` and `update` are the same command, and a second run changes nothing. For each agent CLI it finds, it installs:

- **Claude Code**: a copy of the plugin at `~/.local/share/orca-pstack/plugin`. It never enters `~/.claude`, so T3 Code and plain terminals never load it.
- **Codex**: the `orca-pstack` marketplace in `~/.codex` (or `$CODEX_HOME`, or each `--codex-home <dir>`), pinned to the release's tag, with its session-start hook trusted, and off in `config.toml`. Orca's Codex chats run on Orca's own Codex homes in its data folder, which link `~/.codex/plugins` and copy `~/.codex/config.toml` at each launch, except a hook trust they already hold, so the installer trusts the hook in each of them too, unless `--codex-home` names the homes to use. It finds them where Orca does, under `$ORCA_USER_DATA_PATH`, which Orca sets in its own terminals, or else the platform's folder for app data, such as `~/Library/Application Support/orca` on macOS. The Orca setting below turns the plugin on for Orca's launches only.
- **Antigravity**: a copy at `~/.gemini/config/plugins/orca-pstack`, which Orca's agy sessions load, and plain `agy` outside Orca too, where the session-start hook stays silent. The installer never writes `~/.gemini/config/skills`, which T3 Code's Antigravity profiles link.
- **OpenCode**: a copy at `~/.config/opencode/orca-pstack` (or under `$XDG_CONFIG_HOME`, or `--opencode-config <dir>`), and a plugin entry, `plugins/orca-pstack.js` there. OpenCode runs the plugin in every session, and it adds the skills and the session-start text only in an Orca session, so OpenCode needs no Orca setting. One plugin file serves OpenCode 1 and OpenCode 2, which Orca runs as `opencode` and `opencode2`. OpenCode 2 is not on npm: `curl -fsSL https://opencode.ai/v2/install | bash` installs it as both `opencode` and `opencode2`, in place of OpenCode 1's `opencode`.

Then add the lines the installer prints to Orca's agent settings. Open **Settings > Agents** and expand the agent's row to reach its **Environment** and **Arguments**. Keep what a field already holds, such as the flags Orca puts in Arguments, and add the value after it. The `~` can stay as printed, because Orca expands it.

| Agent | Setting | Value |
| --- | --- | --- |
| Claude Code | Environment | `CLAUDE_CODE_PLUGIN_DIRS=~/.local/share/orca-pstack/plugin` |
| Claude Code | Arguments, while t3-pstack is installed in `~/.claude` | `--settings '{"enabledPlugins":{"t3-pstack@t3-pstack":false}}'` |
| Codex | Arguments | `-c plugins.orca-pstack@orca-pstack.enabled=true`, plus `-c plugins.t3-pstack@t3-pstack.enabled=false` while t3-pstack is on in that home |

On a [Remote Orca Server](https://orca.dev/docs/remote-servers), run the installer on the server. Orca's [settings reference](https://orca.dev/docs/settings#agents) says a remote workspace uses the agent settings of the machine that runs it, so set these lines in the server's agent settings, from a desktop app paired with it.

Orca keeps its settings where no CLI reads them, so only an Orca Claude Code chat can check the Claude Code line: ask one to run `cd ~ && npx -y github:chhoumann/orca-pstack doctor`, since a chat runs in a project's folder. Anywhere else, `doctor` warns that it did not check that line, and, if no `orca` command answers there, that Orca did not answer. Those two warnings are expected.

Each release appears on the [releases page](https://github.com/chhoumann/orca-pstack/releases) with its [CHANGES.md](CHANGES.md) entry as notes, so watching the repository's releases tells you when one is out. Run `update` after each release, because Codex trusts the session-start hook only once the installer records its hash.

If you installed with 0.3.4 or earlier, the Claude Code, Antigravity, and OpenCode copies have no `.orca-pstack-install.json` ownership record. On the first update, move aside each folder flagged as missing that record and run `update` again. Leave the Codex home and OpenCode's `plugins/orca-pstack.js` in place. Keep your own files outside the new copies. An update replaces a copy in full if any file differs.

Starting with 0.4.0, an installer that finds a newer copy or a newer Codex release tag keeps it and says so. Use `--allow-downgrade` to replace it. Older installers lack this check.

Then run setup-pstack in an Orca chat: `/orca-pstack:setup-pstack` on Claude Code and Antigravity, `$orca-pstack:setup-pstack` on Codex, or `setup-pstack` on OpenCode. It writes the model sheet, `~/.config/orca-pstack/models.md`, with one or more entries per role (`<agentId>/<modelId>` plus an optional `effort=<level>`, or `inherit-parent`). It checks the sheet against Orca's catalog and warns when it cannot check a model. OpenCode 2 cannot be named on the sheet: Orca starts `opencode2` only on the model in its own config and refuses any `--model` for it, while every entry names a model. An OpenCode 2 chat can still coordinate, and a role on an `opencode/<provider>/<model>` entry runs on OpenCode 1. Without a sheet, every role runs on the defaults in its skill's Models section.

## Use

```text
Use poteto-mode to fix the search filter resetting when I change pages.
```

The session-start hook tells each new Orca chat when to enter `poteto-mode` on its own: work that touches more than one file, a design choice, or a bug whose cause is unknown. If the sheet has role lines the hook can parse, it shows those lines and the `# defaults:` and `# budget:` lines setup-pstack writes. Set `session hook: off` on its own line to silence the hook. OpenCode subagents get no routing text. `poteto-mode` matches the task to a playbook and opens the other skills from there. They ship as upstream ships them, invoked by `poteto-mode` or typed by you (`/orca-pstack:<name>` on Claude Code and Antigravity, `$orca-pstack:<name>` on Codex, and the bare name, such as `poteto-mode`, on OpenCode, whose skills have no namespace).

A delegated step runs as an Orca worker that `skills/poteto-mode/scripts/fanout` starts from the role's sheet line, at most four at a time. If the sheet fails validation, `fanout start --role` stops and names the problems. The reply ends with a dispatch ledger. `fanout ledger` shows the requested launch when Orca recorded no effective launch. `fanout cleanup` releases the worker and checks which worktree and branch it can safely remove. It reports what it keeps and why.

The plugin carries 68 skill directories, 24 of them `principle-*` leaves, and 4 agents.

## Uninstall

Remove the lines you added in Orca's **Settings > Agents**, then delete what orca-pstack put in each agent's folders:

```shell
# Claude Code: the plugin copy, and the data folder Claude Code makes when it loads it
rm -rf ~/.local/share/orca-pstack/plugin ~/.claude/plugins/data/orca-pstack-inline
# Codex: the plugin, its marketplace, and the staging folder Codex leaves in its cache
codex plugin remove orca-pstack@orca-pstack
codex plugin marketplace remove orca-pstack
rm -rf ~/.codex/plugins/cache/orca-pstack
# Antigravity
agy plugin uninstall orca-pstack
# OpenCode
rm -rf ~/.config/opencode/orca-pstack ~/.config/opencode/plugins/orca-pstack.js
# The model sheet, and the dependencies poteto-mode's scripts installed
rm -rf ~/.config/orca-pstack ~/.cache/orca-pstack
```

Codex's commands leave the hook trust the installer wrote, so also delete the `[hooks.state."orca-pstack@orca-pstack:hooks/codex-hooks.json:session_start:0:0"]` table from `~/.codex/config.toml`. Repeat the Codex steps for every other Codex home the installer listed, such as Orca's own: put `CODEX_HOME=<home>` before each `codex` command, and read `<home>` for `~/.codex`. Paths under `~/.config` follow `$XDG_CONFIG_HOME`, and `~/.cache` follows `$XDG_CACHE_HOME`.

## Coexistence

orca-pstack and t3-pstack can both be installed. Each plugin loads only in its own app: t3-pstack from the homes T3 Code runs, and orca-pstack through the Orca settings above. The one exception is Antigravity, where plain `agy` also loads orca-pstack's skills. orca-pstack's session-start hook speaks only when Orca's markers (`ORCA_AGENT_SESSION_ID` or `ORCA_PANE_KEY`) are set and none of T3 Code's exact markers are. On OpenCode the same check also decides whether the skills load. [docs/COEXISTENCE.md](docs/COEXISTENCE.md) has the measurements, [docs/SPIKES.md](docs/SPIKES.md) the live checks behind each setting, and [docs/OPENCODE.md](docs/OPENCODE.md) the OpenCode spikes.

## Status

Measured on Linux: install, update, `doctor`, and the uninstall steps above for all four agents, from a clean Ubuntu 24.04, and real Orca chats on Claude Code, Codex, and OpenCode 1 and 2 that load the skills and get the routing text. Antigravity's hook ran only against a stand-in model, never a real Gemini model. No clean macOS or Windows machine has run these steps. On Windows, CI runs the PowerShell hook and the installer's launch of the agent CLIs. The newest versions measured are Orca 1.4.305, Claude Code 2.1.345, Codex 0.177.1, Antigravity 1.5.29, and OpenCode 1.19.6 and 2.5.1.

## Staying current

This repository syncs from Lauren's tree directly, synced against upstream `aa9d1df`. `tools/upstream.json` pins each component, `tools/substitutions.json` holds the rewrite rules and a denylist of Cursor and T3 terms, and `tools/forks.json` declares every file the port keeps in its own form and why. `bun tools/sync.mjs <component> <sha>` derives each upstream file through the rules, merges it three ways with the port's copy, and fails on an undeclared fork, a denylist hit, or a rule that no longer matches upstream. [CONTRIBUTING.md](CONTRIBUTING.md) has the details.

## Data handling

orca-pstack has no server or telemetry. Anything its skills ask your agent to read, including session transcripts, goes to your model provider. Scripts run locally, and PR tools use your GitHub CLI login.

## Contributing

Bug reports, documentation fixes, and Orca improvements are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for the checks and where your change belongs. Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

## License

orca-pstack is [MIT-licensed](LICENSE). Its Orca modifications and additions are © 2026 Christian Bager Bach Houmann. It builds on:

- [pstack](https://github.com/cursor/plugins/tree/main/pstack) in cursor/plugins, MIT, © 2026 Lauren Tan (poteto), the skill stack itself.
- [t3-pstack](https://github.com/chhoumann/t3-pstack), MIT, © 2026 Christian Bager Bach Houmann, whose sync, generator, and validation tooling this port re-targets at Orca.
- [pstack-claude](https://github.com/michael-denyer/pstack-claude), MIT, © 2026 Michael Denyer, whose tooling t3-pstack carries.
- [jutsu](https://github.com/sergchil/jutsu), MIT, © 2026 Sergey Chilingaryan, whose worktree-cleanup prune rule and playbook check t3-pstack carries.
- The skills imported from [cursor-team-kit](https://github.com/cursor/plugins/tree/main/cursor-team-kit), MIT, © 2026 Cursor. See [LICENSE-cursor-team-kit](LICENSE-cursor-team-kit).
- The skills and review agents imported from [thermos](https://github.com/cursor/plugins/tree/main/thermos), MIT, © 2026 Cursor. See [LICENSE-thermos](LICENSE-thermos).

[NOTICE.md](NOTICE.md) lists each upstream component with its source commit and license file.

orca-pstack is an independent project, not affiliated with or endorsed by the makers of Orca, Cursor, T3 Code, or any agent or model it names.
