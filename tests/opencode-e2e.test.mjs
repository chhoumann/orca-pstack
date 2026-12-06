// The installer and the plugin against the real OpenCode CLI, in a throwaway
// HOME with only node, bun, and opencode on PATH beyond /usr/bin and /bin, so
// the installer skips every other target. OpenCode talks to a stand-in
// provider served here, which records each request, so a test reads the exact
// system prompt and skill list a session sends. OpenCode fetches the
// provider's npm package on its first run, so this needs the network. It runs
// when ORCA_PSTACK_E2E=1:
//
//   ORCA_PSTACK_E2E=1 GIT_CONFIG_GLOBAL=/dev/null bun test tests/opencode-e2e.test.mjs --timeout 300000
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { resolveCli } from "../tools/install/common.mjs";

const repoRoot = fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");
const ROUTING = "You have orca-pstack, pstack for Orca.";
const ORCA_CHAT = { ORCA_AGENT_SESSION_ID: "orca-pstack-e2e", ORCA_STRUCTURED_SESSION: "1", T3CODE_TELEMETRY_ENABLED: "false" };
const enabled = process.env.ORCA_PSTACK_E2E === "1";

let root;
let home;
let env;
let server;
let requests = [];
// The tool call the provider answers a session's first request with, if any.
let toolCall = null;

// An OpenAI-compatible provider that records each request body and streams a
// reply: `toolCall` for a request that offers tools and has no tool result
// yet, and "OK" otherwise.
function serve() {
  const chunk = (delta, finish = null) =>
    `data: ${JSON.stringify({ id: "e2e", object: "chat.completion.chunk", created: 0, model: "echo", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
  return Bun.serve({
    port: 0,
    async fetch(req) {
      const body = await req.json();
      requests.push(body);
      const call = toolCall && body.tools?.length && !body.messages.some((m) => m.role === "tool");
      const reply = call
        ? chunk({ role: "assistant", tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: toolCall.name, arguments: JSON.stringify(toolCall.arguments) } }] }) +
          chunk({}, "tool_calls")
        : chunk({ role: "assistant", content: "OK" }) + chunk({}, "stop");
      return new Response(`${reply}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
    },
  });
}

function run(bin, args, extra = {}) {
  return new Promise((done) => {
    const child = spawn(bin, args, { cwd: root, env: { ...env, ...extra }, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => done({ code, out }));
  });
}

// One `opencode run` turn, and what it sent: the skills `opencode debug skill`
// lists, and the system text of each request that offered tools.
async function session(extra = {}) {
  requests = [];
  const turn = await run("opencode", ["run", "Reply with exactly: OK"], extra);
  expect(turn.code, turn.out).toBe(0);
  const listed = await run("opencode", ["debug", "skill"], extra);
  const system = (body) => body.messages.filter((m) => m.role === "system").map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content))).join("\n");
  return {
    skills: JSON.parse(listed.out).map((s) => ({ name: s.name, location: s.location })),
    systems: requests.filter((body) => body.tools?.length).map(system),
    requests,
  };
}

const copy = () => join(home, ".config/opencode/orca-pstack");
const sheet = () => join(home, ".config/orca-pstack/models.md");

describe.skipIf(!enabled)("OpenCode, end to end", () => {
  beforeAll(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), "orca-pstack-opencode-e2e-")));
    home = join(root, "home");
    const bin = join(root, "bin");
    mkdirSync(bin, { recursive: true });
    const opencode = resolveCli("opencode");
    if (!opencode) throw new Error("ORCA_PSTACK_E2E=1 needs the opencode CLI on PATH");
    for (const [name, path] of Object.entries({ node: resolveCli("node"), bun: process.execPath, opencode })) symlinkSync(path, join(bin, name));
    env = {
      PATH: `${bin}:/usr/bin:/bin`,
      HOME: home,
      XDG_CONFIG_HOME: join(home, ".config"),
      XDG_DATA_HOME: join(home, ".local/share"),
      XDG_CACHE_HOME: join(home, ".cache"),
      XDG_STATE_HOME: join(home, ".local/state"),
      OPENCODE_DISABLE_AUTOUPDATE: "true",
    };
    server = serve();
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

  test("an Orca session lists the copy's skills, and its system prompt carries the routing text", async () => {
    const { skills, systems } = await session(ORCA_CHAT);
    expect(skills).toContainEqual({ name: "poteto-mode", location: join(copy(), "skills/poteto-mode/SKILL.md") });
    expect(systems.length).toBeGreaterThan(0);
    for (const text of systems) {
      expect(text).toContain(ROUTING);
      expect(text).toContain("<name>poteto-mode</name>");
    }
  });

  test("a plain session and an Orca session a T3 marker claims get neither the skills nor the text", async () => {
    for (const extra of [{}, { ...ORCA_CHAT, T3CODE_THREAD_ID: "thread-1" }]) {
      const { skills, systems } = await session(extra);
      expect(skills.filter((s) => s.location.startsWith(copy()))).toEqual([]);
      for (const text of systems) expect(text).not.toContain(ROUTING);
    }
  });

  test("the sheet's role lines follow the text, and an off sheet keeps only the skills", async () => {
    mkdirSync(join(home, ".config/orca-pstack"), { recursive: true });
    writeFileSync(sheet(), "# defaults: 1\nbug-fix: opencode/opencode/big-pickle\n");
    for (const text of (await session(ORCA_CHAT)).systems) expect(text).toContain(`Model sheet (${sheet()}):\n# defaults: 1\nbug-fix: opencode/opencode/big-pickle\n`);
    writeFileSync(sheet(), "session hook: off\n");
    const off = await session(ORCA_CHAT);
    expect(off.skills.map((s) => s.name)).toContain("poteto-mode");
    for (const text of off.systems) expect(text).not.toContain(ROUTING);
    rmSync(sheet());
  });

  // poteto-mode derives <plugin root> and scripts/fanout from the skill's base directory.
  test("the skill tool loads poteto-mode from the copy and names the copy as its base directory", async () => {
    toolCall = { name: "skill", arguments: { name: "poteto-mode" } };
    try {
      const { requests: sent } = await session(ORCA_CHAT);
      const result = sent.flatMap((body) => body.messages).find((m) => m.role === "tool");
      expect(result.content).toContain(`Base directory for this skill: ${join(copy(), "skills/poteto-mode")}`);
    } finally {
      toolCall = null;
    }
  });
});
