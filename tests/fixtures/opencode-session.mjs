// Runs hooks/opencode.mjs as OpenCode does: loads the plugin once, hands its
// config hook the merged config, then asks its system transform for each
// request's system prompt. Prints { hooks, skillPaths, systems }, with one
// list of appended texts per request.
//
//   bun opencode-session.mjs <plugin module> <config JSON> <steps JSON>
//
// A step is { session: <id> }, one request in that session, or
// { sheet: <text> }, which writes the machine's sheet before the next request.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

const [module, configJson, stepsJson] = process.argv.slice(2);
const { OrcaPstack } = await import(pathToFileURL(module).href);
const hooks = await OrcaPstack({});
const config = JSON.parse(configJson);
await hooks.config?.(config);
const systems = [];
for (const step of JSON.parse(stepsJson)) {
  if ("sheet" in step) {
    const sheet = join(process.env.HOME, ".config/orca-pstack/models.md");
    mkdirSync(dirname(sheet), { recursive: true });
    writeFileSync(sheet, step.sheet);
    continue;
  }
  const output = { system: ["You are opencode."] };
  await hooks["experimental.chat.system.transform"]?.({ sessionID: step.session, model: {} }, output);
  systems.push(output.system.slice(1));
}
console.log(JSON.stringify({ hooks: Object.keys(hooks), skillPaths: config.skills?.paths ?? null, systems }));
