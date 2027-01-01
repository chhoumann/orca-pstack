# Orca setup guide

Detailed reference for configuring, upgrading, troubleshooting, and removing `orca-pstack`. Start with [README.md](../README.md) if you are installing for the first time.

## Agent settings

Copy the lines the installer printed into Orca's **Settings > Agents** so each agent loads `orca-pstack` only when Orca launches it. Expand each agent you use and add the printed value to **Environment** or **Arguments** without clearing existing options. Leave `~` as printed; Orca expands it.

Keep these lines out of your shell profile and project configs so plain terminal sessions do not load `orca-pstack`.

- **Claude Code, Environment:** `CLAUDE_CODE_PLUGIN_DIRS=~/.local/share/orca-pstack/plugin`. If the variable already holds a folder, separate paths with `:` on macOS and Linux, or `;` on Windows. The plugin copy stays outside `~/.claude`.
- **Claude Code, Arguments (only when printed):** `--settings '{"enabledPlugins":{"t3-pstack@t3-pstack":false}}'`. The installer prints this only when `t3-pstack` is installed in `~/.claude`.
- **Codex, Arguments:** `-c plugins.orca-pstack@orca-pstack.enabled=true`. Leave the key unquoted, because Codex keeps quotes in `-c` keys. The installer disables `orca-pstack` in `config.toml` so plain Codex and T3 Code ignore it, and approves the startup hook in `~/.codex` and Orca's own Codex homes.
- **Codex, Arguments (only when printed):** append `-c plugins.t3-pstack@t3-pstack.enabled=false` when the installer finds `t3-pstack` enabled in a Codex home.
- **Antigravity, Arguments:** `--add-dir ~/.local/share/orca-pstack/agy`. The plugin lives at `~/.local/share/orca-pstack/agy/.agents/plugins/orca-pstack`, and your existing sign-in stays untouched. Keep personal files and projects out of `~/.local/share/orca-pstack/agy`. `--add-dir` gives Antigravity access to the entire folder, including the plugin files, so an agent with write access there could change code that a later session runs.
- **OpenCode and OpenCode 2, Environment (set on each OpenCode agent you use):** `OPENCODE_CONFIG=~/.local/share/orca-pstack/opencode.json`. Use a dedicated OpenCode server for Orca, because a shared server loads plugins for every connected client. If you already use `OPENCODE_CONFIG`, move options you want everywhere into OpenCode's normal config first, keep private settings private, and resolve any conflict before switching. The installer manages `~/.local/share/orca-pstack/opencode.json` itself and will not overwrite content it did not write. See [the current OpenCode design](OPENCODE.md#6-the-design).

On a [Remote Orca Server](https://orca.dev/docs/remote-servers), run the installer on the server itself. Remote workspaces read [agent launch defaults](https://orca.dev/docs/settings#agents) from the machine running the agents, so enter these lines in the server's **Settings > Agents** from a paired desktop app.

Restart agent servers and open fresh chats after saving. With these settings in place (and `t3-pstack` 3.0.0 or later in T3 Code), each port keeps its own plugin paths, model sheet, on/off switch, and startup hook that checks which app launched the session.

## Upgrading

Before updating, move any personal notes or files out of installed plugin folders. Whenever any file differs, an update replaces the whole folder.

### From 0.4.0 or earlier

Release 1.0.0 switched Antigravity and OpenCode to Orca-only launch settings so they stop loading `orca-pstack` outside Orca.

1. Run `npx -y github:chhoumann/orca-pstack update` from your home folder first, repeating any `--gemini-home` or `--opencode-config` flag you used. The installer removes old global installs it created at `~/.gemini/config/plugins/orca-pstack` (including any leftover `.orca-pstack.*.orca-pstack.tmp` staging folders) and `~/.config/opencode/orca-pstack`. It also deletes the old OpenCode loader `plugins/orca-pstack.js`, but only if it is a regular file matching the exact re-export for that copy's `hooks/opencode.mjs`.
2. In **Settings > Agents**, add `--add-dir ~/.local/share/orca-pstack/agy` to Antigravity's **Arguments** and `OPENCODE_CONFIG=~/.local/share/orca-pstack/opencode.json` to **Environment** on each OpenCode agent you use. Keep your existing Claude Code and Codex settings.
3. Restart agent servers and open fresh chats. Until you add those settings, Antigravity and OpenCode start without pstack in Orca.

### From 0.3.4 or earlier

Installers from 0.3.4 and earlier did not write a `.orca-pstack-install.json` marker file, so newer installers cannot tell whether those folders belong to `orca-pstack` and refuse to overwrite them. Move each flagged folder aside once, leave your Codex home and OpenCode's `plugins/orca-pstack.js` in place, then rerun `update` and `doctor`. Default paths:

- `~/.local/share/orca-pstack/plugin` (Claude Code)
- `~/.gemini/config/plugins/orca-pstack` (Antigravity)
- `~/.config/opencode/orca-pstack` (OpenCode)

### Unidentified or modified files

Never delete a flagged file or folder blindly. If `update` or `doctor` reports an unmarked folder whose manifest is not `orca-pstack`, a symlinked Antigravity `config` or `plugins` directory, or an unrecognized `plugins/orca-pstack.js` or `~/.local/share/orca-pstack/opencode.json`, inspect what is inside first. Move it aside or merge anything you want to keep, then rerun `update`.

### Newer-copy protection and Codex hook approval

From 0.4.0 onward, an installer that sees a newer plugin copy or Codex release tag leaves it alone and tells you. Pass `--allow-downgrade` if you intentionally want an older installer to replace a newer install. Older installers lack this guard.

Codex 0.164 and later approve a plugin's startup hook by hashing every file in the plugin. To keep Codex's background auto-upgrade from changing files and breaking that approval, the installer pins each Git marketplace to the release's lightweight `v<version>` tag. Run `update` after every release to move the pin and approve the new hook hash in both `~/.codex` and Orca's own Codex homes. Release notes live on [GitHub releases](https://github.com/chhoumann/orca-pstack/releases) and in [CHANGES.md](../CHANGES.md).

## Custom locations

The installer does not save a history of custom paths. Repeat every path flag on each `install`, `update`, `doctor`, `status`, `disable`, and `enable` command:

- `--claude-dir <dir>`: Claude Code plugin folder (default `~/.local/share/orca-pstack/plugin`).
- `--codex-home <dir>`: Codex home to update or check (repeatable).
- `--gemini-home <dir>`: Antigravity home (default `~/.gemini`), used to check whether the plugin is enabled, scan for conflicting skills, and remove legacy global copies.
- `--opencode-config <dir>`: OpenCode config folder (default `$XDG_CONFIG_HOME/opencode` or `~/.config/opencode`), used to scan for conflicting skills and remove legacy global installs.
- `--catalog <file>`: optional `detect-models.mjs` catalog so `doctor` can verify model-sheet entries against this machine's agents and models.
- `--json`: print JSON output with credentials stripped from URLs.

### Codex homes and explicit flags

By default, the installer manages `$CODEX_HOME` (or `~/.codex`) plus Orca's own Codex homes under Orca's data folder. It locates that folder from `$ORCA_USER_DATA_PATH` inside Orca terminals and chats, or from the platform default (`~/Library/Application Support/orca` on macOS, `%APPDATA%\orca` on Windows, `$XDG_CONFIG_HOME/orca` or `~/.config/orca` on Linux). Inside it, the installer includes `codex-runtime-home/home` and every `codex-accounts/<id>/home` that holds a `config.toml`.

Passing `--codex-home` turns off automatic discovery: the installer touches only the homes you list and leaves `~/.codex` and Orca's data folder alone. If Orca keeps its data in a non-standard folder, run the installer from an Orca terminal or pass `--codex-home` explicitly.

When `HOME` (`USERPROFILE` on Windows) is not your account's own home folder, as in a test run with a throwaway `HOME`, every command leaves folders outside it alone, even ones that `ORCA_USER_DATA_PATH`, `CODEX_HOME`, or `XDG_CONFIG_HOME` leads to. The output lists each one with the flag that includes it.

An admin-managed Codex config above Orca's `-c` override (such as `/etc/codex/managed_config.toml`) can force `plugins."orca-pstack@orca-pstack"` off under Orca or on in plain Codex. Rerunning the installer cannot override that layer. `doctor` flags it under `loads with Orca's override` or `standalone`, and the change must be made in the managed config.

### Local checkouts, offline disable, and marketplace trust

Pass `--source <dir>` to install from a local checkout, and repeat it on every `update`, `enable`, or `doctor` run aimed at that checkout. The checkout's `plugins/pstack/` tree must hold only regular files and directories, with no symlinks or special files. `disable` still works even if that checkout is gone. To turn pstack off without network access, run `node tools/install.mjs disable` from any local copy of this release, repeating your custom path flags.

For Codex, the installer installs from and approves hooks only for `chhoumann/orca-pstack`, the GitHub repo `npx` fetched it from (so a fork's own `npx -y github:<owner>/<repo>` trusts that fork), or a local `--source` directory. It refuses a remote `--source` pointing elsewhere because Claude Code, Antigravity, and OpenCode always receive this package's own plugin; run the other repo's installer or clone it and pass the local folder instead. Cleartext `http://` URLs never count as trusted GitHub sources. If a Codex home's `orca-pstack` marketplace points to an untrusted source, the installer skips it without approving any hook and `doctor` fails naming that source.

## Model sheet

The model sheet is a single per-machine file at `~/.config/orca-pstack/models.md` (or `$XDG_CONFIG_HOME/orca-pstack/models.md`) that assigns models to jobs. Create or update it in an Orca chat with `/orca-pstack:setup-pstack` (Claude Code and Antigravity), `$orca-pstack:setup-pstack` (Codex), or `setup-pstack` (OpenCode). Any role left out uses its skill's defaults. If the sheet has a syntax or validation error, `fanout start --role` stops until you fix it rather than silently running defaults.

### Syntax

Write one `<role>: <value>` line per role: lowercase role name, one space after the colon, no indentation, and no Markdown markup. Blank lines and `#` comments are ignored. Single-model roles take one entry; panel and judge-pool roles take a comma-separated list.

Each entry is `<agentId>/<modelId>` with an optional `effort=<level>` (`minimal`, `low`, `medium`, `high`, or `xhigh`; no role runs above `xhigh`). You can also write `inherit-parent` (or `auto`) to run on the coordinating chat's own agent and model. Entries split at the first `/`, keeping model IDs like `opencode/<provider>/<model>` intact. Antigravity encodes reasoning level inside the model ID (such as `antigravity/gemini-4-neon-xhigh`) and rejects `effort=`.

You cannot assign workers to `opencode2` on the sheet because Orca starts it only on the model in its own config and rejects `--model`. An OpenCode 2 chat can still coordinate workers on `opencode/<provider>/<model>` (OpenCode 1) or another agent.

Add `session hook: off` (or `session hook: on`) on its own line to turn automatic routing off or on in new Orca chats while keeping skills callable by name. At startup, the hook shows the chat only current role lines that parse plus setup's `# defaults:` and `# budget:` lines. Retired role lines from older versions pass validation unchecked and stay out of that snapshot.

The worked example in the README narrows `interrogate reviewers` to two entries from the three-entry default panel:

```text
interrogate reviewers: claude/claude-opus-5-5 effort=high, antigravity/gemini-4-neon-xhigh
```

### Roles and defaults

The nine current roles come from `plugins/pstack/models.json`:

- **Default tier** (`claude/claude-opus-5-5 effort=xhigh`): `feature, refactoring` (one role label), `bug-fix`, `perf-issue`, `hillclimb`, `judgment and prose`.
- **Fast tier** (`claude/claude-opus-5-5 effort=high`): `swarm workers`.
- **Panels** (`claude/claude-fable-5-2 effort=high`, `claude/claude-opus-5-5 effort=high`, `antigravity/gemini-4-neon-xhigh`): `arena runners`, `interrogate reviewers`. Panels need at least two concrete model families (`inherit-parent` and `auto` do not count; `claude-fable-*` counts as its own family).
- **Cross-judge pool** (`claude/claude-opus-5-5 effort=high`, `antigravity/gemini-4-neon-xhigh`): `arena cross-judge pool`. Needs at least two concrete model families. Arena picks one judge from a vendor other than the coordinating chat's in list order, never simultaneous judges. When you have a sheet, second opinions, `show-me-your-work`'s trail review, and `no-prose`'s judge use the same pick. When the list holds only the coordinating chat's vendor, the judge or review is skipped and the reply says so. Fable and other Claude models share one vendor for this check, and `inherit-parent` and `auto` never judge.

### Dispatch, ledger, and cleanup

Playbooks use `skills/poteto-mode/scripts/fanout` to start workers, check which models ran, and clean up temporary worktrees and branches:

- **One brief per worker:** `fanout start --role <role> --spec <file> [...]` rereads the model sheet on each start and assigns specs to the role's entries in order (cycling if there are more specs than entries). It validates every seat before creating a Run or starting a worker, then launches workers in batches of up to four at a time. Four is a launch batch size, not a lifetime cap.
- **Live edits, `--effort`, and `--entry`:** edits to the sheet apply on the next `fanout start --role` in the same Orca chat. Pass `--effort <level>` with `--role` to tune a single concrete model's level (updating the suffix on Antigravity; not allowed for panel roles, `inherit-parent`, or with `--entry`). Pass `--entry <entry>` with `--role` to pick specific seats from that role's live list; if an entry was removed from that role, `fanout` stops before starting any worker and prints the current choices. Passing `--entry` without `--role` bypasses role lookup for explicit overrides.
- **Dispatch ledger:** Orca records both the model requested (`launch.requested`) and the model that actually ran (`launch.effective`). `fanout ledger <dispatchId>...` prints `launch.effective` and falls back to `launch.requested` when no effective launch was recorded. Check the difference when auditing which model ran.
- **Safe cleanup boundaries:** `fanout cleanup <dispatchId>...` releases each worker (stop a running worker with `orca orchestration worker-stop` first) and deletes a worktree only when Orca's start record proves that start created it with a matching timestamp. It skips any worktree that holds uncommitted edits, untracked files, or non-disposable ignored files such as `.env` or local settings. It deletes the worker's branch only when it matches the branch Orca created for that worktree, cleanup runs in the same repo, and the current `HEAD` already contains its commits. Otherwise it keeps the worktree or branch and explains why.

## Troubleshooting

`status` gives a one-line summary and lists only failed checks. `doctor` prints every check, warning, and fix line. Neither requests installer writes, though invoked CLIs such as `codex app-server` may still read or refresh their own state. Both exit `1` when any check fails and `2` on usage or top-level errors.

### Summary phrases

- **`Orca on` / `Orca off`:** shows whether `~/.local/share/orca-pstack/off` is absent or present. Switch with `enable` or `disable`.
- **`incomplete`:** at least one check failed (exit `1`). Run `npx -y github:chhoumann/orca-pstack doctor` from your home folder to see each failure and fix.
- **`some targets unchecked`:** one or more supported CLIs (`claude`, `codex`, `agy`, `opencode`/`opencode2`) were not found on your user `PATH` (which ignores relative entries and `node_modules/.bin`). Normal if you do not use all four; otherwise install the CLI, put it on `PATH`, and run `update`.
- **`no verified install`:** no checked target passed its `installed` check. Run `install`, or run `doctor` to see what failed.
- **`session hook on` / `session hook off, skills available on request` / `session hook unchecked`:** reflects `session hook:` in `~/.config/orca-pstack/models.md` (`on` when no sheet exists, `unchecked` if unreadable). Edit the sheet or rerun `setup-pstack`.
- **`host settings unverified`:** always printed when `Orca on`, because the installer cannot read Orca's saved **Settings > Agents** profile. Even before you add Orca's settings, `install` and `status` exit `0` with warnings from a plain terminal, so confirm settings with `doctor` inside a fresh Orca chat after setup.

### What `doctor` can see

From a plain terminal, `doctor` warns that Orca's Claude Code, OpenCode, and Antigravity settings are `not checked here`. It fails if `CLAUDE_CODE_PLUGIN_DIRS` or `OPENCODE_CONFIG` loads `orca-pstack` in your shell environment.

Run `cd ~ && npx -y github:chhoumann/orca-pstack doctor` inside a fresh Orca chat for the agent you configured to inspect live launch settings:

- In Claude Code, `doctor` checks `CLAUDE_CODE_PLUGIN_DIRS`.
- In OpenCode, `doctor` checks `OPENCODE_CONFIG`.
- In Antigravity on Linux, `doctor` checks the parent `agy` process arguments for `--add-dir`. On macOS and Windows it cannot read parent process arguments and warns.
- For Codex, `doctor` launches a temporary `codex app-server` with the printed `-c` flag to confirm the plugin loads and its hook is approved. That tests the flag itself, not what you pasted into Orca.
- Without `--catalog <file>`, `doctor` checks model-sheet grammar only, not whether Orca offers those agents and models.
- If `doctor` fails on `no plain copies of plugin skills` or warns on `same-name skills`, delete old plugin skill copies from `~/.claude/skills`, `~/.gemini/config/skills`, `~/.agents/skills`, or `<opencode-config>/skills` (and rename any colliding personal skill). Agents load skills in those folders beside or, on OpenCode 2, in place of the plugin's skills.

### Optional tools for GitHub PR workflows

Skills that read or update pull requests need the GitHub CLI (`gh`), and `poteto-mode`'s Babysit PR watcher runs on [Bun](https://bun.sh/). Neither is required to install `orca-pstack` or run local workflows like `interrogate`.

### Verification scope and research records

On Linux, direct launches of Claude Code 2.1.346, Codex 0.177.3, Antigravity 1.5.29, and OpenCode 1.19.6 and 2.5.1 sent no pstack skills or routing to a local test provider; with Orca settings and session markers supplied, each ran the hook and loaded `poteto-mode`. These checks simulated Orca launches and did not exercise a signed-in app, remote settings forwarding, macOS, or Windows. CI tests the PowerShell hook and CLI argument handling on Windows.

Design and measurement notes live in [COEXISTENCE.md](COEXISTENCE.md), [SPIKES.md](SPIKES.md), and [OPENCODE.md](OPENCODE.md). Treat them as research records: each has historical sections from before the private Antigravity and OpenCode launch settings in 1.0.0.

## Uninstall

Follow these steps in order before deleting files:

1. Run `npx -y github:chhoumann/orca-pstack disable` from your home folder, repeating any `--claude-dir`, `--codex-home`, `--gemini-home`, or `--opencode-config` flags.
2. Check the result with `npx -y github:chhoumann/orca-pstack status` (and `doctor` if `incomplete`), and resolve any failed checks before continuing.
3. In Orca's **Settings > Agents**, remove the `orca-pstack` entries from **Environment** and **Arguments** while keeping your other options, then restart agent servers.
4. Back up `~/.config/orca-pstack/models.md` (`$XDG_CONFIG_HOME/orca-pstack/models.md` when set) if you want to keep your model choices. Review any custom folders you passed to the installer and verify no personal files sit inside `~/.local/share/orca-pstack`.
5. Remove only the remaining items owned by `orca-pstack`:
   - `~/.local/share/orca-pstack` (`off` marker, Claude Code `plugin` slot, Antigravity `agy` workspace, OpenCode `opencode` copy, and `opencode.json`).
   - `~/.claude/plugins/data/orca-pstack-inline` (Claude Code inline plugin data).
   - `~/.config/orca-pstack` (or `$XDG_CONFIG_HOME/orca-pstack` when set; model sheet).
   - `~/.cache/orca-pstack` (or `$XDG_CACHE_HOME/orca-pstack` when set; vendored script dependency cache).
   - Local Codex marketplace, if you installed from a local `--source`: run `codex plugin marketplace remove orca-pstack` with `CODEX_HOME=<dir>` for each affected Codex home (`disable` removes trusted Git marketplaces automatically).
   - Per-Codex-home remnants in `$CODEX_HOME` (or `~/.codex`), Orca's own Codex homes under Orca's data folder, and any custom `--codex-home`: delete `plugins/cache/orca-pstack` if present, and remove the `[hooks.state."orca-pstack@orca-pstack:hooks/codex-hooks.json:session_start:0:0"]` table from `config.toml` if present.

<!-- README artwork
Edit docs/readme/hero-light.svg, hero-dark.svg, review-light.svg and review-dark.svg directly. All four SVGs have transparent backgrounds and pair through <picture> prefers-color-scheme sources (light fallback).
Wordmarks (643 x 107 viewBox, displayed at 428 px) are path-only double-stem p marks with lowercase lettering. Light: mark #007966, lettering #15191F. Dark: mark #50D6B2, lettering #F1F4F7.
Review diagrams (440 x 358 viewBox, displayed at 440 px) use SVG text in Inter, Arial, sans-serif (23 and 27 px) and 2.25 px strokes. Light: text #15191F, secondary #515C66, lines #69737D, reviewers #007966. Dark: text #F1F4F7, secondary #ABB5C1, lines #909BA6, reviewers #50D6B2.
For docs/readme/install-status.png (1.0.1), run the README install and status commands in a clean home with the Orca runtime and real CLIs, before agent settings. Use a $ prompt, 57 columns and DejaVu Sans Mono at 14 px. At 2x, use 17 x 40 px cells, 32 px top and bottom padding, 27 px left and 28 px right padding, and 32 px gaps. Display at 512 px wide. Crop whole unedited rows, retain warnings and verify exits. Export opaque RGB without metadata.
Refresh for release, output, setup or default changes. Recheck both GitHub light and dark themes at 1280, 390 and 320 px.
-->
