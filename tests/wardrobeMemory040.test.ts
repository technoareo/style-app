import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { withSavedFeedback, type StyleFeedback, type StyleInsights } from "../src/domain/feedback";
import { InsightsSync } from "../src/domain/insightsSync";
import {
  combinationPenalty,
  deriveWardrobeMemory,
  memoryExplanations,
  NO_MEMORY,
  type MemoryContext,
} from "../src/domain/memory";
import {
  buildLook,
  rankOutfits,
  scoreItems,
  type SearchStats,
  type StyleContext,
} from "../src/domain/outfit";
import type { Garment } from "../src/domain/types";
import { migrateStyleFeedback } from "../src/server/database";
import { exportStyleHistory, recordStyleFeedback } from "../src/server/styleFeedback";

const NOW = Date.parse("2026-11-30T12:00:00.000Z");
const DAY = 86_400_000;
const everyday: MemoryContext = { occasion: "everyday", temperature: 25 };

const g = (id: string, category: string, extra: Partial<Garment> = {}): Garment => ({
  id, name: id, category, color: "Navy", brand: "", size: "", image: "👕",
  available: true, reviewed: true, warmth: "medium", formality: "casual", ...extra,
});
const entry = (
  id: string,
  daysAgo: number,
  overrides: Partial<StyleFeedback> = {},
): StyleFeedback => ({
  id,
  requestId: id,
  localDate: "2026-11-30",
  decision: "swap",
  itemIds: ["t1", "b1", "s1"],
  occasion: "everyday",
  temperature: 25,
  createdAt: new Date(NOW - daysAgo * DAY - 60_000).toISOString(),
  ...overrides,
});
const ctx = (extra: Partial<StyleContext> = {}): StyleContext => ({
  occasion: "everyday", temperature: 25, variation: 0, ...extra,
});
const ids = (look: { items: Garment[] }) => look.items.map((i) => i.id);
const pieceFit = (id = "p1", daysAgo = 1, item = "t1", reason: StyleFeedback["reason"] = "fit") =>
  entry(id, daysAgo, { reason, reasonItemId: item, itemIds: [...new Set([item, "b1", "s1"])] });

test("a piece-specific fit, coverage or sensory signal demotes only that piece, in a comparable plan", () => {
  for (const reason of ["fit", "coverage", "sensory"] as const) {
    const memory = deriveWardrobeMemory([pieceFit("a", 1, "t1", reason)], everyday, NOW);
    assert.deepEqual([...memory.pieces.keys()], ["t1"], reason);
    assert.equal(memory.pieces.get("t1")?.points, 4);
    assert.equal(memory.combinations.length, 0);
  }
  const old = [pieceFit("a", 1)];
  assert.equal(deriveWardrobeMemory(old, { ...everyday, occasion: "work" }, NOW).pieces.size, 0);
  assert.equal(deriveWardrobeMemory(old, { ...everyday, temperature: 30 }, NOW).pieces.size, 0);
  assert.equal(deriveWardrobeMemory(old, { ...everyday, temperature: 29 }, NOW).pieces.size, 1);
  assert.equal(deriveWardrobeMemory(old, { ...everyday, indoorAc: true }, NOW).pieces.size, 0);
  assert.equal(deriveWardrobeMemory(old, { ...everyday, indoorAc: false }, NOW).pieces.size, 1);
});

test("laundry and unavailable never create an implicit penalty, for a piece or a whole outfit", () => {
  const recent = [
    entry("a", 0, { reason: "laundry", reasonItemId: "t1" }),
    entry("b", 0, { reason: "unavailable", reasonItemId: "b1" }),
    entry("c", 0, { reason: "laundry" }),
    entry("d", 0, { reason: "unavailable", decision: "skip" }),
  ];
  const memory = deriveWardrobeMemory(recent, everyday, NOW);
  assert.equal(memory.pieces.size, 0);
  assert.equal(memory.combinations.length, 0);
});

test("whole-outfit feedback never blames an individual garment", () => {
  for (const reason of ["fit", "sensory", "coverage", "mood", "other", "weather"] as const) {
    const memory = deriveWardrobeMemory([entry("a", 1, { reason })], everyday, NOW);
    assert.equal(memory.pieces.size, 0, reason);
    assert.equal(memory.combinations.length, 1, reason);
  }
  const memory = deriveWardrobeMemory([entry("a", 1, { reason: "fit" })], everyday, NOW);
  assert.equal(combinationPenalty(["s1", "t1", "b1"], memory), 4, "exact set, any order");
  for (const other of [["t1", "b1"], ["t1", "b1", "s2"], ["t1", "b1", "s1", "c1"], ["t2", "b1", "s1"]])
    assert.equal(combinationPenalty(other, memory), 0, other.join());
});

test("age uses the server timestamp, decays, and is bounded", () => {
  // localDate is chosen by the person and must never extend or shorten memory.
  const lyingDate = pieceFit("a", 20);
  lyingDate.localDate = "2026-11-30";
  assert.equal(deriveWardrobeMemory([lyingDate], everyday, NOW).pieces.size, 0, "20 days old by createdAt");
  const recentDate = pieceFit("b", 1);
  recentDate.localDate = "2020-01-01";
  assert.equal(deriveWardrobeMemory([recentDate], everyday, NOW).pieces.get("t1")?.points, 4);
  assert.equal(deriveWardrobeMemory([pieceFit("c", 6)], everyday, NOW).pieces.get("t1")?.points, 4);
  assert.equal(deriveWardrobeMemory([pieceFit("d", 7)], everyday, NOW).pieces.get("t1")?.points, 2);
  assert.equal(deriveWardrobeMemory([pieceFit("e", 13)], everyday, NOW).pieces.get("t1")?.points, 2);
  assert.equal(deriveWardrobeMemory([pieceFit("f", 14)], everyday, NOW).pieces.size, 0);
  const future = pieceFit("g", 0);
  future.createdAt = new Date(NOW + 3_600_000).toISOString();
  assert.equal(deriveWardrobeMemory([future], everyday, NOW).pieces.size, 0, "future stamps are ignored");
  // Repeated signals add up, but never past the cap.
  const many = Array.from({ length: 5 }, (_, i) => pieceFit(`m${i}`, 1));
  assert.equal(deriveWardrobeMemory(many, everyday, NOW).pieces.get("t1")?.points, 6);
  // Only the 12 newest entries are read.
  const flood = [...Array.from({ length: 12 }, (_, i) => entry(`x${i}`, 1, { reason: "mood", itemIds: ["z", "y", "x", `n${i}`] })), pieceFit("late", 1)];
  assert.equal(deriveWardrobeMemory(flood, everyday, NOW).pieces.size, 0);
});

test("a newer comparable wear is counterevidence; an older or different one is not", () => {
  const complaint = pieceFit("a", 3);
  const wornAfter = entry("w1", 1, { decision: "wore", itemIds: ["t1", "b2", "s2"] });
  const wornBefore = entry("w0", 5, { decision: "wore", itemIds: ["t1", "b2", "s2"] });
  const wornElsewhere = entry("w2", 1, { decision: "wore", itemIds: ["t1", "b2", "s2"], occasion: "work" });
  const wornWithoutIt = entry("w3", 1, { decision: "wore", itemIds: ["t2", "b2", "s2"] });
  assert.equal(deriveWardrobeMemory([wornAfter, complaint], everyday, NOW).pieces.size, 0);
  assert.equal(deriveWardrobeMemory([wornBefore, complaint], everyday, NOW).pieces.size, 1);
  assert.equal(deriveWardrobeMemory([wornElsewhere, complaint], everyday, NOW).pieces.size, 1);
  assert.equal(deriveWardrobeMemory([wornWithoutIt, complaint], everyday, NOW).pieces.size, 1);
  const wholeOutfit = entry("c", 3, { reason: "mood" });
  const sameSetWorn = entry("w4", 1, { decision: "wore" });
  assert.equal(deriveWardrobeMemory([sameSetWorn, wholeOutfit], everyday, NOW).combinations.length, 0);
  const otherSetWorn = entry("w5", 1, { decision: "wore", itemIds: ["t1", "b1", "s2"] });
  assert.equal(deriveWardrobeMemory([otherSetWorn, wholeOutfit], everyday, NOW).combinations.length, 1);
});

/** Deterministic wardrobe with varied colour, pattern and formality. */
function wardrobeOf(tops: number, bottoms: number, shoes: number, ones = 0): Garment[] {
  const colors = ["Navy", "Red", "White", "Green", "Black", "Blue"];
  const formality = ["casual", "smart", "unknown"] as const;
  const make = (cat: string, n: number, tag: string) =>
    Array.from({ length: n }, (_, i) =>
      g(`${tag}${String(i).padStart(3, "0")}`, cat, {
        color: colors[(i * 5 + tag.length) % colors.length],
        pattern: i % 4 === 0 ? "Striped" : "Solid",
        formality: formality[i % 3],
      }),
    );
  return [...make("Tops", tops, "t"), ...make("Bottoms", bottoms, "b"), ...make("Shoes", shoes, "s"), ...make("Dresses", ones, "d")];
}

test("the fast ranker agrees with the reference score, including recorded memory", () => {
  const wardrobe = wardrobeOf(5, 4, 4, 2);
  const recent = [
    pieceFit("p1", 1, "t001"),
    pieceFit("p2", 2, "s002", "sensory"),
    pieceFit("p3", 9, "b000", "coverage"),
    entry("c1", 1, { itemIds: ["t000", "b000", "s000"], reason: "mood" }),
    entry("c2", 2, { itemIds: ["d001", "s003"], decision: "skip", reason: "other" }),
    entry("c3", 12, { itemIds: ["t004", "b003", "s001"], reason: "temperature" }),
  ];
  const memory = deriveWardrobeMemory(recent, everyday, NOW);
  assert.ok(memory.pieces.size >= 3 && memory.combinations.length === 3);
  const context = ctx({ memory, rotationCounts: { t002: 1, s001: 2 } });
  const slot = (c: string) => wardrobe.filter((i) => i.category === c);
  const sets = [
    ...slot("Dresses").map((d) => [d]),
    ...slot("Tops").flatMap((t) => slot("Bottoms").map((b) => [t, b])),
  ].flatMap((base) => slot("Shoes").map((s) => [...base, s]));
  const ranked = sets
    .map((items) => ({ ...scoreItems(items, context), key: items.map((i) => i.id).join() }))
    .sort((a, b) => a.miss - b.miss || b.hit - a.hit || b.near - a.near || b.score - a.score || a.key.localeCompare(b.key));
  for (const limit of [5, 30])
    assert.deepEqual(rankOutfits(wardrobe, context, limit), ranked.slice(0, limit).map((r) => r.key.split(",")), `top ${limit}`);
  // The recorded combinations really moved: without memory the order differs.
  assert.notDeepEqual(rankOutfits(wardrobe, ctx({ rotationCounts: context.rotationCounts }), 30), rankOutfits(wardrobe, context, 30));
  // Deterministic: the same inputs give the same ordering every time.
  assert.deepEqual(rankOutfits(wardrobe, context, 30), rankOutfits(wardrobe, context, 30));
  assert.deepEqual(ids(buildLook(wardrobe, context)), ids(buildLook(wardrobe, context)));
});

test("an exact recorded combination demotes that set only, not its pieces elsewhere", () => {
  const wardrobe = wardrobeOf(2, 2, 2);
  const plain = ctx();
  const base = rankOutfits(wardrobe, plain, 30);
  const target = base[0];
  const memory = deriveWardrobeMemory([entry("c", 1, { itemIds: target, reason: "mood" })], everyday, NOW);
  const after = rankOutfits(wardrobe, ctx({ memory }), 30);
  assert.equal(after.length, base.length);
  assert.ok(after.findIndex((o) => o.join() === target.join()) > 0, "the exact set moved down");
  assert.deepEqual(
    after.filter((o) => o.join() !== target.join()).map((o) => o.join()),
    base.slice(1).map((o) => o.join()),
    "every other outfit, including those sharing its pieces, keeps its relative order",
  );
});

test("recent feedback never overrides availability, formality or mismatch rules", () => {
  const wardrobe = [
    ...wardrobeOf(3, 3, 3),
    g("t-laundry", "Tops", { available: false }),
    g("t-archived", "Tops", { status: "archived" }),
    g("t-unreviewed", "Tops", { reviewed: false }),
  ];
  const memory = deriveWardrobeMemory(
    [pieceFit("a", 1, "t000"), pieceFit("b", 1, "s000"), pieceFit("c", 1, "b000")],
    everyday,
    NOW,
  );
  for (let variation = 0; variation < 12; variation++) {
    const look = buildLook(wardrobe, ctx({ memory, variation }));
    for (const hidden of ["t-laundry", "t-archived", "t-unreviewed"])
      assert.ok(!ids(look).includes(hidden), `${hidden} v${variation}`);
  }
  // A demoted piece that is tagged for the plan still outranks an untagged mismatch tier:
  // memory only reorders inside a tier and can never lift a mismatch ahead of a match.
  const tagged = [
    g("work-top", "Tops", { occasions: ["work"] }),
    g("lounge-top", "Tops", { occasions: ["lounge"] }),
    g("b1", "Bottoms", { occasions: ["work"] }),
    g("s1", "Shoes", { occasions: ["work"] }),
  ];
  const demoted = deriveWardrobeMemory(
    [entry("w", 1, { occasion: "work", reason: "fit", reasonItemId: "work-top", itemIds: ["work-top", "b1", "s1"] })],
    { occasion: "work", temperature: 25 },
    NOW,
  );
  const workContext = ctx({ occasion: "work", memory: demoted });
  assert.deepEqual(rankOutfits(tagged, workContext, 5)[0], ["work-top", "b1", "s1"]);
  assert.equal(buildLook(tagged, workContext).items[0].id, "work-top");
  // Formal plans still only see formal pieces.
  const formalWardrobe = [
    g("f-top", "Tops", { formality: "formal" }), g("f-bottom", "Bottoms", { formality: "formal" }),
    g("f-shoes", "Shoes", { formality: "formal" }), g("c-top", "Tops", { formality: "casual" }),
  ];
  const formalMemory = deriveWardrobeMemory(
    [entry("f", 1, { occasion: "formal", reason: "fit", reasonItemId: "f-top", itemIds: ["f-top", "f-bottom", "f-shoes"] })],
    { occasion: "formal", temperature: 25 },
    NOW,
  );
  const formal = buildLook(formalWardrobe, ctx({ occasion: "formal", memory: formalMemory }));
  assert.deepEqual(ids(formal), ["f-top", "f-bottom", "f-shoes"], "the only formal outfit is still shown, not a casual one");
});

test("a demoted piece leaves the walk when enough other outfits remain, and stays when none do", () => {
  // Equal scores everywhere: the penalty alone puts the clean outfits ahead.
  const uniform = (tops: number, bottoms: number, shoes: number) =>
    wardrobeOf(tops, bottoms, shoes).map((item) => ({ ...item, color: "Navy", pattern: "Solid", formality: "casual" as const }));
  const wardrobe = uniform(2, 2, 2);
  const probe = buildLook(wardrobe, ctx());
  const shown = ids(probe)[0];
  const memory = deriveWardrobeMemory([pieceFit("a", 1, shown)], everyday, NOW);
  for (let variation = 0; variation < 8; variation++)
    assert.ok(!ids(buildLook(wardrobe, ctx({ memory, variation }))).includes(shown), `variation ${variation}`);
  // With a single top the demotion cannot remove it: nothing else could be shown.
  const single = uniform(1, 2, 2);
  const only = deriveWardrobeMemory([pieceFit("a", 1, "t000")], everyday, NOW);
  const look = buildLook(single, ctx({ memory: only }));
  assert.equal(look.complete, true);
  assert.equal(ids(look)[0], "t000");
  // Variation semantics are unchanged without memory.
  assert.deepEqual(ids(buildLook(wardrobe, ctx({ memory: NO_MEMORY, variation: 3 }))), ids(buildLook(wardrobe, ctx({ variation: 3 }))));
});

test("a recorded layered look only matches when the same weather layer would be shown", () => {
  const wardrobe = [
    ...wardrobeOf(2, 2, 2),
    g("coat-a", "Outerwear", { color: "Black", formality: "smart", warmth: "warm" }),
    g("coat-b", "Outerwear", { color: "Brown", formality: "casual", warmth: "warm" }),
  ];
  const cold = ctx({ temperature: 10 });
  const baseline = buildLook(wardrobe, cold);
  const shown = ids(baseline);
  assert.equal(shown.length, 4);
  const layer = shown[3];
  const otherLayer = layer === "coat-a" ? "coat-b" : "coat-a";
  const coldContext: MemoryContext = { occasion: "everyday", temperature: 10 };
  const exact = deriveWardrobeMemory([entry("x", 1, { temperature: 10, itemIds: shown, reason: "mood" })], coldContext, NOW);
  assert.notDeepEqual(ids(buildLook(wardrobe, { ...cold, memory: exact })).slice(0, 3), shown.slice(0, 3));
  const different = deriveWardrobeMemory(
    [entry("y", 1, { temperature: 10, itemIds: [...shown.slice(0, 3), otherLayer], reason: "mood" })],
    coldContext,
    NOW,
  );
  assert.deepEqual(ids(buildLook(wardrobe, { ...cold, memory: different })), shown, "a different layer is a different combination");
});

test("explanations name only what really demoted the shown baseline", () => {
  const memory = deriveWardrobeMemory(
    [pieceFit("a", 3, "t1"), entry("b", 1, { itemIds: ["t2", "b2", "s2"], reason: "mood" })],
    everyday,
    NOW,
  );
  const name = (id: string) => ({ t1: "Navy shirt", t2: "Grey tee" })[id] ?? id;
  assert.deepEqual(memoryExplanations(["t1", "b1", "s1"], memory, name), [
    "Navy shirt is ranked lower for a similar plan: you flagged its fit 3 days ago.",
  ]);
  assert.deepEqual(memoryExplanations(["t2", "b2", "s2"], memory, name), [
    "You passed on that exact combination for a similar plan recently, so another is shown.",
  ]);
  assert.deepEqual(memoryExplanations(["t9", "b9", "s9"], memory, name), [
    "Your recent feedback changed the order of today’s options.",
  ]);
});

test("a 150-piece wardrobe with full memory scans the same pairs and stays bounded", (t) => {
  const wardrobe = wardrobeOf(50, 50, 50);
  const recent = [
    ...Array.from({ length: 6 }, (_, i) => pieceFit(`p${i}`, 1, `t${String(i).padStart(3, "0")}`)),
    ...Array.from({ length: 6 }, (_, i) =>
      entry(`c${i}`, 1, { itemIds: [`t${String(i).padStart(3, "0")}`, `b${String(i).padStart(3, "0")}`, `s${String(i).padStart(3, "0")}`], reason: "mood" })),
  ];
  const memory = deriveWardrobeMemory(recent, everyday, NOW);
  assert.ok(memory.combinations.length > 0);
  const plain: SearchStats = { examined: 0, maxRetained: 0 };
  const withMemory: SearchStats = { examined: 0, maxRetained: 0 };
  rankOutfits(wardrobe, ctx(), 30, plain);
  const start = performance.now();
  const ranked = rankOutfits(wardrobe, ctx({ memory }), 30, withMemory);
  const elapsed = performance.now() - start;
  assert.equal(withMemory.examined, plain.examined);
  assert.equal(withMemory.examined, 50 * 50 * 50);
  assert.ok(withMemory.maxRetained <= 31);
  assert.equal(ranked.length, 30);
  t.diagnostic(`ranked ${withMemory.examined} outfits with memory in ${elapsed.toFixed(0)} ms`);
  assert.ok(elapsed < 10_000);
});

test("one account's feedback never reaches another account, even with the same item ids", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`
      PRAGMA foreign_keys=ON;
      CREATE TABLE user (id TEXT PRIMARY KEY);
      CREATE TABLE schema_migrations (id TEXT PRIMARY KEY, applied_at INTEGER NOT NULL);
      CREATE TABLE consents (
        user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
        purpose TEXT NOT NULL, granted INTEGER NOT NULL, policy_version TEXT NOT NULL,
        updated_at INTEGER NOT NULL, PRIMARY KEY(user_id,purpose)
      );
      INSERT INTO user(id) VALUES('alice'),('bob');
    `);
    migrateStyleFeedback(db);
    recordStyleFeedback(db, "alice", {
      requestId: "00000000-0000-4000-8000-0000000000a1", localDate: "2026-11-30",
      decision: "swap", reason: "fit", reasonItemId: "t1", itemIds: ["t1", "b1", "s1"],
      occasion: "everyday", temperature: 25,
    });
    recordStyleFeedback(db, "alice", {
      requestId: "00000000-0000-4000-8000-0000000000a2", localDate: "2026-11-30",
      decision: "skip", reason: "mood", itemIds: ["t2", "b1", "s1"], occasion: "everyday", temperature: 25,
    });
    const now = Date.now();
    const alice = deriveWardrobeMemory(exportStyleHistory(db, "alice").feedback.reverse(), everyday, now);
    const bob = deriveWardrobeMemory(exportStyleHistory(db, "bob").feedback.reverse(), everyday, now);
    assert.equal(alice.pieces.size, 1);
    assert.equal(alice.combinations.length, 1);
    assert.equal(bob.pieces.size, 0);
    assert.equal(bob.combinations.length, 0);
    assert.deepEqual(ids(buildLook(wardrobeOf(2, 2, 2), ctx({ memory: bob }))), ids(buildLook(wardrobeOf(2, 2, 2), ctx())));
  } finally {
    db.close();
  }
});

test("exact-combination matching is collision-free for ids that contain commas", () => {
  // "a,b"+"c" and "a"+"b,c" both join to "a,b,c" with a plain comma, so a
  // joined key would demote the wrong outfit.
  const wardrobe = [
    g("a,b", "Tops"), g("a", "Tops"), g("c", "Bottoms"), g("b,c", "Bottoms"), g("s", "Shoes"),
  ];
  const baseline = rankOutfits(wardrobe, ctx(), 30);
  assert.equal(baseline.length, 4);
  const target = ["a,b", "c", "s"];
  const memory = deriveWardrobeMemory([entry("c", 1, { itemIds: target, reason: "mood" })], everyday, NOW);
  const after = rankOutfits(wardrobe, ctx({ memory }), 30);
  assert.deepEqual(after[after.length - 1], target, "exactly the recorded set drops");
  const lookalike = ["a", "b,c", "s"];
  const position = (list: string[][], ids: string[]) => list.findIndex((o) => o.join(" ") === ids.join(" "));
  assert.equal(position(after, lookalike), position(baseline.filter((o) => o.join(" ") !== target.join(" ")), lookalike),
    "the comma-lookalike outfit keeps its place");
  assert.equal(combinationPenalty(["a", "b,c", "s"], memory), 0);
  assert.equal(combinationPenalty(["s", "c", "a,b"], memory), 4);
});

test("the penalty is bounded: it reorders a tier and cannot overturn a large score lead", () => {
  // Work plan: smart pieces earn +5 each, casual -2, so the smart top leads by 7.
  const work = (extra: Partial<StyleContext> = {}) => ctx({ occasion: "work", ...extra });
  const wardrobe = [
    g("smart-top", "Tops", { formality: "smart" }),
    g("casual-1", "Tops", { formality: "casual" }),
    g("casual-2", "Tops", { formality: "casual" }),
    g("casual-3", "Tops", { formality: "casual" }),
    g("bottom", "Bottoms", { formality: "smart" }),
    g("shoes", "Shoes", { formality: "smart" }),
  ];
  const workMemory = { occasion: "work", temperature: 25 } as const;
  const piece = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      entry(`p${i}`, 1, { occasion: "work", reason: "fit", reasonItemId: "smart-top", itemIds: ["smart-top", "bottom", "shoes"] }));
  // The largest a single piece can be penalised is 6, less than the 7-point lead.
  const capped = deriveWardrobeMemory(piece(5), workMemory, NOW);
  assert.equal(capped.pieces.get("smart-top")?.points, 6);
  assert.deepEqual(rankOutfits(wardrobe, work({ memory: capped }), 5)[0], ["smart-top", "bottom", "shoes"]);
  for (let variation = 0; variation < 4; variation++)
    assert.deepEqual(
      ids(buildLook(wardrobe, work({ memory: capped, variation }))),
      ids(buildLook(wardrobe, work({ variation }))),
      `a lead larger than the cap keeps the same walk (variation ${variation})`,
    );
  // A penalty that really does overtake three clean outfits removes it from the walk.
  const withCombination = deriveWardrobeMemory(
    [...piece(5), entry("whole", 1, { occasion: "work", reason: "mood", itemIds: ["smart-top", "bottom", "shoes"] })],
    workMemory,
    NOW,
  );
  for (let variation = 0; variation < 4; variation++)
    assert.ok(!ids(buildLook(wardrobe, work({ memory: withCombination, variation }))).includes("smart-top"), `variation ${variation}`);
  // Walk length is the tier size (variation semantics): without memory, 4 outfits cycle.
  const seen = new Set(Array.from({ length: 8 }, (_, v) => ids(buildLook(wardrobe, work({ variation: v })))[0]));
  assert.equal(seen.size, 4);
});

test("a saved decision is read-your-writes and applying it twice changes nothing", () => {
  const empty: StyleInsights = { totalDecisions: 0, outfitsWorn: 0, swaps: 0, skips: 0, wornItemIds: {}, recent: [] };
  const swap = entry("swap-1", 0, { reason: "fit", reasonItemId: "t1" });
  const afterSwap = withSavedFeedback(empty, swap);
  assert.equal(afterSwap.totalDecisions, 1);
  assert.equal(afterSwap.swaps, 1);
  assert.deepEqual(afterSwap.recent.map((e) => e.id), ["swap-1"]);
  assert.equal(withSavedFeedback(afterSwap, swap), afterSwap, "idempotent");
  const wore = entry("wore-1", 0, { decision: "wore", itemIds: ["t1", "b1", "s1"] });
  const both = withSavedFeedback(afterSwap, wore);
  assert.equal(both.outfitsWorn, 1);
  assert.deepEqual(both.wornItemIds, { t1: 1, b1: 1, s1: 1 });
  // A snapshot read before the save, merged afterwards, still has the saved event.
  const staleRead = { ...empty };
  assert.deepEqual([swap].reduce(withSavedFeedback, staleRead).recent.map((e) => e.id), ["swap-1"]);
  // And the memory derived from it sees the signal.
  const memory = deriveWardrobeMemory([swap].reduce(withSavedFeedback, staleRead).recent, everyday, NOW);
  assert.equal(memory.pieces.get("t1")?.points, 4);
  // Bounded like the server's list.
  let many = empty;
  for (let i = 0; i < 20; i++) many = withSavedFeedback(many, entry(`m${i}`, 0, { requestId: `m${i}` }));
  assert.equal(many.recent.length, 12);
  assert.equal(many.totalDecisions, 20);
});

const aggregate = (extra: Partial<StyleInsights> = {}): StyleInsights => ({
  totalDecisions: 100, outfitsWorn: 60, swaps: 25, skips: 15, wornItemIds: { t1: 9 },
  recent: Array.from({ length: 12 }, (_, i) => entry(`old${i}`, 20 + i, { requestId: `old${i}` })), ...extra,
});

test("insights sync: the newest read wins, a stale read cannot drop a saved decision, and nothing is double-counted", () => {
  const sync = new InsightsSync(aggregate());
  const staleRead = sync.startRead();                       // taken before any save
  const first = entry("save-1", 0, { reason: "fit", reasonItemId: "t1" });
  const afterFirst = sync.saved(first);                     // acknowledged: supersedes the stale read, overlays once
  assert.equal(sync.current.totalDecisions, 101);
  assert.equal(sync.current.recent[0].id, "save-1");
  const second = entry("save-2", 0, { decision: "wore", itemIds: ["t1", "b1", "s1"] });
  const afterSecond = sync.saved(second);                   // rapid second save
  assert.equal(sync.current.totalDecisions, 102);
  assert.equal(sync.current.outfitsWorn, 61);
  // Stale and superseded reads are dropped, whatever order they arrive in.
  assert.equal(sync.finishRead(staleRead, aggregate()), false);
  assert.equal(sync.finishRead(afterFirst, aggregate({ totalDecisions: 101 })), false);
  assert.equal(sync.current.totalDecisions, 102);
  assert.deepEqual(sync.current.recent.slice(0, 2).map((e) => e.id), ["save-2", "save-1"]);
  // The read started after the last acknowledgement is authoritative. The server's totals
  // already include both saves, even though the first has aged out of its 12-entry recent
  // list, and they are used as they are, not added to again.
  const authoritative = aggregate({
    totalDecisions: 102, outfitsWorn: 61, wornItemIds: { t1: 10, b1: 1, s1: 1 },
    recent: [second, ...Array.from({ length: 11 }, (_, i) => entry(`newer${i}`, 0, { requestId: `newer${i}` }))],
  });
  assert.equal(sync.finishRead(afterSecond, authoritative), true);
  assert.equal(sync.current.totalDecisions, 102);
  assert.equal(sync.current.outfitsWorn, 61);
  assert.deepEqual(sync.current.wornItemIds, { t1: 10, b1: 1, s1: 1 });
  assert.ok(!sync.current.recent.some((e) => e.id === "save-1"), "the aged-out save is not replayed");
  // No history is retained between saves: state is just the snapshot and a counter.
  assert.deepEqual(Object.keys(sync).sort(), ["current", "newest"]);
  // A failed read that was superseded is not reportable; the newest one is.
  const lost = sync.startRead();
  const newest = sync.startRead();
  assert.equal(sync.isNewest(lost), false);
  assert.equal(sync.isNewest(newest), true);
});

test("saved-feedback counters are safe for item ids like __proto__ and constructor", () => {
  const empty: StyleInsights = { totalDecisions: 0, outfitsWorn: 0, swaps: 0, skips: 0, wornItemIds: {}, recent: [] };
  const wore = entry("w", 0, { decision: "wore", itemIds: ["__proto__", "constructor", "toString", "t1"] });
  let result = withSavedFeedback(empty, wore);
  result = withSavedFeedback(result, entry("w2", 0, { decision: "wore", itemIds: ["constructor", "__proto__"], requestId: "w2" }));
  assert.equal(Object.getPrototypeOf(result.wornItemIds), Object.prototype, "prototype untouched");
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  for (const [id, count] of [["__proto__", 2], ["constructor", 2], ["toString", 1], ["t1", 1]] as const) {
    assert.ok(Object.hasOwn(result.wornItemIds, id), id);
    assert.equal(result.wornItemIds[id], count, id);
  }
  // The same ids from the server (JSON) rank without NaN or inherited reads.
  const counts = JSON.parse('{"__proto__":2,"constructor":3}') as Record<string, number>;
  const wardrobe = [g("constructor", "Tops"), g("__proto__", "Bottoms"), g("toString", "Shoes")];
  const context = ctx({ rotationCounts: counts });
  const score = scoreItems(wardrobe, context).score;
  assert.ok(Number.isFinite(score), `score ${score}`);
  assert.equal(scoreItems(wardrobe, ctx({ rotationCounts: {} })).score - score, 6 + 4 - 0, "own counts only: 3→6, 2→4, none→0");
  assert.deepEqual(rankOutfits(wardrobe, context, 5), [["constructor", "__proto__", "toString"]]);
  assert.deepEqual(rankOutfits(wardrobe, ctx({ rotationCounts: {} }), 5), [["constructor", "__proto__", "toString"]]);
  assert.equal(buildLook(wardrobe, context).complete, true);
});
