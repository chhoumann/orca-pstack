# orca-pstack

Lauren Tan's [pstack](https://github.com/cursor/plugins/tree/main/pstack) for Orca: rigorous agent workflows whose subagents, panels, and fan-outs run as Orca workers, so a panel can mix Claude, Gemini, GPT, and Grok.

Tell `poteto-mode` your goal and it runs the workflow that fits: reproduce and root-cause a bug, sketch a design with `architect`, race candidates in `arena`, review a diff with `interrogate`, cut prose with `unslop`. It keeps code concise, simple, and verified, and it reports what it checked.

## What it contains

- Skills: upstream's skill text, with its Cursor mechanics rewritten for Orca. Each appears as `/orca-pstack:<name>` on Claude Code and Antigravity, `$orca-pstack:<name>` on Codex, and by its bare name, such as `poteto-mode`, on OpenCode, whose skills have no namespace.
- Agents: `poteto-agent`, `comment-sicko`, and the two thermo-nuclear reviewers, each read by path in an Orca worker's spec.
- A session-start hook that tells Orca chats when to enter `poteto-mode`. If it can parse any current role lines, it shows them with the sheet's defaults and budget. It stays silent outside Orca, in T3 Code, in OpenCode subagents, and when the sheet says `session hook: off`.
- Local scripts for starting and cleaning up Orca workers, watching pull requests, checking plans, and auditing worktrees.

## Data handling

orca-pstack has no server or telemetry. Anything its skills ask your agent to read, including session transcripts, goes to your model provider. Scripts run locally, and PR tools use your GitHub CLI login.

## Links

- [Install and setup](https://github.com/chhoumann/orca-pstack#readme)
- [Issues and support](https://github.com/chhoumann/orca-pstack/issues)
- [Security policy](https://github.com/chhoumann/orca-pstack/blob/main/SECURITY.md)

## License

MIT. Original pstack © 2026 Lauren Tan; imported cursor-team-kit and thermos skills © 2026 Cursor; Orca modifications © 2026 Christian Bager Bach Houmann. See [NOTICE.md](https://github.com/chhoumann/orca-pstack/blob/main/NOTICE.md).
