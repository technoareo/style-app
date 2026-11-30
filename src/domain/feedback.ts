import { z } from "zod";

export const feedbackDecisionSchema = z.enum(["wore", "swap", "skip"]);
export type FeedbackDecision = z.infer<typeof feedbackDecisionSchema>;

export const feedbackReasonSchema = z.enum([
  "weather",
  "occasion",
  "comfort",
  "fit",
  "temperature",
  "coverage",
  "sensory",
  "formality",
  "laundry",
  "mood",
  "colour",
  "repeat",
  "unavailable",
  "other",
]);
export type FeedbackReason = z.infer<typeof feedbackReasonSchema>;
export const itemFeedbackReasons: readonly FeedbackReason[] = ["fit", "sensory", "coverage", "laundry", "unavailable"];

export const feedbackReasonLabels: Record<FeedbackReason, string> = {
  weather: "Weather",
  occasion: "Occasion",
  comfort: "Comfort",
  fit: "Fit",
  temperature: "Too warm or cold",
  coverage: "Coverage",
  sensory: "Fabric feel",
  formality: "Formality",
  laundry: "In the laundry",
  mood: "Mood",
  colour: "Colour",
  repeat: "Too repetitive",
  unavailable: "Unavailable",
  other: "Other",
};

export const createFeedbackSchema = z.object({
  requestId: z.string().uuid(),
  localDate: z.iso.date(),
  decision: feedbackDecisionSchema,
  reason: feedbackReasonSchema.optional(),
  reasonItemId: z.string().min(1).max(100).optional(),
  itemIds: z.array(z.string().min(1).max(100)).min(1).max(12)
    .refine((ids) => new Set(ids).size === ids.length, "Each garment can only appear once."),
  occasion: z.enum(["everyday", "work", "evening", "formal"]),
  temperature: z.number().int().min(-10).max(45),
  indoorAc: z.boolean().optional(),
}).superRefine((value, context) => {
  if (value.decision !== "wore" && !value.reason) {
    context.addIssue({
      code: "custom",
      path: ["reason"],
      message: "Choose a reason for swapping or skipping this look.",
    });
  }
  if (value.decision === "wore" && value.reason) {
    context.addIssue({
      code: "custom",
      path: ["reason"],
      message: "A worn look does not need a rejection reason.",
    });
  }
  if (value.reasonItemId && (
    value.decision === "wore" || !value.reason || !itemFeedbackReasons.includes(value.reason) ||
    !value.itemIds.includes(value.reasonItemId)
  )) {
    context.addIssue({
      code: "custom",
      path: ["reasonItemId"],
      message: "Choose a piece from the outfit for this reason.",
    });
  }
});

export type StyleFeedback = z.infer<typeof createFeedbackSchema> & {
  id: string;
  createdAt: string;
};

export type StyleInsights = {
  totalDecisions: number;
  outfitsWorn: number;
  swaps: number;
  skips: number;
  wornItemIds: Record<string, number>;
  recent: StyleFeedback[];
};

/** The server returns at most this many entries in `recent`. */
export const RECENT_FEEDBACK_LIMIT = 12;

/**
 * Read-your-writes: puts an entry the server has acknowledged into an insights
 * snapshot that may have been read before it was saved. A snapshot that already
 * contains the entry is returned unchanged, so applying it twice is harmless.
 */
export function withSavedFeedback(insights: StyleInsights, saved: StyleFeedback): StyleInsights {
  if (insights.recent.some((entry) => entry.id === saved.id)) return insights;
  const wornItemIds = { ...insights.wornItemIds };
  if (saved.decision === "wore")
    for (const id of new Set(saved.itemIds)) {
      // Item ids are arbitrary text: read and write own properties only, so
      // "constructor" or "__proto__" can neither read an inherited value nor
      // reach the prototype.
      const count = Object.hasOwn(wornItemIds, id) ? wornItemIds[id] : 0;
      Object.defineProperty(wornItemIds, id, { value: count + 1, enumerable: true, writable: true, configurable: true });
    }
  const recent = [saved, ...insights.recent]
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id.localeCompare(a.id))
    .slice(0, RECENT_FEEDBACK_LIMIT);
  return {
    totalDecisions: insights.totalDecisions + 1,
    outfitsWorn: insights.outfitsWorn + (saved.decision === "wore" ? 1 : 0),
    swaps: insights.swaps + (saved.decision === "swap" ? 1 : 0),
    skips: insights.skips + (saved.decision === "skip" ? 1 : 0),
    wornItemIds,
    recent,
  };
}
