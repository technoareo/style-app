import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildLook } from "../src/domain/outfit";
import { starterWardrobe } from "../src/domain/starter";
import { TABS } from "../src/components/Sidebar";

/**
 * Build 022: phone-first redesign. Source assertions on whitespace-normalised text (the repo's existing style for
 * UI checks), plus the one domain change: the formal "missing pieces" sentence now reads correctly.
 */
const read = (f: string) => readFileSync(f, "utf8");
const text = (f: string) => read(f).replace(/\/\*[\s\S]*?\*\//g, " ").replace(/^\s*\/\/.*$/gm, " ").replace(/\s+/g, " ");
const css = read("src/app/globals.css");
const redesignCss = css.slice(css.indexOf("Build 022: phone-first redesign"));

test("the tab bar has four destinations: Today, Closet, Add and Saved, and no empty Insights page", () => {
  assert.deepEqual([...TABS], ["Today", "My wardrobe", "Add", "Saved"]);
  const sidebar = text("src/components/Sidebar.tsx");
  assert.match(sidebar, /"My wardrobe": "Closet"/, "the e2e suites find the closet tab by the name Closet");
  assert.match(sidebar, /<aside className="sidebar">/, "the nav stays inside the complementary landmark the e2e suites use");
  const page = text("src/app/page.tsx");
  assert.doesNotMatch(page, /Insights are learning/, "the placeholder page is gone");
  assert.match(page, /tab === "Saved" && \( <SavedView/);
});

test("occasion is one tap: a radio group of four chips, one for every occasion the outfit engine knows", () => {
  const today = text("src/components/TodayView.tsx");
  assert.match(today, /role="radiogroup" aria-label="Occasion"/);
  assert.match(today, /role="radio" aria-checked=\{context\.occasion === value\}/);
  for (const [value, label] of [["everyday", "Everyday"], ["work", "Work"], ["evening", "Evening"], ["formal", "Formal"]])
    assert.match(today, new RegExp(`value: "${value}", label: "${label}"`), value);
  assert.doesNotMatch(today, /id="style-occasion"/, "the old occasion dropdown is gone, so there is one control, not two");
  // Season and temperature keep their labels, so assistive tech and the e2e suites still find them.
  assert.match(today, /aria-label="Season"/);
  assert.match(today, /<label htmlFor="style-temperature">Temperature · °C<\/label>/);
});

test("temperature has +/- buttons that keep the same -10 to 45 °C range as typing", () => {
  const today = text("src/components/TodayView.tsx");
  assert.match(today, /const clampTemperature = \(value: number\) => Math\.max\(-10, Math\.min\(45, value\)\);/);
  assert.match(today, /aria-label="1 degree cooler"/);
  assert.match(today, /aria-label="1 degree warmer"/);
  assert.match(today, /temperature: clampTemperature\(context\.temperature - 1\)/);
  assert.match(today, /temperature: clampTemperature\(context\.temperature \+ 1\)/);
  assert.match(today, /temperature: clampTemperature\(Number\(e\.target\.value\)\)/);
});

test("the main buttons the e2e suites and people rely on keep their names", () => {
  const today = text("src/components/TodayView.tsx");
  assert.equal((today.match(/Add my clothes/g) ?? []).length, 2, "one in the empty welcome card, one under the closet preview");
  assert.match(today, /Save look/);
  assert.match(today, /Another combination/);
  assert.match(today, /Let’s build your first look/);
  assert.match(today, /Explore a clearly labeled sample wardrobe/);
  const card = text("src/components/WardrobeCard.tsx");
  assert.match(card, /aria-label=\{`Edit \$\{garment\.name\}`\}/, "the whole card is the edit button and keeps its name");
  assert.doesNotMatch(card, /<button[^>]*>[^]*<button/, "no button nested inside the card button");
  const saved = text("src/components/SavedView.tsx");
  assert.match(saved, /Remove saved look/);
});

test("phone layout: 44px tap targets, 16px form text so iPhone does not zoom, dialogs as bottom sheets", () => {
  assert.match(redesignCss, /--tap: 44px;/);
  assert.match(redesignCss, /\.chip \{[^}]*min-height: var\(--tap\);/);
  assert.match(redesignCss, /select,\s*\.stepper input,\s*\.closet-search input,\s*\.modal input,\s*\.auth-card input \{\s*font-size: 16px;/);
  const phone = redesignCss.slice(redesignCss.indexOf("@media (max-width: 680px)"));
  assert.match(phone, /border-radius: 26px 26px 0 0;/, "dialogs dock to the bottom edge on phones");
  assert.match(phone, /env\(safe-area-inset-bottom\)/, "the tab bar and sheets clear the iPhone home indicator");
  assert.match(text("src/components/Dialog.tsx"), /<span className="sheet-handle" aria-hidden="true" \/>/);
  // Reduced motion still switches the sheet animation off (Build 1 rule applies to every animation).
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[^}]*animation-duration: \.01ms !important;/);
});

test("sign-in has a show/hide password button that is not a submit button", () => {
  const auth = text("src/components/AuthScreen.tsx");
  assert.match(auth, /type=\{showPassword \? "text" : "password"\}/);
  assert.match(auth, /type="button" className="icon-button password-toggle" aria-label=\{showPassword \? "Hide password" : "Show password"\}/);
  assert.match(auth, /aria-label="Password"/, "the field keeps its exact accessible name");
});

test("the formal 'missing pieces' message reads as a sentence", () => {
  const formal = { occasion: "formal" as const, temperature: 20, variation: 0 };
  const none = buildLook([], formal);
  assert.equal(none.complete, false);
  assert.equal(
    none.message,
    "No complete formal outfit yet. Add a reviewed formal top and bottom, or a formal dress, or choose another occasion.",
  );
  assert.doesNotMatch(none.message, /Add formal a/);
  const everyday = buildLook([], { ...formal, occasion: "everyday" });
  assert.equal(everyday.message, "Add a reviewed top and bottom, or a dress to build a complete look.", "the everyday wording is unchanged");
  assert.ok(starterWardrobe.length > 0);
});
