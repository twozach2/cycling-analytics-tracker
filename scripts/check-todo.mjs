#!/usr/bin/env node
// Technical-debt marker gate: TODO/FIXME/HACK markers must link to a tracked issue.
// Allowed forms: `TODO(#123)`, `FIXME(https://github.com/twozach2/cycling-analytics-tracker/issues/123)`,
// or a bare marker on a line that also cites an issue URL.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const SCANNED_EXTENSIONS = /\.(ts|tsx|js|mjs|jsx|css|md|yml|yaml|json)$/;
const MARKER_PATTERN = /\b(TODO|FIXME|HACK)\b/;
const LINKED_PATTERN = /\((#\d+|https?:\/\/\S+issue[^\s)]*)\)/;
const ISSUE_URL = /https?:\/\/\S+\/(issues|pull)\/\d+/;

const tracked = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
  .split("\0")
  .filter(
    (file) =>
      file &&
      // The gate's own source spells the marker tokens it matches by necessity; it is not debt.
      file !== "scripts/check-todo.mjs" &&
      !file.startsWith("package-lock") &&
      SCANNED_EXTENSIONS.test(file),
  );

const offenders = [];
for (const file of tracked) {
  let contents;
  try {
    contents = readFileSync(file, "utf8");
  } catch {
    continue;
  }
  contents.split(/\r?\n/).forEach((line, index) => {
    const marker = MARKER_PATTERN.exec(line);
    if (!marker) return;
    if (LINKED_PATTERN.test(line) || ISSUE_URL.test(line)) return;
    offenders.push(`${file}:${index + 1}: ${line.trim().slice(0, 120)}`);
  });
}

if (offenders.length) {
  console.error("Unlinked technical-debt markers found. Link each marker to an issue, e.g. `TODO(#123): ...`:");
  for (const line of offenders) console.error(`  - ${line}`);
  process.exit(1);
}

console.log("check-todo: all TODO/FIXME/HACK markers (if any) link to tracked issues.");
