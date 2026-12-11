// `codex` as a signed-in ChatGPT account runs it. Signed in, Codex adds
// OpenAI's remote plugin catalog to every `plugin/list` whose
// `marketplaceKinds` does not limit it to local marketplaces, and on Codex
// 0.177.1 that reply took 60 to 178 seconds and held 20,973 plugins in 83 MB.
// This runs the real codex, $REAL_CODEX, and passes every message through,
// except such a `plugin/list`, which a signed-out home cannot otherwise show:
// it appends the request to $REMOTE_LISTS and answers it with an error at once.
import { spawn } from "node:child_process";
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

const args = process.argv.slice(2);
const codex = spawn(process.env.REAL_CODEX, args, { stdio: [args.includes("app-server") ? "pipe" : "inherit", "pipe", "inherit"] });
const end = () => codex.kill();
process.on("SIGTERM", end);
process.on("exit", end);
codex.on("exit", (code) => process.exit(code ?? 1));

if (!args.includes("app-server")) {
  codex.stdout.pipe(process.stdout);
} else {
  createInterface({ input: process.stdin }).on("line", (line) => {
    const message = JSON.parse(line || "{}");
    const kinds = message.params?.marketplaceKinds;
    if (message.method === "plugin/list" && !(kinds?.length && kinds.every((kind) => kind === "local"))) {
      appendFileSync(process.env.REMOTE_LISTS, line + "\n");
      process.stdout.write(JSON.stringify({ id: message.id, error: { code: -32000, message: "signed in, this would wait minutes on the remote plugin catalog" } }) + "\n");
      return;
    }
    codex.stdin.write(line + "\n");
  });
  process.stdin.on("end", () => codex.stdin.end());
  // Line by line, so a refusal written above never lands inside one of codex's lines.
  createInterface({ input: codex.stdout }).on("line", (line) => process.stdout.write(line + "\n"));
}
