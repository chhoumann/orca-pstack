# Contributing

Thanks for helping out. This repo is a **port**, not an original work: the skills tree tracks [Lauren Tan's pstack](https://github.com/cursor/plugins/tree/main/pstack) and is synced forward from it. That one fact shapes most of what follows.

[CONTEXT.md](CONTEXT.md) is the glossary for the terms below.

## The sync boundary

Upstream owns the skill text. This port owns the rewrite of upstream's Cursor mechanics into their Orca form, and the Orca behavior it adds on top, each with a stated reason. Each lives in one of two places:

- **Substitutions.** [`tools/substitutions.json`](tools/substitutions.json) rewrites each upstream sentence that names a Cursor mechanism: the `Task` tool, `subagent_type`, model slugs, the `pstack-models.mdc` rule, cloud agents, `/loop`, Cursor paths. Most Orca behavior the port adds, such as the dispatch ledger and the policy rules from pstack-claude, is an anchored insert: a rule whose pattern is an upstream sentence and whose replacement keeps that sentence and appends the Orca text. A substitution leaves upstream's later edits elsewhere in the file mechanical, so the port prefers it to a fork. Each rule's `rationale` names why it exists. The rules started as t3-pstack 2.8.0's, with every T3 mechanism rewritten into its Orca form.
- **Forks.** [`tools/forks.json`](tools/forks.json) declares each file the port keeps in its own form, with a `kind`, a one-sentence `why`, the `since` release, and an `upstream` status. Today that is setup-pstack, which writes the Orca model sheet, the hook points of the watch-pr settle overlay and the watch-pr fixes from Michael Denyer's pstack-claude, the poteto-mode scripts' bootstrap, which installs their dependencies outside the installed plugin, and the worktree audit, which fixes [cursor/plugins#449](https://github.com/cursor/plugins/issues/449). Every upstream change to a forked file needs a person to merge it, so a fork is the last resort.

The port also owns files upstream does not have: the plugin manifests, the session-start hooks with their host gate and routing text, `models.json`, the sheet checker `orca-sheet.mjs`, the model detection `detect-models.mjs`, `fanout`, and the watch-pr settle overlay (`settle.ts`). The sync lists them as port-only.

Before changing a file under `plugins/pstack/skills` or `plugins/pstack/agents`, work out which kind of change it is:

- **Fixing the Orca form.** A rewritten sentence that resolves wrong on Orca, or a Cursor mechanism a rule missed. Change or add the rule in `tools/substitutions.json`, then regenerate (below). Never edit a derived file by hand, because the sync check fails on it.
- **Changing what a skill does.** New steps, a different workflow, reworded guidance. That belongs upstream. The port adds behavior only where Orca needs it, as an anchored insert with a reason, or as a declared fork when no insert can carry it.

### Running a sync

```shell
bun tools/sync.mjs <component> <upstream-sha> [--dry-run] [--bootstrap] [--clone <dir>]
```

`tools/upstream.json` pins the upstream SHA per component (`pstack`, the seven carried `cursor-team-kit` skills, and `thermos`) and lists the upstream paths the port excludes. The tool derives each upstream file into its port form: the substitutions in order, then `deriveOrca` in `tools/derive-orca.mjs`, which sets a skill's or agent's `name` to its directory or file name, drops Cursor-only frontmatter keys, drops `disable-model-invocation` from `poteto-mode` alone, and stamps the regions rendered from `models.json`. Then it compares old upstream, new upstream, and the port's copy: a file only upstream changed is written, a file only the port changed is a fork, and a file both changed is merged with `git merge-file`, with a conflict written as git's markers.

A rule matches a literal `pattern` or a `regex`, optionally only in files whose upstream-relative path matches `files`, and carries a literal `replacement` and a `rationale`. Rules run in order, each on the output of the ones before it, so a pattern goes above any shorter pattern it contains, and the tool fails on a rule in the reverse order. A run fails, and writes nothing, on any of these:

- a denylist term in a derived file, which needs a new rule or a rewritten sentence;
- a fork, a merge, or a conflict on a path `tools/forks.json` does not declare;
- a rule that matches nothing in the derived trees, because upstream reworded the sentence it anchored on and the Orca text it carried would silently disappear;
- a binary file that differs three ways, or a port path that collides with an upstream one;
- a symlink at an upstream path on either side, at the component's directory, or at a directory above either, because the sync never follows or writes one.

`--dry-run` reports without writing. At the pinned SHA it prints the ownership map: each fork with its changed lines, and the port-only files. CI runs it for every component, so a hand edit to a derived file or an undeclared fork fails the pull request. `--bootstrap` regenerates a component from upstream at a SHA without a merge, keeping each declared fork, which is how 0.1.0 built the tree from upstream and how a damaged tree recovers. `--clone` reads upstream from a local clone.

After a sync, write the `CHANGES.md` entry from the printed report, then run the generator and the tests.

## Before you open a PR

Install the root dependencies with [Bun](https://bun.sh) (CI runs 1.5.0), then run the generator and the tests:

```shell
bun install --frozen-lockfile
GIT_CONFIG_NOSYSTEM=1 bun tools/generate.mjs
GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null bun test tests/
```

`GIT_CONFIG_NOSYSTEM=1` keeps a system credential helper, such as Homebrew's osxkeychain, from stalling the generator's fetch of `origin/main`. With no helper the fetch fails at once, and the frozen-hooks check compares with the `origin/main` fetched before and says so. In a clone of a fork, `origin/main` is your fork's `main`, so sync it with this repository's first.

The generator stamps `VERSION` into the Claude Code manifest, the Codex and Antigravity manifests, the marketplace entry, and `package.json`. It renders each model-consuming skill's Models section and setup-pstack's sheet block from `plugins/pstack/models.json`, lists the plugin's agents in the Claude Code manifest, and copies the license and notice files into the installed plugin. It checks each skill's frontmatter, every local Markdown link in the skills tree (CI's link check covers the other Markdown files), the plugin layout, agent frontmatter, the Codex marketplace, the Claude Code and Codex hooks files against their pins in `tools/frozen-hooks.json`, and Devin's hooks file, the plugin root's `hooks.json`. The Antigravity hooks file is not in the plugin, because the installer writes it into its copy for the platform it runs on, and `tests/session-hook.test.mjs` runs it. Antigravity and Devin trust no hook by hash, so neither hooks file has a pin. OpenCode has no hooks file: its plugin, `hooks/opencode.mjs`, runs `session-start.sh`, and `tests/session-hook.test.mjs` runs the plugin. CI runs `bun tools/generate.mjs --check`, which writes no file and fails naming each generated file that is stale or orphaned, so commit the generator's output. `.pre-commit-config.yaml` runs the same check before each commit once you run `prek install` (or `pre-commit install`).

Change model defaults in `models.json`, never in a skill body. A role names a tier (`default`, `fast`, `panel`, or `judges`), and each tier holds Orca entries in the grammar `orca-sheet.mjs` checks. `panel` and `judges` are lists, and each must span two model families. A role may carry an `alias`, the label a sheet written before upstream renamed the role still uses. When upstream drops a role, move its label to `retired`, so the checker and `doctor` pass the line a released sheet still carries.

Run the installer tests below in a checkout without `plugins/pstack/skills/poteto-mode/scripts/node_modules`. The tests use this checkout as `--source`, and the installer refuses the symlinks Bun creates inside the plugin. Run the script checks in a separate checkout if you need both.

If you touched `plugins/pstack/skills/poteto-mode/scripts/`:

```shell
cd plugins/pstack/skills/poteto-mode/scripts
bun install --frozen-lockfile
bun run typecheck
GIT_CONFIG_GLOBAL=/dev/null bun test watch-pr
bunx prettier@3.6.2 --check watch-pr/settle.ts watch-pr/settle.test.ts watch-pr/verdicts.test.ts
```

Upstream's scripts are not Prettier output, so the format check covers the port's own TypeScript only.

If you touched the installer (`tools/install.mjs` or `tools/install/`), also run its end-to-end test, which CI runs too, against the Codex release its `install-e2e` job pins. It needs the `codex` CLI and, for its watch-pr case, the network, runs in a throwaway `HOME` and `CODEX_HOME`, and takes about a minute and a half:

```shell
ORCA_PSTACK_E2E=1 GIT_CONFIG_GLOBAL=/dev/null bun test tests/install-e2e.test.mjs
```

The tests clear the environment themselves. When you run the installer by hand with a throwaway `HOME` and `CODEX_HOME`, also unset `ORCA_USER_DATA_PATH`, which Orca sets in its chats and terminals, and `XDG_CONFIG_HOME`, because the installer follows either one to Orca's real Codex home and changes the plugin there.

If you touched the OpenCode target or `hooks/opencode.mjs`, also run OpenCode's end-to-end test. It needs the `opencode` CLI and the network, runs real OpenCode sessions in a throwaway `HOME` against a stand-in provider it serves, and takes about a minute and a half:

```shell
ORCA_PSTACK_E2E=1 GIT_CONFIG_GLOBAL=/dev/null bun test tests/opencode-e2e.test.mjs
```

If you touched a workflow, audit it before pushing:

```shell
uvx zizmor@1.29.0 --persona pedantic --min-severity low --collect all -- .
```

## Pull requests from a fork

CI runs every check on a pull request from a fork. No job needs a secret, and each job's token can only read. GitHub holds a first-time contributor's run until a maintainer approves it. CI does not run OpenCode's end-to-end test above, so a PR that touches the OpenCode target names the run and what it printed.

## Things that will fail CI

- **A hand edit to a derived file.** The fork check runs `tools/sync.mjs --dry-run` at each pin. Change the rule that produced the text instead, or declare a fork.
- **A substitution that no longer matches upstream.** Update it to upstream's current sentence or delete it.
- **`disable-model-invocation` on `poteto-mode`.** The session-start hook invokes it by name, and the flag makes the Skill tool refuse that.
- **A root `plugins/pstack/plugin.json`.** Codex reads a plugin with upstream's Agent Plugins manifest as an Agent Plugin and truncates each injected SKILL.md to 8,000 bytes, which cuts `poteto-mode` off mid-file. `tools/upstream.json` excludes the file.
- **A changed hooks file.** The installer trusts a Codex hook only when its hooks file matches the digest `tools/frozen-hooks.json` pins for it, so a change to `hooks/hooks.json` or `hooks/codex-hooks.json` without a new pin leaves the hook untrusted in every Codex home. When an entry must change, pin its new digest with `changedIn` set to the release, and tell users to rerun the installer in that release's `CHANGES.md` entry. Codex hashes every file in the plugin, so every release needs the rerun the README asks for, not only one that changes a hooks file. The check fetches `origin/main`, which each release is tagged from, and compares each hooks file with it, so a file that differs from main's needs a `VERSION` newer than main's and a `changedIn` that names it. The fetch means the check needs the network.
- **Stale generated output, or a missing `CHANGES.md` heading for `VERSION`.**
- **An unresolved sync conflict marker** anywhere under `plugins/pstack`.
- **A missing or escaping local Markdown link.**
- **A shell script that fails shellcheck**, **an action pinned to a tag**, **a workflow that fails `actionlint`**, **a Markdown correctness error**, or **a broken relative link** in any Markdown file.

## Dependency updates

Dependabot keeps the pinned action SHAs current. The vendored scripts' one runtime dependency (`commander`) follows upstream's pin and moves with `tools/sync.mjs`. `osv-scanner` scans every `bun.lock` weekly. The root `bun.lock` pins `typebox`, which the generator uses to check the hooks files, and `fast-check`, which the statechart tests import. Upstream installs fast-check in CI without a lockfile, so when the statechart scripts' `package.json` moves its version, move the root pin with it.

## Releasing

Each Codex home installs the release's tag, so a skill fix merged without a version bump never reaches Codex. For Claude Code, Antigravity, and OpenCode, a plain `npx -y github:chhoumann/orca-pstack update` copies the plugin from `main`. Between releases those agents can hold text Codex lacks. The installer leaves unmarked copies alone and keeps newer versions unless you pass `--allow-downgrade`.

Edit the root `VERSION` file, add a `CHANGES.md` entry under a `## <version> - <title>` heading, and update the README's pinned installer command. Run `bun tools/generate.mjs` to stamp the manifests. Once `VERSION` changes, CI checks the heading, the README tag, and the generated files. Nothing in CI asks for the bump itself, so a reviewer checks that a change to the installed plugin carries one.

Versions follow semantic versioning, and each sync of Lauren's pstack is its own release. A patch release carries fixes and reworded text, whether Lauren's or the port's. A minor release adds a skill, a capability, or a harness. A major release is for a change the user must act on, such as rerunning the installer or editing the model sheet. When a release spans more than one kind, the largest wins. The `CHANGES.md` entry of a sync names the pstack version it moves to. Each release gets a `v<version>` tag and a GitHub release whose notes are its `CHANGES.md` entry. Make the tag a lightweight one, as `git tag v<version>` makes without `-a`, `-s`, or `tag.gpgSign`, and push it as soon as the release merges. The installer pins each Codex home's marketplace to it, and until it exists, `update` leaves each Codex home on the ref it had and installs and trusts nothing there. Codex compares the hash that `git ls-remote` reports for the tag with the commit it installed, and for an annotated tag they never match, so every Codex start would clone the marketplace and reinstall the plugin again.

## Commit and PR style

- Title a commit and a PR `type(scope): subject`, as in `fix(install): ...` or `docs(readme): ...`.
- Explain what changed and why. The diff already shows how.
- One concern per PR.
- Claim only what you verified, and name the check.

## Reporting bugs

Open an issue with what `npx -y github:chhoumann/orca-pstack doctor` prints when run from your home folder, which names the installed orca-pstack version for each agent; the Orca version (`orca --version` in an Orca terminal, or `orca-ide --version` from a plain terminal on Linux); the agent (Claude Code, Codex, Antigravity, or OpenCode) and its `--version`; your operating system; and the steps that reproduce it. An issue is public, so read that output before you paste it: doctor leaves credentials out of each URL it prints, but it prints paths on your machine, and a failed check can quote an agent CLI's error as it was.
