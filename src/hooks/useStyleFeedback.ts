"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FeedbackReason, StyleFeedback, StyleInsights } from "../domain/feedback";
import { loadStyleInsights, sendStyleFeedback } from "../data/serverRepository";

const EMPTY: StyleInsights = { totalDecisions: 0, outfitsWorn: 0, swaps: 0, skips: 0, wornItemIds: {}, recent: [] };

export function useStyleFeedback(userId: string) {
  const pending = useRef(new Map<string, string>());
  const [insights, setInsights] = useState<StyleInsights>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    try { setInsights(await loadStyleInsights()); setError(""); }
    catch { setError("Your style history could not be loaded."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh, userId]);
  const record = async (
    input: Pick<StyleFeedback, "decision" | "itemIds" | "occasion" | "temperature" | "indoorAc" | "reasonItemId"> & { reason?: FeedbackReason; localDate?: string },
  ) => {
    const now = new Date();
    const localDate = input.localDate ?? `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const key = JSON.stringify([userId, localDate, input.decision, input.reason, input.reasonItemId, [...input.itemIds].sort(), input.occasion, input.temperature, input.indoorAc]);
    const requestId = pending.current.get(key) ?? crypto.randomUUID();
    pending.current.set(key, requestId);
    const saved = await sendStyleFeedback({ ...input, requestId, localDate }, userId);
    pending.current.delete(key);
    void refresh();
    return saved;
  };
  return { insights, loading, error, record, refresh };
}
