#!/usr/bin/env node
// Bundle size analysis: reports raw and gzip sizes for the built Vite output and
// enforces budgets so heavy dependencies cannot sneak in unnoticed.
// Run after `npm run build`.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { gzipSync } from "node:zlib";
import path from "node:path";

const ASSETS_DIR = path.resolve("dist/assets");
const BUDGETS = {
  // Measured at adoption: largest JS chunk 119.6 KiB gzip, total JS 178.9 KiB gzip, CSS 18.6 KiB gzip.
  chunkGzipKiB: 140,
  totalJsGzipKiB: 210,
  totalCssGzipKiB: 25,
};

function collect(dir, ext, files = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) collect(full, ext, files);
    else if (entry.name.endsWith(ext)) files.push(full);
  }
  return files;
}

function gzipKiB(file) {
  return gzipSync(readFileSync(file)).length / 1024;
}

const jsFiles = collect(ASSETS_DIR, ".js");
const cssFiles = collect(ASSETS_DIR, ".css");
const jsRows = jsFiles.map((file) => ({
  file: path.basename(file),
  rawKiB: statSync(file).size / 1024,
  gzipKiB: gzipKiB(file),
}));
const cssRows = cssFiles.map((file) => ({
  file: path.basename(file),
  rawKiB: statSync(file).size / 1024,
  gzipKiB: gzipKiB(file),
}));

const totalJsGzip = jsRows.reduce((sum, row) => sum + row.gzipKiB, 0);
const totalCssGzip = cssRows.reduce((sum, row) => sum + row.gzipKiB, 0);
const largestChunk = jsRows.reduce((max, row) => Math.max(max, row.gzipKiB), 0);

console.log("JS chunks (raw / gzip KiB):");
for (const row of jsRows.sort((a, b) => b.gzipKiB - a.gzipKiB)) {
  console.log(`  ${row.file.padEnd(40)} ${row.rawKiB.toFixed(1).padStart(8)} / ${row.gzipKiB.toFixed(1).padStart(7)}`);
}
console.log(
  `CSS (raw / gzip KiB): ${cssRows.map((r) => `${r.file} ${r.rawKiB.toFixed(1)} / ${r.gzipKiB.toFixed(1)}`).join(", ") || "none"}`,
);
console.log(`Total JS gzip: ${totalJsGzip.toFixed(1)} KiB (budget ${BUDGETS.totalJsGzipKiB})`);
console.log(`Largest JS chunk gzip: ${largestChunk.toFixed(1)} KiB (budget ${BUDGETS.chunkGzipKiB})`);
console.log(`Total CSS gzip: ${totalCssGzip.toFixed(1)} KiB (budget ${BUDGETS.totalCssGzipKiB})`);

const violations = [];
if (largestChunk > BUDGETS.chunkGzipKiB)
  violations.push(`largest JS chunk ${largestChunk.toFixed(1)} KiB gzip > ${BUDGETS.chunkGzipKiB}`);
if (totalJsGzip > BUDGETS.totalJsGzipKiB)
  violations.push(`total JS ${totalJsGzip.toFixed(1)} KiB gzip > ${BUDGETS.totalJsGzipKiB}`);
if (totalCssGzip > BUDGETS.totalCssGzipKiB)
  violations.push(`total CSS ${totalCssGzip.toFixed(1)} KiB gzip > ${BUDGETS.totalCssGzipKiB}`);

if (violations.length) {
  console.error("Bundle budget exceeded. Consider code splitting or dependency pruning:");
  for (const line of violations) console.error(`  - ${line}`);
  process.exit(1);
}
console.log("analyze-bundle: within budget.");
