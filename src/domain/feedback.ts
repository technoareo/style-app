import { z } from "zod";

export const feedbackDecisionSchema = z.enum(["wore", "swap", "skip"]);
export type FeedbackDecision = z.infer<typeof feedbackDecisionSchema>;

export const feedbackReasonSchema = z.enum([
  "weather",
  "occasion",
  "comfort",
  "colour",
  "repeat",
  "unavailable",
  "other",
]);
export type FeedbackReason = z.infer<typeof feedbackReasonSchema>;

export const createFeedbackSchema = z.object({
  requestId: z.string().uuid(),
  localDate: z.iso.date(),
  decision: feedbackDecisionSchema,
  reason: feedbackReasonSchema.optional(),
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
