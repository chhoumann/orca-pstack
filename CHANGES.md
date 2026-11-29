# Changes

## 0.1.0 - pstack on Orca

The first release of orca-pstack: Lauren Tan's pstack, synced from `cursor/plugins` at `9e278fe`, with its Cursor mechanics rewritten in place for Orca.

- Every subagent, panel, and fan-out runs as an Orca worker. `poteto-mode`'s Dispatch on Orca section states the rules, and `skills/poteto-mode/scripts/fanout` starts workers from a role's sheet line at most four at a time, prints the dispatch ledger from each worker's effective launch, and cleans up each worker, its worktree, and its branch.
- `/setup-pstack` writes the Orca model sheet, `~/.config/orca-pstack/models.md`, from the agents and models `detect-models.mjs` finds, and checks it with `orca-sheet.mjs`. An entry is `<agentId>/<modelId>` plus an optional `effort=<level>`. Antigravity carries the level in its model ID, such as `antigravity/gemini-4-neon-xhigh`.
- The session-start hook speaks only inside Orca, and stays silent wherever T3 Code's own markers show that t3-pstack routes the session, so both plugins can live on one machine.
- `npx -y github:chhoumann/orca-pstack install` installs the plugin for Claude Code (a copy Orca loads through `CLAUDE_CODE_PLUGIN_DIRS`), Codex (the `orca-pstack` marketplace, disabled in `config.toml` and enabled by Orca's Codex arguments), and Antigravity (`~/.gemini/config/plugins/orca-pstack`), and prints the Orca agent settings that scope it. `doctor` checks the result. Rerun the installer after each release, because Codex trusts the session-start hook only once the installer records its hash.
