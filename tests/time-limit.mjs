// Bun 1.4.4 resets setDefaultTimeout between files, so each suite that
// waits on slow process starts sets it itself. A preload only covers the
// first file. In 35 CI runs on 2026-12-11 the first CLI launch on Windows
// took up to 13.1 s. Two minutes allows nine such starts before treating a
// test as hung. Bun's 5 s default has cut off even one PowerShell start.
export const PROCESS_TEST_TIMEOUT = 120_000;
