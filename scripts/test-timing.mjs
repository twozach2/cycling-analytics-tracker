#!/usr/bin/env node
// Test performance tracking: runs the node:test suite file-by-file with the TAP reporter
// and converts per-test durations into reports/test-timing.json plus a GITHUB_STEP_SUMMARY
// table, so slow tests are tracked over time instead of only pass/fail being visible.
// Per-file spawns give exact file attribution; the table reports the sum of in-process
// test durations (tsx startup overhead is recorded separately as wall clock).
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const testFiles = [...pkg.scripts.test.matchAll(/(tests\/[\w./-]+\.(?:ts|mjs))/g)].map((match) => match[1]);
if (!testFiles.length) {
  console.error("test-timing: no test files found in the package.json test script.");
  process.exit(1);
}

if (!existsSync("dist/index.html")) {
  console.log("test-timing: dist/ is missing (rendered HTML tests need it); building first...");
  const build = spawnSync("npm", ["run", "build"], { stdio: "inherit", shell: true });
  if (build.status !== 0) process.exit(build.status ?? 1);
}

const tapPath = "reports/test-events.tap";
mkdirSync("reports", { recursive: true });

// Parses one TAP stream: `ok 1 - name` / `not ok 2 - name` lines followed by an indented
// YAML block (duration_ms), plus the trailing `# tests/# pass/# fail` summary.
const parseTap = (tapFile) => {
  const entries = [];
  const summary = { tests: NaN, pass: NaN, fail: NaN };
  let current = null;
  const commit = () => {
    if (!current) return;
    entries.push(current);
    current = null;
  };
  for (const line of readFileSync(tapFile, "utf8").split("\n")) {
    const testLine = /^(not )?ok \d+(?: - (.*))?$/.exec(line);
    if (testLine) {
      commit();
      current = { ok: !testLine[1], name: (testLine[2] ?? "").trim(), durationMs: 0 };
      continue;
    }
    if (current) {
      const duration = /^\s+duration_ms:\s*([\d.]+)/.exec(line);
      if (duration) current.durationMs = Number(duration[1]);
    }
    const count = /^# (tests|pass|fail) (\d+)$/.exec(line);
    if (count) summary[count[1]] = Number(count[2]);
  }
  commit();
  return { entries, summary };
};

const perFile = [];
const slowest = [];
const totals = { tests: 0, pass: 0, fail: 0 };
let wallClockMs = 0;
let failed = false;

for (const file of testFiles) {
  const startedAt = Date.now();
  const run = spawnSync(
    process.execPath,
    ["--import", "tsx", "--test", "--test-reporter", "tap", "--test-reporter-destination", tapPath, file],
    { stdio: "ignore" },
  );
  wallClockMs += Date.now() - startedAt;
  const { entries, summary } = parseTap(tapPath);
  const durationMs = entries.reduce((sum, entry) => sum + entry.durationMs, 0);
  const failures = Number.isNaN(summary.fail) ? (run.status === 0 ? 0 : 1) : summary.fail;
  perFile.push({ file, tests: entries.length, durationMs: Number(durationMs.toFixed(1)), failures });
  totals.tests += Number.isNaN(summary.tests) ? entries.length : summary.tests;
  totals.fail += failures;
  if (run.status !== 0 || failures > 0) failed = true;
  for (const entry of entries) slowest.push({ file, test: entry.name, durationMs: entry.durationMs });
}

totals.pass = totals.tests - totals.fail;
const fileRows = [...perFile].sort((a, b) => b.durationMs - a.durationMs);
const report = {
  generatedAt: new Date().toISOString(),
  suiteWallClockMs: Math.round(wallClockMs),
  totals,
  files: fileRows,
  slowestTests: slowest.sort((a, b) => b.durationMs - a.durationMs).slice(0, 10),
};
writeFileSync("reports/test-timing.json", `${JSON.stringify(report, null, 2)}\n`);

const lines = [
  "## Test timing",
  "",
  `Suite: ${totals.tests} tests, ${totals.fail} failures, ${(wallClockMs / 1000).toFixed(1)}s wall clock (per-file spawns).`,
  "",
  "| File | Tests | Test time | Failures |",
  "| --- | --- | --- | --- |",
  ...fileRows.map((row) => `| ${row.file} | ${row.tests} | ${row.durationMs.toFixed(1)}ms | ${row.failures} |`),
  "",
  "Slowest top-level tests:",
  ...report.slowestTests.map((row) => `- ${row.durationMs.toFixed(1)}ms ${row.file} :: ${row.test}`),
  "",
  "Full report: reports/test-timing.json",
];
console.log(lines.join("\n"));
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n`);
}

if (failed) {
  console.error("test-timing: at least one test file reported failures.");
  process.exit(1);
}
