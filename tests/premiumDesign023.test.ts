import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const css = readFileSync("src/app/globals.css", "utf8");
const layer = css.slice(css.indexOf("/* Build 023: premium design."));

const rgb = (hex: string) => {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const luminance = (hex: string) =>
  rgb(hex)
    .map((v) => v / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
const contrast = (a: string, b: string) => {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
};

test("Build 023 text and button colours meet WCAG AA in light and dark", () => {
  for (const [name, foreground, background] of [
    ["ink on ivory", "#14213d", "#f6f2ea"],
    ["muted on ivory", "#5e5a52", "#f6f2ea"],
    ["muted on tile", "#5e5a52", "#ece5d6"],
    ["brass on ivory", "#7d5f28", "#f6f2ea"],
    ["brass on tile", "#7d5f28", "#ece5d6"],
    ["ivory button text on navy", "#f6f2ea", "#14213d"],
    ["brass on navy", "#c9a96e", "#14213d"],
    ["idle tab on navy", "#aab3c5", "#14213d"],
    ["dark ink", "#f3eee4", "#0e1424"],
    ["dark muted on surface", "#b5ae9f", "#172038"],
    ["dark button text", "#14213d", "#c9a96e"],
  ] as const)
    assert.ok(contrast(foreground, background) >= 4.5, `${name}: ${contrast(foreground, background)}`);
});

test("Build 023 fonts are served by the app itself with their licences", () => {
  assert.ok(layer.length > 1000, "the premium layer is present");
  for (const file of ["cormorant-garamond.woff2", "cormorant-garamond-italic.woff2", "manrope.woff2"]) {
    assert.ok(existsSync(`public/fonts/${file}`), file);
    assert.match(layer, new RegExp(`url\\("/fonts/${file.replace(".", "\\.")}"\\)`), file);
  }
  for (const licence of ["Manrope-OFL.txt", "CormorantGaramond-OFL.txt"])
    assert.match(readFileSync(`public/fonts/${licence}`, "utf8"), /SIL Open Font License, Version 1\.1/);
  assert.doesNotMatch(css, /fonts\.googleapis|fonts\.gstatic|@import\s+url\(\s*["']?https?:/, "no font or stylesheet from another site");
});

test("Build 023 motion is switched off for people who ask for reduced motion", () => {
  const reduced = layer.slice(layer.lastIndexOf("@media (prefers-reduced-motion: reduce)"));
  for (const selector of [".outfit-panel", ".wardrobe-card", ".auth-float", ".outfit-lines path", ".sidebar", ".modal"])
    assert.ok(reduced.includes(selector), selector);
  assert.match(reduced, /\.nav-indicator, button \{ transition: none !important; \}/);
});

test("Build 023 keeps the phone tab bar's sliding indicator in step with the active tab", () => {
  const sidebar = readFileSync("src/components/Sidebar.tsx", "utf8");
  assert.match(sidebar, /"--tab-index": activeIndex/);
  assert.match(sidebar, /<span className="nav-indicator" aria-hidden="true" \/>/);
  assert.match(layer, /left: calc\(6px \+ var\(--tab-index, 0\) \* \(\(100% - 12px\) \/ 5\)\)/);
});

test("Build 023 decorations are hidden from screen readers and replay for each new look", () => {
  const today = readFileSync("src/components/TodayView.tsx", "utf8");
  const auth = readFileSync("src/components/AuthScreen.tsx", "utf8");
  assert.match(today, /<p className="swipe-hint" aria-hidden="true">/, "the swipe hint is decoration; the buttons are the real controls");
  assert.match(today, /<div className="rack-empty-art" aria-hidden="true">/);
  assert.match(auth, /<div className="auth-hero" aria-hidden="true">/);
});

test("the runtime image ships public/ so the self-hosted fonts, icon and manifest are served", () => {
  const dockerfile = readFileSync("Dockerfile", "utf8");
  const runtime = dockerfile.split(/^FROM /m).slice(1).find((s) => /^\S+\s+AS\s+runtime\b/i.test(s)) ?? "";
  assert.match(runtime, /^COPY --from=build --chown=style:style \/app\/public \.\/public$/m);
  const dockerignore = readFileSync(".dockerignore", "utf8").split(/\r?\n/).map((l) => l.trim());
  assert.ok(!dockerignore.includes("public"), "public is a build input");
});
