// Every test's time limit, preloaded by bunfig.toml for CI and a local run
// alike. It is there so a test that hangs fails naming itself, instead of
// holding the job until GitHub stops it. The slowest test in 35 CI runs on
// 2026-12-11 took 13.1 s (the first CLI launch on Windows) and 4.5 s on
// Linux, so two minutes, nine times the slowest, is reached only by a hang.
// bun's own default, 5 s, is below the Windows figure. A file whose tests run
// longer sets its own.
import { setDefaultTimeout } from "bun:test";

setDefaultTimeout(120_000);
