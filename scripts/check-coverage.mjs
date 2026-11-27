#!/usr/bin/env node
// Coverage gate: runs the full node:test suite under V8 coverage and enforces a
// minimum line-coverage threshold. Also reports suite duration for CI summaries.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const THRESHOLD = Number(process.env.CYCLING_MIN_LINE_COVERAGE ?? 75);

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const testFiles = [...pkg.scripts.test.matchAll(/(tests\/[\w./-]+\.(?:ts|mjs))/g)].map((match) => match[1]);
if (!testFiles.length) {
  console.error("check-coverage: no test files found in the package.json test script.");
  process.exit(1);
}

if (!existsSync("dist/index.html")) {
  console.log("check-coverage: dist/ is missing (rendered HTML tests need it); building first...");
  const build = spawnSync("npm", ["run", "build"], { stdio: "inherit", shell: true });
  if (build.status !== 0) process.exit(build.status ?? 1);
}

const startedAt = Date.now();
const run = spawnSync(process.execPath, ["--import", "tsx", "--test", "--experimental-test-coverage", ...testFiles], {
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
});
const durationSeconds = (Date.now() - startedAt) / 1000;
const output = `${run.stdout ?? ""}\n${run.stderr ?? ""}`;

const coverageRow = /all files\s*\|\s*([\d.]+)/.exec(output);
const failMatch = /\bfail (\d+)\b/.exec(output);
const passed = Number(failMatch?.[1] ?? "0") === 0 && run.status === 0;

const summary = [
  `## Test suite`,
  "",
  `- Result: ${passed ? "pass" : "FAIL"} (${failMatch?.[1] ?? "?"} failures)`,
  `- Duration: ${durationSeconds.toFixed(1)}s`,
  `- Line coverage: ${coverageRow ? `${coverageRow[1]}%` : "unavailable"} (threshold ${THRESHOLD}%)`,
];
console.log(summary.map((line) => line.replace(/^#+ /, "")).join("\n"));

if (process.env.GITHUB_STEP_SUMMARY) {
  const { appendFileSync } = await import("node:fs");
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary.join("\n")}\n`);
}

if (!passed) {
  console.error("check-coverage: the test suite did not pass.");
  process.exit(1);
}
if (!coverageRow) {
  console.error("check-coverage: could not parse the coverage table; inspect the output above.");
  process.exit(1);
}
const lineCoverage = Number(coverageRow[1]);
if (lineCoverage < THRESHOLD) {
  console.error(`check-coverage: line coverage ${lineCoverage}% is below the ${THRESHOLD}% threshold. Add tests.`);
  process.exit(1);
}
console.log(`check-coverage: line coverage ${lineCoverage}% meets the ${THRESHOLD}% threshold.`);
