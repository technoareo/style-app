import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
test("separate cold-start processes safely share account migrations", async () => {
  const directory = path.join(process.cwd(), ".data", "tests", randomUUID());
  const run = () =>
    new Promise<{ code: number | null; output: string }>((resolve, reject) => {
      const child = spawn(
        process.execPath,
        ["--import", "tsx", "scripts/init-auth.ts"],
        {
          cwd: process.cwd(),
          env: {
            ...process.env,
            STYLE_DATA_DIR: directory,
            STYLE_PUBLIC_DEPLOYMENT: "false",
            APP_URL: "http://127.0.0.1:3000",
          },
          windowsHide: true,
        },
      );
      let output = "";
      child.stdout.on("data", (data) => (output += data));
      child.stderr.on("data", (data) => (output += data));
      child.on("error", reject);
      child.on("close", (code) => resolve({ code, output }));
    });
  const results = await Promise.all([run(), run(), run()]);
  for (const result of results) assert.equal(result.code, 0, result.output);
  const db = new DatabaseSync(path.join(directory, "app.db"));
  assert.equal(
    (db.prepare("PRAGMA integrity_check").get() as { integrity_check: string })
      .integrity_check,
    "ok",
  );
  for (const table of [
    "user",
    "session",
    "wardrobe_spaces",
    "photo_assets",
    "analysis_jobs",
    "mutation_limits",
  ])
    assert.ok(
      db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?")
        .get(table),
    );
  db.close();

  // Match the schema before the indoor comfort and retention additions,
  // while keeping the migration markers from the running release.
  const older = new DatabaseSync(path.join(directory, "app.db"));
  older.exec(`
    ALTER TABLE style_feedback DROP COLUMN indoor_ac;
    ALTER TABLE style_feedback DROP COLUMN reason_item_id;
    DROP INDEX product_events_retention_idx;
    DROP TABLE analytics_consent_history;
  `);
  older.close();
  const upgraded = await Promise.all([run(), run()]);
  for (const result of upgraded) assert.equal(result.code, 0, result.output);
  const current = new DatabaseSync(path.join(directory, "app.db"));
  try {
    assert.ok(current.prepare("SELECT name FROM pragma_table_info('style_feedback') WHERE name='indoor_ac'").get());
    assert.ok(current.prepare("SELECT name FROM pragma_table_info('style_feedback') WHERE name='reason_item_id'").get());
    assert.ok(current.prepare("SELECT name FROM pragma_index_list('product_events') WHERE name='product_events_retention_idx'").get());
    assert.ok(current.prepare("SELECT name FROM sqlite_master WHERE name='analytics_consent_history'").get());
  } finally {
    current.close();
  }
});
