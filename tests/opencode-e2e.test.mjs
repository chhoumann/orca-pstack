// The installer and the plugin against each real OpenCode CLI on PATH, by the
// names Orca runs them under: `opencode`, and `opencode2` for OpenCode 2. Each
// runs in a throwaway HOME with only node, bun, and that CLI (as `opencode`)
// on PATH beyond /usr/bin and /bin, so the installer skips every other
// target. OpenCode talks to a stand-in provider served here, which records
// each request, so a test reads the exact system prompt and skill list a
// session sends. OpenCode fetches the provider's npm package on its first run,
// so this needs the network. It runs when ORCA_PSTACK_E2E=1:
//
//   ORCA_PSTACK_E2E=1 GIT_CONFIG_GLOBAL=/dev/null bun test tests/opencode-e2e.test.mjs
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { resolveCli } from "../tools/install/common.mjs";

const repoRoot = fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");
const ROUTING = "You have orca-pstack, pstack for Orca.";
const ORCA_CHAT = { ORCA_AGENT_SESSION_ID: "orca-pstack-e2e", ORCA_STRUCTURED_SESSION: "1", T3CODE_TELEMETRY_ENABLED: "false" };
const enabled = process.env.ORCA_PSTACK_E2E === "1";
// Each test's time limit, so a hung one fails naming itself. With OpenCode
// 1.19.6 and 2.5.1 the slowest test here took 70 s, the first session, which
// fetches the provider's npm package, and the file 104 s. Ten minutes, over
// eight times the slowest, is reached only by a hang.
setDefaultTimeout(600_000);

const CLIS = enabled
  ? ["opencode", "opencode2"].flatMap((name) => {
      const path = resolveCli(name);
      if (!path) return [];
      const version = spawnSync(path, ["--version"], { encoding: "utf8" }).stdout.match(/\d+\.\d+\.\d+/)[0];
      return [{ name, path, version, major: Number(version.split(".")[0]) }];
    })
  : [];

test.skipIf(!enabled)("ORCA_PSTACK_E2E=1 finds an OpenCode CLI on PATH", () => {
  expect(CLIS.map((cli) => cli.name)).not.toEqual([]);
});

// An OpenAI-compatible provider that records each request body and streams a
// reply: `state.toolCall` for a request that offers tools and has no tool
// result yet, and "OK" otherwise.
function serve(state) {
  const chunk = (delta, finish = null) =>
    `data: ${JSON.stringify({ id: "e2e", object: "chat.completion.chunk", created: 0, model: "echo", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
  return Bun.serve({
    port: 0,
    async fetch(req) {
      const body = await req.json();
      state.requests.push(body);
      const call = state.toolCall && body.tools?.length && !body.messages.some((m) => m.role === "tool");
      const reply = call
        ? chunk({ role: "assistant", tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: state.toolCall.name, arguments: JSON.stringify(state.toolCall.arguments) } }] }) +
          chunk({}, "tool_calls")
        : chunk({ role: "assistant", content: "OK" }) + chunk({}, "stop");
      return new Response(`${reply}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
    },
  });
}

const text = (content) => (typeof content === "string" ? content : JSON.stringify(content));
// A skill as the system prompt lists it: by <name> on OpenCode 1, by <id> on OpenCode 2.
const listed = (system, id) => new RegExp(`<(?:name|id)>${id}</(?:name|id)>`).test(system);

describe.each(CLIS.map((cli) => [cli.version, cli]))("OpenCode %s, end to end", (_, cli) => {
  let root;
  let home;
  let env;
  let server;
  const state = { requests: [], toolCall: null };
  const copy = () => join(home, ".local/share/orca-pstack/opencode");
  const orca = () => ({ ...ORCA_CHAT, OPENCODE_CONFIG: join(home, ".local/share/orca-pstack/opencode.json") });
  const sheet = () => join(home, ".config/orca-pstack/models.md");

  function run(args, extra = {}) {
    return new Promise((done) => {
      const child = spawn("opencode", args, { cwd: root, env: { ...env, ...extra }, stdio: ["ignore", "pipe", "pipe"] });
      let out = "";
      child.stdout.on("data", (d) => (out += d));
      child.stderr.on("data", (d) => (out += d));
      child.on("close", (code) => done({ code, out }));
    });
  }

  // One `opencode run` turn, and the system text of each request that offered
  // tools. OpenCode 2 runs on its own server, as Orca starts it, instead of the
  // background service.
  async function session(extra = {}) {
    state.requests = [];
    const turn = await run(["run", ...(cli.major >= 2 ? ["--standalone"] : []), "--model", "e2e/echo", "--print-logs", "Reply with exactly: OK"], extra);
    expect(turn.code, turn.out).toBe(0);
    expect(turn.out.match(/.*(?:failed to load plugin|disabled plugin).*/)?.[0] ?? "no plugin failed to load").toBe("no plugin failed to load");
    const system = (body) => body.messages.filter((m) => m.role === "system").map((m) => text(m.content)).join("\n");
    const systems = state.requests.filter((body) => body.tools?.length).map(system);
    // Every test reads these in a loop, which would pass on none.
    expect(systems.length, "requests that offered tools").toBeGreaterThan(0);
    return { systems, requests: state.requests, logs: turn.out };
  }

  beforeAll(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), `orca-pstack-${cli.name}-e2e-`)));
    home = join(root, "home");
    const bin = join(root, "bin");
    mkdirSync(bin, { recursive: true });
    for (const [name, path] of Object.entries({ node: resolveCli("node"), bun: process.execPath, opencode: cli.path })) symlinkSync(path, join(bin, name));
    env = {
      PATH: `${bin}:/usr/bin:/bin`,
      HOME: home,
      XDG_CONFIG_HOME: join(home, ".config"),
      XDG_DATA_HOME: join(home, ".local/share"),
      XDG_CACHE_HOME: join(home, ".cache"),
      XDG_STATE_HOME: join(home, ".local/state"),
      OPENCODE_DISABLE_AUTOUPDATE: "true",
    };
    server = serve(state);
    mkdirSync(join(home, ".config/opencode"), { recursive: true });
    const provider = { npm: "@ai-sdk/openai-compatible", options: { baseURL: `http://127.0.0.1:${server.port}/v1`, apiKey: "e2e" }, models: { echo: { tool_call: true } } };
    writeFileSync(join(home, ".config/opencode/opencode.json"), JSON.stringify({ autoupdate: false, share: "disabled", provider: { e2e: provider }, model: "e2e/echo", small_model: "e2e/echo" }));
    const r = spawnSync("node", [join(repoRoot, "tools/install.mjs"), "install", "--source", repoRoot, "--json"], { cwd: root, env, encoding: "utf8" });
    const row = JSON.parse(r.stdout).homes.find((h) => h.harness === "opencode");
    expect(row.checks.filter((c) => !c.ok)).toEqual([]);
  });

  afterAll(() => {
    server?.stop(true);
    if (root) rmSync(root, { recursive: true, force: true });
  });

  test("a standalone launch never imports the orca-pstack plugin", async () => {
    const { logs } = await session();
    const discovery = cli.major === 1 ? (await run(["debug", "config"])).out : logs;
    expect(discovery, "OpenCode loaded the global plugin").not.toContain("orca-pstack.js");
    expect(discovery).not.toContain("/orca-pstack/opencode");
  });

  // OpenCode refuses `orca-pstack:poteto-mode`, so the text names the skill bare.
  test("an Orca session lists poteto-mode, and its system prompt carries the routing text with the skill named bare", async () => {
    const { systems } = await session(orca());
    for (const system of systems) {
      expect(system).toContain(ROUTING);
      expect(system).toContain("Invoke the `poteto-mode` skill");
      expect(system).not.toContain("orca-pstack:poteto-mode");
      expect(listed(system, "poteto-mode")).toBe(true);
    }
  });

  // OpenCode 2's own loader hides a skill whose frontmatter sets
  // disable-model-invocation, and the plugin hands its skills over the same
  // way. OpenCode 1 lists every skill.
  test(`a skill marked disable-model-invocation is ${cli.major >= 2 ? "hidden from" : "listed for"} the model`, async () => {
    for (const system of (await session(orca())).systems) expect(listed(system, "principle-prove-it-works")).toBe(cli.major < 2);
  });

  test("a plain session and an Orca session a T3 marker claims get neither the skills nor the text", async () => {
    for (const extra of [{}, { ...orca(), T3CODE_THREAD_ID: "thread-1" }]) {
      for (const system of (await session(extra)).systems) {
        expect(system).not.toContain(ROUTING);
        expect(listed(system, "poteto-mode")).toBe(false);
      }
    }
  });

  test("the sheet's role lines follow the text, and an off sheet keeps only the skills", async () => {
    mkdirSync(join(home, ".config/orca-pstack"), { recursive: true });
    writeFileSync(sheet(), "# defaults: 1\nbug-fix: opencode/opencode/big-pickle\n");
    for (const system of (await session(orca())).systems) expect(system).toContain(`Model sheet (${sheet()}):\n# defaults: 1\nbug-fix: opencode/opencode/big-pickle\n`);
    writeFileSync(sheet(), "session hook: off\n");
    for (const system of (await session(orca())).systems) {
      expect(system).not.toContain(ROUTING);
      expect(listed(system, "poteto-mode")).toBe(true);
    }
    rmSync(sheet());
  });

  // Finder writes a .DS_Store into each folder it shows (docs/OPENCODE.md, V7).
  test("a .DS_Store in the copy's skills folder leaves the routing text and poteto-mode", async () => {
    const junk = join(copy(), "skills/.DS_Store");
    writeFileSync(junk, "");
    try {
      const { systems } = await session(orca());
      for (const system of systems) {
        expect(system).toContain(ROUTING);
        expect(listed(system, "poteto-mode")).toBe(true);
      }
    } finally {
      rmSync(junk);
    }
  });

  // poteto-mode derives <plugin root> and scripts/fanout from the skill's base directory.
  test("the skill tool loads poteto-mode from the copy and names the copy as its base directory", async () => {
    state.toolCall = { name: "skill", arguments: cli.major >= 2 ? { id: "poteto-mode" } : { name: "poteto-mode" } };
    try {
      const { requests } = await session(orca());
      const result = requests.flatMap((body) => body.messages).find((m) => m.role === "tool");
      expect(text(result.content)).toContain(`Base directory for this skill: ${join(copy(), "skills/poteto-mode")}`);
    } finally {
      state.toolCall = null;
    }
  });

  test("disable removes the skills and keeps the user's extra instructions", async () => {
    const file = orca().OPENCODE_CONFIG;
    const note = join(home, "notes.md");
    writeFileSync(note, "Keep this instruction when pstack is off.");
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file)), instructions: [note] }));
    const result = spawnSync("node", [join(repoRoot, "tools/install.mjs"), "disable"], { cwd: root, env });
    for (const system of (await session(orca())).systems) {
      expect(listed(system, "poteto-mode"), "OpenCode still offers pstack after disable").toBe(false);
      expect(system).not.toContain(ROUTING);
      expect(system).toContain("Keep this instruction when pstack is off.");
    }
    expect(result.status).toBe(0);
  });
});
