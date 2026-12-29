// Build 023 + Motion: what a sideways swipe on the look card means.
// Left asks for another combination, right saves the look. A short or slow
// drag does nothing, so scrolling and tapping an item never trigger it.
export const SWIPE_DISTANCE = 90;
export const SWIPE_SPEED = 500;
const MIN_FLICK_DISTANCE = 30;

export type SwipeAction = "next" | "save" | null;

export function swipeAction(
  offsetX: number,
  velocityX: number,
  complete: boolean,
): SwipeAction {
  if (!complete) return null;
  const far = Math.abs(offsetX) >= SWIPE_DISTANCE;
  const flick =
    Math.abs(velocityX) >= SWIPE_SPEED &&
    Math.abs(offsetX) >= MIN_FLICK_DISTANCE &&
    Math.sign(velocityX) === Math.sign(offsetX);
  if (!far && !flick) return null;
  return offsetX < 0 ? "next" : "save";
}
