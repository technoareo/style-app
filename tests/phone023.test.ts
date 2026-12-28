import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

/** Build 023 phone pass: signed-in screens fit 375–430px phones and carry less text. Source checks only. */
const read = (f: string) => readFileSync(path.join(process.cwd(), f), "utf8");
const flat = (f: string) => read(f).replace(/\s+/g, " ");
const css = flat("src/app/globals.css");
const phone = css.slice(css.indexOf("/* Build 023 phone pass"));

test("the phone layer hides the hero drawing, stops sideways scroll and keeps fields at 16px", () => {
  assert.ok(phone.length > 200, "the phone pass layer exists at the end of the stylesheet");
  assert.match(phone, /\.hero-art \{ display: none; \}/);
  assert.match(phone, /html, body \{ overflow-x: hidden; \}/);
  assert.match(phone, /input, select, textarea \{ font-size: 16px; \}/);
  assert.match(phone, /select \{ -webkit-appearance: none; appearance: none;/, "iPhone draws selects at full height");
  assert.match(phone, /\.close \{[^}]*width: 44px; height: 44px;/, "the sheet close button is a full tap target");
  assert.match(phone, /\.main \{[^}]*overflow-x: clip;/, "nothing inside the app can widen the page");
  assert.match(phone, /\.hero \{ overflow: hidden; \}/);
  assert.match(phone, /\.backup-import input \{ position: absolute; inset: 0;[^}]*opacity: 0;/, "Restore backup is a styled button, not the raw file control");
});

test("closet cards only show brand and size once they are set", () => {
  const card = flat("src/components/WardrobeCard.tsx");
  assert.doesNotMatch(card, /Brand not set|Size not set/);
  assert.match(card, /\(garment\.brand \|\| garment\.size\) &&/);
});

test("the photo sheet leads with one line and folds the tips and privacy details", () => {
  const upload = flat("src/components/UploadDialog.tsx");
  assert.match(upload, /<summary>Photo tips<\/summary>/);
  assert.match(upload, /<summary>How your photo is handled<\/summary>/);
  assert.match(upload, /Your photo stays on our server for an hour at most\. No outside AI service sees it\./);
  assert.match(upload, /no external AI service receives it/, "the full privacy facts are still there");
  assert.match(upload, /configured === false && !busy && !drafts\.length \?/, "analysis off: short notice and manual add only");
  assert.match(upload, /Add an item manually/);
  assert.match(flat("src/app/page.tsx"), /onManual=\{\(\) => \{ setUploadOpen\(false\); addBlank\(\); \}\}/);
});

test("the signed-in screens dropped their long lines", () => {
  const all = ["src/components/TodayView.tsx", "src/components/WardrobeView.tsx", "src/components/SavedView.tsx", "src/app/page.tsx"].map(flat).join(" ");
  for (const gone of [/Discover fresh combinations/, /MADE FOR YOUR PLANS/, /PIECES WITH POSSIBILITIES/, /ready for better everyday decisions/, /Keep a snapshot of a combination/, /new daily feedback loop/, /ready to make your own/])
    assert.doesNotMatch(all, gone, String(gone));
  assert.match(all, /It is not confirmed for this plan\./, "the mismatch warning stays");
});
