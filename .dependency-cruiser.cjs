/** @type {import('dependency-cruiser').IConfiguration} */
// Layer boundaries for the local-first app:
//   src/ + app/ (UI)  -> only lib/ and browser APIs; the UI talks to the server over HTTP.
//   app/api/ (server) -> lib/, db/, server/; never UI or electron.
//   lib/ (domain)     -> pure TypeScript; no server, db, electron, or UI imports.
//   db/               -> drizzle only.
//   server/           -> lib/, db/; never electron (electron embeds the server).
//   electron/         -> may embed server/ and use lib/ and db/.
module.exports = {
  forbidden: [
    {
      name: "ui-must-not-reach-server-or-db",
      comment: "UI code goes through the local HTTP API; it never imports server, database, or electron modules.",
      severity: "error",
      from: { path: "^(src/|app/)", pathNot: "^app/api/" },
      to: { path: "^(server/|db/|electron/)" },
    },
    {
      name: "api-routes-must-not-import-ui-or-electron",
      comment: "Hono route handlers are server-side code; they must not import UI components or the electron shell.",
      severity: "error",
      from: { path: "^app/api/" },
      to: { path: "^app/(?!api/)|^electron/" },
    },
    {
      name: "lib-stays-pure",
      comment:
        "Domain logic in lib/ is shared by web, server, and tests; it must not depend on server, db, electron, or UI layers.",
      severity: "error",
      from: { path: "^lib/" },
      to: { path: "^(server/|db/|electron/|app/|src/)" },
    },
    {
      name: "db-is-a-leaf",
      comment: "Schema and client exports in db/ depend only on drizzle; higher layers import db, never the reverse.",
      severity: "error",
      from: { path: "^db/" },
      to: { path: "^(server/|app/|src/|electron/|lib/)" },
    },
    {
      name: "server-must-not-import-electron",
      comment: "The electron shell embeds the server; the server must stay runnable without electron.",
      severity: "error",
      from: { path: "^server/" },
      to: { path: "^electron/" },
    },
    {
      name: "no-circular-dependencies",
      severity: "warn",
      from: {},
      to: { circular: true },
    },
    {
      name: "no-orphan-modules",
      severity: "warn",
      from: { orphan: true, pathNot: "(\\.d\\.ts$|^scripts/|^drizzle/|^examples/)" },
      to: {},
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    tsConfig: { fileName: "tsconfig.json" },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: { extensions: [".ts", ".tsx", ".mjs", ".js"] },
    exclude: { path: "^(dist|dist-electron|examples|drizzle|node_modules|coverage|reports)" },
  },
};
