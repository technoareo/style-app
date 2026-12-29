import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { swipeAction, SWIPE_DISTANCE } from "../src/components/swipe";

test("a long swipe left asks for another look, a long swipe right saves it", () => {
  assert.equal(swipeAction(-SWIPE_DISTANCE, 0, true), "next");
  assert.equal(swipeAction(SWIPE_DISTANCE + 40, 0, true), "save");
});

test("a quick flick counts, but a tiny or slow drag does nothing", () => {
  assert.equal(swipeAction(-40, -800, true), "next");
  assert.equal(swipeAction(45, 900, true), "save");
  assert.equal(swipeAction(-12, -900, true), null, "a tap that wobbles is not a swipe");
  assert.equal(swipeAction(-60, -100, true), null, "short and slow");
  assert.equal(swipeAction(50, -900, true), null, "flick against the drag direction");
});

test("an unfinished look cannot be swiped", () => {
  assert.equal(swipeAction(-200, -1200, false), null);
  assert.equal(swipeAction(200, 1200, false), null);
});

test("Motion respects the phone's reduce-motion setting and animates screen changes", () => {
  const page = readFileSync("src/app/page.tsx", "utf8");
  assert.match(page, /from "motion\/react"/);
  assert.match(page, /<MotionConfig reducedMotion="user">/);
  assert.doesNotMatch(page, /AnimatePresence/, "no exit animation: the old screen leaves the page at once, so two screens are never present together");
  assert.match(page, /key=\{tab\}/);
});

test("the look card is swipeable but keeps its buttons for keyboard and screen readers", () => {
  const today = readFileSync("src/components/TodayView.tsx", "utf8");
  assert.match(today, /drag=\{result\.complete \? "x" : false\}/);
  assert.match(today, /dragDirectionLock/);
  assert.match(today, /touchAction: "pan-y"/, "vertical scrolling still works on the card");
  assert.match(today, /onClick=\{\(\) => choose\(1\)\}/, "Another combination button stays");
  assert.match(today, /className=\{`save-button[\s\S]*?onClick=\{saveLook\}/, "Save look button stays");
  assert.match(today, /<p className="swipe-hint" aria-hidden="true">/);
});

test("no CSS animation fights Motion's transform on the card or its items", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  const layer = css.slice(css.indexOf("/* Build 023: premium design."));
  const rule = (sel: string) =>
    [...layer.matchAll(new RegExp(`(^|\\n)${sel.replace(".", "\\.")}\\s*\\{([^}]*)\\}`, "g"))].map((m) => m[2]).join(";");
  assert.doesNotMatch(rule(".outfit-panel"), /animation\s*:/);
  assert.doesNotMatch(rule(".look-item"), /animation\s*:/);
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  assert.ok(pkg.dependencies.motion, "motion is a runtime dependency");
});
