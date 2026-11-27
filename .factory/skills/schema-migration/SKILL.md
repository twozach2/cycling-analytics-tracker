---
name: schema-migration
description: Change the SQLite schema safely - edit the Drizzle schema, generate and review a migration, then prove it with the integration tests.
---

# Schema migration workflow

1. Edit `db/schema.ts` (tables, columns, indexes). Follow the existing column-naming (snake_case) and enum conventions.
2. Generate the migration: `npm run db:generate`. Drizzle writes `drizzle/001N_*.sql` plus a snapshot under `drizzle/meta/`.
3. Review the generated SQL by hand. Migrations run automatically at startup (`server/platform/db.ts`), so destructive changes need a data-preserving plan (add columns, backfill in code, drop later).
4. Prove it: run `npm test` (the suite boots real servers against temp `CYCLING_DATA_DIR` directories and applies all migrations in order). Add or extend a test in `tests/` for the new shape and register the file in the `test` script in `package.json`.
5. Commit the schema edit, the migration SQL, and `drizzle/meta/` together. Never edit an already-applied migration; generate a follow-up one instead.
6. Run the quality gates: `npm run lint`, `npm run check:coverage`, `npm run check:boundaries`, `npm run check:knip`.
