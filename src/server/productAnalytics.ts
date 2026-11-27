import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { ANALYTICS_NOTICE_VERSION } from "../domain/analyticsConsent";

const PURPOSE = "product-analytics";
const POLICY_VERSION = ANALYTICS_NOTICE_VERSION;
export const ANALYTICS_RETENTION_DAYS = 395;
export const ANALYTICS_PRUNE_BATCH = 250;

export function pruneProductEvents(db: DatabaseSync, now = Date.now()): number {
  const cutoff = now - ANALYTICS_RETENTION_DAYS * 86_400_000;
  const result = db.prepare(`DELETE FROM product_events WHERE id IN (
    SELECT id FROM product_events WHERE created_at < ? ORDER BY created_at LIMIT ?
  )`).run(cutoff, ANALYTICS_PRUNE_BATCH);
  return Number(result.changes);
}

export function analyticsAllowed(db: DatabaseSync, userId: string): boolean {
  return !!db.prepare(`SELECT 1 FROM consents
    WHERE user_id=? AND purpose=? AND policy_version=? AND granted=1`)
    .get(userId, PURPOSE, POLICY_VERSION);
}

export function setAnalyticsConsent(db: DatabaseSync, userId: string, granted: boolean) {
  const now = Date.now();
  const change = db.prepare(`INSERT INTO consents(user_id,purpose,granted,policy_version,updated_at)
    VALUES(?,?,?,?,?) ON CONFLICT(user_id,purpose) DO UPDATE SET
    granted=excluded.granted, policy_version=excluded.policy_version, updated_at=excluded.updated_at
    WHERE consents.granted != excluded.granted OR consents.policy_version != excluded.policy_version`)
    .run(userId, PURPOSE, Number(granted), POLICY_VERSION, now);
  if (change.changes) {
    db.prepare(`INSERT INTO analytics_consent_history(user_id,granted,policy_version,recorded_at)
      VALUES(?,?,?,?)`).run(userId, Number(granted), POLICY_VERSION, now);
  }
  if (!granted) {
    db.prepare("DELETE FROM product_events WHERE user_id=?").run(userId);
  }
}

export function readAnalyticsConsentHistory(db: DatabaseSync, userId: string) {
  const records = db.prepare(`SELECT granted,policy_version,recorded_at
    FROM analytics_consent_history WHERE user_id=? ORDER BY id`).all(userId) as Array<{
      granted: number;
      policy_version: string;
      recorded_at: number;
    }>;
  return records.map((record) => ({
    granted: record.granted === 1,
    policyVersion: record.policy_version,
    recordedAt: new Date(record.recorded_at).toISOString(),
  }));
}

export function recordFeedbackAnalytics(
  db: DatabaseSync, userId: string, feedbackId: string, swapped: boolean,
) {
  if (!analyticsAllowed(db, userId)) return;
  const insert = db.prepare(`INSERT INTO product_events(id,user_id,event_name,metadata_json,created_at)
    VALUES(?,?,?,'{}',?) ON CONFLICT(id) DO NOTHING`);
  const events = swapped ? ["wear_feedback_recorded", "outfit_swapped"] : ["wear_feedback_recorded"];
  for (const event of events) {
    const id = createHash("sha256").update(JSON.stringify([userId, event, feedbackId])).digest("hex");
    insert.run(id, userId, event, Date.now());
  }
}
