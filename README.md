<h1 align="center"><img src="docs/readme/hero.svg" width="768" alt="orca-pstack"></h1>

Give one Orca chat a change to build or review, and choose the model for each worker.

Once configured, orca-pstack loads only when [Orca](https://github.com/stablyai/orca) starts an agent, leaving plain terminal sessions untouched.

[Install](#install-update-and-check) · [Choose models](#choose-models) · [T3 Code](https://github.com/chhoumann/t3-pstack)

## Try a review

After setup, open a branch with changes and paste this in a new Orca chat.

```text
Use poteto-mode to run
interrogate on my diff.
Report only. No fixes.
```

Reviewers test your diff in separate worktrees. Your chat reruns their commands, merges duplicates, and reports only reproducible failures, so "no verified findings" is normal. "No fixes" is an instruction to the models, not a read-only sandbox.

## Install, update, and check

Install Orca, Git, npm/npx, Node 18.11 or later, and the agent CLIs you use on `PATH` (Claude Code, Codex, Antigravity, or OpenCode 1 or 2). The installer skips missing CLIs with a warning.

Upgrading from 0.4.0 or earlier? Antigravity and OpenCode need new settings, so read [Upgrading](docs/SETUP.md#upgrading) first.

Run this from your home folder on the machine running the agents, not inside a project whose `.npmrc` can affect npm. Unpinned `npx` runs `main`.

```shell
npx -y github:chhoumann/orca-pstack install
```

### Set up Orca

The installer cannot edit Orca settings. Open **Settings > Agents**, expand each agent you use, and append the printed values while keeping existing options:

- **Claude Code:** add `CLAUDE_CODE_PLUGIN_DIRS` to **Environment**.
- **Codex:** add the `-c` enable flag to **Arguments**.
- **Antigravity:** add `--add-dir` to **Arguments**, and keep personal files out of that workspace.
- **OpenCode 1 and 2:** set `OPENCODE_CONFIG` in **Environment** on each agent, with a dedicated server for Orca.

Keep these out of your shell profile and project configs, and on remote workspaces enter them on the runtime machine. Restart agent servers and open a fresh chat. See [Agent settings](docs/SETUP.md#agent-settings) for exact values, separators, coexistence flags, and config conflicts.

### Check the install

Run `status` from your home folder for a one-line summary. Both `install` and `status` print `host settings unverified` while pstack is on, even before Orca setup, because a plain shell cannot read Orca's settings.

```shell
npx -y github:chhoumann/orca-pstack status
```

Run `doctor` from your home folder inside a fresh Orca chat to verify what that agent sees.

```shell
npx -y github:chhoumann/orca-pstack doctor
```

Once `doctor` checks out, run `setup-pstack` in that chat to pick your models.

<details>
<summary>See install and status output</summary>

Terminal excerpts from orca-pstack 1.0.1 before adding Orca's agent settings.

<p align="center">
  <a href="docs/readme/install-status.png"><img src="docs/readme/install-status.png" width="512" alt="Orca install reports no failed checks and three warnings. Before agent setup, status shows Orca and the session hook on, with host settings unverified."></a>
</p>

Both `install` and `status` exited 0 with `Orca on | session hook on | host settings unverified`.

`install` reported `9 changes. No checks failed, 3 warnings.` because a plain shell cannot check Claude Code or OpenCode environments or Antigravity arguments. After setup, run `doctor` in a fresh Orca chat to verify them.

</details>

## Choose models

Run `/orca-pstack:setup-pstack` in Claude Code or Antigravity, `$orca-pstack:setup-pstack` in Codex, or `setup-pstack` in OpenCode to write `~/.config/orca-pstack/models.md` (under `$XDG_CONFIG_HOME` when set). This model sheet assigns models to jobs; unlisted jobs use each skill's defaults.

For example, narrow `interrogate reviewers` from its three-model default to Opus and Gemini ([Model sheet](docs/SETUP.md#model-sheet)). Given two specs, `fanout` launches two Orca workers and your chat reruns their commands.

<p align="center">
  <img src="docs/readme/review.svg" width="480" alt="The interrogate reviewers role selects Opus and Gemini; with two specs, fanout starts two Orca workers and the chat reruns their commands.">
</p>

Edit the sheet and ask for another review in the same chat to use the new models immediately. If the chat asks for a model you removed from that role, `fanout` stops before any worker starts.

An OpenCode 2 chat can coordinate, though `opencode2` cannot be a sheet target; use OpenCode 1 or another agent.

Test your sheet with the prompt in [Try a review](#try-a-review). The same file picks models for [`arena`](plugins/pstack/skills/arena/SKILL.md) (compare solutions) and [`swarm`](plugins/pstack/skills/swarm/SKILL.md) (split independent work).

## Turn pstack off or on

Run `disable` or `enable` from your home folder on the machine running the agents.

```shell
npx -y github:chhoumann/orca-pstack disable
```

```shell
npx -y github:chhoumann/orca-pstack enable
```

Leave your Orca settings in place, restart agent servers, and open fresh chats; old histories stay. `disable` writes `~/.local/share/orca-pstack/off` and removes owned copies so agents stop loading pstack. `install` and `update` respect that marker until `enable` clears it and reinstalls (which may need network access).

To stop automatic routing while keeping skills callable by name, add `session hook: off` to your model sheet. Check the state with `status` ([Check the install](#check-the-install)), or see [Uninstall](docs/SETUP.md#uninstall) to remove everything.

## Updates

Run `update` from your home folder after each release so Codex trusts the new hook hash, or whenever you add an agent CLI. It behaves like `install` and respects the off marker.

```shell
npx -y github:chhoumann/orca-pstack update
```

See [releases](https://github.com/chhoumann/orca-pstack/releases) and [CHANGES.md](CHANGES.md) for release notes. To check one pinned release, run `npx -y github:chhoumann/orca-pstack#v1.0.1 doctor`. Repeat custom paths or a local `--source` on every run ([Custom locations](docs/SETUP.md#custom-locations)).

## Coexistence

orca-pstack and [t3-pstack](https://github.com/chhoumann/t3-pstack) coexist on one machine when [Orca](https://github.com/stablyai/orca) and [T3 Code](https://github.com/pingdotgg/t3code) each scope their launches. Use [t3-pstack 3.0.0](https://github.com/chhoumann/t3-pstack/releases/tag/v3.0.0) or later, and see [Agent settings](docs/SETUP.md#agent-settings) for coexistence flags.

## Data handling

orca-pstack runs no server and collects no telemetry. Anything your agents read, including session transcripts, can go to your chosen model providers. Local scripts run with your local permissions, and GitHub workflows use your `gh` CLI login. See [SECURITY.md](SECURITY.md) for private security reports and [CONTRIBUTING.md](CONTRIBUTING.md) for bug reports.

## Contributing and license

The plugin carries 68 skill directories, 24 of them `principle-*` leaves, and 4 agents. Those bundled personas are separate from your installed agent CLIs and your model-sheet role defaults. This port is synced against upstream `aa9d1df`.

Bug reports, documentation fixes, and Orca improvements are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for required checks, the sync boundary, and where changes belong.

orca-pstack is [MIT-licensed](LICENSE) (Orca modifications and additions © 2026 Christian Bager Bach Houmann). It builds on Lauren Tan's (poteto's) [pstack](https://github.com/cursor/plugins/tree/main/pstack) (MIT, © 2026 Lauren Tan), [t3-pstack](https://github.com/chhoumann/t3-pstack) (MIT, © 2026 Christian Bager Bach Houmann), [pstack-claude](https://github.com/michael-denyer/pstack-claude) (MIT, © 2026 Michael Denyer), and [jutsu](https://github.com/sergchil/jutsu) (MIT, © 2026 Sergey Chilingaryan), along with skills and review agents from [cursor-team-kit](https://github.com/cursor/plugins/tree/main/cursor-team-kit) ([LICENSE-cursor-team-kit](LICENSE-cursor-team-kit)) and [thermos](https://github.com/cursor/plugins/tree/main/thermos) ([LICENSE-thermos](LICENSE-thermos)), both MIT, © 2026 Cursor. See [NOTICE.md](NOTICE.md) for upstream source commits, tooling genealogy, and license files.

orca-pstack is an independent project, not affiliated with or endorsed by the makers of Orca, Cursor, T3 Code, or any agent or model it names.
