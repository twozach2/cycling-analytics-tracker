import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";
import { createApp } from "../server/app.ts";

test("the local server serves the built Vite application shell", async () => {
  const response = await createApp().request("http://127.0.0.1:8722/");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>Cycling Analytics<\/title>/i);
  assert.match(html, /<div id="root"><\/div>/i);
  assert.match(html, /\/assets\/index-/i);
});

test("keeps the dashboard features while removing hosted runtime dependencies", async () => {
  const [index, packageJson, dashboard, styles, manifest, server, database, fileStore] = await Promise.all([
    readFile(new URL("../index.html", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
    readFile(new URL("../app/CyclingDashboard.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
    readFile(new URL("../public/manifest.webmanifest", import.meta.url), "utf8"),
    readFile(new URL("../server/index.ts", import.meta.url), "utf8"),
    readFile(new URL("../server/platform/db.ts", import.meta.url), "utf8"),
    readFile(new URL("../server/platform/file-store.ts", import.meta.url), "utf8"),
  ]);

  assert.match(index, /Cycling Analytics/);
  assert.match(index, /manifest\.webmanifest/);
  assert.match(packageJson, /"hono"/);
  assert.match(packageJson, /"better-sqlite3"/);
  assert.doesNotMatch(packageJson, /vinext|wrangler|@cloudflare\/vite-plugin|react-server-dom-webpack/);
  assert.match(server, /127\.0\.0\.1/);
  assert.match(server, /8722/);
  assert.match(database, /journal_mode = WAL/);
  assert.match(database, /migrate\(/);
  assert.match(fileStore, /rideFilesDirectory/);
  assert.match(fileStore, /Invalid ride-file key/);
  assert.match(dashboard, /Connect your own Strava API application/);
  assert.match(dashboard, /\/api\/settings\/strava/);
  assert.match(dashboard, /Authorization Callback Domain/);
  assert.match(dashboard, /Selected ride cadence/);
  assert.match(dashboard, /Cadence across every ride/);
  assert.match(dashboard, /Zero-rpm coasting is excluded/i);
  assert.doesNotMatch(dashboard, /Cadence stream needed/);

  assert.match(dashboard, /label: "Coach"/);
  assert.match(dashboard, /Coach Mode ·/);
  assert.match(dashboard, /Every input stays visible/);
  assert.match(dashboard, /What today’s riding contributed/);
  assert.match(dashboard, /never to a pass\/fail score/);
  assert.match(dashboard, /Choose what makes you want to ride/);
  assert.match(dashboard, /Optional stretch:/);
  assert.match(dashboard, /28-day weekly baseline/);
  assert.match(dashboard, /Claims grow with the evidence/);
  assert.match(dashboard, /Data quality \+ provenance/);
  assert.match(dashboard, /Future days are low-confidence placeholders/);
  assert.match(dashboard, /Route ideas for today/);
  assert.match(dashboard, /Shuffle routes/);
  assert.match(dashboard, /Export \.md/);
  assert.match(dashboard, /Export this ride/);
  assert.match(dashboard, /Virtual \/ Indoor/);
  assert.match(dashboard, /FTP snapshot/);
  assert.match(dashboard, /Strava auto-sync on/);
  assert.match(dashboard, /beforeinstallprompt/);
  assert.match(dashboard, /Night Circuit/);
  assert.match(dashboard, /cycling-analytics:ui-preferences/);
  assert.doesNotMatch(dashboard, /next\/image|<Image/);
  assert.match(styles, /html\[data-theme="night-city"\]/);
  assert.match(styles, /--lime: #f9f002/);
  assert.match(styles, /--font-geist-sans: "Geist Variable"/);
  assert.match(
    styles,
    /select option,\s*\nselect optgroup \{\s*\n {2}background-color: var\(--field\);\s*\n {2}color: var\(--ink\);\s*\n\}/,
  );
  assert.match(
    styles,
    /select:disabled \{\s*\n {2}color: var\(--muted\);\s*\n {2}-webkit-text-fill-color: var\(--muted\);\s*\n {2}opacity: 1;\s*\n\}/,
  );
  assert.match(styles, /\.environment-tag,\s*\n\.workout-tag \{[\s\S]*?color: var\(--tag-text\);/);
  assert.match(styles, /\.environment-tag\.environment-virtual \{\s*\n {2}background: var\(--tag-zone-bg\);\s*\n\}/);
  assert.match(styles, /\.coach-reflection-grid/);
  assert.match(styles, /\.route-intention/);
  assert.match(styles, /\.workload-equation/);
  assert.match(manifest, /"display": "standalone"/);
  await access(new URL("../public/cycling-analytics-icon-192.png", import.meta.url));
  await access(new URL("../public/cycling-analytics-icon-512.png", import.meta.url));
});
