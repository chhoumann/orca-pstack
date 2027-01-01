// What the installer's targets share: the plugin's ids, the marketplace
// sources it trusts, the CLI runner, and the shape of a doctor check.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { accessSync, constants, existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { basename, delimiter, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";

export const PLUGIN_ID = "orca-pstack@orca-pstack";
export { MARKETPLACE } from "../plugin.mjs";
export const HOME_REPO = "chhoumann/orca-pstack";

// `~`, `~/` and `~\` expand as a shell expands them, the way t3-pstack did
// for T3 (provider-core pathExpansion.ts). `~user` does not.
export const expandHome = (path, home) => (path === "~" ? home : /^~[/\\]/.test(path) ? join(home, path.slice(2)) : path);

// The home folder of the account itself, whatever HOME or USERPROFILE says.
// userInfo() throws for a user with no account entry, as a container can run.
export function accountHome() {
  try {
    return userInfo().homedir;
  } catch {
    return undefined;
  }
}

// A path with its links resolved, also where its last folders do not exist
// yet. `native` gives Windows and macOS paths the case the disk has.
function realPath(path) {
  try {
    return realpathSync.native(path);
  } catch {
    const parent = dirname(path);
    return parent === path ? path : join(realPath(parent), basename(path));
  }
}

// Whether a run on `home` may use a folder that no flag named. On the
// account's own home, every one. On any other, such as a test's throwaway
// HOME, only those inside it, because ORCA_USER_DATA_PATH, CODEX_HOME, and
// XDG_CONFIG_HOME still lead an Orca chat's run to the account's real folders.
export function ownFolders(home, account) {
  const root = realPath(resolve(home));
  if (!account || realPath(account) === root) return () => true;
  return (path) => {
    const rel = relative(root, realPath(path));
    return rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
  };
}

// A JSON file's text without the UTF-8 byte-order mark that PowerShell writes
// and JSON.parse rejects.
export const readJsonText = (path) => readFileSync(path, "utf8").replace(/^\uFEFF/, "");

// JSON.parse's message quotes the text around the fault, which can hold a token.
export function readJson(path) {
  try {
    return JSON.parse(readJsonText(path));
  } catch (err) {
    throw err instanceof SyntaxError ? new Error(`${path}: invalid JSON`) : err;
  }
}

// A marketplace source as `{ key, label }`. The key is the same however the
// source is written: a GitHub repository by its lowercased `owner/repo`, a
// directory by its real path. Only HTTPS and SSH URLs name a GitHub
// repository, since anyone on the network path can answer a cleartext
// http:// fetch.
const GITHUB_URL = /^(?:https:\/\/|ssh:\/\/git@|git@)github\.com[/:]([^/]+\/[^/]+?)(?:\.git)?\/?$/i;
const github = (repo) => ({ key: `github:${repo.toLowerCase()}`, label: repo, repo });
const gitUrl = (url) => (GITHUB_URL.test(url) ? { ...github(url.match(GITHUB_URL)[1]), label: url } : { key: `git:${url}`, label: url });
const directory = (path) => ({ key: `local:${existsSync(path) ? realpathSync(path) : resolve(path)}`, label: path });

// The GitHub repository npx fetched this installer from, so a fork's own
// `npx -y github:<owner>/orca-pstack` installs from that fork with no --source.
// npx writes the spec it was given to the package.json two levels above the
// package, at <npm cache>/_npx/<hash>/node_modules/orca-pstack: a GitHub
// shorthand, or a Git URL such as git+https://github.com/<owner>/<repo>.git.
const GITHUB_SPEC = /^(?:github:)?([A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9._-]+?)(?:\.git)?(?:#.*)?$/;
export function npxOrigin(packageRoot) {
  const root = resolve(packageRoot);
  if (basename(dirname(root)) !== "node_modules") return undefined;
  let spec;
  try {
    spec = JSON.parse(readFileSync(join(root, "..", "..", "package.json"), "utf8")).dependencies?.["orca-pstack"];
  } catch {
    return undefined;
  }
  if (typeof spec !== "string") return undefined;
  return spec.match(GITHUB_SPEC)?.[1] ?? spec.replace(/^git\+/, "").replace(/#.*$/, "").match(GITHUB_URL)?.[1];
}

// `--source`, read as both CLIs read it: `owner/repo` is GitHub, a URL or
// `user@host:path` is Git, and anything else is a directory, which must exist.
export function parseSource(text, home) {
  if (/^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9._-]+$/.test(text)) return { ...github(text), arg: text };
  if (/^[a-z][a-z0-9+.-]*:\/\/|^[^/\\\s]+@[^/\\\s]+:/i.test(text)) return { ...gitUrl(text), arg: text };
  const path = resolve(expandHome(text, home));
  if (!existsSync(path)) throw new Error(`--source ${text}: not owner/repo, a Git URL, or an existing directory`);
  return { ...directory(path), arg: path, local: path };
}

// A word of a POSIX shell command: as it is when the shell reads it back as
// itself, else in single quotes, so a path with a space, or a label from a
// config file, is one argument and never more of the command.
export const shellWord = (text) => (/^[\w@%+=:,./-]+$/.test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`);

// The command that reruns this install from `source`. A GitHub source is a
// copy of this repository, so its own installer converges on its version.
export function installHint(source, command = "install") {
  if (source.key === github(HOME_REPO).key) return `rerun \`npx -y github:${HOME_REPO} ${command}\``;
  return `rerun \`npx -y github:${source.repo ?? HOME_REPO} ${command} --source ${shellWord(source.arg)}\``;
}

// The source a Codex home records for a marketplace. A kind the installer
// never adds keys to itself, so it never matches.
export function codexSource(entry) {
  if (entry.source_type === "git") return gitUrl(entry.source);
  if (entry.source_type === "local") return directory(entry.source);
  return { key: JSON.stringify(entry), label: JSON.stringify(entry) };
}

// A home installs only from a marketplace whose every source is trusted.
export const trustedOnly = (sources, trusted) => sources.length > 0 && sources.every((s) => trusted.has(s.key));

// The marketplace check both doctors run. A marketplace named orca-pstack from
// any source but the trusted ones is not installed from, nor its hook trusted.
// One from chhoumann/orca-pstack, on a run whose --source names another, is
// still installed from, and the check warns that the run did not switch it.
export function marketplaceCheck(sources, { source, trusted }, remove) {
  const hint = installHint(source);
  if (!sources.length) return check("marketplace", false, "none", hint);
  const labels = [...new Set(sources.map((s) => s.label))].join(", ");
  const foreign = sources.filter((s) => !trusted.has(s.key));
  if (foreign.length) {
    return check(
      "marketplace",
      false,
      `${labels}, which is neither ${HOME_REPO} nor --source`,
      `if you trust it, rerun with --source ${shellWord(foreign[0].label)}; otherwise ${remove}, then ${hint}`,
    );
  }
  const elsewhere = !sources.some((s) => s.key === source.key);
  return check(
    "marketplace",
    !elsewhere,
    elsewhere ? `${labels}, not --source ${source.label}` : labels,
    `to install from ${source.label}, ${remove}, then ${hint}`,
    elsewhere,
  );
}

// A skill outside the plugin that has a plugin skill's name: "copy" when its
// SKILL.md matches the plugin's, line ends aside, else "other", such as a copy
// from an older release or in upstream's Cursor form, or the user's own skill.
export function sameNameSkill(name, skillFile, skills) {
  if (!skills.has(name) || !existsSync(skillFile)) return undefined;
  const lf = (text) => text.replaceAll("\r\n", "\n");
  return lf(readFileSync(skillFile, "utf8")) === lf(skills.get(name)) ? "copy" : "other";
}

// Each `<dir>/<name>/SKILL.md` that has a plugin skill's name, as
// `{ path, kind }`, for an agent that reads plain skills from `dirs`.
export const sameNameSkills = (dirs, skills) =>
  dirs.flatMap((dir) =>
    [...skills.keys()].flatMap((name) => {
      const path = join(dir, name, "SKILL.md");
      const kind = sameNameSkill(name, path, skills);
      return kind ? [{ path, kind }] : [];
    }),
  );

// An agent loads a same-name skill beside the plugin's, or OpenCode 2 in its
// place. A plain copy fails, since it also loads outside Orca. Another version
// only warns, since it can be the user's own.
export function sameNameChecks(found, effect) {
  const plain = found.filter((s) => s.kind === "copy").map((s) => s.path);
  const others = found.filter((s) => s.kind === "other").map((s) => s.path);
  return [
    check("no plain copies of plugin skills", plain.length === 0, plain.length ? plain.join(", ") : "none", "delete these copies; the plugin ships the same skills"),
    ...(others.length
      ? [
          check(
            "same-name skills",
            false,
            `${others.join(", ")} share a plugin skill's name, not its SKILL.md`,
            `delete each old copy of an orca-pstack skill, and rename your own; ${effect}`,
            true,
          ),
        ]
      : []),
  ];
}

// Each entry under `root` as `{ path, stat }`, with its path relative to
// `root`, in sorted order, a folder before what it holds. A link is listed,
// never followed.
export function* walk(root, dir = "") {
  for (const name of readdirSync(join(root, dir)).sort()) {
    const path = join(dir, name);
    const stat = lstatSync(join(root, path));
    yield { path, stat };
    if (stat.isDirectory()) yield* walk(root, path);
  }
}

// The first path, in sorted order, at which folder `a` differs from folder
// `b`: an entry only one holds, or one whose kind, owner execute bit, or bytes
// differ. Null when they match. A link or a special file differs from
// everything. `extra` maps a path in `a` to the text it holds in place of
// what `b` has there, if anything.
export function treeDiff(a, b, extra = {}) {
  const entries = (root) => new Map([...walk(root)].map(({ path, stat }) => [path, stat]));
  const [left, right] = [entries(a), entries(b)];
  const texts = new Map(Object.entries(extra).map(([path, text]) => [join(path), text]));
  for (const path of [...new Set([...left.keys(), ...right.keys(), ...texts.keys()])].sort()) {
    const [x, y] = [left.get(path), right.get(path)];
    const same = texts.has(path)
      ? x?.isFile() && readFileSync(join(a, path), "utf8") === texts.get(path)
      : x &&
        y &&
        (x.isDirectory()
          ? y.isDirectory()
          : x.isFile() && y.isFile() && (x.mode & 0o100) === (y.mode & 0o100) && readFileSync(join(a, path)).equals(readFileSync(join(b, path))));
    if (!same) return path;
  }
  return null;
}

// An install whose recorded version still has its files: the manifest and
// each skill's SKILL.md.
export const pluginIntact = (root, manifest, skills) =>
  existsSync(join(root, manifest)) && [...skills.keys()].every((name) => existsSync(join(root, "skills", name, "SKILL.md")));

// Every CLI runs from an empty directory. Claude Code reads `<cwd>/.claude`
// as project settings, and from the home folder that is the main home's
// settings.json, so the user's own working directory could leak into the
// home being installed.
let neutral;
export function neutralCwd() {
  if (!neutral) {
    neutral = mkdtempSync(join(tmpdir(), "orca-pstack-"));
    process.on("exit", () => rmSync(neutral, { recursive: true, force: true }));
  }
  return neutral;
}

// PATH without the folders a project can put on it. npx run inside a project
// adds the node_modules/.bin of that folder and of each folder above it, and
// a relative entry resolves against the folder npx ran in, so the agent CLIs
// the installer starts, and the programs they start, come only from the
// user's own folders.
const userPath = () => (process.env.PATH ?? "").split(delimiter).filter((dir) => isAbsolute(dir) && !/[\\/]node_modules[\\/]\.bin[\\/]?$/.test(dir));

// The environment of every program the installer starts, on that PATH.
// Windows spells the key Path, and a second key would not replace it.
export function childEnv(extra = {}) {
  const key = Object.keys(process.env).find((name) => name.toUpperCase() === "PATH") ?? "PATH";
  return { ...process.env, [key]: userPath().join(delimiter), ...extra };
}

// A file that can run: a folder or a file without an execute bit on PATH is
// not the CLI. Windows runs a file by its extension.
function runnable(path) {
  try {
    if (!statSync(path).isFile()) return false;
    if (process.platform !== "win32") accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

// The file `bin` runs: `bin` itself when it is a path, else its first match
// on PATH. Windows, like cmd.exe, tries PATHEXT's extensions on a name that
// has none, and so skips the extensionless sh script npm installs beside a
// .cmd shim.
export function resolveCli(bin) {
  if (basename(bin) !== bin) return existsSync(bin) ? bin : undefined;
  const extensions = process.platform === "win32" && !extname(bin) ? (process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";") : [""];
  for (const dir of userPath()) {
    for (const ext of extensions) {
      if (runnable(join(dir, bin + ext))) return join(dir, bin + ext);
    }
  }
}

// Looked up rather than run: `codex --version` already writes into the
// default CODEX_HOME.
export const hasCli = (bin) => resolveCli(bin) !== undefined;

// cmd.exe's line for a .cmd or .bat file, as cross-spawn builds it. Each
// argument is quoted for the program's own parser, then every cmd.exe
// metacharacter is escaped twice: once for `cmd /c`, and once for the line in
// the script, such as npm's shim, that passes `%*` on.
const CMD_META = /([()\][%!^"`<>&|;, *?])/g;
function cmdLine(file, args) {
  const quote = (arg) =>
    `"${arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, "$1$1")}"`.replace(CMD_META, "^$1").replace(CMD_META, "^$1");
  return [file.replace(CMD_META, "^$1"), ...args.map(quote)].join(" ");
}

// How to start `bin`. Node starts a .cmd or .bat file only through cmd.exe,
// and an npm-installed `claude` or `codex` on Windows is one.
export function launch(bin, args) {
  const file = resolveCli(bin) ?? bin;
  if (process.platform !== "win32" || !/\.(cmd|bat)$/i.test(file)) return { file, args, options: {} };
  return {
    file: process.env.comspec || "cmd.exe",
    args: ["/d", "/s", "/c", `"${cmdLine(file, args)}"`],
    options: { windowsVerbatimArguments: true },
  };
}

// A command runs as long as the CLI takes, as an app-server request does:
// `codex plugin marketplace add` and `upgrade` clone over the network.
export function runCli(bin, args, env) {
  const run = launch(bin, args);
  try {
    return execFileSync(run.file, run.args, {
      ...run.options,
      cwd: neutralCwd(),
      env: childEnv(env),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (err) {
    throw new Error(`${bin} ${args.join(" ")}: ${(err.stderr || err.stdout || err.message).trim()}`);
  }
}

// A path beside `path` that nothing holds.
export const tempBeside = (path) => join(dirname(path), `.${basename(path)}.${randomUUID()}.orca-pstack.tmp`);

// An update step. A marketplace behind the installer, such as main before a
// release merges, leaves the version where it was.
export const updated = (from, to, version) => (from === to ? `the marketplace has no ${version}, so it stays at ${to}` : `updated ${from} to ${to}`);

// Whether release `a` is newer than release `b`, as dotted numbers.
export function newerThan(a, b) {
  const [x, y] = [a, b].map((v) => String(v).replace(/^v/, "").split(".").map(Number));
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  }
  return false;
}

// What install says when it keeps an install newer than itself, and doctor's
// fix for one. An older release's installer, such as one a sync job pins,
// replaced a newer install with no word (measured with 0.1.0's over 0.3.3).
export const keptNewer = (found, version) =>
  `kept ${found}, which is newer than this installer's ${version}; run v${found}'s installer, or rerun with --allow-downgrade`;
export const newerFix = (found) => `run v${found}'s installer, such as \`npx -y github:chhoumann/orca-pstack#v${found} doctor\``;

// A doctor check. `warn` marks one that never fails the run.
export const check = (name, ok, detail, fix, warn = false) => ({ name, ok, detail, ...(ok ? {} : { fix }), ...(warn && { warn }) });
