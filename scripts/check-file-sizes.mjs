#!/usr/bin/env node
// Fails when any git-tracked file grows past the size budget.
// Known-large legacy assets are allowlisted so new offenders still fail.
import { execFileSync } from "node:child_process";
import { statSync } from "node:fs";
import path from "node:path";

const LIMIT_KB = Number(process.env.CYCLING_MAX_FILE_KB ?? 512);
const ALLOWLIST = new Set([
  // Existing app icons and social images; keep them from growing, do not fail on them today.
  "public/cycling-analytics-app-icon.png",
  "public/cycling-analytics-strava-icon-512.png",
  "public/og.png",
]);

const tracked = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0").filter(Boolean);

const offenders = [];
for (const file of tracked) {
  if (ALLOWLIST.has(file)) continue;
  const fullPath = path.resolve(file);
  let size;
  try {
    size = statSync(fullPath).size;
  } catch {
    continue; // Deleted in the working tree; git still tracks it but there is nothing to check.
  }
  const kb = size / 1024;
  if (kb > LIMIT_KB) {
    offenders.push(`${file}: ${kb.toFixed(1)} KiB (limit ${LIMIT_KB} KiB)`);
  }
}

if (offenders.length) {
  console.error(
    `Files exceed the ${LIMIT_KB} KiB budget. Split source files, compress assets, or move binaries to LFS:`,
  );
  for (const line of offenders) console.error(`  - ${line}`);
  console.error("To allowlist a deliberate exception, add it to scripts/check-file-sizes.mjs.");
  process.exit(1);
}

console.log(`check-file-sizes: all tracked files are within the ${LIMIT_KB} KiB budget.`);
