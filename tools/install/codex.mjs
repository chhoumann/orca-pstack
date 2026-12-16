// Codex: the marketplace plugin in one CODEX_HOME, off in config.toml, and
// trust for its hook. Orca's own Codex homes link ~/.codex/plugins and copy
// config.toml at each Codex launch, but keep a hook trust they already hold,
// so the installer trusts the hook in each of them as well (install/orca.mjs).
// T3 Code runs ~/.codex too, so the plugin stays off in config.toml and Orca's Codex
// arguments turn it on per launch with -c (docs/SPIKES.md C2). Codex lists a
// plugin's hooks only while it is on, so the installer and doctor talk to an
// app-server started with that same override.
//
// Codex runs a plugin hook only once `hooks.state."<key>".trusted_hash` in
// config.toml matches the hook's entry. Its TUI asks for that trust, but
// `codex app-server`, which Orca's chats run, never does. So the installer trusts the
// hook the way the TUI does, through the app-server, with the hash Codex
// reports, on every install and update, once its hooks file is the one
// tools/frozen-hooks.json pins.
//
// Codex 0.164 and later tie that trust to every file in the plugin, so a
// release that Codex's own marketplace auto-upgrade installs turns the hook
// off. So the installer pins a Git marketplace to this release's tag, and only
// the installer, which trusts the hook again, moves it. The hash Codex
// reports covers whatever files the home holds, so the installer writes it
// only once those files match the release: the --source folder for a local
// marketplace, and for a Git one the release's tag, which the installer
// fetches itself, outside every Codex home.
import { spawn } from "node:child_process";
import { closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { hookDigest, PLUGIN } from "../plugin.mjs";
import {
  check,
  childEnv,
  codexSource,
  installHint,
  keptNewer,
  launch,
  MARKETPLACE,
  marketplaceCheck,
  neutralCwd,
  newerFix,
  newerThan,
  PLUGIN_ID,
  pluginIntact,
  runCli,
  sameNameChecks,
  sameNameSkill,
  shellWord,
  treeDiff,
  trustedOnly,
  updated,
} from "./common.mjs";

// The override Orca's Codex arguments pass, which turns the plugin on for one
// launch only. The key is unquoted: Codex keeps the quotes of a quoted key.
export const ENABLE_ARGS = ["-c", `plugins.${PLUGIN_ID}.enabled=true`];

// The plugin's own setting in config.toml, which the override leaves alone.
async function configured(server) {
  const { layers } = await server.request("config/read", { includeLayers: true });
  const user = layers.find((layer) => layer.name.type === "user");
  return { user, enabled: user?.config?.plugins?.[PLUGIN_ID]?.enabled, t3: user?.config?.plugins?.["t3-pstack@t3-pstack"]?.enabled === true };
}

// Off in config.toml, so plain Codex and T3 Code never load it.
async function turnOff(server, trusted) {
  const { user, enabled } = await configured(server);
  if (enabled === false) return [];
  if (!trustedOnly(marketplaceSources(user.config), trusted)) throw new Error("unverified Codex marketplace");
  await server.request("config/value/write", {
    keyPath: "plugins",
    mergeStrategy: "upsert",
    value: { [PLUGIN_ID]: { enabled: false } },
    expectedVersion: user.version,
  });
  return ["turned it off in config.toml, so only Orca's Codex arguments turn it on"];
}

// Whether t3-pstack is on in this home, so Orca's Codex arguments must turn it off.
export const t3PstackInCodex = (home) => existsSync(home.dir) && withServer(home, async (server) => (await configured(server)).t3);

// A JSON-RPC client over `codex app-server` stdio.
export class AppServer {
  static async start(home, args = []) {
    const server = new AppServer(home, args);
    await server.request("initialize", { clientInfo: { name: "orca-pstack-installer", version: "1" } });
    server.proc.stdin.write(JSON.stringify({ method: "initialized" }) + "\n");
    return server;
  }

  constructor(home, args) {
    const run = launch(home.bin, [...args, "app-server"]);
    this.proc = spawn(run.file, run.args, {
      ...run.options,
      cwd: neutralCwd(),
      env: childEnv({ CODEX_HOME: home.dir }),
      stdio: ["pipe", "pipe", "ignore"],
    });
    this.nextId = 0;
    this.pending = new Map();
    this.notifications = [];
    const failAll = (err) => {
      for (const { reject } of this.pending.values()) reject(err);
      this.pending.clear();
    };
    this.proc.on("error", failAll);
    this.proc.stdin.on("error", failAll);
    this.proc.on("exit", (code) => failAll(new Error(`codex app-server exited with ${code}`)));
    // A marketplace list can span thousands of reads. Search only the new
    // chunk and join the pieces once, when the line ends.
    const parts = [];
    // Decoded as a stream, so a character whose bytes two reads split stays whole.
    this.proc.stdout.setEncoding("utf8");
    this.proc.stdout.on("data", (chunk) => {
      let start = 0;
      let newline;
      while ((newline = chunk.indexOf("\n", start)) >= 0) {
        parts.push(chunk.slice(start, newline));
        const line = parts.join("").trim();
        parts.length = 0;
        start = newline + 1;
        let message;
        try {
          message = line ? JSON.parse(line) : {};
        } catch {
          // Not quoted: the line could hold anything the server printed.
          failAll(new Error("codex app-server printed a line that is not JSON-RPC"));
          this.close();
          return;
        }
        if (message.method) this.notifications.push(message);
        const waiter = this.pending.get(message.id);
        if (!waiter || message.method) continue;
        this.pending.delete(message.id);
        if (message.error) waiter.reject(new Error(`${waiter.method}: ${JSON.stringify(message.error)}`));
        else waiter.resolve(message.result);
      }
      if (start < chunk.length) parts.push(chunk.slice(start));
    });
  }

  // A request waits for its reply however long Codex takes: plugin/list reads
  // every marketplace first, which took 56 and 83 seconds on a host with large
  // ones. A server that exits fails every request still waiting.
  request(method, params) {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.proc.stdin.write(JSON.stringify({ id, method, params }) + "\n");
    });
  }

  // On Windows the process may be cmd.exe running npm's shim, and killing it
  // leaves the server it started; closing stdin ends that server too.
  close() {
    this.proc.stdin.end();
    this.proc.kill();
  }
}

async function withServer(home, use, args = []) {
  const server = await AppServer.start(home, args);
  try {
    return await use(server);
  } finally {
    server.close();
  }
}

// Codex keeps one cache directory per installed version and removes the old
// one when it installs another.
export const cacheDir = (dir) => join(dir, "plugins/cache", MARKETPLACE, PLUGIN_ID.split("@")[0]);
function installedVersions(dir) {
  const cache = cacheDir(dir);
  return existsSync(cache) ? readdirSync(cache).filter((name) => !name.startsWith(".")) : [];
}

const marketplaceSources = (config) => (config.marketplaces?.[MARKETPLACE] ? [codexSource(config.marketplaces[MARKETPLACE])] : []);

// Signed in to ChatGPT, Codex adds OpenAI's remote plugin catalog to a plugin
// list that names no marketplace kinds, and on Codex 0.177.1 that reply took
// 60 to 178 seconds. The orca-pstack marketplace is local, a directory or a
// clone that Codex keeps in the home.
async function pluginState(server, dir, skills) {
  const { config } = await server.request("config/read", {});
  const { marketplaces = [] } = await server.request("plugin/list", { marketplaceKinds: ["local"] });
  const plugin = marketplaces.flatMap((m) => m.plugins ?? []).find((p) => p.id === PLUGIN_ID);
  const versions = installedVersions(dir);
  return {
    marketplace: config.marketplaces?.[MARKETPLACE],
    sources: marketplaceSources(config),
    installed: plugin?.installed === true,
    enabled: plugin?.enabled === true,
    versions,
    intact: versions.length === 1 && pluginIntact(join(cacheDir(dir), versions[0]), ".codex-plugin/plugin.json", skills),
  };
}

async function pluginHooks(server) {
  const { data } = await server.request("hooks/list", {});
  return data.flatMap((entry) => entry.hooks).filter((hook) => hook.pluginId === PLUGIN_ID);
}

// Codex trusts a plugin hook with a hash of every file in the plugin. When it
// cannot hash them, as with a symlink in the plugin, it lists no hook and
// says why in a warning that names the plugin's real path.
async function pluginHookWarnings(server, dir) {
  if (!existsSync(cacheDir(dir))) return [];
  const cache = realpathSync(cacheDir(dir));
  const { data } = await server.request("hooks/list", {});
  return data.flatMap((entry) => entry.warnings ?? []).filter((warning) => warning.includes(cache));
}

// A file's text, read once without following a symlink, or null when it is a
// symlink or not a regular file.
function readRegularFile(path) {
  if (!lstatSync(path, { throwIfNoEntry: false })?.isFile()) return null;
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    return fstatSync(fd).isFile() ? readFileSync(fd, "utf8") : null;
  } finally {
    closeSync(fd);
  }
}

// The listed hook is an entry of the hooks file the Codex manifest names, read
// at the pinned digest. Codex hashes the file when it lists it, so the listed
// event, matcher, and command must be an entry of that text, with the plugin
// root for ${CLAUDE_PLUGIN_ROOT}, or the hash Codex reports is of other text.
function isPinned(hook, pin) {
  const unix = (path) => path.replaceAll("\\", "/");
  if (!unix(hook.sourcePath).endsWith(`/${pin.path}`)) return false;
  const text = readRegularFile(hook.sourcePath);
  if (text === null || hookDigest(text) !== pin.sha256) return false;
  const root = hook.sourcePath.slice(0, -pin.path.length - 1);
  const entries = Object.entries(JSON.parse(text).hooks).flatMap(([event, groups]) =>
    groups.flatMap((group) => group.hooks.map((entry) => ({ event, matcher: group.matcher ?? null, entry }))),
  );
  // A function, so a `$'` or `$&` in the path is not a replacement pattern.
  const expand = (line) => unix(line.replaceAll("${CLAUDE_PLUGIN_ROOT}", () => root));
  return entries.some(
    ({ event, matcher, entry }) =>
      event[0].toLowerCase() + event.slice(1) === hook.eventName &&
      matcher === hook.matcher &&
      [entry.command, entry.commandWindows].some((line) => line !== undefined && expand(line) === unix(hook.command)),
  );
}

// Why `codex plugin add` runs: a first install, an update, or a cache with
// missing files. Null when the home is already at `version`. A plugin that
// is off under Orca's override, as an admin's managed config can make it,
// gets no step, since `codex plugin add` writes config.toml, which ranks
// below the override.
function codexStep(state, version) {
  if (!state.installed) return "install";
  if (state.versions.length && state.versions.join() !== version) return "update";
  if (!state.intact) return "repair";
  return null;
}

// The release a home's hook trust is bound to, read outside every Codex home:
// the --source plugin for a local marketplace, which Codex reads in place, or
// the plugin at the release's tag of a Git marketplace's source, fetched once
// per run.
let fetched;
function releaseTree(marketplace, tag, pluginRoot) {
  if (marketplace.source_type === "local") return pluginRoot;
  if (!fetched) {
    fetched = { dir: mkdtempSync(join(tmpdir(), "orca-pstack-release-")), trees: new Map() };
    process.on("exit", () => rmSync(fetched.dir, { recursive: true, force: true }));
  }
  const key = `${tag} ${marketplace.source}`;
  if (!fetched.trees.has(key)) {
    const clone = join(fetched.dir, String(fetched.trees.size));
    runCli("git", ["clone", "--quiet", "--depth", "1", "--branch", tag, "--", marketplace.source, clone]);
    fetched.trees.set(key, join(clone, PLUGIN));
  }
  return fetched.trees.get(key);
}

// Codex always enables a plugin it adds. Stage on the cache filesystem so
// even an interrupted add cannot enable the user's standalone sessions.
function stage(home, tag, release) {
  const cache = cacheDir(home.dir);
  mkdirSync(dirname(cache), { recursive: true });
  const dir = mkdtempSync(join(dirname(cache), ".install-"));
  const plugin = (...args) => runCli(home.bin, ["plugin", ...args], { CODEX_HOME: dir });
  try {
    plugin("marketplace", "add", dirname(dirname(release)));
    plugin("add", PLUGIN_ID);
    const version = tag.slice(1);
    if (installedVersions(dir).join() !== version || treeDiff(join(cacheDir(dir), version), release)) {
      throw new Error(`staged Codex plugin differs from ${tag}`);
    }
    if (lstatSync(cache, { throwIfNoEntry: false })) renameSync(cache, join(dir, "previous"));
    renameSync(cacheDir(dir), cache);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function installCodex(home, context) {
  const steps = [];
  try {
    await converge(home, context, steps);
  } catch (err) {
    // What ran before the failure stays done, so the report keeps it.
    throw Object.assign(err, { steps });
  }
  return steps;
}

async function converge(home, { source, trusted, version, skills, codexHook, pluginRoot, allowDowngrade = false }, steps) {
  const plugin = (...args) => runCli(home.bin, ["plugin", ...args], { CODEX_HOME: home.dir });
  const state = () => withServer(home, (server) => pluginState(server, home.dir, skills));
  mkdirSync(home.dir, { recursive: true });
  let before = await state();
  if (!before.sources.length) {
    plugin("marketplace", "add", source.arg);
    steps.push(`added the ${MARKETPLACE} marketplace from ${source.arg}`);
    before = await state();
  }
  // Nothing installs from a marketplace of another source; doctor names it.
  if (!trustedOnly(before.sources, trusted)) return;
  const tag = `v${version}`;
  // A home pinned to a newer release's tag stays there, as a newer copy does.
  // An unpinned home that Codex moved to a newer commit of main is no release,
  // so it still gets this release's pin.
  if (pinnedNewer(before.marketplace, version) && !allowDowngrade) {
    steps.push(keptNewer(before.marketplace.ref.replace(/^v/, ""), version));
    return;
  }
  const git = before.marketplace.source_type === "git";
  if (git && before.marketplace.ref !== tag) {
    const pin = await pinMarketplace(home, trusted, tag, () => plugin("marketplace", "upgrade", MARKETPLACE));
    steps.push(...pin.steps);
    // Without its tag there is no release to install, nor to bind a trust to.
    if (!pin.held) return;
  }
  steps.push(...(await withServer(home, (server) => turnOff(server, trusted))));
  const step = codexStep(before, version);
  if (step) {
    stage(home, tag, releaseTree(before.marketplace, tag, pluginRoot));
    const after = installedVersions(home.dir).join(", ");
    steps.push(
      {
        install: `installed ${after}`,
        update: updated(before.versions.join(", "), after, version),
        repair: `reinstalled ${after}, whose files were missing`,
      }[step],
    );
  }
  const verify = () => {
    const cache = join(cacheDir(home.dir), version);
    const diff = treeDiff(cache, releaseTree(before.marketplace, tag, pluginRoot));
    if (!diff) return;
    const codex = `CODEX_HOME=${shellWord(home.dir)} codex plugin`;
    throw new Error(
      `${join(cache, diff)} is not the ${tag} release's, so the installer trusts no hook in this plugin; ` +
        `remove it with \`${codex} remove ${PLUGIN_ID}\` and its marketplace with \`${codex} marketplace remove ${MARKETPLACE}\`, then rerun the installer`,
    );
  };
  steps.push(...(await withServer(home, (server) => trustHooks(server, trusted, codexHook, verify), ENABLE_ARGS)));
}

// Codex's auto-upgrade moves a Git marketplace only when the hash `git
// ls-remote` reports for its ref differs from the commit it installed, so a
// lightweight tag, as each release's is, holds it. The ref is written before
// `upgrade` makes Codex fetch it, so an app-server that starts in between,
// such as the installer's own, fetches the tag too. A source without the tag,
// such as a fork that never pushed it, gets its old ref back, and the home
// stays as it was.
async function pinMarketplace(home, trusted, tag, upgrade) {
  const keyPath = `marketplaces.${MARKETPLACE}.ref`;
  const pinned = await withServer(home, async (server) => {
    const { config, layers } = await server.request("config/read", { includeLayers: true });
    if (!trustedOnly(marketplaceSources(config), trusted)) return null;
    const user = layers.find((layer) => layer.name.type === "user");
    const written = await server.request("config/value/write", { keyPath, value: tag, mergeStrategy: "replace", expectedVersion: user.version });
    return { was: config.marketplaces[MARKETPLACE].ref ?? null, version: written.version };
  });
  if (!pinned) return { steps: [], held: false };
  try {
    upgrade();
  } catch (err) {
    await withServer(home, (server) =>
      server.request("config/value/write", { keyPath, value: pinned.was, mergeStrategy: "replace", expectedVersion: pinned.version }),
    );
    const stays = pinned.was ? `on ${pinned.was}` : "unpinned";
    return {
      steps: [`Codex could not fetch ${tag}, so the marketplace stays ${stays}, and nothing from it was installed or trusted (${err.message.split("\n")[0]})`],
      held: false,
    };
  }
  return { steps: [`pinned the marketplace to ${tag} (was ${pinned.was ?? "unpinned"})`], held: true };
}

// Whether a Git marketplace is pinned to a release tag newer than `version`.
const pinnedNewer = (marketplace, version) => /^v\d/.test(marketplace?.ref ?? "") && newerThan(marketplace.ref, version);

// A local directory is read in place and has no tag to pin.
export function pinCheck(marketplace, tag, hint) {
  if (marketplace?.source_type === "local") return check("marketplace pin", true, "none, since a local directory has no tag");
  const ref = marketplace?.ref;
  if (ref && newerThan(ref, tag)) return check("marketplace pin", false, `${ref}, newer than this installer's ${tag}`, newerFix(ref.replace(/^v/, "")), true);
  return check("marketplace pin", ref === tag, !marketplace ? "no marketplace" : ref === tag ? tag : `${ref ?? "none"}, expected ${tag}`, hint);
}

// Doctor's app-server runs with Orca's override, so an installed plugin that
// is still off is off in a config layer above it, such as an admin's
// managed_config.toml, which the installer never writes.
export const loadsCheck = ({ installed, enabled }, hint) =>
  check(
    "loads with Orca's override",
    enabled,
    enabled ? "yes" : "no",
    installed
      ? "a Codex config above Orca's override, such as an admin-managed /etc/codex/managed_config.toml, turns it off, " +
          `and rerunning the installer cannot change that; turn plugins."${PLUGIN_ID}" on there, or ask its admin to`
      : hint,
  );

// One app-server session checks the marketplace source, lists the hooks, and
// writes the trust. The write names the config version the source check read,
// so Codex refuses it when config.toml changed in between. A config write
// also makes Codex read the hooks files again, so the listing after it shows
// a hooks file that changed since the check, and then the trust is taken
// back. `upsert`: `replace` would drop the user's other trusted hooks. An
// entry from any other hooks file stays untrusted, and doctor names it.
// `verify` throws unless the plugin's files are the release's. It runs once
// Codex has listed a hook to trust, or none, before the write, and the
// listing after the write must show the same hash, so the files Codex hashed
// are the files `verify` read.
async function trustHooks(server, trusted, pin, verify) {
  const { config, layers } = await server.request("config/read", { includeLayers: true });
  if (!trustedOnly(marketplaceSources(config), trusted)) return [];
  const user = layers.find((layer) => layer.name.type === "user");
  const hooks = await pluginHooks(server);
  if (!hooks.length || hooks.some((h) => h.trustStatus !== "trusted")) verify();
  const pending = hooks.filter((h) => (h.trustStatus === "untrusted" || h.trustStatus === "modified") && isPinned(h, pin));
  if (!pending.length) return [];
  const written = Object.fromEntries(pending.map((h) => [h.key, { trusted_hash: h.currentHash }]));
  await server.request("config/value/write", { keyPath: "hooks.state", mergeStrategy: "upsert", value: written, expectedVersion: user.version });
  // Each trust as Codex stored it, which splits the hash it lists in two.
  const stored = (await userLayer(server)).config.hooks?.state ?? {};
  let kept = false;
  try {
    const listed = new Map((await pluginHooks(server)).map((h) => [h.key, h]));
    const now = (h) => listed.get(h.key) ?? {};
    const same = (h) => now(h).command === h.command && now(h).currentHash === h.currentHash;
    const failed = pending.filter((h) => now(h).trustStatus !== "trusted" || !same(h));
    if (failed.length) {
      const status = (h) => `${h.key} ${now(h).trustStatus ?? "unlisted"}${same(h) ? "" : " with another entry"}`;
      throw new Error(`Codex lists ${failed.map(status).join(", ")} after the trust write, so the installer took that trust back`);
    }
    kept = true;
  } finally {
    if (!kept) await takeBack(server, Object.keys(written), stored, user.config.hooks?.state ?? {});
  }
  return pending.map((h) => `trusted hook ${h.key} (was ${h.trustStatus})`);
}

const userLayer = async (server) => (await server.request("config/read", { includeLayers: true })).layers.find((layer) => layer.name.type === "user");

// Each of `keys` goes back to what `before` held for it, while config.toml
// still holds the trust this run stored there. Any other entry, such as one
// the user approved in the meantime, stays, and a config.toml that changes
// after this read refuses the write.
async function takeBack(server, keys, stored, before) {
  const user = await userLayer(server);
  const state = { ...user.config.hooks?.state };
  for (const key of keys) {
    if (JSON.stringify(state[key]) !== JSON.stringify(stored[key])) continue;
    if (before[key]) state[key] = before[key];
    else delete state[key];
  }
  const value = Object.keys(state).length ? state : null;
  await server.request("config/value/write", { keyPath: "hooks.state", mergeStrategy: "replace", value, expectedVersion: user.version });
}

// A managed override can differ from the user layer in config.toml.
async function standalone(server, skills) {
  const { config } = await server.request("config/read", {});
  const listed = (await server.request("skills/list", { cwds: [neutralCwd()] })).data.flatMap((entry) => entry.skills);
  const named = listed.map((s) => ({ path: s.path, kind: sameNameSkill(s.name, s.path, skills) })).filter((s) => s.kind);
  const active = config.plugins?.[PLUGIN_ID]?.enabled || listed.some((s) => s.name.startsWith("orca-pstack:")) || (await pluginHooks(server)).length;
  return { config, active, named };
}

// Codex refuses to start on a CODEX_HOME that does not exist, as on a machine
// where Codex never ran, so doctor reads such a home as not installed.
export async function doctorCodex(home, { source, trusted, version, skills, codexHook }) {
  const hint = installHint(source);
  if (!existsSync(home.dir)) return [check("installed", false, `not installed, since ${home.dir} does not exist`, hint)];
  const { active, named } = await withServer(home, (server) => standalone(server, skills));
  return withServer(home, async (server) => {
    const state = await pluginState(server, home.dir, skills);
    const { enabled: inConfig } = await configured(server);
    const hooks = await pluginHooks(server);
    const warnings = hooks.length ? [] : await pluginHookWarnings(server, home.dir);
    const installed = state.versions.join(", ");
    const good = (h) => h.trustStatus === "trusted" && isPinned(h, codexHook);
    const newer = pinnedNewer(state.marketplace, version);
    return [
      marketplaceCheck(state.sources, { source, trusted }, `remove it with \`CODEX_HOME=${shellWord(home.dir)} codex plugin marketplace remove ${MARKETPLACE}\``),
      pinCheck(state.marketplace, `v${version}`, hint),
      newer
        ? check("installed", false, `${installed}, newer than this installer's ${version}`, newerFix(state.marketplace.ref.replace(/^v/, "")), true)
        : check(
            "installed",
            state.installed && installed === version && state.intact,
            !state.installed
              ? "not installed"
              : state.versions.length && installed !== version
                ? `${installed}, expected ${version}`
                : state.intact
                  ? installed
                  : `its files in ${join(cacheDir(home.dir), installed)} are missing`,
            hint,
          ),
      check(
        "off in config.toml",
        inConfig === false,
        inConfig === false ? "yes, Orca's Codex arguments turn it on" : `no, plain Codex and T3 Code would load it too (enabled = ${inConfig ?? "unset"})`,
        hint,
      ),
      ...(inConfig === false && active ? [check("standalone", false, "plain Codex loads orca-pstack", "check managed Codex settings")] : []),
      loadsCheck(state, hint),
      check(
        "session-start hook trusted",
        hooks.length > 0 && hooks.every(good),
        hooks.length
          ? hooks.map((h) => `${h.key} ${h.trustStatus}${isPinned(h, codexHook) ? "" : `, not from the ${codexHook.path} this release pins`}`).join("; ")
          : ["no orca-pstack hook listed", ...warnings.map((warning) => `Codex: ${warning}`)].join("; "),
        hooks.some((h) => h.trustStatus === "modified")
          ? `${hint}; Codex 0.164 and later turn the hook off whenever the plugin's files change, as each update does`
          : hint,
      ),
      ...sameNameChecks(named, "Codex loads them beside the plugin's"),
    ];
  }, ENABLE_ARGS);
}

// Codex keeps approval after plugin removal. Leave the user's other hook
// settings alone, even when cleaning up an earlier disable on update.
async function removeTrust(server, hook, steps) {
  const user = await userLayer(server);
  const { trusted_hash, trusted_content_hash, ...settings } = user.config.hooks?.state?.[hook] ?? {};
  if (!trusted_hash && !trusted_content_hash) return;
  await server.request("config/value/write", {
    keyPath: `hooks.state.${JSON.stringify(hook)}`,
    mergeStrategy: "replace",
    value: Object.keys(settings).length ? settings : null,
    expectedVersion: user.version,
  });
  steps.push(`removed trust for ${hook}`);
}

export async function offCodex(home, { trusted, write, hint, skills, codexHook }, steps) {
  if (!existsSync(home.dir)) return [];
  const registered = (config) => config.plugins?.[PLUGIN_ID] || existsSync(cacheDir(home.dir));
  const git = (config) => config.marketplaces?.[MARKETPLACE]?.source_type === "git";
  if (write) {
    const { config } = await withServer(home, (server) => server.request("config/read", {}));
    const plugin = (...args) => runCli(home.bin, ["plugin", ...args], { CODEX_HOME: home.dir });
    // Retire the Git source first so a refresh under Orca's override cannot
    // restore the cache. Listing a missing snapshot would need a network.
    const verified = trustedOnly(marketplaceSources(config), trusted);
    if (git(config) && verified) {
      plugin("marketplace", "remove", MARKETPLACE);
      steps.push(`removed the ${MARKETPLACE} marketplace`);
    }
    if (registered(config)) {
      plugin("remove", PLUGIN_ID);
      steps.push(`removed ${PLUGIN_ID}`);
    }
    if (git(config) && !verified) throw new Error(`unverified marketplace in ${home.dir}, check its source before removing it`);
  }
  const { config, active, named } = await withServer(home, async (server) => {
    if (write) await removeTrust(server, `${PLUGIN_ID}:${codexHook.path}:session_start:0:0`, steps);
    return standalone(server, skills);
  });
  const absent = !active && !registered(config) && !git(config);
  return [
    check("Codex off", absent, absent ? "no plugin skills or hooks" : `${home.dir} can still load ${PLUGIN_ID}`, hint),
    ...sameNameChecks(named, "Codex loads them outside the plugin"),
  ];
}
