import test from "node:test";
import assert from "node:assert/strict";
import { deriveWardrobeMemory } from "../src/domain/memory";
import type { StyleFeedback } from "../src/domain/feedback";
import {
  buildLook,
  manualLook,
  SWAP_CHOICES,
  swapChoices,
  swapIds,
  type StyleContext,
} from "../src/domain/outfit";
import type { Garment } from "../src/domain/types";

const g = (id: string, category: string, extra: Partial<Garment> = {}): Garment => ({
  id, name: id, category, color: "Navy", brand: "", size: "", image: "👕",
  available: true, reviewed: true, warmth: "medium", ...extra,
});
const ctx = (extra: Partial<StyleContext> = {}): StyleContext => ({
  occasion: "everyday", temperature: 25, variation: 0, ...extra,
});
const ids = (items: Garment[]) => items.map((i) => i.id);

const closet = (): Garment[] => [
  g("top-a", "Tops"), g("top-b", "Tops"), g("top-c", "Tops"), g("top-d", "Tops"),
  g("bot-a", "Bottoms"), g("bot-b", "Bottoms"),
  g("shoe-a", "Shoes"), g("shoe-b", "Shoes"),
  g("dress-a", "Dresses"), g("dress-b", "Dresses"),
  g("coat-a", "Outerwear", { warmth: "warm" }), g("coat-b", "Outerwear", { warmth: "warm" }),
];
const outfit = (wardrobe: Garment[], ...pick: string[]) =>
  pick.map((id) => wardrobe.find((item) => item.id === id)!);

test("offers at most two like-for-like replacements and keeps every other piece fixed, a layer included", () => {
  const wardrobe = closet();
  const current = outfit(wardrobe, "top-a", "bot-a", "shoe-a", "coat-a");
  const offer = swapChoices(wardrobe, ctx({ temperature: 10 }), current, "top-a")!;
  assert.equal(offer.choices.length, SWAP_CHOICES);
  assert.equal(SWAP_CHOICES, 2);
  for (const { garment } of offer.choices) {
    assert.equal(garment.category, "Tops", "like for like");
    assert.ok(!ids(current).includes(garment.id), "never a piece already in the outfit");
    const next = swapIds(current, "top-a", garment.id);
    assert.deepEqual(next, [garment.id, "bot-a", "shoe-a", "coat-a"], "same position, the rest untouched");
  }
  // Each kind swaps with its own kind only.
  for (const [target, category] of [["bot-a", "Bottoms"], ["shoe-a", "Shoes"], ["coat-a", "Outerwear"]] as const) {
    const choices = swapChoices(wardrobe, ctx({ temperature: 10 }), current, target)!.choices;
    assert.ok(choices.length > 0);
    assert.ok(choices.every((c) => c.garment.category === category), target);
  }
  // A dress is replaced by a dress, never split into a top and bottom.
  const dressLook = outfit(wardrobe, "dress-a", "shoe-a");
  const dress = swapChoices(wardrobe, ctx(), dressLook, "dress-a")!;
  assert.deepEqual(dress.choices.map((c) => c.garment.id), ["dress-b"]);
  assert.equal(swapChoices(wardrobe, ctx(), current, "not-in-the-outfit"), null);
  // Deterministic.
  assert.deepEqual(swapChoices(wardrobe, ctx(), current, "top-a"), swapChoices(wardrobe, ctx(), current, "top-a"));
});

test("hard rules are never weakened: unavailable, unreviewed, loaned, repair, archived, laundry and unknown kinds are never offered", () => {
  const wardrobe = [
    ...closet().filter((item) => !item.id.startsWith("top-") || item.id === "top-a"),
    g("top-off", "Tops", { available: false }),
    g("top-unreviewed", "Tops", { reviewed: false }),
    g("top-loaned", "Tops", { status: "loaned" }),
    g("top-repair", "Tops", { status: "repair" }),
    g("top-archived", "Tops", { status: "archived" }),
    g("top-laundry", "Tops", { status: "laundry" }),
    g("top-odd", "Spaceship"),
  ];
  const current = outfit(wardrobe, "top-a", "bot-a", "shoe-a");
  const offer = swapChoices(wardrobe, ctx(), current, "top-a")!;
  assert.deepEqual(offer.choices, []);
  assert.match(offer.empty, /No other top is eligible to replace top-a for this plan/);
  assert.match(offer.empty, /unavailable, still awaiting review or not suited to the plan are left out/);
  // The same pieces are also invalid in a hand-built outfit.
  for (const bad of ["top-off", "top-unreviewed", "top-loaned", "top-repair", "top-archived", "top-laundry"])
    assert.equal(manualLook(wardrobe, ctx(), [bad, "bot-a", "shoe-a"]), null, bad);
  // And the ranker itself no longer builds an outfit from them.
  for (let variation = 0; variation < 6; variation++)
    assert.ok(!ids(buildLook(wardrobe, ctx({ variation })).items).some((id) => /off|unreviewed|loaned|repair|archived|laundry|odd/.test(id)));
});

test("a formal plan, a hot day and the air-conditioning layer rule still filter replacements", () => {
  const formal = [
    g("f-top", "Tops", { formality: "formal" }), g("c-top", "Tops", { formality: "casual" }), g("u-top", "Tops"),
    g("f-bot", "Bottoms", { formality: "formal" }), g("f-shoe", "Shoes", { formality: "formal" }),
  ];
  const look = outfit(formal, "f-top", "f-bot", "f-shoe");
  const offer = swapChoices(formal, ctx({ occasion: "formal" }), look, "f-top")!;
  assert.deepEqual(offer.choices, [], "no formal alternative: nothing is offered, not a casual one");
  assert.match(offer.empty, /not suited to the plan/);
  assert.equal(manualLook(formal, ctx({ occasion: "formal" }), ["c-top", "f-bot", "f-shoe"]), null);
  assert.equal(swapChoices([...formal, g("f-top-2", "Tops", { formality: "formal" })], ctx({ occasion: "formal" }), look, "f-top")!.choices[0].garment.id, "f-top-2");

  const hot = [g("t-light", "Tops", { warmth: "light" }), g("t-warm", "Tops", { warmth: "warm" }), g("b", "Bottoms"), g("s", "Shoes")];
  assert.deepEqual(swapChoices(hot, ctx({ temperature: 30 }), outfit(hot, "t-light", "b", "s"), "t-light")!.choices, []);
  assert.equal(manualLook(hot, ctx({ temperature: 30 }), ["t-warm", "b", "s"]), null);
  assert.ok(manualLook(hot, ctx({ temperature: 20 }), ["t-warm", "b", "s"]));

  const layers = [
    g("t", "Tops"), g("b", "Bottoms"), g("s", "Shoes"),
    g("l-light", "Outerwear", { warmth: "light" }), g("l-warm", "Outerwear", { warmth: "warm" }),
    g("l-tagged-other", "Outerwear", { warmth: "light", occasions: ["lounge"] }),
  ];
  const withLayer = outfit(layers, "t", "b", "s", "l-light");
  const ac = ctx({ temperature: 24, indoorAc: true });
  assert.deepEqual(swapChoices(layers, ac, withLayer, "l-light")!.choices.map((c) => c.garment.id), [], "warm or mismatching layers are not offered indoors");
  const cold = ctx({ temperature: 8 });
  assert.deepEqual(
    swapChoices(layers, cold, withLayer, "l-light")!.choices.map((c) => c.garment.id),
    ["l-warm"],
    "on a cold day a warm layer is fine, and the one tagged for another plan is left out while a compatible one exists",
  );
  const onlyMismatch = swapChoices(layers.filter((l) => l.id !== "l-warm"), cold, withLayer, "l-light")!.choices;
  assert.deepEqual(onlyMismatch.map((c) => [c.garment.id, c.mismatch]), [["l-tagged-other", true]], "offered, but marked");
  // A layer cannot appear in a hand-built outfit on a warm day without air-conditioning.
  assert.equal(manualLook(layers, ctx({ temperature: 25 }), ["t", "b", "s", "l-light"]), null);
  assert.ok(manualLook(layers, ac, ["t", "b", "s", "l-light"]));
  assert.equal(manualLook(layers, ac, ["t", "b", "s", "l-warm"]), null);
});

test("a same-kind piece tagged for another plan is clearly marked, and only offered when nothing tag-compatible exists", () => {
  const tagged = [
    g("top-ok", "Tops", { occasions: ["everyday"] }),
    g("top-lounge", "Tops", { occasions: ["lounge"] }),
    g("top-other", "Tops", { occasions: ["active"] }),
    g("b", "Bottoms"), g("s", "Shoes"),
  ];
  const look = outfit(tagged, "top-ok", "b", "s");
  const offer = swapChoices(tagged, ctx(), look, "top-ok")!;
  assert.equal(offer.choices.length, 2);
  for (const choice of offer.choices) {
    assert.equal(choice.mismatch, true);
    assert.match(choice.note, /^Not confirmed for everyday: .*\(occasions: .*, not everyday\)\.$/);
  }
  const compatible = [...tagged, g("top-untagged", "Tops"), g("top-hit", "Tops", { occasions: ["everyday", "work"] })];
  const better = swapChoices(compatible, ctx(), look, "top-ok")!;
  assert.deepEqual(better.choices.map((c) => c.garment.id), ["top-hit", "top-untagged"], "a tagged match first, then unconfirmed; mismatches are left out");
  assert.ok(better.choices.every((c) => !c.mismatch));
  assert.match(better.choices[0].note, /^Tagged for everyday\.$/);
  assert.match(better.choices[1].note, /^No tag for this plan yet, so its fit is unconfirmed\.$/);
  assert.equal(swapChoices(compatible, ctx({ occasion: "work" }), look, "top-ok")!.choices[0].garment.id, "top-hit");
});

test("replacements are ranked with recent private feedback and say so", () => {
  const wardrobe = closet();
  const look = outfit(wardrobe, "top-a", "bot-a", "shoe-a");
  const plain = swapChoices(wardrobe, ctx(), look, "top-a")!.choices.map((c) => c.garment.id);
  assert.deepEqual(plain, ["top-b", "top-c"]);
  const flagged: StyleFeedback = {
    id: "f", requestId: "f", localDate: "2026-11-30", decision: "swap", reason: "fit", reasonItemId: "top-b",
    itemIds: ["top-b", "bot-a", "shoe-a"], occasion: "everyday", temperature: 25,
    createdAt: new Date(Date.now() - 60_000).toISOString(),
  };
  const memory = deriveWardrobeMemory([flagged], { occasion: "everyday", temperature: 25 }, Date.now());
  const ranked = swapChoices(wardrobe, ctx({ memory }), look, "top-a")!.choices;
  assert.deepEqual(ranked.map((c) => c.garment.id), ["top-c", "top-d"], "the flagged piece drops behind two others");
  // When it is still offered, the note tells the truth about why it ranks lower.
  const few = wardrobe.filter((item) => item.id !== "top-c" && item.id !== "top-d");
  const flaggedChoice = swapChoices(few, ctx({ memory }), look, "top-a")!.choices[0];
  assert.equal(flaggedChoice.garment.id, "top-b");
  assert.match(flaggedChoice.note, /You flagged it for a similar plan recently\.$/);
});

test("says clearly when there is nothing to swap in", () => {
  const onlyOne = [g("t", "Tops"), g("b", "Bottoms"), g("s", "Shoes")];
  const look = outfit(onlyOne, "t", "b", "s");
  const none = swapChoices(onlyOne, ctx(), look, "s")!;
  assert.deepEqual(none.choices, []);
  assert.equal(none.empty, "You have no other pair of shoes in your Closet to replace s.");
  const unavailable = [...onlyOne, g("s2", "Shoes", { available: false })];
  assert.match(swapChoices(unavailable, ctx(), look, "s")!.empty, /^No other pair of shoes is eligible to replace s for this plan\./);
});

test("the outfit the person composed is rebuilt from the live Closet and invalid as soon as it is stale", () => {
  const wardrobe = closet();
  const base = ["top-b", "bot-a", "shoe-a"];
  const look = manualLook(wardrobe, ctx(), base)!;
  assert.deepEqual(ids(look.items), base, "exact ids, in order");
  assert.equal(look.complete, true);
  assert.equal(look.message, "Your swapped look");
  assert.ok(look.notes.includes("You chose some pieces yourself, so this is not the suggested look."));
  assert.ok(look.suitability);
  // A rename shows up; any change that breaks the rules drops the outfit.
  const renamed = wardrobe.map((item) => (item.id === "top-b" ? { ...item, name: "Renamed" } : item));
  assert.equal(manualLook(renamed, ctx(), base)!.items[0].name, "Renamed");
  const without = (id: string) => wardrobe.filter((item) => item.id !== id);
  const change = (id: string, patch: Partial<Garment>) => wardrobe.map((item) => (item.id === id ? { ...item, ...patch } : item));
  assert.equal(manualLook(without("top-b"), ctx(), base), null, "removed");
  assert.equal(manualLook(change("top-b", { available: false }), ctx(), base), null, "made unavailable");
  assert.equal(manualLook(change("top-b", { status: "laundry" }), ctx(), base), null, "laundry");
  assert.equal(manualLook(change("top-b", { reviewed: false }), ctx(), base), null, "needs review again");
  assert.equal(manualLook(change("top-b", { category: "Shoes" }), ctx(), base), null, "became a different kind");
  assert.equal(manualLook(wardrobe, ctx(), ["top-b", "top-c", "bot-a", "shoe-a"]), null, "two tops");
  assert.equal(manualLook(wardrobe, ctx(), ["top-b", "bot-a"]), null, "no shoes");
  assert.equal(manualLook(wardrobe, ctx(), ["top-b", "bot-a", "shoe-a", "shoe-b"]), null, "two shoes");
  assert.equal(manualLook(wardrobe, ctx(), ["top-b", "top-b", "bot-a", "shoe-a"]), null, "a duplicate");
  assert.equal(manualLook(wardrobe, ctx(), ["dress-a", "top-b", "shoe-a"]), null, "a dress and a top");
  assert.ok(manualLook(wardrobe, ctx(), ["dress-a", "shoe-a"]), "a dress and shoes is whole");
  assert.equal(manualLook(wardrobe, ctx(), []), null);
});

test("an outfit with tags is explained honestly, the same way as a built look", () => {
  const tagged = [
    g("top-ok", "Tops", { occasions: ["work"] }),
    g("top-other", "Tops", { occasions: ["lounge"] }),
    g("b", "Bottoms", { occasions: ["work"] }), g("s", "Shoes", { occasions: ["work"] }),
  ];
  const work = ctx({ occasion: "work" });
  assert.equal(manualLook(tagged, work, ["top-ok", "b", "s"])!.suitability, "confirmed");
  const mismatch = manualLook(tagged, work, ["top-other", "b", "s"])!;
  assert.equal(mismatch.suitability, "mismatch");
  assert.ok(mismatch.notes.some((note) => /^Closest match, not a confirmed fit for work: top-other/.test(note)));
  const built = buildLook(tagged, work);
  assert.deepEqual(built.notes.slice(2), manualLook(tagged, work, ids(built.items))!.notes.slice(2), "same explanation for the same outfit");
});

test("built looks never use loaned or repair pieces", () => {
  const wardrobe = [
    g("t-ok", "Tops"), g("t-loaned", "Tops", { status: "loaned" }), g("t-repair", "Tops", { status: "repair" }),
    g("b", "Bottoms"), g("s", "Shoes"),
  ];
  for (let variation = 0; variation < 5; variation++)
    assert.deepEqual(ids(buildLook(wardrobe, ctx({ variation })).items), ["t-ok", "b", "s"]);
});
