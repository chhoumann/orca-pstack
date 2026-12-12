// `codex`, with an attacker who changes files once, at one point of an
// app-server session, to reproduce a Codex home that changes while the
// installer trusts the hook. CODEX_ATTACK names a JSON file
// `{ "at": "<point>", "files": { "<path>": "<text>" }, "appends": { "<path>": "<text>" }, "links": { "<path>": "<target>" } }`.
// A point is `before <method>`, when the installer's request reaches this
// proxy, or `after <method>`, before Codex's reply reaches the installer.
// `files` writes each path's text, `appends` adds the text to the end of each
// path, and `links` replaces each path with a symlink to its target. The plan is deleted when the attack fires.
// REAL_CODEX is the codex this runs. The installer starts the app server as
// `codex -c <override> app-server`, so `app-server` is the last argument.
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";

const args = process.argv.slice(2);
const real = process.env.REAL_CODEX;
if (args.at(-1) !== "app-server") process.exit(spawnSync(real, args, { stdio: "inherit" }).status ?? 1);

function attack(point) {
  const plan = process.env.CODEX_ATTACK;
  if (!plan || !existsSync(plan)) return;
  const { at, files = {}, appends = {}, links = {} } = JSON.parse(readFileSync(plan, "utf8"));
  if (at !== point) return;
  rmSync(plan);
  for (const [path, text] of Object.entries(files)) writeFileSync(path, text);
  for (const [path, text] of Object.entries(appends)) appendFileSync(path, text);
  for (const [path, target] of Object.entries(links)) {
    rmSync(path, { force: true });
    symlinkSync(target, path);
  }
}

const server = spawn(real, args, { stdio: ["pipe", "pipe", "inherit"] });
const methods = new Map();
createInterface({ input: process.stdin })
  .on("line", (line) => {
    const message = line.trim() ? JSON.parse(line) : {};
    if (message.method && message.id !== undefined) {
      methods.set(message.id, message.method);
      if (message.params?.keyPath === "hooks.state") attack("before trust");
      attack(`before ${message.method}`);
    }
    server.stdin.write(`${line}\n`);
  })
  .on("close", () => server.stdin.end());
createInterface({ input: server.stdout }).on("line", (line) => {
  const message = line.trim() ? JSON.parse(line) : {};
  if (!message.method && methods.has(message.id)) attack(`after ${methods.get(message.id)}`);
  process.stdout.write(`${line}\n`);
});
server.on("exit", (code) => process.exit(code ?? 1));
