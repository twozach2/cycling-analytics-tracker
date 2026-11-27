#!/usr/bin/env node
// Validates that openapi.yaml documents exactly the routes registered in server/app.ts.
// Deliberately dependency-free: parses the subset of YAML this project controls.
import { readFileSync } from "node:fs";

function registeredRoutes() {
  const appSource = readFileSync("server/app.ts", "utf8");
  const routes = new Set();
  for (const match of appSource.matchAll(/app\.(get|post|put|delete|patch)\("([^"]+)"/g)) {
    if (match[2].includes("*")) continue; // SPA/static fallbacks are not API surface
    routes.add(`${match[1].toUpperCase()} ${match[2]}`);
  }
  return routes;
}

function documentedRoutes() {
  const spec = readFileSync("openapi.yaml", "utf8");
  const routes = new Set();
  let inPaths = false;
  let currentPath = null;
  for (const rawLine of spec.split(/\r?\n/)) {
    const line = rawLine.replace(/\t/g, "  ");
    if (/^paths:\s*$/.test(line)) {
      inPaths = true;
      continue;
    }
    if (!inPaths) continue;
    if (/^\S/.test(line)) {
      inPaths = false;
      continue;
    }
    const pathMatch = /^ {2}(\/[^:]*):\s*$/.exec(line);
    if (pathMatch) {
      currentPath = pathMatch[1];
      continue;
    }
    const methodMatch = /^ {4}(get|post|put|delete|patch):\s*$/.exec(line);
    if (methodMatch && currentPath) routes.add(`${methodMatch[1].toUpperCase()} ${currentPath}`);
  }
  return routes;
}

const registered = registeredRoutes();
const documented = documentedRoutes();
const missing = [...registered].filter((route) => !documented.has(route)).sort();
const extra = [...documented].filter((route) => !registered.has(route)).sort();

if (missing.length || extra.length) {
  if (missing.length) console.error("Registered in server/app.ts but missing from openapi.yaml:");
  for (const route of missing) console.error(`  - ${route}`);
  if (extra.length) console.error("Documented in openapi.yaml but not registered in server/app.ts:");
  for (const route of extra) console.error(`  - ${route}`);
  process.exit(1);
}
console.log(`check-api-docs: openapi.yaml matches all ${registered.size} registered routes.`);
