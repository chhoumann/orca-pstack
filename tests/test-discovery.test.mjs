// A bare `bun test` at the repository root must load the same files as CI's
// `bun test tests/`. The vendored poteto-mode scripts import packages that
// only their own `bun install` provides, so loading them from the root fails
// until some earlier run has installed them.
import { afterAll, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const scratch = mkdtempSync(join(tmpdir(), "test-discovery-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

// The files a run loads, by the JUnit report's one suite per file.
function loadedFiles(name, ...paths) {
  const report = join(scratch, `${name}.xml`);
  const result = spawnSync(
    process.execPath,
    ["test", "--test-name-pattern", "^pstack-no-such-test$", "--reporter=junit", `--reporter-outfile=${report}`, ...paths],
    { cwd: repoRoot, encoding: "utf8" },
  );
  expect(result.status, result.stdout + result.stderr).toBe(0);
  return [...new Set([...readFileSync(report, "utf8").matchAll(/<testsuite name="[^"]*" file="([^"]+)"/g)].map((m) => m[1]))].sort();
}

test("a bare bun test at the root loads the same files as bun test tests/", () => {
  const bare = loadedFiles("bare");

  expect(bare).toContain("tests/test-discovery.test.mjs");
  expect(bare).toEqual(loadedFiles("tests", "tests/"));
});
