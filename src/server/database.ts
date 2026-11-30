import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { getMigrations } from "better-auth/db/migration";
import type { BetterAuthOptions } from "better-auth";
import lockfile from "proper-lockfile";
import { tableExists } from "./sensitiveTables";
import { holdPresence, type PresenceHold } from "./processPresence";
import { retryBusy } from "./sqliteRetry";
import { acquireWriteGate } from "./writeGate";

/**
 * Private, single-node data directory for the SQLite file, the generated
 * auth secret, and the dev mail outbox. Always derived from env/cwd, never
 * from request input.
 */
export function getDataDir(): string {
  const dir = resolveDataDir();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

/**
 * The configured data directory, resolved WITHOUT touching the filesystem (no
 * mkdir, no stat). Read-only commands (status, inspection) use this so that
 * pointing them at a path that does not exist creates nothing; everything that
 * opens or writes uses {@link getDataDir}, which creates the directory.
 */
export function resolveDataDir(): string {
  return process.env.STYLE_DATA_DIR?.trim() || path.join(process.cwd(), ".data");
}

let database: DatabaseSync | null = null;
let authDatabase: DatabaseSync | null = null;
let presence: PresenceHold | null = null;

/**
 * While this process has the live database open it holds a shared "presence"
 * lock (src/server/processPresence.ts) so the restore command can refuse to
 * replace app.db under it, even when the connection is idle. Taken before the
 * first connection opens; released when the last one closes. Throws
 * PresenceBusyError (bounded wait) while a restore is running.
 */
function ensurePresence(): void {
  if (presence) return;
  presence = holdPresence(getDataDir());
}

/**
 * Every handle taken out of service whose closure is not proven (a close that
 * threw and left it open, or that cannot be asked). Presence is never released
 * while one survives: the restore command must keep being told the database is
 * in use.
 */
const unclosed = new Set<DatabaseSync>();

/**
 * Closes `db` and records whether that is proven. Never throws; a close error is
 * returned so the caller can still propagate it after its bookkeeping. A handle
 * whose `close()` threw but that now reports closed counts as closed.
 */
function closeTracked(db: DatabaseSync): { failed: boolean; error?: unknown } {
  let failed = false;
  let error: unknown;
  try {
    if (db.isOpen) db.close();
  } catch (e) {
    failed = true;
    error = e;
  }
  let open = true; // Cannot be asked => assume open.
  try {
    open = db.isOpen;
  } catch {
    // Judged as open.
  }
  if (open) unclosed.add(db);
  else unclosed.delete(db);
  return { failed, error };
}

function anyHandleOpen(): boolean {
  for (const handle of unclosed) {
    let open = true;
    try {
      open = handle.isOpen;
    } catch {
      // Judged as open.
    }
    if (open) return true;
    unclosed.delete(handle);
  }
  return Boolean(database) || Boolean(authDatabase);
}

function releasePresenceIfIdle(): void {
  if (anyHandleOpen() || !presence) return;
  const hold = presence;
  presence = null;
  hold.release();
}

/** Raised when a live connection cannot be proven to have secure_delete=ON. */
export class SecureDeleteError extends Error {
  constructor() {
    super("The database connection could not enable secure_delete.");
    this.name = "SecureDeleteError";
  }
}

/**
 * Build 034: `PRAGMA secure_delete` is per connection and defaults to OFF, so
 * every live connection turns it on and READS IT BACK (a build compiled with a
 * different default, or a refused pragma, must not pass silently). 1 = ON; 2 =
 * FAST does not zero-fill everything and is rejected. Never throws.
 */
export function secureDeleteActive(db: DatabaseSync): boolean {
  try {
    const row = db.prepare("PRAGMA secure_delete").get() as
      | { secure_delete?: number }
      | undefined;
    return row?.secure_delete === 1;
  } catch {
    return false;
  }
}

/**
 * True when every connection this process has open reports secure_delete=ON.
 * A pure read (no connection is opened), so /api/health may call it any time.
 */
export function secureDeleteVerified(): boolean {
  return [database, authDatabase].every(
    (db) => db === null || !db.isOpen || secureDeleteActive(db),
  );
}

function openConnection(timeoutMs: number): DatabaseSync {
  ensurePresence();
  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(path.join(getDataDir(), "app.db"), {
      // Explicit despite matching the node:sqlite default: a schema with
      // ON DELETE CASCADE relies on this being on for every connection.
      enableForeignKeyConstraints: true,
      // Busy timeout (ms) so a brief writer overlap waits instead of
      // immediately failing with SQLITE_BUSY.
      timeout: timeoutMs,
    });
    db.exec("PRAGMA secure_delete = ON");
    if (!secureDeleteActive(db)) throw new SecureDeleteError();
    return db;
  } catch (error) {
    if (db) closeTracked(db);
    releasePresenceIfIdle();
    throw error;
  }
}

/**
 * Lazy singleton connection used for the application tables and for all
 * synchronous write transaction bodies (wardrobe, photos, queue, worker).
 * Those bodies never contain an `await`, so they never span event-loop turns
 * on this handle.
 */
export function getDatabase(): DatabaseSync {
  if (unusableMain) throw unusableMain;
  if (database) return database;
  // Very short native wait on purpose. Production writes go through
  // runWriteTransaction (writeTransaction.ts), which acquires the write lock
  // with bounded *asynchronous* retry, so a lock held by another process
  // never parks this event loop for seconds. Plain reads do not block under
  // WAL.
  database = openConnection(50);
  return database;
}

/** Whether the shared main connection is currently open (never opens one). */
export function mainConnectionOpen(): boolean {
  return database !== null && database.isOpen;
}

/**
 * Raised for a main connection that was quarantined after it could not leave a
 * transaction (a failed ROLLBACK), and for any attempt to use it again.
 */
export class DatabaseQuarantineError extends Error {
  constructor(
    message = "The database connection was quarantined after a failed rollback.",
  ) {
    super(message);
    this.name = "DatabaseQuarantineError";
  }
}

/** Handles that must never be joined or used again (see below). */
const quarantined = new WeakSet<DatabaseSync>();
/** Set only if a quarantined main connection could not even be closed. */
let unusableMain: DatabaseQuarantineError | null = null;
let quarantineCount = 0;

/** Whether `db` was quarantined (or has been closed). */
export function isQuarantined(db: DatabaseSync): boolean {
  return quarantined.has(db) || !db.isOpen;
}

/** How many main connections this process has quarantined (diagnostics). */
export function quarantinedConnectionCount(): number {
  return quarantineCount;
}

/**
 * True once a quarantined main connection could not be closed, so this process
 * refuses every {@link getDatabase} until it is restarted. A pure read of one
 * flag: it opens, queries and allocates nothing and cannot throw, so a health
 * probe may call it at any time.
 */
export function mainConnectionUnusable(): boolean {
  return unusableMain !== null;
}

type QuarantineOutcome = "replaceable" | "unclosed" | "marked-only";

/**
 * One operator-visible line per quarantine: fixed text, the outcome (one of the
 * literals above) and the running count only. No SQL, path, error text or user
 * data is ever included, and a failing logger can neither throw nor change the
 * quarantine, so the caller's original failure is always the one reported.
 */
function logQuarantine(outcome: QuarantineOutcome): void {
  try {
    console.error(
      `[database] main connection quarantined: outcome=${outcome} count=${quarantineCount}`,
    );
  } catch {
    // Diagnostics never alter the state or the error being reported.
  }
}

/**
 * Called, with the process write gate still held, when a failed ROLLBACK left
 * `db` inside a transaction. Releasing the gate in that state would let the
 * next caller join the stale transaction (`inTransaction`) or fail every later
 * BEGIN, and the open transaction would keep SQLite's write lock from every
 * other process.
 *
 * The handle is marked first, so no code can use or join it again. If it is
 * the shared main connection it is then taken out of service and closed (closing
 * rolls back anything uncommitted; committed data is untouched) and the next
 * {@link getDatabase} opens a fresh connection to the same file, with the same
 * options, under the presence hold this process already has (the hold is
 * deliberately kept, not released and retaken). If even the close fails, the
 * process refuses every later {@link getDatabase} with
 * {@link DatabaseQuarantineError} until it is restarted: there is no reset
 * function. Nothing is deleted, migrated or recreated, and the auth connection
 * and any other handle are not touched. Never throws, so the caller's original
 * error is the one reported.
 */
export function quarantineMainConnection(db: DatabaseSync): void {
  try {
    quarantined.add(db);
    quarantineCount++;
    if (database !== db) {
      // Not the shared connection: marking is enough.
      logQuarantine("marked-only");
      return;
    }
    database = null;
    // Presence is deliberately not touched here: kept across a successful close
    // and reopen, and kept (via `unclosed`) while the handle survives.
    closeTracked(db);
    if (unclosed.has(db)) {
      unusableMain = new DatabaseQuarantineError(
        "The database connection could not be closed after a failed rollback. Restart the process.",
      );
      logQuarantine("unclosed");
    } else {
      logQuarantine("replaceable");
    }
  } catch {
    // Nothing here may replace the failure being reported.
  }
}

/**
 * Dedicated connection for Better Auth. Its Kysely transactions are async
 * (several statements separated by awaited promises), so sharing one handle
 * with the synchronous code above is unsafe: a direct statement or
 * BEGIN/ROLLBACK from another request could land inside, or roll back, an
 * open auth transaction. A separate connection makes the two kinds of
 * writer contend only through SQLite's own file locking, exactly as the
 * app and worker processes already do. See docs/reviews/concurrency-005-notes.md.
 */
export function getAuthDatabase(): DatabaseSync {
  if (authDatabase) return authDatabase;
  // Very short native wait: lock contention on this connection is handled by
  // the dialect's bounded *asynchronous* retry (authDialect.ts), so the event
  // loop is never parked for seconds inside SQLite.
  authDatabase = openConnection(20);
  return authDatabase;
}

/** Closes every connection this process opened (auth first, then main). */
export function closeDatabases(): void {
  // Handles from earlier failed closes, retried below. Their errors were
  // already reported when they happened; the refusal in getDatabase for a
  // quarantined main stays (only a restart clears it).
  const earlier = [...unclosed];
  let failed = false;
  let firstError: unknown;
  const note = (error: unknown) => {
    if (failed) return;
    failed = true;
    firstError = error;
  };
  try {
    try {
      closeAuthDatabase();
    } catch (error) {
      note(error);
    }
    if (database) {
      const db = database;
      database = null;
      const outcome = closeTracked(db);
      if (outcome.failed) note(outcome.error);
    }
    for (const handle of earlier) closeTracked(handle);
  } finally {
    // Released only now, and only if no handle survives.
    releasePresenceIfIdle();
  }
  if (failed) throw firstError;
}

/** Closes the auth connection if open. The caller closes {@link getDatabase} itself. */
export function closeAuthDatabase(): void {
  if (!authDatabase) return;
  const db = authDatabase;
  authDatabase = null;
  const outcome = closeTracked(db);
  try {
    if (outcome.failed) throw outcome.error;
  } finally {
    releasePresenceIfIdle();
  }
}

// Fixed DDL only — never built from request input. References user(id) so
// deleting a user cascades into every per-user application row.
const APPLICATION_SCHEMA = `
CREATE TABLE IF NOT EXISTS account_deletions (
  user_id TEXT PRIMARY KEY,
  deleted_at INTEGER NOT NULL
);
-- The ledger row is written by the same statement that deletes the user, so
-- a rolled-back or crashed deletion leaves no tombstone and a committed one
-- always has it. (Replaces a separate post-delete hook write.)
CREATE TRIGGER IF NOT EXISTS user_deletion_ledger
AFTER DELETE ON user
BEGIN
  INSERT OR REPLACE INTO account_deletions(user_id, deleted_at)
  VALUES (OLD.id, CAST(strftime('%s','now') AS INTEGER) * 1000);
END;
CREATE TABLE IF NOT EXISTS mutation_limits (
  user_id TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS wardrobe_spaces (
  user_id TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL DEFAULT 0,
  data_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS worker_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  owner TEXT,
  lease_until INTEGER,
  heartbeat_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS analysis_jobs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'completed', 'failed', 'cancelled')),
  input_image BLOB,
  result_json TEXT,
  error TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER,
  lease_until INTEGER,
  attempts INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS analysis_jobs_user_id_idx ON analysis_jobs(user_id);
CREATE INDEX IF NOT EXISTS analysis_jobs_status_lease_idx ON analysis_jobs(status, lease_until);

CREATE TABLE IF NOT EXISTS usage_daily (
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);

CREATE TABLE IF NOT EXISTS photo_assets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  data BLOB NOT NULL,
  sha256 TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS photo_assets_user_id_idx ON photo_assets(user_id);
`;

export const QUEUE_METADATA_MIGRATION = "007-queue-metadata";
export const PHYSICAL_CLEANUP_MIGRATION = "034-physical-cleanup";
export const CAPTURE_FOUNDATION_MIGRATION = "038-capture-foundation";
export const STYLE_FEEDBACK_MIGRATION = "039-style-feedback";

function columnExists(
  db: DatabaseSync,
  table: string,
  column: string,
): boolean {
  // `table` is always a literal from this file, never request input.
  return (
    db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]
  ).some((c) => c.name === column);
}

/**
 * Additive, idempotent application migrations (build 006 -> 007). Nothing is
 * dropped, rewritten or recreated, so users, wardrobes, photos, saved looks
 * and queued jobs survive, and running it again is a no-op. The caller holds
 * the cross-process schema lock and a BEGIN IMMEDIATE transaction.
 *
 *  analysis_jobs.started_at / finished_at  inference timing (admission ETA)
 *  analysis_jobs.refunded                  one-time quota refund marker
 *  analysis_jobs.failure_kind              'server' | 'model' | 'expired' ...
 *  analysis_jobs.usage_day                 UTC day whose allowance the job was
 *                                          charged to (refunds target this, not
 *                                          a day recomputed from created_at)
 *  usage_daily.attempts                    accepted attempts, never refunded
 *  analysis_timings                        anonymous recent job durations
 */
export function migrateApplicationSchema(db: DatabaseSync): void {
  db.exec(
    "CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)",
  );
  const add = (table: string, column: string, ddl: string) => {
    if (!columnExists(db, table, column))
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
  };
  add("analysis_jobs", "started_at", "INTEGER");
  add("analysis_jobs", "finished_at", "INTEGER");
  add("analysis_jobs", "refunded", "INTEGER NOT NULL DEFAULT 0");
  add("analysis_jobs", "failure_kind", "TEXT");
  add("analysis_jobs", "usage_day", "TEXT");
  // Jobs charged before this column existed were charged on their upload day.
  db.exec(
    "UPDATE analysis_jobs SET usage_day = strftime('%Y-%m-%d', created_at / 1000, 'unixepoch') WHERE usage_day IS NULL",
  );
  add("usage_daily", "attempts", "INTEGER NOT NULL DEFAULT 0");
  // Existing days keep their already-spent allowance as attempts too.
  db.exec("UPDATE usage_daily SET attempts = count WHERE attempts < count");
  db.exec(
    "CREATE TABLE IF NOT EXISTS analysis_timings (finished_at INTEGER NOT NULL, duration_ms INTEGER NOT NULL)",
  );
  db.exec(
    "CREATE INDEX IF NOT EXISTS analysis_timings_finished_idx ON analysis_timings(finished_at)",
  );
  db.exec(
    "CREATE INDEX IF NOT EXISTS analysis_jobs_user_status_idx ON analysis_jobs(user_id, status)",
  );
  db.prepare(
    "INSERT OR IGNORE INTO schema_migrations(id, applied_at) VALUES(?, ?)",
  ).run(QUEUE_METADATA_MIGRATION, Date.now());
  migrateMailOutbox(db);
  migrateAnalysisMode(db);
  migratePhysicalCleanup(db);
  migrateCaptureFoundation(db);
  migrateStyleFeedback(db);
}

/** Private, account-scoped events that make the daily stylist improve over time. */
export function migrateStyleFeedback(db: DatabaseSync): void {
  db.exec(`
CREATE TABLE IF NOT EXISTS style_feedback (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  request_id TEXT,
  decision TEXT NOT NULL CHECK (decision IN ('wore','swap','skip')),
  reason TEXT,
  item_ids_json TEXT NOT NULL,
  occasion TEXT NOT NULL,
  temperature INTEGER NOT NULL,
  local_date TEXT,
  indoor_ac INTEGER CHECK (indoor_ac IN (0,1)),
  reason_item_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS style_feedback_user_created_idx
  ON style_feedback(user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS product_events (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  event_name TEXT NOT NULL,
  metadata_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS product_events_user_created_idx
  ON product_events(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS product_events_retention_idx
  ON product_events(created_at);
CREATE TABLE IF NOT EXISTS analytics_consent_history (
  id INTEGER PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  granted INTEGER NOT NULL CHECK (granted IN (0,1)),
  policy_version TEXT NOT NULL,
  recorded_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS analytics_consent_history_user_idx
  ON analytics_consent_history(user_id, id);
`);
  const feedbackColumns = db.prepare("PRAGMA table_info(style_feedback)").all() as Array<{ name: string }>;
  if (!feedbackColumns.some((column) => column.name === "request_id"))
    db.exec("ALTER TABLE style_feedback ADD COLUMN request_id TEXT");
  if (!feedbackColumns.some((column) => column.name === "local_date"))
    db.exec("ALTER TABLE style_feedback ADD COLUMN local_date TEXT");
  if (!feedbackColumns.some((column) => column.name === "indoor_ac"))
    db.exec("ALTER TABLE style_feedback ADD COLUMN indoor_ac INTEGER CHECK (indoor_ac IN (0,1))");
  if (!feedbackColumns.some((column) => column.name === "reason_item_id"))
    db.exec("ALTER TABLE style_feedback ADD COLUMN reason_item_id TEXT");
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS style_feedback_user_request_idx
    ON style_feedback(user_id, request_id) WHERE request_id IS NOT NULL;`);
  db.prepare(
    "INSERT OR IGNORE INTO schema_migrations(id, applied_at) VALUES(?, ?)",
  ).run(STYLE_FEEDBACK_MIGRATION, Date.now());
}

/**
 * Build 038: schema needed by the flag-protected Build 2 capture flow.
 * Existing wardrobes are backed up byte-for-byte before additive defaults are
 * written, so a staging rollback can restore the exact pre-migration JSON.
 */
export function migrateCaptureFoundation(db: DatabaseSync): void {
  const applied = db
    .prepare("SELECT 1 AS ok FROM schema_migrations WHERE id=?")
    .get(CAPTURE_FOUNDATION_MIGRATION);
  if (applied) return;
  db.exec(`
CREATE TABLE IF NOT EXISTS capture_migration_backups (
  user_id TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
  data_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS extraction_jobs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  photo_asset_id TEXT REFERENCES photo_assets(id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK (status IN ('queued','running','review','completed','failed','cancelled')),
  provider TEXT,
  result_json TEXT,
  error_code TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS extraction_jobs_user_status_idx ON extraction_jobs(user_id,status);
CREATE TABLE IF NOT EXISTS field_edits (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  extraction_job_id TEXT NOT NULL REFERENCES extraction_jobs(id) ON DELETE CASCADE,
  item_id TEXT,
  field_name TEXT NOT NULL,
  original_json TEXT,
  corrected_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS field_edits_job_idx ON field_edits(extraction_job_id);
CREATE TABLE IF NOT EXISTS consents (
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL,
  granted INTEGER NOT NULL CHECK (granted IN (0,1)),
  policy_version TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(user_id,purpose)
);
`);

  const rows = db.prepare("SELECT user_id,data_json FROM wardrobe_spaces").all() as Array<{
    user_id: string;
    data_json: string;
  }>;
  const backup = db.prepare(
    "INSERT OR IGNORE INTO capture_migration_backups(user_id,data_json) VALUES(?,?)",
  );
  const update = db.prepare("UPDATE wardrobe_spaces SET data_json=? WHERE user_id=?");
  for (const row of rows) {
    let parsed: { wardrobe?: Array<Record<string, unknown>> };
    try {
      parsed = JSON.parse(row.data_json) as typeof parsed;
    } catch {
      continue;
    }
    if (!Array.isArray(parsed.wardrobe)) continue;
    backup.run(row.user_id, row.data_json);
    parsed.wardrobe = parsed.wardrobe.map((item) => ({
      ...item,
      status: item.status ?? (item.available === false ? "laundry" : "available"),
      unavailableUntil: item.unavailableUntil ?? null,
      fit: item.fit ?? "unknown",
      formality: item.formality ?? "unknown",
      warmth: item.warmth ?? "unknown",
    }));
    update.run(JSON.stringify(parsed), row.user_id);
  }
  db.prepare(
    "INSERT INTO schema_migrations(id,applied_at) VALUES(?,?)",
  ).run(CAPTURE_FOUNDATION_MIGRATION, Date.now());
}

/** Staging/test rollback only; production rollback keeps additive schema. */
export function rollbackCaptureFoundationForStaging(db: DatabaseSync): void {
  if (tableExists(db, "capture_migration_backups")) {
    db.exec(`
UPDATE wardrobe_spaces
SET data_json=(SELECT data_json FROM capture_migration_backups b WHERE b.user_id=wardrobe_spaces.user_id)
WHERE user_id IN (SELECT user_id FROM capture_migration_backups);
DROP TABLE IF EXISTS field_edits;
DROP TABLE IF EXISTS extraction_jobs;
DROP TABLE IF EXISTS consents;
DROP TABLE IF EXISTS capture_migration_backups;
`);
  }
  db.prepare("DELETE FROM schema_migrations WHERE id=?").run(CAPTURE_FOUNDATION_MIGRATION);
}

/**
 * Build 034: the durable "physical cleanup owed" mark and the replacement of the
 * deletion trigger. Additive: one single-row table, no existing row rewritten.
 *
 * `CREATE TRIGGER IF NOT EXISTS` (APPLICATION_SCHEMA) never upgrades a trigger a
 * current database already has, so the trigger is dropped and recreated here,
 * inside the caller's BEGIN IMMEDIATE (atomic: there is never a moment without a
 * ledger trigger). The new trigger, in the SAME statement that deletes the user:
 *   1. records the tombstone in account_deletions (unchanged),
 *   2. deletes the user's `verification` rows. Better Auth does not: it keys
 *      them by token/identifier, so reset and delete-account tokens (value =
 *      user id) and tokens addressed to the user's e-mail outlived the account,
 *   3. bumps physical_cleanup.requested (see physicalCleanup.ts).
 * Step 2 is only emitted when the table exists (Better Auth creates it first).
 *
 * `legacy_deletions` is the number of deletions already recorded when this
 * migration first ran: those happened without secure_delete or WAL truncation
 * and may leave residue in free pages (see docs/DEPLOYMENT.md).
 */
function migratePhysicalCleanup(db: DatabaseSync): void {
  // Needs Better Auth's `user` table and the ledger table (APPLICATION_SCHEMA).
  // Without them there is nothing to attach to: not recorded, so it re-runs.
  if (!tableExists(db, "user") || !tableExists(db, "account_deletions")) return;
  // Decide BEFORE creating anything whether this is the FIRST 034 migration of
  // this database. The table is created and the counter row inserted in this
  // same transaction, so a database that already has the table or the recorded
  // migration but NO counter row was damaged (hand edit, partial restore, bug).
  const firstMigration =
    !tableExists(db, "physical_cleanup") &&
    !db
      .prepare("SELECT 1 AS ok FROM schema_migrations WHERE id=?")
      .get(PHYSICAL_CLEANUP_MIGRATION);
  db.exec(`
CREATE TABLE IF NOT EXISTS physical_cleanup (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  requested INTEGER NOT NULL DEFAULT 0,
  completed INTEGER NOT NULL DEFAULT 0,
  pending_since INTEGER,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_attempt_at INTEGER,
  last_success_at INTEGER,
  last_failure_code TEXT,
  legacy_deletions INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
`);
  if (!db.prepare("SELECT 1 AS ok FROM physical_cleanup WHERE id=1").get()) {
    const now = Date.now();
    if (firstMigration) {
      // Every ledger row so far predates secure_delete: legacy, nothing owed.
      db.prepare(
        "INSERT INTO physical_cleanup(id,legacy_deletions,created_at) VALUES(1,(SELECT COUNT(*) FROM account_deletions),?)",
      ).run(now);
    } else {
      // Damaged: the counters are lost and the ledger (tombstones only) cannot
      // say which deletions were already cleaned, so the state is unknowable.
      // Assume the worst and NEVER recreate it clean: one cleanup is owed (a
      // single truncating checkpoint cleans everything committed so far) and
      // every ledger row is counted as possible legacy residue (an upper bound
      // that may over-report, never under-report). A needless extra checkpoint
      // is the whole cost of being wrong.
      db.prepare(
        "INSERT INTO physical_cleanup(id,requested,completed,pending_since,legacy_deletions,created_at) VALUES(1,1,0,?,(SELECT COUNT(*) FROM account_deletions),?)",
      ).run(now, now);
    }
  }
  const verification = tableExists(db, "verification")
    ? "DELETE FROM verification WHERE value = OLD.id OR identifier = OLD.email;"
    : "";
  db.exec(`
DROP TRIGGER IF EXISTS user_deletion_ledger;
CREATE TRIGGER user_deletion_ledger
AFTER DELETE ON user
BEGIN
  INSERT OR REPLACE INTO account_deletions(user_id, deleted_at)
  VALUES (OLD.id, CAST(strftime('%s','now') AS INTEGER) * 1000);
  ${verification}
  UPDATE physical_cleanup
     SET requested = requested + 1,
         pending_since = COALESCE(pending_since, CAST(strftime('%s','now') AS INTEGER) * 1000)
   WHERE id = 1;
END;
`);
  db.prepare(
    "INSERT OR IGNORE INTO schema_migrations(id, applied_at) VALUES(?, ?)",
  ).run(PHYSICAL_CLEANUP_MIGRATION, Date.now());
}

export const ANALYSIS_MODE_MIGRATION = "018-analysis-mode";

/**
 * Build 018: the analysis mode a job was ACCEPTED under ('single' | 'multi').
 * Jobs queued by an earlier build have no value (NULL), which the worker reads
 * as 'multi', the only behaviour they were admitted under, so an upgrade with
 * photos still in the queue neither changes their prompt nor their result
 * shape. Purely additive and idempotent; no existing row is rewritten.
 */
function migrateAnalysisMode(db: DatabaseSync): void {
  if (!columnExists(db, "analysis_jobs", "analysis_mode"))
    db.exec("ALTER TABLE analysis_jobs ADD COLUMN analysis_mode TEXT");
  db.prepare(
    "INSERT OR IGNORE INTO schema_migrations(id, applied_at) VALUES(?, ?)",
  ).run(ANALYSIS_MODE_MIGRATION, Date.now());
}

export const MAIL_OUTBOX_MIGRATION = "008-mail-outbox";

/**
 * Build 007 -> 008: the durable account-mail outbox (src/server/mailOutbox.ts).
 * Purely additive: two new tables and their indexes. No existing table, column,
 * row, verification token, session or queued job is touched. Rows reference
 * user(id) ON DELETE CASCADE, so deleting an account deletes its queued mail
 * (address, subject and body) in the same statement.
 *
 *  mail_outbox        one row per message; `id` is the stable message id.
 *                     Address and body columns are NULLed whenever a message
 *                     stops being deliverable; the metadata row stays for
 *                     24 hours so per-recipient limits still count it.
 *  mail_worker_state  one heartbeat row written by the mail worker.
 */
function migrateMailOutbox(db: DatabaseSync): void {
  db.exec(`
CREATE TABLE IF NOT EXISTS mail_outbox (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('verify-email', 'reset-password')),
  recipient_key TEXT NOT NULL,
  to_address TEXT,
  subject TEXT,
  text_body TEXT,
  html_body TEXT,
  status TEXT NOT NULL CHECK (status IN ('queued', 'sending', 'sent', 'expired', 'failed', 'cancelled')),
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  next_attempt_at INTEGER NOT NULL,
  lease_until INTEGER,
  last_attempt_at INTEGER,
  sent_at INTEGER,
  last_error_code TEXT
);
CREATE INDEX IF NOT EXISTS mail_outbox_due_idx ON mail_outbox(status, next_attempt_at);
CREATE INDEX IF NOT EXISTS mail_outbox_recipient_idx ON mail_outbox(recipient_key, created_at);
CREATE INDEX IF NOT EXISTS mail_outbox_user_idx ON mail_outbox(user_id, kind, status);
CREATE TABLE IF NOT EXISTS mail_worker_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  heartbeat_at INTEGER NOT NULL
);
`);
  db.prepare(
    "INSERT OR IGNORE INTO schema_migrations(id, applied_at) VALUES(?, ?)",
  ).run(MAIL_OUTBOX_MIGRATION, Date.now());
}

/**
 * Read-only check (no write lock): true when this migration is recorded and
 * every object it adds exists. Every cold start after the first one takes
 * this path, so a fleet of processes starting together does not queue for the
 * write lock just to learn there is nothing to do. Any doubt (including a
 * read error) returns false and the locked, idempotent migration runs.
 */
export function applicationMigrationApplied(db: DatabaseSync): boolean {
  try {
    const recorded = db
      .prepare("SELECT 1 AS ok FROM schema_migrations WHERE id=?")
      .get(QUEUE_METADATA_MIGRATION);
    const mailRecorded = db
      .prepare("SELECT 1 AS ok FROM schema_migrations WHERE id=?")
      .get(MAIL_OUTBOX_MIGRATION);
    const tablePresent = (name: string) =>
      Boolean(
        db
          .prepare(
            "SELECT 1 AS ok FROM sqlite_master WHERE type='table' AND name=?",
          )
          .get(name),
      );
    const cleanupRecorded = db
      .prepare("SELECT 1 AS ok FROM schema_migrations WHERE id=?")
      .get(PHYSICAL_CLEANUP_MIGRATION);
    // The trigger must be the build 034 one AND, when the verification table
    // exists, must delete the person's verification rows: a trigger written
    // before that table existed (a partial or direct earlier migration) is not
    // current and is rebuilt by the locked migration. The single counter row
    // must exist too (a missing row makes every deletion silently owe nothing).
    const triggerSql = (
      db
        .prepare(
          "SELECT sql FROM sqlite_master WHERE type='trigger' AND name='user_deletion_ledger'",
        )
        .get() as { sql: string } | undefined
    )?.sql;
    const triggerCurrent =
      typeof triggerSql === "string" &&
      triggerSql.includes("physical_cleanup") &&
      (!tableExists(db, "verification") ||
        triggerSql.includes("DELETE FROM verification"));
    const counterRow = db
      .prepare("SELECT 1 AS ok FROM physical_cleanup WHERE id=1")
      .get();
    const modeRecorded = db
      .prepare("SELECT 1 AS ok FROM schema_migrations WHERE id=?")
      .get(ANALYSIS_MODE_MIGRATION);
    const captureRecorded = db
      .prepare("SELECT 1 AS ok FROM schema_migrations WHERE id=?")
      .get(CAPTURE_FOUNDATION_MIGRATION);
    const feedbackRecorded = db
      .prepare("SELECT 1 AS ok FROM schema_migrations WHERE id=?")
      .get(STYLE_FEEDBACK_MIGRATION);
    return (
      Boolean(recorded) &&
      Boolean(mailRecorded) &&
      Boolean(modeRecorded) &&
      Boolean(cleanupRecorded) &&
      Boolean(captureRecorded) &&
      Boolean(feedbackRecorded) &&
      triggerCurrent &&
      tablePresent("physical_cleanup") &&
      Boolean(counterRow) &&
      columnExists(db, "analysis_jobs", "analysis_mode") &&
      tablePresent("mail_outbox") &&
      tablePresent("mail_worker_state") &&
      tablePresent("capture_migration_backups") &&
      tablePresent("extraction_jobs") &&
      tablePresent("field_edits") &&
      tablePresent("consents") &&
      tablePresent("style_feedback") &&
      ["request_id", "local_date", "indoor_ac", "reason_item_id"].every((column) => columnExists(db, "style_feedback", column)) &&
      tablePresent("product_events") &&
      tablePresent("analytics_consent_history") &&
      Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='index' AND name='product_events_retention_idx'").get()) &&
      ["started_at", "finished_at", "refunded", "failure_kind", "usage_day"].every((c) =>
        columnExists(db, "analysis_jobs", c),
      ) &&
      columnExists(db, "usage_daily", "attempts") &&
      Boolean(
        db
          .prepare(
            "SELECT 1 AS ok FROM sqlite_master WHERE type='table' AND name='analysis_timings'",
          )
          .get(),
      )
    );
  } catch {
    return false;
  }
}

async function runApplicationMigrations(timeoutMs: number): Promise<void> {
  const db = getDatabase();
  if (applicationMigrationApplied(db)) return;
  // Same discipline as every other writer: the in-process gate first, then an
  // asynchronously retried BEGIN IMMEDIATE, then a synchronous body.
  const release = await acquireWriteGate(timeoutMs);
  try {
    // Unlike a signup or token transaction, this one is atomic AND idempotent
    // (every statement is conditional, nothing is read-modify-written from
    // outside), so a lock refusal at any statement, including COMMIT, can roll
    // back and replay the whole transaction safely within the time budget.
    await retryBusy(
      async () => {
        await retryBusy(() => db.exec("BEGIN IMMEDIATE"), { timeoutMs });
        try {
          migrateApplicationSchema(db);
          db.exec("COMMIT");
        } catch (error) {
          if (db.isTransaction) {
            try {
              db.exec("ROLLBACK");
            } catch {
              // The original error is the one worth reporting.
            }
          }
          throw error;
        }
      },
      { timeoutMs },
    );
  } finally {
    release();
  }
}

let readyPromise: Promise<void> | null = null;

/**
 * Runs Better Auth's own migrations against the exact options used to build
 * the auth instance, then creates the application tables. The in-flight
 * promise is cached so concurrent callers in this process share one run
 * instead of racing; a failed run clears the cache so a later call can
 * retry once the underlying problem is fixed.
 */
export function ensureDatabaseReady(
  authOptions: BetterAuthOptions,
): Promise<void> {
  if (!readyPromise) {
    readyPromise = runReady(authOptions).catch((error) => {
      readyPromise = null;
      throw error;
    });
  }
  return readyPromise;
}

async function runReady(authOptions: BetterAuthOptions): Promise<void> {
  const release = await lockfile.lock(getDataDir(), {
    lockfilePath: path.join(getDataDir(), "schema.lock"),
    stale: 300_000,
    update: 10_000,
    retries: { retries: 60, factor: 1, minTimeout: 500, maxTimeout: 1000 },
  });
  try {
    // Idempotent statements that have no effect when refused with BUSY, so
    // they are retried asynchronously instead of waiting inside SQLite.
    const bound = { timeoutMs: 30_000 };
    await retryBusy(
      () => getDatabase().exec("PRAGMA journal_mode = WAL;"),
      bound,
    );
    const { runMigrations } = await getMigrations(authOptions);
    await runMigrations();
    await retryBusy(() => getDatabase().exec(APPLICATION_SCHEMA), bound);
    await runApplicationMigrations(bound.timeoutMs);
  } finally {
    await release();
  }
}
