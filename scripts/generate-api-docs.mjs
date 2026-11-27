#!/usr/bin/env node
// Regenerates docs/api.md from the route registrations in server/app.ts.
// Run with --check to fail when the generated documentation is stale.
import { readFileSync, writeFileSync } from "node:fs";

const appSource = readFileSync("server/app.ts", "utf8");
const checkOnly = process.argv.includes("--check");

const imports = new Map();
for (const match of appSource.matchAll(/import \* as (\w+) from "([^"]+)"/g)) {
  imports.set(match[1], match[2]);
}

const routes = [];
for (const match of appSource.matchAll(
  /app\.(get|post|put|delete|patch)\("([^"]+)",\s*(?:handle\(([\w.]+)\)|\(?([\w.=>\s{}]*)\?)\)/g,
)) {
  const [, method, path, handler, inline] = match;
  if (path.includes("*")) continue; // SPA/static fallbacks are not API surface
  routes.push({ method: method.toUpperCase(), path, handler: handler ?? inline ?? "inline" });
}

const lines = [
  "# API surface",
  "",
  "<!-- GENERATED FILE: run `npm run docs:generate` after changing server/app.ts. Validated in CI by `npm run check:api-docs`. -->",
  "",
  "Registered routes in `server/app.ts` (see `openapi.yaml` for the request/response contract):",
  "",
  "| Method | Path | Handler |",
  "| --- | --- | --- |",
];

for (const route of routes) {
  const source = route.handler.split(".")[0];
  const origin = imports.get(source);
  const label = origin
    ? `${route.handler} (\`${origin.replace(/^\.\.\/\.\.\/|^\.\.\//, "")}\`)`
    : `\`${route.handler.trim() || "inline"}\``;
  lines.push(`| ${route.method} | \`${route.path}\` | ${label} |`);
}
lines.push("");

const output = lines.join("\n");
if (checkOnly) {
  const existing = readFileSync("docs/api.md", "utf8");
  if (existing !== output) {
    console.error("docs/api.md is stale. Run `npm run docs:generate` and commit the result.");
    process.exit(1);
  }
  console.log("check-api-docs: docs/api.md is up to date.");
} else {
  writeFileSync("docs/api.md", output);
  console.log(`docs:generate wrote ${routes.length} routes to docs/api.md.`);
}
