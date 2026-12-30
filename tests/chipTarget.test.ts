import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const css = readFileSync("src/app/globals.css", "utf8");

// The consumer UI e2e measures every tap target and requires 44px. The
// --spring curve overshoots, so a pop animation that returns to scale(1) with
// it dips below 1 and shrinks the chip to about 42.5px for a frame or two. A
// slower CI runner can sample exactly that moment. Active filter chips must use
// an easing that never goes below full size.
test("active filter chips do not animate with the overshooting spring easing", () => {
  const rules = [...css.matchAll(/\.filter-row button\.active\s*\{([^}]*)\}/g)].map((m) => m[1]);
  const animated = rules.filter((r) => /animation\s*:/.test(r));
  assert.ok(animated.length > 0, "expected an animated active chip rule");
  for (const rule of animated) {
    assert.doesNotMatch(rule, /animation\s*:[^;]*var\(--spring\)/, "chip animation must not use --spring");
    assert.doesNotMatch(rule, /animation\s*:[^;]*cubic-bezier\(/, "chip animation must not use an overshooting curve");
  }
});

test("filter chips keep a 44px minimum height", () => {
  assert.match(css, /\.filter-row button \{[^}]*min-height: 44px/);
});
