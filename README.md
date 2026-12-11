# orca-pstack

pstack for [Orca](https://github.com/stablyai/orca). It is Lauren Tan's (poteto's) [pstack](https://github.com/cursor/plugins/tree/main/pstack), with its Cursor mechanics rewritten in place for Orca. Every subagent, panel, and fan-out runs as an Orca worker, so an `interrogate` or `arena` panel can run Claude, Gemini, GPT, and Grok reviewers side by side from a Claude Code, Codex, Antigravity, or OpenCode chat.

The skill text is Lauren's. A generated set of substitutions rewrites only what names Cursor (its `Task` tool, its model slugs, its `.mdc` rule, its cloud agents, `/loop`), and a few declared forks carry what a substitution cannot. orca-pstack works only inside Orca, and it can live beside [t3-pstack](https://github.com/chhoumann/t3-pstack) on one machine (see [Coexistence](#coexistence)).

## Install, update, and check

```shell
npx -y github:chhoumann/orca-pstack install
npx -y github:chhoumann/orca-pstack update
npx -y github:chhoumann/orca-pstack doctor
```

`npx -y github:chhoumann/orca-pstack` runs the installer from the latest commit on `main`. To run one release's installer, name its tag, as in `npx -y github:chhoumann/orca-pstack#v0.3.3 doctor`. `install` and `update` are the same command, and a second run changes nothing. It needs Node 18.11 or later, the first Node 18 whose `util.parseArgs` takes default values, and installs for each agent CLI it finds:

- **Claude Code**: a copy of the plugin at `~/.local/share/orca-pstack/plugin`. It never enters `~/.claude`, so T3 Code and plain terminals never load it.
- **Codex**: the `orca-pstack` marketplace in `~/.codex` (or `$CODEX_HOME`, or each `--codex-home <dir>`), pinned to the release's tag, with its session-start hook trusted, and off in `config.toml`. Orca's Codex chats run on Orca's own Codex homes in its data folder, which link `~/.codex/plugins` and copy `~/.codex/config.toml` at each launch, except a hook trust they already hold, so the installer trusts the hook in each of them too. It finds them where Orca does, under `$ORCA_USER_DATA_PATH`, which Orca sets in its own terminals, or else the platform's folder for app data, such as `~/Library/Application Support/orca` on macOS. The Orca setting below turns the plugin on for Orca's launches only.
- **Antigravity**: a copy at `~/.gemini/config/plugins/orca-pstack`, which Orca's agy sessions load. The installer never writes `~/.gemini/config/skills`, which T3 Code's Antigravity profiles link.
- **OpenCode**: a copy at `~/.config/opencode/orca-pstack` (or under `$XDG_CONFIG_HOME`, or `--opencode-config <dir>`), and a plugin entry, `plugins/orca-pstack.js` there. OpenCode runs the plugin in every session, and it adds the skills and the session-start text only in an Orca session, so OpenCode needs no Orca setting. One plugin file serves OpenCode 1 and OpenCode 2, which Orca runs as `opencode` and `opencode2`. It was measured on OpenCode 1.19.6 and 2.4.5. To remove it, delete those two paths.

Then add the lines the installer prints to Orca's **Settings > Agents**:

| Agent | Setting | Value |
| --- | --- | --- |
| Claude Code | Environment | `CLAUDE_CODE_PLUGIN_DIRS=~/.local/share/orca-pstack/plugin` |
| Claude Code | Arguments, while t3-pstack is installed in `~/.claude` | `--settings '{"enabledPlugins":{"t3-pstack@t3-pstack":false}}'` |
| Codex | Arguments | `-c plugins.orca-pstack@orca-pstack.enabled=true`, plus `-c plugins.t3-pstack@t3-pstack.enabled=false` while t3-pstack is on in that home |

Orca keeps its settings where no CLI reads them, so `doctor` checks `CLAUDE_CODE_PLUGIN_DIRS` only when it runs inside an Orca Claude chat, and says so everywhere else. Run `update` after each release, because Codex trusts the session-start hook only once the installer records its hash.

Then run `/orca-pstack:setup-pstack` in an Orca chat. It writes the model sheet, `~/.config/orca-pstack/models.md`, with one Orca entry per role (`<agentId>/<modelId>` plus an optional `effort=<level>`), and checks it against the agents and models this machine has. Without a sheet, every role runs on the defaults in its skill's Models section.

## Use

```text
Use poteto-mode to fix the search filter resetting when I change pages.
```

The session-start hook tells each new Orca chat when to enter `poteto-mode` on its own: work that touches more than one file, a design choice, or a bug whose cause is unknown. It also shows the chat the model sheet's role lines, so the chat has each role's agent and model before it starts a worker. `poteto-mode` matches the task to a playbook and opens the other skills from there. They ship as upstream ships them, invoked by `poteto-mode` or typed by you (`/orca-pstack:<name>` on Claude Code and Antigravity, `$orca-pstack:<name>` on Codex, and the bare name, such as `poteto-mode`, on OpenCode, whose skills have no namespace).

A delegated step runs as an Orca worker that `skills/poteto-mode/scripts/fanout` starts from the role's sheet line, at most four at a time. The reply ends with a dispatch ledger that `fanout ledger` reads from each worker's effective launch, and `fanout cleanup` releases each worker and removes the worktree and branch it made.

The plugin carries 68 skill directories, 24 of them `principle-*` leaves, and 4 agents.

## Coexistence

orca-pstack and t3-pstack can both be installed. Each plugin loads only in its own app: t3-pstack from the homes T3 Code runs, and orca-pstack through the Orca settings above. orca-pstack's session-start hook speaks only when Orca's markers (`ORCA_AGENT_SESSION_ID` or `ORCA_PANE_KEY`) are set and none of T3 Code's exact markers are. On OpenCode the same check also decides whether the skills load. [docs/COEXISTENCE.md](docs/COEXISTENCE.md) has the measurements, [docs/SPIKES.md](docs/SPIKES.md) the live checks behind each setting, and [docs/OPENCODE.md](docs/OPENCODE.md) the OpenCode spikes.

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
