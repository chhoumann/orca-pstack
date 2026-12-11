// Runs hooks/opencode.mjs as one OpenCode process of the given major does
// (docs/OPENCODE.md), then asks for each request's system prompt, and prints
// { hooks, skillPaths, skills, systems }, with one list of appended texts per
// request.
//
//   OpenCode 1  calls `server` and hands its config hook the merged config. It
//               also calls `setup`, with `skill` but no `session` on the ctx.
//   OpenCode 2  calls only `setup`, whose ctx has `session` and `skill`, and
//               runs the session without a plugin whose `setup` throws.
//
//   bun opencode-session.mjs <plugin module> <1|2> <config JSON> <steps JSON>
//
// A step is { session: <id> }, one request in that session, with
// `parent: <id>` for a subagent's session, or { sheet: <text> }, which writes
// the machine's sheet before the next request. Each major's session lookup
// answers with the parent as OpenCode 1.19.6 and 2.5.1 do (docs/OPENCODE.md).
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

const [module, major, configJson, stepsJson] = process.argv.slice(2);
const { default: plugin } = await import(pathToFileURL(module).href);
const config = JSON.parse(configJson);
const steps = JSON.parse(stepsJson);
const parents = Object.fromEntries(steps.filter((step) => step.parent).map((step) => [step.session, step.parent]));
const session = (id) => ({ id, ...(parents[id] && { parentID: parents[id] }) });
const skills = [];
let hooks;
let transform;
if (major === "1") {
  hooks = await plugin.server({ client: { session: { get: async ({ path }) => ({ data: session(path.id) }) } } });
  await plugin.setup({ skill: { transform: () => Promise.reject(new Error("setup used ctx.skill on OpenCode 1")) } });
  await hooks.config?.(config);
  transform = hooks["experimental.chat.system.transform"];
} else {
  hooks = {};
  try {
    await plugin.setup({
      session: { hook: async (name, callback) => (hooks[name] = callback), get: async ({ sessionID }) => session(sessionID) },
      skill: { transform: async (edit) => edit({ add: (skill) => skills.push(skill) }) },
    });
  } catch (err) {
    hooks = {};
    skills.length = 0;
    console.error(`disabled plugin: ${err.message}`);
  }
  transform =
    hooks.context &&
    (async ({ sessionID }, output) => {
      const event = { sessionID, system: output.system.map((text) => ({ type: "text", text })), tools: {} };
      await hooks.context(event);
      output.system = event.system.map((part) => part.text);
    });
}
const systems = [];
for (const step of steps) {
  if ("sheet" in step) {
    const sheet = join(process.env.HOME, ".config/orca-pstack/models.md");
    mkdirSync(dirname(sheet), { recursive: true });
    writeFileSync(sheet, step.sheet);
    continue;
  }
  const output = { system: ["You are opencode."] };
  await transform?.({ sessionID: step.session, model: {} }, output);
  systems.push(output.system.slice(1));
}
console.log(JSON.stringify({ hooks: Object.keys(hooks), skillPaths: config.skills?.paths ?? null, skills, systems }));
