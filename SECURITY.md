# Security policy

Report a vulnerability privately, through [GitHub's private vulnerability reporting form](https://github.com/chhoumann/orca-pstack/security/advisories/new) where the repository has it enabled, or else by contacting the maintainer through their [GitHub profile](https://github.com/chhoumann). Do not open a public issue for it, because an issue is public as soon as you submit it.

The skill tree, the hooks, the vendored bun scripts under `plugins/pstack/skills/poteto-mode/scripts`, `fanout`, the installer, and the CI workflows are all in scope. Anything that makes an agent run a command the user did not intend, exfiltrate a secret, or reach outside the project it works in is a vulnerability here, as is a session-start hook that speaks where it should stay silent. Findings in Orca or an agent CLI belong to that project, and findings in the skill text Lauren Tan's pstack ships belong upstream in cursor/plugins.

Only the latest release receives fixes. Run `update` after each release. An installer from 0.4.0 or later keeps newer copies and newer Codex release pins unless you pass `--allow-downgrade`.

## What the installer trusts

The installer installs nothing and trusts no hook in a Codex home whose `orca-pstack` marketplace comes from anywhere but `chhoumann/orca-pstack`, the repository the running installer came from (a fork's own `npx -y github:<owner>/<repo>` trusts that fork), or a folder passed as `--source`. A `--source` that names another repository is refused, because the installer copies its own plugin into the other agents. In Codex it trusts only orca-pstack's own session-start hook, from the hooks file `tools/frozen-hooks.json` pins, and only while every file of the plugin in that Codex home matches the release: the `--source` folder, or the plugin at the release's tag, which the installer fetches itself, outside the Codex home. It stages installation in an empty home and keeps the plugin off in the live `config.toml`. Disabling removes the plugin by its exact ID even if its marketplace is gone. It removes a Git registration only for a trusted source, without fetching a snapshot, so a refresh cannot reinstall the plugin.

The installer replaces a Claude Code, Antigravity, or OpenCode folder only if it holds the installer's `.orca-pstack-install.json` record. Updates and removals cover that folder in full, including any files you added. It removes a legacy OpenCode loader only if it matches the exact re-export for that copy. It writes only its own OpenCode config file. Keep the Antigravity workspace private to the plugin. `--add-dir` grants access to the whole directory, including the plugin files. An agent with write access there can change the code a later session runs.

With the default paths, the installer never writes `~/.claude` or `~/.gemini/config/skills`. It never edits Orca's settings, whose lines it prints for you to add, but it does write the hook's trust into the `config.toml` of each Codex home Orca keeps in its data folder, unless `--codex-home` names the homes to use.

## Which code runs

`npx -y github:chhoumann/orca-pstack` runs the latest commit on `main`, and `npx -y github:<owner>/<repo>` runs that repository's code with your permissions before the installer checks anything, so run only a repository you trust. `npx -y github:chhoumann/orca-pstack#v<version>` runs one release's installer from its tag.

Each Codex home's marketplace stays on the release tag the installer pinned. A release tag is a lightweight Git tag, which the repository's owner can move. Codex fetches a moved tag at its next start, turns the hook off because the plugin's files changed, and still loads the moved tag's skills, until the installer runs again.

Choose a `--source` folder you trust. The installer copies its plugin for Claude Code, Antigravity, and OpenCode. Codex reads a local marketplace in place. The folder's `tools/frozen-hooks.json` decides which Codex hook the installer trusts. The installer refuses a plugin that contains a symlink or a special file.
