#!/usr/bin/env node
// Validates AGENTS.md stays consistent with the code:
//  1. every `npm run <script>` mentioned must exist in package.json
//  2. every referenced repo file (backticked path with a known extension) must exist
import { existsSync } from "node:fs";
import { readFileSync } from "node:fs";

const agents = readFileSync("AGENTS.md", "utf8");
const pkg = JSON.parse(readFileSync("package.json", "utf8"));

const failures = [];

for (const match of agents.matchAll(/npm run ([\w:-]+)/g)) {
  const script = match[1];
  if (!pkg.scripts[script])
    failures.push(`AGENTS.md references "npm run ${script}" but package.json has no such script.`);
}

const KNOWN_EXTENSIONS = /\.(ts|tsx|mjs|cjs|js|json|ya?ml|md)$/;
for (const match of agents.matchAll(/`([^`]+)`/g)) {
  const candidate = match[1];
  if (candidate.includes("*") || candidate.includes(" ") || candidate.includes("${")) continue;
  if (!KNOWN_EXTENSIONS.test(candidate) || candidate.includes("node_modules")) continue;
  if (!existsSync(candidate)) failures.push(`AGENTS.md references file "${candidate}" which does not exist.`);
}

if (agents.length < 100) failures.push("AGENTS.md is too short to be useful.");

if (failures.length) {
  console.error("AGENTS.md validation failed:");
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log("check-agents-md: AGENTS.md commands and file references are consistent with the repository.");
