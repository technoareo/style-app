import type { DatabaseSync } from "node:sqlite";
import { createFeedbackSchema, type StyleFeedback, type StyleInsights } from "../domain/feedback";
import { RequestError } from "./access";
import { getDatabase } from "./database";
import { readAnalyticsConsentHistory, recordFeedbackAnalytics } from "./productAnalytics";

type Row = {
  id: string;
  request_id: string;
  decision: StyleFeedback["decision"];
  reason: StyleFeedback["reason"] | null;
  reason_item_id: string | null;
  item_ids_json: string;
  occasion: StyleFeedback["occasion"];
  temperature: number;
  local_date: string;
  indoor_ac: number | null;
  created_at: number;
};

const toFeedback = (row: Row): StyleFeedback => ({
  id: row.id,
  requestId: row.request_id,
  localDate: row.local_date,
  decision: row.decision,
  ...(row.reason ? { reason: row.reason } : {}),
  ...(row.reason_item_id ? { reasonItemId: row.reason_item_id } : {}),
  itemIds: JSON.parse(row.item_ids_json) as string[],
  occasion: row.occasion,
  temperature: row.temperature,
  ...(row.indoor_ac === null ? {} : { indoorAc: row.indoor_ac === 1 }),
  createdAt: new Date(row.created_at).toISOString(),
});

export function recordStyleFeedback(db: DatabaseSync, userId: string, input: unknown): StyleFeedback {
  const parsed = createFeedbackSchema.safeParse(input);
  if (!parsed.success) throw new RequestError(400, "Choose a valid outfit response.");
  const existing = db.prepare(`SELECT id,request_id,decision,reason,reason_item_id,item_ids_json,occasion,temperature,local_date,indoor_ac,created_at
    FROM style_feedback WHERE user_id=? AND request_id=?`).get(userId, parsed.data.requestId) as Row | undefined;
  if (existing) return toFeedback(existing);
  const feedback: StyleFeedback = {
    id: crypto.randomUUID(),
    ...parsed.data,
    createdAt: new Date().toISOString(),
  };
  db.prepare(`INSERT INTO style_feedback
    (id,user_id,request_id,decision,reason,reason_item_id,item_ids_json,occasion,temperature,local_date,indoor_ac,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      feedback.id, userId, feedback.requestId, feedback.decision, feedback.reason ?? null,
      feedback.reasonItemId ?? null,
      JSON.stringify(feedback.itemIds), feedback.occasion, feedback.temperature,
      feedback.localDate,
      feedback.indoorAc === undefined ? null : Number(feedback.indoorAc),
      Date.parse(feedback.createdAt),
    );
  recordFeedbackAnalytics(db, userId, feedback.id, feedback.decision === "swap");
  return feedback;
}

export function readStyleInsights(userId: string): StyleInsights {
  const rows = getDatabase().prepare(`SELECT id,request_id,decision,reason,reason_item_id,item_ids_json,occasion,temperature,local_date,indoor_ac,created_at
    FROM style_feedback WHERE user_id=? ORDER BY created_at DESC LIMIT 100`).all(userId) as Row[];
  const recent = rows.map(toFeedback);
  const wornItemIds = new Map<string, number>();
  for (const entry of recent) if (entry.decision === "wore") {
    for (const id of new Set(entry.itemIds)) wornItemIds.set(id, (wornItemIds.get(id) ?? 0) + 1);
  }
  return {
    totalDecisions: recent.length,
    outfitsWorn: recent.filter((x) => x.decision === "wore").length,
    swaps: recent.filter((x) => x.decision === "swap").length,
    skips: recent.filter((x) => x.decision === "skip").length,
    wornItemIds: Object.fromEntries(wornItemIds),
    recent: recent.slice(0, 12),
  };
}

export function exportStyleHistory(db: DatabaseSync, userId: string) {
  const feedback = db.prepare(`SELECT id,request_id,decision,reason,reason_item_id,item_ids_json,occasion,temperature,local_date,indoor_ac,created_at
    FROM style_feedback WHERE user_id=? ORDER BY created_at, id`).all(userId) as Row[];
  const events = db.prepare(`SELECT event_name,metadata_json,created_at
    FROM product_events WHERE user_id=? ORDER BY created_at, id`).all(userId) as Array<{
      event_name: string;
      metadata_json: string;
      created_at: number;
    }>;
  return {
    version: 1,
    feedback: feedback.map(toFeedback),
    analyticsConsentHistory: readAnalyticsConsentHistory(db, userId),
    productEvents: events.map((event) => ({
      name: event.event_name,
      metadata: JSON.parse(event.metadata_json) as unknown,
      createdAt: new Date(event.created_at).toISOString(),
    })),
  };
}
