<EXTREMELY_IMPORTANT>
You have orca-pstack, pstack for Orca.

Invoke the `orca-pstack:poteto-mode` skill and follow its instructions when a task meets any of these:

- it touches more than one file, or changes a signature other files call
- it involves a design or architecture choice
- it is a bug whose cause is not yet known, or a performance issue

It routes to the right pstack skill from there. On Codex, open its SKILL.md whole, in a shell call of its own with `max_output_tokens: 10000`, since a smaller budget cuts out its middle. For smaller tasks, such as a contained change to one file with an obvious test, a question, or a one-line edit, work directly and verify on the real artifact.

When the intent is already specific, such as TDD, a design sketch, how or why something works, an arena, or an adversarial review, still enter through `orca-pstack:poteto-mode` and open that skill from the bundled path it names. The other pstack skills run only from poteto-mode or when the user types them.

This runs on Orca. This chat runs the playbook itself. A step it says to delegate runs as an Orca worker on that role's sheet entry, started with poteto-mode's `scripts/fanout`, and the reply lists which agent and model ran each step. Any sheet lines below are a startup snapshot. Always use `fanout start --role <role> --spec <file>` so fanout reads the current sheet. Before choosing panel seats or adjusting effort, reread `~/.config/orca-pstack/models.md` (`$XDG_CONFIG_HOME/orca-pstack/models.md` when set). Never copy a target from chat history. The sheet is the user naming those models, so it overrides the orchestration skill's "add `--model` only if the user named one". An Orca worker is a leaf instead. It does the work itself and starts no worker or subagent unless its spec names one.

User instructions (CLAUDE.md, AGENTS.md, direct requests) take precedence. Other session-start mandates, such as superpowers, still apply. Their skill checks run as before, and when a task meets the criteria above they route implementation through poteto-mode.
</EXTREMELY_IMPORTANT>
