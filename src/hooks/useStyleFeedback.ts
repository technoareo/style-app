"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FeedbackReason, StyleFeedback, StyleInsights } from "../domain/feedback";
import { InsightsSync } from "../domain/insightsSync";
import { loadStyleInsights, sendStyleFeedback } from "../data/serverRepository";

const EMPTY: StyleInsights = { totalDecisions: 0, outfitsWorn: 0, swaps: 0, skips: 0, wornItemIds: {}, recent: [] };

export function useStyleFeedback(userId: string) {
  const pending = useRef(new Map<string, string>());
  const sync = useRef(new InsightsSync(EMPTY));
  const [insights, setInsights] = useState<StyleInsights>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, [userId]);
  const read = useCallback(async (started: number) => {
    try {
      const fresh = await loadStyleInsights();
      if (!alive.current || !sync.current.finishRead(started, fresh)) return;
      setInsights(sync.current.current);
      setError("");
      setLoading(false);
    } catch {
      if (!alive.current || !sync.current.isNewest(started)) return;
      setError("Your style history could not be loaded.");
      setLoading(false);
    }
  }, []);
  const refresh = useCallback(() => read(sync.current.startRead()), [read]);
  useEffect(() => { void refresh(); }, [refresh, userId]);
  const record = async (
    input: Pick<StyleFeedback, "decision" | "itemIds" | "occasion" | "temperature" | "indoorAc" | "reasonItemId"> & { reason?: FeedbackReason; localDate?: string },
  ) => {
    const now = new Date();
    const localDate = input.localDate ?? `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const key = JSON.stringify([userId, localDate, input.decision, input.reason, input.reasonItemId, [...input.itemIds].sort(), input.occasion, input.temperature, input.indoorAc]);
    const requestId = pending.current.get(key) ?? crypto.randomUUID();
    pending.current.set(key, requestId);
    const entry = await sendStyleFeedback({ ...input, requestId, localDate }, userId);
    pending.current.delete(key);
    if (alive.current) {
      // One synchronous step: older reads are superseded, the saved decision is
      // visible to the next recommendation boundary, and a read that starts after
      // this acknowledgement brings the authoritative totals.
      const started = sync.current.saved(entry);
      setInsights(sync.current.current);
      void read(started);
    }
    return entry;
  };
  return { insights, loading, error, record, refresh };
}
