<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/hero-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/readme/hero-light.svg">
    <img src="docs/readme/hero-light.svg" width="428" alt="orca-pstack">
  </picture>
</h1>

orca-pstack is a set of agent skills for [Orca](https://github.com/stablyai/orca), ported from Lauren Tan's [pstack](https://github.com/cursor/plugins/tree/main/pstack). It lets one Orca chat hand parts of a coding or review job to different models as separate workers and verify their work before reporting back. Instead of relying on one model for everything, you pick which models build, compare, and challenge your changes.

Once set up, orca-pstack loads only when Orca starts an agent. Plain terminal sessions stay untouched.

[Install](#install-update-and-check) · [Choose models](#choose-models) · [T3 Code](https://github.com/chhoumann/t3-pstack)

## Try a review

After setup, open a branch with changes and paste this into a new Orca chat.

```text
Use poteto-mode to run
interrogate on my diff.
Report only. No fixes.
```

Your chat launches separate reviewers in isolated worktrees to challenge your diff, then reruns every command they report, merges duplicates, and keeps only reproducible failures. "No verified findings" is normal. "No fixes" tells the models to leave edits to you, though Orca does not lock worktrees read-only.

## Install, update, and check

Run the installer from your home folder on the machine that runs your agents, outside any project folder so a local `.npmrc` cannot interfere with npm. It installs the plugin for each supported CLI on your `PATH` (Claude Code, Codex, Antigravity, or OpenCode 1 or 2) and skips missing ones with a warning.

You need Orca, Git, npm/npx, and Node 18.11 or later. Without a release tag, `npx` runs the latest commit on `main`.

If you installed 0.4.0 or earlier, read [Upgrading](docs/SETUP.md#upgrading) first because Antigravity and OpenCode now need new Orca settings.

```shell
npx -y github:chhoumann/orca-pstack install
```

### Set up Orca

The installer prints the lines Orca needs, since it cannot edit Orca's settings itself. Open **Settings > Agents**, expand each agent you use, and add the printed value while keeping existing options:

- **Claude Code:** add `CLAUDE_CODE_PLUGIN_DIRS` to **Environment**.
- **Codex:** add the `-c` enable flag to **Arguments**.
- **Antigravity:** add `--add-dir` to **Arguments**, and keep personal files out of that folder.
- **OpenCode 1 and 2:** set `OPENCODE_CONFIG` in **Environment** on each agent, and use a dedicated server for Orca.

Keep these lines out of your shell profile and project configs so plain terminal sessions stay separate. For remote workspaces, enter them on the machine running the agents. Restart agent servers and open a fresh chat.

See [Agent settings](docs/SETUP.md#agent-settings) for exact values and edge cases.

### Check the install

Run `status` from your home folder to confirm pstack is on and its files are intact. Both `install` and `status` print `host settings unverified` because a plain terminal cannot read Orca's settings.

```shell
npx -y github:chhoumann/orca-pstack status
```

Run `doctor` from your home folder inside a fresh Orca chat to verify what that agent sees.

```shell
npx -y github:chhoumann/orca-pstack doctor
```

Next, run `setup-pstack` in that chat to pick your models.

<details>
<summary>See install and status output</summary>

Terminal excerpts from orca-pstack 1.0.1 before adding Orca's agent settings.

<p align="center">
  <a href="docs/readme/install-status.png"><img src="docs/readme/install-status.png" width="512" alt="Orca install reports no failed checks and three warnings. Before agent setup, status shows Orca and the session hook on, with host settings unverified."></a>
</p>

Both `install` and `status` exited 0 with `Orca on | session hook on | host settings unverified`.

`install` ended with `9 changes. No checks failed, 3 warnings.` Those warnings are expected outside Orca, which is why you run `doctor` inside a fresh Orca chat after setup.

</details>

## Choose models

Pick which models run each job in `~/.config/orca-pstack/models.md` (under `$XDG_CONFIG_HOME` when set). Create this model sheet from an Orca chat:

- **Claude Code and Antigravity:** `/orca-pstack:setup-pstack`
- **Codex:** `$orca-pstack:setup-pstack`
- **OpenCode:** `setup-pstack`

Unlisted jobs use each skill's defaults.

For example, you can narrow `interrogate reviewers` from its three-model default to Opus and Gemini ([Model sheet](docs/SETUP.md#model-sheet)). Given two specs, the bundled `fanout` script starts one Orca worker per reviewer, and your chat reruns every command they report.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/review-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/readme/review-light.svg">
    <img src="docs/readme/review-light.svg" width="440" alt="An example interrogate reviewers setting picks Opus and Gemini. With two specs, fanout starts two Orca workers and the chat reruns their commands.">
  </picture>
</p>

Sheet edits apply on the next launch in the same chat. If a chat asks for a model you removed from that role, the launch stops before any worker starts.

An OpenCode 2 chat can coordinate workers, though you cannot assign workers to `opencode2`; use OpenCode 1 or another agent instead.

Try your sheet with [Try a review](#try-a-review). It also drives [`arena`](plugins/pstack/skills/arena/SKILL.md) (compare solutions) and [`swarm`](plugins/pstack/skills/swarm/SKILL.md) (split independent work).

## Turn pstack off or on

`disable` turns orca-pstack off: agents started by Orca stop loading it, while your Orca settings and chat histories stay. Run it from your home folder:

```shell
npx -y github:chhoumann/orca-pstack disable
```

`enable` turns it back on and reinstalls (which may need network access):

```shell
npx -y github:chhoumann/orca-pstack enable
```

Restart agent servers and open fresh chats. While off, `~/.local/share/orca-pstack/off` keeps `install` and `update` from turning pstack back on.

To stop automatic routing while keeping skills callable by name, add `session hook: off` to your model sheet. Check the state with `status`, or see [Uninstall](docs/SETUP.md#uninstall) to remove files.

## Updates

Run `update` from your home folder after each release or when you add an agent CLI. Codex turns off a plugin's startup hook when its files change, so `update` re-approves it.

```shell
npx -y github:chhoumann/orca-pstack update
```

It runs like `install` and respects `disable`. To check a pinned release, run `npx -y github:chhoumann/orca-pstack#v1.1.0 doctor`.

See [releases](https://github.com/chhoumann/orca-pstack/releases) and [CHANGES.md](CHANGES.md) for changes, and [Custom locations](docs/SETUP.md#custom-locations) for custom paths or local checkouts.

## Coexistence

You can install orca-pstack for [Orca](https://github.com/stablyai/orca) and [t3-pstack](https://github.com/chhoumann/t3-pstack) for [T3 Code](https://github.com/pingdotgg/t3code) on one machine, because each app loads only its own plugin. Use [t3-pstack 3.0.0](https://github.com/chhoumann/t3-pstack/releases/tag/v3.0.0) or later so T3 Code keeps plain terminals separate too, and add any coexistence flags the installer prints ([Agent settings](docs/SETUP.md#agent-settings)).

## Data handling

orca-pstack runs no server and collects no telemetry. Anything your agents read, including session transcripts, can be sent to the model providers you choose. Helper scripts run locally with your normal permissions, and pull request skills use your GitHub CLI (`gh`) login.

Report security issues privately via [SECURITY.md](SECURITY.md), and file regular bugs through [CONTRIBUTING.md](CONTRIBUTING.md).

## Contributing and license

The plugin carries 69 skill directories, 24 of them `principle-*` leaves, and 4 agents. Those `principle-*` skills are coding rules `poteto-mode` loads when needed; the bundled agent definitions are worker personas, separate from your CLIs and model-sheet defaults. This port is synced against upstream `aa9d1df`.

Bug reports, documentation fixes, and Orca improvements are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md) for required checks and the sync boundary with upstream.

orca-pstack is [MIT-licensed](LICENSE) (Orca changes and additions © 2026 Christian Bager Bach Houmann). It builds on Lauren Tan's (poteto's) [pstack](https://github.com/cursor/plugins/tree/main/pstack) (MIT, © 2026 Lauren Tan), [t3-pstack](https://github.com/chhoumann/t3-pstack) (MIT, © 2026 Christian Bager Bach Houmann), [pstack-claude](https://github.com/michael-denyer/pstack-claude) (MIT, © 2026 Michael Denyer), and [jutsu](https://github.com/sergchil/jutsu) (MIT, © 2026 Sergey Chilingaryan), plus skills and review agents from [cursor-team-kit](https://github.com/cursor/plugins/tree/main/cursor-team-kit) ([LICENSE-cursor-team-kit](LICENSE-cursor-team-kit)) and [thermos](https://github.com/cursor/plugins/tree/main/thermos) ([LICENSE-thermos](LICENSE-thermos)), both MIT, © 2026 Cursor. See [NOTICE.md](NOTICE.md) for upstream commit pins, tooling history, and license files.

orca-pstack is an independent project, not affiliated with or endorsed by the makers of Orca, Cursor, T3 Code, or any agent or model it names.
