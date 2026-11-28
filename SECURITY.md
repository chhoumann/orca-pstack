# Security policy

Report a vulnerability privately, through [GitHub's private vulnerability reporting form](https://github.com/chhoumann/orca-pstack/security/advisories/new) where the repository has it enabled, or else by contacting the maintainer through their [GitHub profile](https://github.com/chhoumann). Do not open a public issue for it.

The skill tree, the hooks, the vendored bun scripts under `plugins/pstack/skills/poteto-mode/scripts`, `fanout`, the installer, and the CI workflows are all in scope. Anything that makes an agent run a command the user did not intend, exfiltrate a secret, or reach outside the project it works in is a vulnerability here, as is a session-start hook that speaks where it should stay silent.

## What the installer trusts

The installer installs nothing and trusts no hook in a Codex home whose `orca-pstack` marketplace comes from anywhere but `chhoumann/orca-pstack` or the run's explicit `--source`. In Codex it trusts only orca-pstack's own session-start hook, from the hooks file `tools/frozen-hooks.json` pins, and it leaves the plugin off in `config.toml`. It never replaces a folder that is not an orca-pstack copy, never writes `~/.claude` or `~/.gemini/config/skills`, and never edits Orca's settings: it prints the lines to add.

## Which code runs

`npx -y github:chhoumann/orca-pstack` runs the latest commit on `main`. `npx -y github:chhoumann/orca-pstack#v<version>` runs one release's installer from its tag, and each Codex home's marketplace stays on the tag the installer pinned.
