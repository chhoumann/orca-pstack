# Orca setup guide

Reference for Orca launch settings, upgrades, custom directories, the model sheet, troubleshooting, and removal. Return to [README.md](../README.md) for the quick start.

## Agent settings

The installer never edits Orca's settings. Open **Settings > Agents**, expand each agent row you use, and append the values the installer printed to **Environment** or **Arguments**. Keep any flags or variables already in those fields. Orca accepts the printed `~` and expands it.

Keep these values out of your shell profile and project configs so plain terminal launches do not load `orca-pstack`.

- **Claude Code, Environment:** `CLAUDE_CODE_PLUGIN_DIRS=~/.local/share/orca-pstack/plugin`. If `CLAUDE_CODE_PLUGIN_DIRS` already holds a folder, join paths with `:` on macOS and Linux, or `;` on Windows. The copy stays outside `~/.claude`.
- **Claude Code, Arguments (only when printed):** `--settings '{"enabledPlugins":{"t3-pstack@t3-pstack":false}}'`. The installer prints this only when `t3-pstack` is installed in `~/.claude`.
- **Codex, Arguments:** `-c plugins.orca-pstack@orca-pstack.enabled=true`. Leave the key unquoted, because Codex keeps quotes in `-c` keys. The installer sets `orca-pstack` off in `config.toml` so plain Codex and T3 Code do not load it, and trusts the hook in `~/.codex` and Orca's own Codex homes.
- **Codex, Arguments (only when printed):** append `-c plugins.t3-pstack@t3-pstack.enabled=false` when the installer detects `t3-pstack` enabled in a Codex home.
- **Antigravity, Arguments:** `--add-dir ~/.local/share/orca-pstack/agy`. The plugin lives under `~/.local/share/orca-pstack/agy/.agents/plugins/orca-pstack`, and your existing Antigravity sign-in stays in place. Keep personal files and projects outside `~/.local/share/orca-pstack/agy`: `--add-dir` grants Antigravity access to the entire directory, including the plugin files, and an agent with write access there can alter code a later session runs.
- **OpenCode and OpenCode 2, Environment (in each OpenCode agent you use):** `OPENCODE_CONFIG=~/.local/share/orca-pstack/opencode.json`. Use a dedicated OpenCode server for Orca, because a shared server loads plugins for every client connected to it. If you already set `OPENCODE_CONFIG`, move options you want in every session into OpenCode's normal config before changing the variable, keep private settings private, and resolve any conflict before switching. The installer owns `~/.local/share/orca-pstack/opencode.json` and refuses to replace unrecognized content. See [the current OpenCode design](OPENCODE.md#6-the-design).

On a [Remote Orca Server](https://orca.dev/docs/remote-servers), run the installer on the server itself. Per Orca's [agent launch defaults](https://orca.dev/docs/settings#agents), a remote workspace uses the agent settings of the machine that runs the agents, so add these lines in the server's **Settings > Agents** from a paired desktop app.

Restart agent servers and open fresh chats after updating these settings. With these settings in place (and `t3-pstack` 3.0.0 or later on the T3 Code side), each port keeps its own plugin paths, model sheet, on/off switch, and host-gated hook.

## Upgrading

Move any notes or personal files out of installed plugin directories before updating. An update replaces an owned copy in full whenever any file differs.

### From 0.4.0 or earlier

Release 1.0.0 moved Antigravity and OpenCode to private launch settings so they load `orca-pstack` only in Orca.

1. Run `npx -y github:chhoumann/orca-pstack update` from your home folder first (repeating any `--gemini-home` or `--opencode-config` flag you used). The installer retires marked legacy copies at `~/.gemini/config/plugins/orca-pstack` (along with any leftover `.orca-pstack.*.orca-pstack.tmp` staging directories) and `~/.config/opencode/orca-pstack`. It removes the legacy OpenCode loader `plugins/orca-pstack.js` only if it is a regular file matching the exact re-export for that copy's `hooks/opencode.mjs`.
2. Add `--add-dir ~/.local/share/orca-pstack/agy` to Antigravity's **Arguments** and `OPENCODE_CONFIG=~/.local/share/orca-pstack/opencode.json` to **Environment** for each OpenCode agent you use in **Settings > Agents**. Keep your existing Claude Code and Codex settings.
3. Restart agent servers and open fresh chats. Until you add those settings, Antigravity and OpenCode start without pstack in Orca.

### From 0.3.4 or earlier

Copies installed by 0.3.4 or earlier lack the `.orca-pstack-install.json` ownership record. The installer refuses to overwrite or delete unmarked folders and names each one. Move each flagged folder aside once, leave your Codex home and OpenCode's `plugins/orca-pstack.js` in place, and rerun `update` and `doctor`. The default locations are:

- `~/.local/share/orca-pstack/plugin` (Claude Code)
- `~/.gemini/config/plugins/orca-pstack` (Antigravity)
- `~/.config/opencode/orca-pstack` (OpenCode)

### Unidentified or modified files

If `update` or `doctor` flags a folder without `.orca-pstack-install.json` whose manifest is not `orca-pstack`, a linked Antigravity `config` or `plugins` folder, an unrecognized `plugins/orca-pstack.js`, or an unrecognized `~/.local/share/orca-pstack/opencode.json`, do not delete it blindly. Inspect its contents, move it aside or merge any settings you need, and rerun `update`.

### Newer-copy protection and Codex hook trust

Starting with 0.4.0, an installer that finds a newer plugin copy or a newer Codex release tag keeps it and tells you. Pass `--allow-downgrade` if you want an older installer to replace a newer install. Installers older than 0.4.0 lack this check.

Codex 0.164 and later trust a plugin hook by hashing every file in the plugin. Each Codex home's Git marketplace is pinned to the release's lightweight `v<version>` tag so Codex's own auto-upgrade does not move it and invalidate hook trust. Run `update` after every release to move the pin and trust the session-start hook again in both `~/.codex` and Orca's own Codex homes. See [releases](https://github.com/chhoumann/orca-pstack/releases) and [CHANGES.md](../CHANGES.md) for release notes.

## Custom locations

The installer keeps no history of past paths. Repeat every custom flag on every `install`, `update`, `doctor`, `status`, `disable`, and `enable` command.

- `--claude-dir <dir>`: Claude Code plugin copy (default `~/.local/share/orca-pstack/plugin`).
- `--codex-home <dir>`: Codex home to manage or check (repeatable).
- `--gemini-home <dir>`: Antigravity home (default `~/.gemini`), used to check enabled state, check same-name skills, and retire legacy copies.
- `--opencode-config <dir>`: OpenCode config directory (default `$XDG_CONFIG_HOME/opencode` or `~/.config/opencode`), used to check same-name skills and retire legacy installs.
- `--catalog <file>`: optional `detect-models.mjs` catalog for `doctor` to check model sheet entries against this machine's agents and models.
- `--json`: print JSON with credentials stripped from URLs.

### Codex homes and explicit flags

Without `--codex-home`, the installer targets `$CODEX_HOME` (or `~/.codex`) plus every Orca-managed Codex home it finds under Orca's data directory: `$ORCA_USER_DATA_PATH` (set inside Orca terminals and chats), or the platform app-data directory (`~/Library/Application Support/orca` on macOS, `%APPDATA%\orca` on Windows, `$XDG_CONFIG_HOME/orca` or `~/.config/orca` on Linux). Inside that directory, it includes `codex-runtime-home/home` and each `codex-accounts/<id>/home` that holds a `config.toml`.

Passing one or more `--codex-home` flags replaces automatic discovery completely. The installer touches only the Codex homes you name and leaves `~/.codex` and Orca's own Codex homes alone. If Orca keeps its data in a non-standard folder, run the installer from an Orca terminal or pass `--codex-home` explicitly.

If an admin-managed Codex config above Orca's `-c` override (such as `/etc/codex/managed_config.toml`) turns `plugins."orca-pstack@orca-pstack"` off or forces it on in standalone Codex, rerunning the installer cannot override that layer. `doctor` reports this under `loads with Orca's override` or `standalone`; update or request a change in the managed config.

### Local sources, offline disable, and marketplace trust

Pass `--source <dir>` to install from a local checkout, and repeat `--source <dir>` on every `update`, `enable`, or `doctor` run aimed at that checkout. The checkout's `plugins/pstack/` directory must contain only regular files and directories (no symlinks or special files). `disable` works even if your local checkout is gone. To disable without network access, run `node tools/install.mjs disable` from an available local copy of this release, repeating any custom path flags.

For Codex, the installer installs from and trusts hooks only for `chhoumann/orca-pstack`, the GitHub repository `npx` fetched this installer from (a fork's own `npx -y github:<owner>/<repo>`), or a local directory passed as `--source`. A remote `--source` naming another repository is refused because the installer copies its own plugin into Claude Code, Antigravity, and OpenCode; run that repository's own installer or clone it and pass the local directory as `--source`. Cleartext `http://` URLs are never treated as trusted GitHub sources. A Codex home whose `orca-pstack` marketplace uses an untrusted source gets nothing installed and no hook trusted, and `doctor` fails with that source.

## Model sheet

The model sheet lives at `~/.config/orca-pstack/models.md` (`$XDG_CONFIG_HOME/orca-pstack/models.md` when set), one per machine. Create or update it from an Orca chat with `/orca-pstack:setup-pstack` (Claude Code and Antigravity), `$orca-pstack:setup-pstack` (Codex), or `setup-pstack` (OpenCode). Any role without a line falls back to the default in its skill's Models section. If the sheet has a syntax or validation problem, `fanout start --role` stops until you fix it rather than silently running defaults.

### Syntax

Write one `<role>: <value>` line per role, using a lowercase role name, one space after the colon, and no indentation or Markdown markup. Blank lines and `#` comments are ignored. Single-model roles take one entry; panel and judge-pool roles take a comma-separated list.

Each entry is `<agentId>/<modelId>` with an optional `effort=<level>` (`minimal`, `low`, `medium`, `high`, or `xhigh`; no role runs above `xhigh`), or `inherit-parent` (alias `auto`) to run on the coordinating chat's own agent and model. Entries split at the first `/`, so model IDs containing `/` (such as `opencode/<provider>/<model>`) stay intact after it. Antigravity encodes reasoning level in the model ID (such as `antigravity/gemini-4-neon-xhigh`) and rejects `effort=`. `opencode2` cannot be named on the sheet because Orca starts it only on the model in its own config and rejects `--model`; an OpenCode 2 chat can still coordinate workers on `opencode/<provider>/<model>` (OpenCode 1) or another agent.

Add `session hook: off` (or `session hook: on`) on its own line to turn automatic startup routing off (or on) in new Orca chats while keeping skills callable by name. The startup hook shows the chat only current role lines that parse plus setup's `# defaults:` and `# budget:` lines; retired role lines pass validation unchecked and stay out of that snapshot.

The worked example in the README narrows `interrogate reviewers` to two entries from the three-entry default panel:

```text
interrogate reviewers: claude/claude-opus-5-5 effort=high, antigravity/gemini-4-neon-xhigh
```

### Roles and defaults

The nine current roles come from `plugins/pstack/models.json`:

- **Default tier** (`claude/claude-opus-5-5 effort=xhigh`): `feature, refactoring` (one role label), `bug-fix`, `perf-issue`, `hillclimb`, `judgment and prose`.
- **Fast tier** (`claude/claude-opus-5-5 effort=high`): `swarm workers`.
- **Panels** (`claude/claude-fable-5-2 effort=high`, `claude/claude-opus-5-5 effort=high`, `antigravity/gemini-4-neon-xhigh`): `arena runners`, `interrogate reviewers`. Each panel needs at least two concrete model families (`inherit-parent` and `auto` do not count; `claude-fable-*` counts as its own family).
- **Cross-judge pool** (`claude/claude-opus-5-5 effort=high`, `antigravity/gemini-4-neon-xhigh`): `arena cross-judge pool`. Needs at least two concrete model families. Arena picks one judge from a vendor other than the coordinating chat's in list order, never simultaneous judges. Fable and other Claude models count as one vendor for this check, and `inherit-parent` and `auto` never judge.

### Dispatch, ledger, and cleanup

Playbooks launch workers through `skills/poteto-mode/scripts/fanout`:

- **One brief per worker:** `fanout start --role <role> --spec <file> [...]` rereads the current model sheet on each start, assigns specs to the role's entries in order (cycling if there are more specs than entries), validates every seat before creating a Run or starting any worker, and launches workers in batches of up to four at once. Four is a launch batch size, not a lifetime worker cap.
- **Live edits, `--effort`, and `--entry`:** role edits take effect on the next `fanout start --role` in the same Orca chat. Use `--effort <level>` with `--role` to adjust a single concrete model's level (updating the model-ID suffix on Antigravity; not valid for panel roles, `inherit-parent`, or with `--entry`). Use `--entry <entry>` with `--role` to pick specific seats from that role's current list; if a selected entry is no longer on that role's line, `fanout` stops before starting any worker and prints the current choices. Passing `--entry` without `--role` bypasses role lookup for explicit overrides.
- **Dispatch ledger:** `fanout ledger <dispatchId>...` reads each worker's `launch.effective` from Orca and falls back to `launch.requested` when Orca recorded no effective launch. Distinguish effective launches from requested ones when checking which model ran.
- **Safe cleanup boundaries:** `fanout cleanup <dispatchId>...` releases each worker (a still-running worker needs `orca orchestration worker-stop` first), removes a worktree only when Orca's start record confirms that start created it and its creation timestamp matches the current worktree at that path, and leaves any worktree whose removal would delete uncommitted edits, untracked files, or non-disposable ignored files (such as `.env` or local settings). It deletes the worker's branch only when the branch matches the one Orca made for that worktree, cleanup runs in the same repository, and the current checkout's `HEAD` already holds its commits. Otherwise it keeps the worktree or branch and reports why.

## Troubleshooting

`status` and `doctor` inspect without requesting installer writes, though invoked CLIs (such as `codex app-server`) may still read or refresh their own state. Both exit `1` when any check fails and `2` on usage or caught top-level errors. `status` prints only failed checks; `doctor` prints every check and warning with a fix line.

### Summary phrases

- **`Orca on` / `Orca off`:** reflects whether `~/.local/share/orca-pstack/off` is absent or present. Run `enable` or `disable` to switch.
- **`incomplete`:** one or more checks failed (exit `1`). Run `npx -y github:chhoumann/orca-pstack doctor` from your home folder to see each failed check and fix.
- **`some targets unchecked`:** one or more supported CLIs (`claude`, `codex`, `agy`, `opencode`/`opencode2`) were not found on your user `PATH` (which ignores relative entries and `node_modules/.bin`). Normal if you do not use all four CLIs; otherwise install the CLI, ensure it is on `PATH`, and run `update`.
- **`no verified install`:** no checked target passed its `installed` check. Run `install`, or run `doctor` to see why checks failed.
- **`session hook on` / `session hook off, skills available on request` / `session hook unchecked`:** shows the `session hook:` state in `~/.config/orca-pstack/models.md` (`on` when no sheet exists, `unchecked` if unreadable). Edit the sheet or rerun `setup-pstack`.
- **`host settings unverified`:** always appended when `Orca on`, because the installer cannot read Orca's saved **Settings > Agents** profile directly. Even before you add Orca's agent settings, `install` and `status` exit `0` with warnings from a plain shell, so verify settings with `doctor` inside a fresh Orca chat after setup.

### What `doctor` can see

From a plain terminal, `doctor` warns that Orca's Claude Code, OpenCode, and Antigravity settings are `not checked here`, and fails if `CLAUDE_CODE_PLUGIN_DIRS` or `OPENCODE_CONFIG` loads `orca-pstack` in your shell environment.

Run `cd ~ && npx -y github:chhoumann/orca-pstack doctor` inside a fresh Orca chat for the agent you configured to inspect live launch settings:

- In an Orca Claude Code chat, `doctor` checks `CLAUDE_CODE_PLUGIN_DIRS`.
- In an Orca OpenCode chat, `doctor` checks `OPENCODE_CONFIG`.
- In an Orca Antigravity chat on Linux, `doctor` inspects the parent `agy` process arguments for `--add-dir`. On macOS and Windows it cannot inspect parent process arguments and warns.
- For Codex, `doctor` runs a temporary `codex app-server` with the printed `-c` argument to confirm the plugin loads and its hook is trusted. That tests the flag itself, not what you pasted in Orca.
- Without `--catalog <file>`, `doctor` checks model sheet grammar only and does not verify entries against Orca's installed agents and models.
- If `doctor` fails on `no plain copies of plugin skills` or warns on `same-name skills`, delete old copies of plugin skills from `~/.claude/skills`, `~/.gemini/config/skills`, `~/.agents/skills`, or `<opencode-config>/skills` (and rename any personal skill that collides), because agents load them beside or, on OpenCode 2, in place of the plugin's skills.

### Optional tools for GitHub PR workflows

Skills that read or update pull requests use the GitHub CLI (`gh`), and the pull request watcher in `poteto-mode`'s Babysit playbook runs on [Bun](https://bun.sh/). Neither is an installer prerequisite or needed for local playbooks such as `interrogate`.

### Verification scope and research records

On Linux, direct launches of Claude Code 2.1.346, Codex 0.177.3, Antigravity 1.5.29, and OpenCode 1.19.6 and 2.5.1 sent no pstack skills or routing to a local test provider. With the Orca settings and session markers supplied, each ran the hook and loaded `poteto-mode`. These checks simulated Orca launches. They did not exercise a signed-in app, remote settings forwarding, macOS, or Windows. CI checks the PowerShell hook and CLI argument handling on Windows.

Design and measurement records live in [COEXISTENCE.md](COEXISTENCE.md), [SPIKES.md](SPIKES.md), and [OPENCODE.md](OPENCODE.md). Treat them as research records: each contains historical sections written before the private Antigravity and OpenCode launch settings in 1.0.0.

## Uninstall

Follow these steps in order before deleting files:

1. Run `npx -y github:chhoumann/orca-pstack disable` from your home folder, repeating any custom `--claude-dir`, `--codex-home`, `--gemini-home`, or `--opencode-config` flags.
2. Check the output with `npx -y github:chhoumann/orca-pstack status` (and `doctor` if `incomplete`), and resolve any failed checks before continuing.
3. In Orca's **Settings > Agents**, remove the `orca-pstack` entries you added to **Environment** and **Arguments**, keeping your other options. Restart agent servers.
4. Back up `~/.config/orca-pstack/models.md` (`$XDG_CONFIG_HOME/orca-pstack/models.md` when set) if you want to keep your model choices. Review any custom directories you passed to the installer and verify you have no personal files inside `~/.local/share/orca-pstack`.
5. Remove only the remaining items owned by `orca-pstack` from the inventory below:
   - `~/.local/share/orca-pstack` (the `off` marker, the Claude Code `plugin` slot, the Antigravity `agy` workspace, the OpenCode `opencode` copy, and `opencode.json`).
   - `~/.claude/plugins/data/orca-pstack-inline` (Claude Code inline plugin data).
   - `~/.config/orca-pstack` (or `$XDG_CONFIG_HOME/orca-pstack` when `XDG_CONFIG_HOME` is set; model sheet).
   - `~/.cache/orca-pstack` (or `$XDG_CACHE_HOME/orca-pstack` when `XDG_CACHE_HOME` is set; vendored script dependency cache).
   - Local Codex marketplace, if you installed from a local `--source`: run `codex plugin marketplace remove orca-pstack` (with `CODEX_HOME=<dir>` for each affected Codex home; `disable` removes trusted Git marketplaces automatically).
   - Per-Codex-home remnants in `$CODEX_HOME` (or `~/.codex`), Orca's own Codex homes under Orca's data directory, and any custom `--codex-home`: delete `plugins/cache/orca-pstack` if present, and remove the `[hooks.state."orca-pstack@orca-pstack:hooks/codex-hooks.json:session_start:0:0"]` table from `config.toml` if present.

<!-- README artwork
Edit docs/readme/hero.svg and docs/readme/review.svg directly. Outline orca-pstack in Inter Display Bold 700 at 70 px, tracking -1.5 px, x 36, baseline 99, fitted width 384.
Field #101827, boxes #19273B, frame and dots #425775, text #F5F8FF, arrows #C3CDDF, prefix and left #63E6D0, right #93B8FF.
For docs/readme/install-status.png (1.0.1), run the README install and status commands in a clean home with the Orca runtime and real CLIs, before agent settings. Use a $ prompt, 48 columns, DejaVu Sans Mono 16 px at 2x, 22 px rows, 16 px padding and gaps. Crop whole unedited rows, retain warnings and verify exits. Export opaque RGB without metadata.
Refresh for release, output, setup or default changes. Recheck both backgrounds at 768, 309 and 239 px.
-->
