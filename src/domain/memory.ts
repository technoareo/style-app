import type { FeedbackReason, StyleFeedback } from "./feedback";

/**
 * Wardrobe Memory: a small, deterministic, explainable nudge to Today's
 * recommendations from the account's own recent feedback. Pure functions only;
 * the caller decides when to take a snapshot (see page.tsx) so the screen never
 * rearranges itself under someone mid-interaction.
 *
 * Policy (all of it is bounded and testable):
 *  - Input is `StyleInsights.recent`: the newest 12 of an account's last 100
 *    decisions. Only the first MEMORY_MAX_ENTRIES are read.
 *  - Age uses `createdAt`, assigned by the server. `localDate` is chosen by the
 *    person (today or yesterday) and is never used for age.
 *  - Entries older than 14 days, or stamped in the future, are ignored. 0–6 days
 *    old count in full (4 points); 7–13 days old count half (2).
 *  - Only a comparable plan counts: same occasion, same air-conditioning state
 *    and a temperature within 4°C. Nothing carries over to a different plan.
 *  - A piece-specific fit, coverage or sensory signal demotes that piece only.
 *  - Whole-outfit feedback never blames a garment: it demotes only the exact
 *    unordered set of pieces that was shown.
 *  - Laundry and "unavailable" are explicit Closet actions. They never create
 *    a penalty here, for a piece or for a whole outfit.
 *  - A newer "I wore this" that includes the piece (or the exact set) in a
 *    comparable plan cancels the older negative signal.
 *  - Hard rules (availability, formality, mismatches, tags) are untouched: the
 *    memory only lowers a score, and only after those rules have sorted.
 */
export const MEMORY_MAX_ENTRIES = 12;
export const MEMORY_FULL_DAYS = 7;
export const MEMORY_WINDOW_DAYS = 14;
export const MEMORY_POINTS = 4;
export const MEMORY_MAX_PIECE_POINTS = 6;
export const MEMORY_TEMPERATURE_BAND = 4;
const DAY_MS = 86_400_000;
const CLOCK_SKEW_MS = 5 * 60_000;
const PIECE_REASONS: ReadonlySet<FeedbackReason> = new Set(["fit", "coverage", "sensory"]);
const EXPLICIT_ACTION_REASONS: ReadonlySet<FeedbackReason> = new Set(["laundry", "unavailable"]);

export type MemoryContext = {
  occasion: StyleFeedback["occasion"];
  temperature: number;
  indoorAc?: boolean;
};
export type PieceSignal = { points: number; reason: FeedbackReason; ageDays: number };
export type CombinationSignal = {
  /** Exactly the pieces that were shown, as recorded (sorted). */
  itemIds: string[];
  points: number;
  reason: FeedbackReason;
  ageDays: number;
};
export type WardrobeMemory = {
  pieces: ReadonlyMap<string, PieceSignal>;
  combinations: readonly CombinationSignal[];
};
export const NO_MEMORY: WardrobeMemory = { pieces: new Map(), combinations: [] };

export const hasMemory = (memory?: WardrobeMemory) =>
  !!memory && (memory.pieces.size > 0 || memory.combinations.length > 0);
export const pieceMemoryPoints = (memory: WardrobeMemory | undefined, id: string) =>
  memory?.pieces.get(id)?.points ?? 0;

const keyOf = (ids: readonly string[]) => JSON.stringify([...ids].sort());

/** Reference penalty for a whole set of pieces: exact unordered match only. */
export function combinationPenalty(ids: readonly string[], memory?: WardrobeMemory): number {
  if (!memory?.combinations.length) return 0;
  const key = keyOf(ids);
  let points = 0;
  for (const combination of memory.combinations)
    if (keyOf(combination.itemIds) === key) points = Math.max(points, combination.points);
  return points;
}

export function deriveWardrobeMemory(
  recent: readonly StyleFeedback[],
  context: MemoryContext,
  now: number,
): WardrobeMemory {
  const comparable = recent.slice(0, MEMORY_MAX_ENTRIES).flatMap((entry) => {
    const at = Date.parse(entry.createdAt);
    if (!Number.isFinite(at) || at > now + CLOCK_SKEW_MS) return [];
    const age = Math.max(0, now - at);
    if (age >= MEMORY_WINDOW_DAYS * DAY_MS) return [];
    const same =
      entry.occasion === context.occasion &&
      !!entry.indoorAc === !!context.indoorAc &&
      Math.abs(entry.temperature - context.temperature) <= MEMORY_TEMPERATURE_BAND;
    return same ? [{ entry, at, ageDays: Math.floor(age / DAY_MS) }] : [];
  });
  const worn = comparable.filter(({ entry }) => entry.decision === "wore");
  const pieces = new Map<string, PieceSignal>();
  const combinations = new Map<string, CombinationSignal>();
  for (const { entry, at, ageDays } of comparable) {
    if (entry.decision === "wore" || !entry.reason || EXPLICIT_ACTION_REASONS.has(entry.reason)) continue;
    const points = ageDays < MEMORY_FULL_DAYS ? MEMORY_POINTS : MEMORY_POINTS / 2;
    const id = entry.reasonItemId;
    if (id) {
      if (!PIECE_REASONS.has(entry.reason) || !entry.itemIds.includes(id)) continue;
      if (worn.some((later) => later.at > at && later.entry.itemIds.includes(id))) continue;
      const before = pieces.get(id);
      pieces.set(id, {
        points: Math.min(MEMORY_MAX_PIECE_POINTS, (before?.points ?? 0) + points),
        // Explain with the strongest (then newest) signal.
        ...(before && before.points > points ? { reason: before.reason, ageDays: before.ageDays } : { reason: entry.reason, ageDays }),
      });
    } else {
      const key = keyOf(entry.itemIds);
      if (worn.some((later) => later.at > at && keyOf(later.entry.itemIds) === key)) continue;
      const before = combinations.get(key);
      if (!before || points > before.points || (points === before.points && ageDays < before.ageDays))
        combinations.set(key, { itemIds: [...entry.itemIds].sort(), points, reason: entry.reason, ageDays });
    }
  }
  return { pieces, combinations: [...combinations.values()] };
}

/** Neutral wording: the person chose a reason, never a direction (too tight or loose, too little or much). */
const PIECE_PHRASE: Partial<Record<FeedbackReason, string>> = {
  fit: "flagged its fit",
  coverage: "flagged its coverage",
  sensory: "flagged its fabric feel",
};
const ago = (days: number) => (days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`);

/**
 * One short, truthful sentence per cause, only for pieces or the exact
 * combination that the memory really demoted in the baseline recommendation.
 * Call it only when the recommendation actually differs from the baseline.
 */
export function memoryExplanations(
  baselineIds: readonly string[],
  memory: WardrobeMemory,
  nameOf: (id: string) => string,
): string[] {
  const lines: string[] = [];
  for (const id of baselineIds) {
    const signal = memory.pieces.get(id);
    if (!signal) continue;
    lines.push(
      `${nameOf(id)} is ranked lower for a similar plan: you ${PIECE_PHRASE[signal.reason] ?? "flagged it"} ${ago(signal.ageDays)}.`,
    );
  }
  if (combinationPenalty(baselineIds, memory) > 0)
    lines.push("You passed on that exact combination for a similar plan recently, so another is shown.");
  if (!lines.length) lines.push("Your recent feedback changed the order of today’s options.");
  return lines.slice(0, 2);
}
