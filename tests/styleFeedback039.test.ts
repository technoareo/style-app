import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { migrateStyleFeedback } from "../src/server/database";
import { exportStyleHistory, recordStyleFeedback } from "../src/server/styleFeedback";
import { ANALYTICS_PRUNE_BATCH, ANALYTICS_RETENTION_DAYS, pruneProductEvents, setAnalyticsConsent } from "../src/server/productAnalytics";

function database() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE user (id TEXT PRIMARY KEY);
    CREATE TABLE schema_migrations (id TEXT PRIMARY KEY, applied_at INTEGER NOT NULL);
    CREATE TABLE consents (
      user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
      purpose TEXT NOT NULL, granted INTEGER NOT NULL, policy_version TEXT NOT NULL,
      updated_at INTEGER NOT NULL, PRIMARY KEY(user_id,purpose)
    );
    INSERT INTO user(id) VALUES('alice'),('bob');
  `);
  migrateStyleFeedback(db);
  return db;
}

const feedback = (overrides: Record<string, unknown> = {}) => ({
  requestId: "00000000-0000-4000-8000-000000000001",
  localDate: "2026-11-23",
  decision: "wore",
  itemIds: ["top", "shoe"],
  occasion: "work",
  temperature: 24,
  ...overrides,
});

test("feedback can refer to a selected piece only for an item-specific reason", () => {
  const db = database();
  try {
    assert.throws(() => recordStyleFeedback(db, "alice", feedback({
      decision: "swap", reason: "fit", reasonItemId: "outside-the-outfit",
    })));
    assert.throws(() => recordStyleFeedback(db, "alice", feedback({
      decision: "skip", reason: "mood", reasonItemId: "top",
    })));
    const record = recordStyleFeedback(db, "alice", feedback({
      decision: "swap", reason: "fit", reasonItemId: "top",
    }));
    assert.equal(record.reasonItemId, "top");
    assert.deepEqual(exportStyleHistory(db, "alice").feedback, [record]);
    assert.deepEqual(exportStyleHistory(db, "bob").feedback, []);
  } finally {
    db.close();
  }
});

test("feedback analytics requires opt-in and never duplicates an event on replay", () => {
  const db = database();
  try {
    recordStyleFeedback(db, "alice", feedback());
    assert.deepEqual(exportStyleHistory(db, "alice").productEvents, []);
    setAnalyticsConsent(db, "alice", true);
    setAnalyticsConsent(db, "alice", true);
    const swap = feedback({ requestId: crypto.randomUUID(), decision: "swap", reason: "comfort" });
    recordStyleFeedback(db, "alice", swap);
    recordStyleFeedback(db, "alice", swap);
    const events = exportStyleHistory(db, "alice").productEvents;
    assert.deepEqual(events.map(({ name }) => name).sort(), ["outfit_swapped", "wear_feedback_recorded"]);
    assert.ok(events.every(({ metadata }) => JSON.stringify(metadata) === "{}"));
    setAnalyticsConsent(db, "bob", true);
    recordStyleFeedback(db, "bob", feedback());
    setAnalyticsConsent(db, "alice", false);
    recordStyleFeedback(db, "alice", feedback({ requestId: crypto.randomUUID() }));
    const history = exportStyleHistory(db, "alice");
    assert.deepEqual(history.productEvents, []);
    assert.equal(history.feedback.length, 3);
    assert.deepEqual(history.analyticsConsentHistory.map(({ granted, policyVersion }) =>
      [granted, policyVersion]), [[true, "1"], [false, "1"]]);
    assert.ok(history.analyticsConsentHistory.every(({ recordedAt }) => Number.isFinite(Date.parse(recordedAt))));
    assert.equal(exportStyleHistory(db, "bob").productEvents.length, 1);
  } finally {
    db.close();
  }
});

test("analytics retention removes expired events without removing wear history", () => {
  const db = database();
  try {
    recordStyleFeedback(db, "alice", feedback());
    const now = Date.now();
    const insert = db.prepare("INSERT INTO product_events VALUES(?,'alice','wear_feedback_recorded','{}',?)");
    const expired = now - (ANALYTICS_RETENTION_DAYS + 1) * 86_400_000;
    for (let index = 0; index <= ANALYTICS_PRUNE_BATCH; index += 1) {
      insert.run(`expired-${index}`, expired + index);
    }
    insert.run("fresh", now);
    assert.equal(pruneProductEvents(db, now), ANALYTICS_PRUNE_BATCH);
    assert.equal(exportStyleHistory(db, "alice").productEvents.length, 2);
    assert.ok(db.prepare("SELECT id FROM product_events WHERE id=?").get(`expired-${ANALYTICS_PRUNE_BATCH}`));
    assert.equal(pruneProductEvents(db, now), 1);
    const history = exportStyleHistory(db, "alice");
    assert.equal(history.productEvents.length, 1);
    assert.equal(history.productEvents[0].createdAt, new Date(now).toISOString());
    assert.equal(history.feedback.length, 1);
  } finally {
    db.close();
  }
});

test("history export includes older records and only the requesting account's data", () => {
  const db = database();
  try {
    const insert = db.prepare(`INSERT INTO style_feedback
      (id,user_id,decision,item_ids_json,occasion,temperature,created_at)
      VALUES(?,?,'wore','["top"]','work',24,?)`);
    for (let index = 0; index < 101; index++) insert.run(String(index), "alice", index);
    insert.run("bob-wear", "bob", 0);
    db.prepare("INSERT INTO product_events VALUES('bob-event','bob','today_opened','{}',0)").run();
    const alice = exportStyleHistory(db, "alice");
    assert.equal(alice.feedback.length, 101);
    assert.equal(alice.feedback[0].id, "0");
    assert.deepEqual(alice.productEvents, []);
    const bob = exportStyleHistory(db, "bob");
    assert.deepEqual(bob.feedback.map((entry) => entry.id), ["bob-wear"]);
    assert.deepEqual(bob.productEvents.map((event) => event.name), ["today_opened"]);
  } finally {
    db.close();
  }
});

test("feedback migration is additive and idempotent", () => {
  const db = database();
  migrateStyleFeedback(db);
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[];
  assert.ok(tables.some((x) => x.name === "style_feedback"));
  assert.ok(tables.some((x) => x.name === "product_events"));
  db.close();
});

test("style feedback stays scoped to its account and builds wear insights", () => {
  const db = database();
  recordStyleFeedback(db, "alice", feedback());
  recordStyleFeedback(db, "alice", feedback({ requestId: "00000000-0000-4000-8000-000000000002", decision: "swap", reason: "comfort" }));
  const rows = db.prepare("SELECT user_id,decision,item_ids_json FROM style_feedback ORDER BY created_at").all() as Array<{ user_id: string; decision: string; item_ids_json: string }>;
  assert.equal(rows.length, 2);
  assert.ok(rows.every((row) => row.user_id === "alice"));
  assert.deepEqual(JSON.parse(rows[0].item_ids_json), ["top", "shoe"]);
  const bobCount = db.prepare("SELECT COUNT(*) AS count FROM style_feedback WHERE user_id='bob'").get() as { count: number };
  assert.equal(bobCount.count, 0);
  db.close();
});

test("invalid feedback is rejected without a write", () => {
  const db = database();
  assert.throws(() => recordStyleFeedback(db, "alice", feedback({ localDate: "2026-02-30" })));
  assert.throws(() => recordStyleFeedback(db, "alice", feedback({ itemIds: ["top", "top"] })));
  assert.throws(() => recordStyleFeedback(db, "alice", feedback({ decision: "liked", itemIds: [], occasion: "party", temperature: 90 })));
  const count = db.prepare("SELECT COUNT(*) AS count FROM style_feedback").get() as { count: number };
  assert.equal(count.count, 0);
  db.close();
});

test("swap and skip require a reason", () => {
  const db = database();
  assert.throws(() => recordStyleFeedback(db, "alice", feedback({ decision: "swap" })));
  assert.throws(() => recordStyleFeedback(db, "alice", feedback({ requestId: "00000000-0000-4000-8000-000000000002", decision: "skip" })));
  const count = db.prepare("SELECT COUNT(*) AS count FROM style_feedback").get() as { count: number };
  assert.equal(count.count, 0);
  db.close();
});

test("account deletion removes feedback and product events", () => {
  const db = database();
  setAnalyticsConsent(db, "alice", true);
  recordStyleFeedback(db, "alice", feedback({ itemIds: ["top"] }));
  db.prepare("INSERT INTO product_events(id,user_id,event_name,metadata_json,created_at) VALUES(?,?,?,?,?)")
    .run("event-1", "alice", "today_opened", "{}", Date.now());
  db.prepare("DELETE FROM user WHERE id='alice'").run();
  assert.equal((db.prepare("SELECT COUNT(*) AS count FROM style_feedback").get() as { count: number }).count, 0);
  assert.equal((db.prepare("SELECT COUNT(*) AS count FROM product_events").get() as { count: number }).count, 0);
  assert.deepEqual(exportStyleHistory(db, "alice").analyticsConsentHistory, []);
  db.close();
});

test("retrying the same request is idempotent and preserves the local date", () => {
  const db = database();
  const first = recordStyleFeedback(db, "alice", feedback({ localDate: "2026-11-24" }));
  const retry = recordStyleFeedback(db, "alice", feedback({ localDate: "2026-11-24" }));
  assert.equal(retry.id, first.id);
  assert.equal(retry.localDate, "2026-11-24");
  assert.equal((db.prepare("SELECT COUNT(*) AS count FROM style_feedback").get() as { count: number }).count, 1);
  db.close();
});
