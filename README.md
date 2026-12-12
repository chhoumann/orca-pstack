<h1 align="center"><img src="docs/readme/hero.svg" width="768" alt="orca-pstack"></h1>

Give one Orca chat a change to build or review and choose the model for each worker.

With the setup below, orca-pstack loads only when [Orca](https://github.com/stablyai/orca) launches an agent. Plain terminal launches stay separate.

[Install](#install-update-and-check) · [Choose models](#choose-models) · [T3 Code](https://github.com/chhoumann/t3-pstack)

## Try a review

After setup, open a branch with changes and paste this into a new Orca chat.

```text
Use poteto-mode to run
interrogate on my diff.
Report only. No fixes.
```

Reviewers run checks against the change in separate worktrees. Your chat reruns each command, combines duplicates, and reports reproducible findings. "No verified findings" is a valid result. The prompt asks reviewers to leave fixes to you, though it grants no technical read-only guarantee.

## Install, update, and check

Install Orca, Git, npm/npx, Node 18.11 or later, and the agent CLIs you use on `PATH` (Claude Code, Codex, Antigravity, or OpenCode 1 or 2). Missing CLIs are skipped with a warning.

If you are upgrading from 0.4.0 or earlier, read [Upgrading](docs/SETUP.md#upgrading) first because Antigravity and OpenCode need new Orca settings.

Run this from your home folder on the machine running the agents, not inside a project, because a project's `.npmrc` can affect how npm fetches the package. Unpinned `npx` runs the latest commit on `main`.

```shell
npx -y github:chhoumann/orca-pstack install
```

### Set up Orca

The installer cannot edit Orca settings. Open **Settings > Agents**, expand each agent row, and append the values the installer printed while keeping existing options.

- **Claude Code:** append `CLAUDE_CODE_PLUGIN_DIRS` in **Environment**.
- **Codex:** append the `-c` enable flag in **Arguments**.
- **Antigravity:** append `--add-dir` in **Arguments**, and keep your own files outside that workspace.
- **OpenCode 1 and 2:** set `OPENCODE_CONFIG` in **Environment** for each OpenCode agent, with a dedicated server for Orca.

Keep these values out of your shell and project configs. For remote agents, run the installer and enter these settings on the runtime machine. See [Agent settings](docs/SETUP.md#agent-settings) for exact values, separators, conditional `t3-pstack` flags, and conflicts.

Restart agent servers and open a fresh Orca chat.

### Check the install

Run `status` from your home folder for a one-line summary. When pstack is on, both `install` and `status` report `host settings unverified` even before you enter Orca settings, because a plain shell cannot read Orca's saved settings.

```shell
npx -y github:chhoumann/orca-pstack status
```

To verify what a live chat sees, run `doctor` from your home folder inside a fresh Orca chat for the agent you configured.

```shell
npx -y github:chhoumann/orca-pstack doctor
```

Next, run `setup-pstack` in that chat to configure your models.

<details>
<summary>See install and status output</summary>

Terminal excerpts from orca-pstack 1.0.1 before entering the Orca settings.

<p align="center">
  <a href="docs/readme/install-status.png"><img src="docs/readme/install-status.png" width="512" alt="Orca install reports three warnings. Before agent setup, status says the session hook is on and host settings are unverified."></a>
</p>

Both `install` and `status` exited 0 and printed
`Orca on | session hook on | host settings unverified`.

Install reported `9 changes. No checks failed, 3 warnings.`
The shell couldn't check the Claude Code and OpenCode environments or the
Antigravity arguments. After setup, run `doctor` in a fresh Orca chat
for the agent you use.

</details>

## Choose models

Run setup in an Orca chat: `/orca-pstack:setup-pstack` on Claude Code and Antigravity, `$orca-pstack:setup-pstack` on Codex, or `setup-pstack` on OpenCode. It writes your per-machine model sheet at `~/.config/orca-pstack/models.md` (under `$XDG_CONFIG_HOME` when set) to assign models to jobs. Unlisted jobs use each skill's defaults.

As an example, you can set `interrogate reviewers` to Opus and Gemini from the three-entry default panel ([Model sheet](docs/SETUP.md#model-sheet)). With two specs, `fanout` starts two Orca workers, and your Orca chat reruns their commands.

<p align="center">
  <img src="docs/readme/review.svg" width="480" alt="The interrogate reviewers role selects Opus and Gemini. With two specs, fanout starts two Orca workers. The chat reruns their commands.">
</p>

Change the reviewers in your model sheet, then ask for another review in the same Orca chat. The next review uses your new choices. If the chat asks for a model you removed from that role, the review stops before any worker starts. An OpenCode 2 chat can coordinate, though `opencode2` cannot be a sheet target; use OpenCode 1 or another agent instead.

Paste the prompt in [Try a review](#try-a-review) to test your sheet. The same sheet drives [`arena`](plugins/pstack/skills/arena/SKILL.md) (compare solutions) and [`swarm`](plugins/pstack/skills/swarm/SKILL.md) (split independent work).

## Turn pstack off or on

Run `disable` or `enable` from your home folder on the machine running the agents.

```shell
npx -y github:chhoumann/orca-pstack disable
```

```shell
npx -y github:chhoumann/orca-pstack enable
```

Leave your Orca settings in place, restart agent servers, and open new chats; existing chat histories remain. `disable` writes `~/.local/share/orca-pstack/off` and removes active discovery where ownership permits. `install` and `update` respect that marker until `enable` clears it and reinstalls, which can need network access.

To stop automatic routing while keeping skills callable by name, add `session hook: off` to your model sheet. Check the result with `status` ([Check the install](#check-the-install)), or see [Uninstall](docs/SETUP.md#uninstall) for full removal.

## Updates

Run `update` from your home folder after each release so Codex trusts the updated hook hash, and whenever you add a new agent CLI. It applies the same state as `install` and respects the off marker.

```shell
npx -y github:chhoumann/orca-pstack update
```

Watch [releases](https://github.com/chhoumann/orca-pstack/releases) and [CHANGES.md](CHANGES.md) for release notes. To inspect one release by tag, run `npx -y github:chhoumann/orca-pstack#v1.0.1 doctor`. See [Custom locations](docs/SETUP.md#custom-locations) to repeat custom home flags or use a local `--source`.

## Coexistence

[Orca](https://github.com/stablyai/orca) and [T3 Code](https://github.com/pingdotgg/t3code) can run `orca-pstack` and [t3-pstack](https://github.com/chhoumann/t3-pstack) together when each app scopes its launches. Use [t3-pstack 3.0.0](https://github.com/chhoumann/t3-pstack/releases/tag/v3.0.0) or later, and check [Agent settings](docs/SETUP.md#agent-settings) for coexistence flags.

## Data handling

orca-pstack adds no server or telemetry. Content agents read, including session transcripts, can go to your selected model providers. Local scripts run with local access, and GitHub workflows use your GitHub CLI login. Report vulnerabilities privately per [SECURITY.md](SECURITY.md), and file bug reports per [CONTRIBUTING.md](CONTRIBUTING.md).

## Contributing and license

The plugin carries 68 skill directories, 24 of them `principle-*` leaves, and 4 agents. Those bundled agent definitions are separate from the agent CLIs you install and the role defaults in your model sheet. This port is synced against upstream `aa9d1df`.

Bug reports, documentation fixes, and Orca improvements are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for required checks, the sync boundary, and where changes belong.

orca-pstack is [MIT-licensed](LICENSE), with Orca modifications and additions © 2026 Christian Bager Bach Houmann. It builds on Lauren Tan's (poteto's) [pstack](https://github.com/cursor/plugins/tree/main/pstack) (MIT, © 2026 Lauren Tan), [t3-pstack](https://github.com/chhoumann/t3-pstack) (MIT, © 2026 Christian Bager Bach Houmann), [pstack-claude](https://github.com/michael-denyer/pstack-claude) (MIT, © 2026 Michael Denyer), [jutsu](https://github.com/sergchil/jutsu) (MIT, © 2026 Sergey Chilingaryan), skills imported from [cursor-team-kit](https://github.com/cursor/plugins/tree/main/cursor-team-kit) (MIT, © 2026 Cursor, see [LICENSE-cursor-team-kit](LICENSE-cursor-team-kit)), and skills and review agents imported from [thermos](https://github.com/cursor/plugins/tree/main/thermos) (MIT, © 2026 Cursor, see [LICENSE-thermos](LICENSE-thermos)). See [NOTICE.md](NOTICE.md) for upstream source commits, tooling genealogy, and license files.

orca-pstack is an independent project, not affiliated with or endorsed by the makers of Orca, Cursor, T3 Code, or any agent or model it names.
