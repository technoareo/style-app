import { isGarmentUnavailable, type Garment } from "./types";
import { combinationPenalty, pieceMemoryPoints, type WardrobeMemory } from "./memory";
export type Season = NonNullable<Garment["seasons"]>[number];
export type StyleContext = {
  occasion: "everyday" | "work" | "evening" | "formal";
  temperature: number;
  indoorAc?: boolean;
  variation: number;
  /** Chosen by the user, never inferred. Absent or "any" = no season preference. */
  season?: Season | "any";
  /** Private wear counts used to favour variety; hard occasion/season rules still win. */
  rotationCounts?: Record<string, number>;
  /** Snapshot of recent private feedback; only ever lowers a score, never overrides a hard rule. */
  memory?: WardrobeMemory;
};
/**
 * How well the main pieces (everything except a cold-weather layer) are
 * CONFIRMED for the chosen plan, using only tags the user saved:
 * "confirmed" = every main piece tagged for it, "partial" = some tagged or
 * tagged for a closely related occasion and none contradicting, "unconfirmed"
 * = no tags either way (older items), "mismatch" = at least one main piece
 * explicitly tagged for something else.
 */
export type Suitability = "confirmed" | "partial" | "unconfirmed" | "mismatch";
export type LookResult = {
  items: Garment[];
  complete: boolean;
  message: string;
  notes: string[];
  missingPieces?: string[];
  suitability?: Suitability;
};
/** The item tag that answers each plan. "formal" is the dress-code plan; its tag is "event". */
const OCCASION_TAG = {
  everyday: "everyday",
  work: "work",
  evening: "evening",
  formal: "event",
} as const;
const OCCASION_LABEL = {
  everyday: "everyday",
  work: "work",
  evening: "evening",
  formal: "formal event",
} as const;
/**
 * Occasion tags that are compatible with, but weaker than, the plan's own tag.
 * They are never a mismatch and never counted as a confirmed fit. The formal
 * plan only ever sees pieces whose dress code the user set to Formal, and
 * formality stays authoritative: a formal gown tagged "evening" or a formal
 * suit tagged "work" is a plausible event outfit.
 */
const NEAR_TAGS: Record<StyleContext["occasion"], readonly string[]> = {
  everyday: [],
  work: [],
  evening: ["event"],
  formal: ["evening", "work"],
};
/** How many outfits "Another combination" can walk through. */
const VARIATION_POOL = 30;
/** Never let a single, very strong outfit make "Another combination" a no-op. */
const MIN_VARIETY = 3;
/** Per-category candidates kept after sorting by relevance. */
const SLOT_CAP = 60;
const LAYER_BELOW = 20;
const HOT_AT = 27;
const WINTER_WARM_AT = 25;
const SUMMER_COLD_AT = 10;

type Tier = "hit" | "near" | "unknown" | "miss";
type Fit = { hit: number; miss: number; near: number };
const tagFit = (
  tags: readonly string[] | undefined,
  want: string,
  near: readonly string[] = [],
): Tier =>
  !tags?.length
    ? "unknown"
    : tags.includes(want)
      ? "hit"
      : near.some((n) => tags.includes(n))
        ? "near"
        : "miss";
const seasonOf = (context: StyleContext) =>
  context.season && context.season !== "any" ? context.season : null;
const occasionTier = (g: Garment, context: StyleContext) =>
  tagFit(
    g.occasions,
    OCCASION_TAG[context.occasion],
    context.occasion === "formal" && g.formality !== "formal"
      ? []
      : NEAR_TAGS[context.occasion],
  );
const seasonTier = (g: Garment, context: StyleContext): Tier | null => {
  const season = seasonOf(context);
  return season ? tagFit(g.seasons, season) : null;
};
const fitOf = (g: Garment, context: StyleContext): Fit => {
  const fit: Fit = { hit: 0, miss: 0, near: 0 };
  for (const tier of [occasionTier(g, context), seasonTier(g, context)])
    if (tier && tier !== "unknown") fit[tier] += 1;
  return fit;
};
/** Fewest explicit mismatches first, then most confirmed matches, then related-occasion matches. */
const byFit = (a: Fit, b: Fit) =>
  a.miss - b.miss || b.hit - a.hit || b.near - a.near;
/** Names the dimension that actually conflicts, e.g. "Beach tee (seasons: summer, not winter)". */
const mismatchReason = (g: Garment, context: StyleContext) => {
  const parts: string[] = [];
  if (occasionTier(g, context) === "miss")
    parts.push(
      `occasions: ${g.occasions!.join("/")}, not ${OCCASION_TAG[context.occasion]}`,
    );
  if (seasonTier(g, context) === "miss")
    parts.push(`seasons: ${g.seasons!.join("/")}, not ${seasonOf(context)}`);
  return `${g.name || g.category} (${parts.join("; ")})`;
};
const joinReasons = (items: Garment[], context: StyleContext) =>
  items
    .slice(0, 3)
    .map((g) => mismatchReason(g, context))
    .join(", ") + (items.length > 3 ? " and more" : "");
const sumFit = (items: Garment[], context: StyleContext) =>
  items.reduce<Fit>(
    (total, g) => {
      const f = fitOf(g, context);
      return {
        hit: total.hit + f.hit,
        miss: total.miss + f.miss,
        near: total.near + f.near,
      };
    },
    { hit: 0, miss: 0, near: 0 },
  );

export const categorySlot = (category: string) => {
  const c = category.toLowerCase().trim();
  if (/^(tops?|shirts?|t-shirts?|blouses?|knitwear)$/.test(c)) return "top";
  if (/^(bottoms?|pants|trousers|jeans|skirts?|shorts)$/.test(c))
    return "bottom";
  if (/^(dresses|dress|jumpsuits?|one-piece)$/.test(c)) return "onepiece";
  if (/^(shoes|footwear|sneakers|boots|loafers|sandals|heels)$/.test(c))
    return "shoes";
  if (/^(outerwear|jackets?|coats?|blazers?|cardigans?)$/.test(c))
    return "layer";
  if (/^(accessories|accessory|bags?|jewelry|belts?|scarves)$/.test(c))
    return "accessory";
  return "unknown";
};
const neutral = (c: string) =>
  /black|white|cream|ivory|beige|sand|navy|indigo|denim|grey|gray|brown|tan/.test(
    c.toLowerCase(),
  );
const colorScore = (items: Garment[]) => {
  const colored = items.filter((g) => g.color && !neutral(g.color));
  const patterned = items.filter(
    (g) => g.pattern && !/solid|plain|unknown/i.test(g.pattern),
  );
  return (
    (colored.length <= 1
      ? 8
      : colored.every(
            (g) => g.color.toLowerCase() === colored[0].color.toLowerCase(),
          )
        ? 5
        : -3) -
    Math.max(0, patterned.length - 1) * 4
  );
};
const formalityPoints = (g: Garment, context: StyleContext) =>
  context.occasion === "work" || context.occasion === "evening"
    ? g.formality === "smart" || g.formality === "formal"
      ? 5
      : -2
    : g.formality === "casual"
      ? 3
      : 0;
/** Wear count for a piece. Own properties only: an id like "constructor" must not read inherited members. */
const wornCount = (counts: StyleContext["rotationCounts"], id: string) =>
  counts && Object.hasOwn(counts, id) ? counts[id] : 0;
/** Straightforward reference score of a set of pieces; the fast search below must agree with it. */
export function scoreItems(
  items: Garment[],
  context: StyleContext,
  options: { combinations?: boolean } = {},
) {
  return {
    ...sumFit(items, context),
    score:
      colorScore(items) +
      items.reduce(
        (sum, g) =>
          sum +
          formalityPoints(g, context) -
          Math.min(6, wornCount(context.rotationCounts, g.id) * 2) -
          pieceMemoryPoints(context.memory, g.id),
        0,
      ) -
      (options.combinations === false ? 0 : combinationPenalty(items.map((g) => g.id), context.memory)),
  };
}

/** Per-item numbers computed once, so ranking 60x60x60 outfits allocates nothing per outfit. */
type Info = Fit & {
  g: Garment;
  form: number;
  colored: boolean;
  color: string;
  patterned: boolean;
  rotation: number;
  memory: number;
};
const infoOf = (g: Garment, context: StyleContext): Info => ({
  ...fitOf(g, context),
  g,
  form: formalityPoints(g, context),
  colored: !!g.color && !neutral(g.color),
  color: g.color.toLowerCase(),
  patterned: !!g.pattern && !/solid|plain|unknown/i.test(g.pattern),
  rotation: Math.min(6, wornCount(context.rotationCounts, g.id) * 2),
  memory: pieceMemoryPoints(context.memory, g.id),
});
type Base = Fit & {
  items: Garment[];
  key: string;
  /** Collision-free identity of the base's pieces by slot (ids may contain any character). */
  id: string;
  form: number;
  colored: number;
  firstColor: string;
  mixed: boolean;
  patterned: number;
  rotation: number;
  memory: number;
};
/** JSON of a typed [slot, id] array per piece: unambiguous, unlike joining ids with a comma. */
const identityOf = (pieces: readonly Garment[]) =>
  JSON.stringify(pieces.map((g) => [categorySlot(g.category), g.id]));
const baseOf = (parts: Info[]): Base => {
  const base: Base = {
    items: parts.map((p) => p.g),
    key: parts.map((p) => p.g.id).join(),
    id: identityOf(parts.map((p) => p.g)),
    hit: 0,
    miss: 0,
    near: 0,
    form: 0,
    colored: 0,
    firstColor: "",
    mixed: false,
    patterned: 0,
    rotation: 0,
    memory: 0,
  };
  for (const p of parts) {
    base.hit += p.hit;
    base.miss += p.miss;
    base.near += p.near;
    base.form += p.form;
    base.rotation += p.rotation;
    base.memory += p.memory;
    if (p.patterned) base.patterned += 1;
    if (p.colored) {
      if (!base.colored) base.firstColor = p.color;
      else if (p.color !== base.firstColor) base.mixed = true;
      base.colored += 1;
    }
  }
  return base;
};
/** Optional counters for tests: how many pairs were scanned and the most entries ever held at once. */
export type SearchStats = { examined: number; maxRetained: number };
type Entry = Fit & { base: Base; shoe: Info; score: number; key: string; memory: number };
/** base identity -> shoe id -> points, for exact recorded combinations that can occur right now. */
type ComboIndex = Map<string, Map<string, number>>;
/** True when the memory penalty, not the outfit's own merit, put MIN_VARIETY clean outfits ahead of it. */
const decisivelyDemoted = (o: Entry, clean: readonly Entry[]) =>
  o.memory > 0 &&
  clean.filter((c) => c.score > o.score && c.score <= o.score + o.memory).length >= MIN_VARIETY;
const keyOf = (base: Base, shoe: Info) => `${base.key},${shoe.g.id}`;

/**
 * The best `limit` outfits in the order: fewest mismatches, most matches, most
 * related matches, highest formality/colour score, item ids. A bounded
 * selection: it looks at every base x shoe pair but only ever keeps `limit`.
 */
function bestOutfits(
  bases: Base[],
  shoes: Info[],
  limit: number,
  stats?: SearchStats,
  combos?: ComboIndex,
): Entry[] {
  const top: Entry[] = [];
  // Negative: the candidate ranks ahead of `o`. The key is only built on a full tie.
  const compare = (
    o: Entry,
    miss: number,
    hit: number,
    near: number,
    score: number,
    base: Base,
    shoe: Info,
  ) =>
    miss - o.miss ||
    o.hit - hit ||
    o.near - near ||
    o.score - score ||
    keyOf(base, shoe).localeCompare(o.key);
  for (const base of bases) {
    const comboByShoe = combos?.get(base.id);
    for (const shoe of shoes) {
      if (stats) stats.examined += 1;
      const miss = base.miss + shoe.miss;
      const hit = base.hit + shoe.hit;
      const near = base.near + shoe.near;
      const coloredCount = base.colored + (shoe.colored ? 1 : 0);
      const mixed =
        base.mixed ||
        (base.colored > 0 && shoe.colored && shoe.color !== base.firstColor);
      const patterned = base.patterned + (shoe.patterned ? 1 : 0);
      // Piece penalties are per base/shoe; an exact recorded combination adds its own.
      const memory = base.memory + shoe.memory + (comboByShoe?.get(shoe.g.id) ?? 0);
      const score =
        (coloredCount <= 1 ? 8 : mixed ? -3 : 5) -
        Math.max(0, patterned - 1) * 4 +
        base.form +
        shoe.form -
        base.rotation -
        shoe.rotation -
        memory;
      if (
        top.length === limit &&
        compare(top[limit - 1], miss, hit, near, score, base, shoe) >= 0
      )
        continue;
      let at = top.length;
      while (
        at > 0 &&
        compare(top[at - 1], miss, hit, near, score, base, shoe) < 0
      )
        at -= 1;
      top.splice(at, 0, {
        base,
        shoe,
        hit,
        miss,
        near,
        score,
        key: keyOf(base, shoe),
        memory,
      });
      if (stats) stats.maxRetained = Math.max(stats.maxRetained, top.length);
      if (top.length > limit) top.pop();
    }
  }
  return top;
}

/** Winter chosen with a hot day (or summer with a cold one): likely a slip, so say so. */
export const seasonTemperatureWarning = (
  context: Pick<StyleContext, "season" | "temperature">,
) => {
  if (context.season === "winter" && context.temperature >= WINTER_WARM_AT)
    return `Winter is selected but the temperature is ${context.temperature}°C. Check the season and temperature you entered.`;
  if (context.season === "summer" && context.temperature <= SUMMER_COLD_AT)
    return `Summer is selected but the temperature is ${context.temperature}°C. Check the season and temperature you entered.`;
  return "";
};

/** Hard rules for any piece in any outfit: owned, available, reviewed and a known kind of garment. */
const isUsable = (g: Garment) =>
  !isGarmentUnavailable(g) &&
  g.reviewed !== false &&
  categorySlot(g.category) !== "unknown";
/** Usable and allowed by the plan: formal events need formal pieces; hot days exclude warm ones. */
const isSelectable = (g: Garment, context: StyleContext) =>
  isUsable(g) &&
  !(context.occasion === "formal" && g.formality !== "formal") &&
  !(context.temperature >= HOT_AT && g.warmth === "warm");

function candidateGroups(wardrobe: Garment[], context: StyleContext) {
  const candidates = wardrobe.filter((g) => isSelectable(g, context));
  // Most relevant first (fit, then formality, then id), so the per-category
  // cap keeps the relevant pieces and never depends on the order they were added.
  const groups = (slot: string) =>
    candidates
      .filter((g) => categorySlot(g.category) === slot)
      .map((g) => infoOf(g, context))
      .sort(
        (a, b) =>
          byFit(a, b) || b.form - a.form || a.g.id.localeCompare(b.g.id),
      )
      .slice(0, SLOT_CAP);
  return groups;
}
type Groups = ReturnType<typeof candidateGroups>;
/**
 * The layer buildLook adds for the weather (or air-conditioning) for a chosen
 * set of main pieces. Scored without recorded combinations so that resolving
 * those combinations below can ask the same question without circularity.
 */
/** Under indoor air-conditioning on a mild day, only a light, tag-matching layer is offered. */
const layerFits = (g: Garment, miss: number, context: StyleContext) =>
  !context.indoorAc || context.temperature < LAYER_BELOW || (g.warmth !== "warm" && miss === 0);
function chooseLayer(groups: Groups, core: Garment[], context: StyleContext): Garment | undefined {
  if (!(context.temperature < LAYER_BELOW || context.indoorAc)) return undefined;
  return groups("layer")
    .filter(({ g, miss }) => layerFits(g, miss, context))
    .map((p) => ({ p, score: scoreItems([...core, p.g], context, { combinations: false }).score }))
    .sort((a, b) => byFit(a.p, b.p) || b.score - a.score)[0]?.p.g;
}
/**
 * Recorded whole-outfit combinations that can occur right now, indexed by
 * their main-piece base and shoe so the ranking loop does an O(1) lookup with
 * no allocation. A recorded set only counts when it is exactly what would be
 * shown today: the same main pieces and the same weather layer (or none).
 */
function resolveCombinations(
  wardrobe: Garment[],
  groups: Groups,
  context: StyleContext,
): ComboIndex | undefined {
  const recorded = context.memory?.combinations;
  if (!recorded?.length) return undefined;
  const byId = new Map(wardrobe.map((g) => [g.id, g]));
  let index: ComboIndex | undefined;
  for (const combination of recorded) {
    const pieces = combination.itemIds.map((id) => byId.get(id));
    if (pieces.some((piece) => !piece)) continue;
    const all = pieces as Garment[];
    const slot = (name: string) => all.filter((g) => categorySlot(g.category) === name);
    const layers = slot("layer");
    const [tops, bottoms, ones, shoes] = [slot("top"), slot("bottom"), slot("onepiece"), slot("shoes")];
    const shaped =
      layers.length <= 1 &&
      shoes.length === 1 &&
      all.length === layers.length + shoes.length + tops.length + bottoms.length + ones.length &&
      ((ones.length === 1 && !tops.length && !bottoms.length) ||
        (!ones.length && tops.length === 1 && bottoms.length === 1));
    if (!shaped) continue;
    const mainPieces = ones.length ? ones : [tops[0], bottoms[0]];
    const baseKey = identityOf(mainPieces);
    const core = [...mainPieces, shoes[0]];
    if ((chooseLayer(groups, core, context)?.id ?? "") !== (layers[0]?.id ?? "")) continue;
    index ??= new Map();
    const row = index.get(baseKey) ?? new Map<string, number>();
    row.set(shoes[0].id, Math.max(row.get(shoes[0].id) ?? 0, combination.points));
    index.set(baseKey, row);
  }
  return index;
}
function baseList(groups: Groups) {
  const bases: Base[] = groups("onepiece").map((p) => baseOf([p]));
  const bottoms = groups("bottom");
  for (const top of groups("top"))
    for (const bottom of bottoms) bases.push(baseOf([top, bottom]));
  return bases;
}
/**
 * The ranked outfits (best first, at most `limit`) as lists of item ids,
 * without building a look. Exposed so tests can check the full ordering.
 */
export function rankOutfits(
  wardrobe: Garment[],
  context: StyleContext,
  limit = VARIATION_POOL,
  stats?: SearchStats,
): string[][] {
  const groups = candidateGroups(wardrobe, context);
  const bases = baseList(groups);
  const shoes = groups("shoes");
  if (!bases.length || !shoes.length) return [];
  return bestOutfits(bases, shoes, limit, stats, resolveCombinations(wardrobe, groups, context)).map((o) => [
    ...o.base.items.map((g) => g.id),
    o.shoe.g.id,
  ]);
}

/** The plan as the person chose it, e.g. "work in winter". */
const planLabel = (context: StyleContext) => {
  const season = seasonOf(context);
  return season
    ? `${OCCASION_LABEL[context.occasion]} in ${season}`
    : OCCASION_LABEL[context.occasion];
};
/**
 * Adds the honest explanation of an outfit (dress code, warmth, how well the
 * tags confirm it) to `notes` and returns its suitability. Shared by the built
 * look and by an outfit the person composed, so both say the same true things.
 */
function explainChoice(
  notes: string[],
  core: Garment[],
  layer: Garment | undefined,
  choice: Garment[],
  context: StyleContext,
): Suitability {
  const season = seasonOf(context);
  const plan = planLabel(context);
  if (
    (context.occasion === "work" || context.occasion === "evening") &&
    choice.some(
      (g) =>
        g.formality === "casual" || !g.formality || g.formality === "unknown",
    )
  )
    notes.push("Best available combination; check your event’s dress code.");
  if (choice.some((g) => !g.warmth || g.warmth === "unknown"))
    notes.push("Warmth is unconfirmed. Check comfort before heading out.");
  // Suitability describes the main outfit only: a layer is chosen for the
  // temperature and must not downgrade (or upgrade) the core, but is reported.
  const total = sumFit(core, context);
  const dims = season ? 2 : 1;
  const suitability: Suitability = total.miss
    ? "mismatch"
    : total.hit === core.length * dims
      ? "confirmed"
      : total.hit || total.near
        ? "partial"
        : "unconfirmed";
  const main = layer ? "main pieces" : "pieces";
  if (suitability === "mismatch")
    notes.push(
      `Closest match, not a confirmed fit for ${plan}: ${joinReasons(
        core.filter((g) => fitOf(g, context).miss > 0),
        context,
      )}. Tag more pieces for ${plan} to improve this.`,
    );
  else if (suitability === "confirmed")
    notes.push(
      `${layer ? "Every one of the main pieces" : "Every piece"} is tagged for ${plan}.`,
    );
  else if (suitability === "partial" && total.hit) {
    // Say which dimension each piece actually supports.
    const count = (tier: (g: Garment) => Tier | null) =>
      core.filter((g) => tier(g) === "hit").length;
    const parts = [
      `${count((g) => occasionTier(g, context))} of ${core.length} ${main} tagged for ${OCCASION_LABEL[context.occasion]}`,
    ];
    if (season)
      parts.push(
        `${count((g) => seasonTier(g, context))} of ${core.length} ${main} tagged for ${season}`,
      );
    notes.push(
      `${parts.join(", ")}; the others have no matching tag yet, so their fit is unconfirmed.`,
    );
  } else if (suitability === "partial")
    notes.push(
      `No piece is tagged for ${plan} itself; ${NEAR_TAGS[context.occasion].join(" or ")}-tagged pieces suit it and are used.`,
    );
  else
    notes.push(
      `No piece is tagged for ${plan} yet, so this is chosen by formality and colour only. Add seasons and occasions to your items to improve it.`,
    );
  if (layer && fitOf(layer, context).miss > 0)
    notes.push(
      `The layer is added for warmth at ${context.temperature}°C and is not confirmed for ${plan}: ${mismatchReason(layer, context)}.`,
    );
  return suitability;
}
export function buildLook(
  wardrobe: Garment[],
  context: StyleContext,
): LookResult {
  const formal = context.occasion === "formal";
  const groups = candidateGroups(wardrobe, context);
  const bases = baseList(groups);
  const shoes = groups("shoes");
  if (!bases.length || !shoes.length) {
    const missingPieces: string[] = [];
    if (!bases.length) {
      const hasTop = groups("top").length > 0;
      const hasBottom = groups("bottom").length > 0;
      missingPieces.push(hasTop ? "A bottom or a dress" : hasBottom ? "A top or a dress" : "A top and bottom, or a dress");
    }
    if (!shoes.length) missingPieces.push("A pair of shoes");
    const missing = !bases.length
      ? "a reviewed top and bottom, or a dress"
      : "reviewed shoes";
    return {
      items: [],
      complete: false,
      message: formal
        ? `No complete formal outfit yet. Add formal ${missing}, or choose another occasion.`
        : `Add ${missing} to build a complete look.`,
      notes: [],
      missingPieces,
    };
  }
  const options = bestOutfits(
    bases,
    shoes,
    VARIATION_POOL,
    undefined,
    resolveCombinations(wardrobe, groups, context),
  );
  // Variation walks the strongest relevance tier first. Only when that tier has
  // fewer than MIN_VARIETY outfits does it continue into the next-strongest, so
  // it never skips a stronger tier and never reaches a mismatched outfit while
  // a mismatch-free one exists.
  const free = options.filter((o) => o.miss === options[0].miss);
  const pool: Entry[] = [];
  for (let i = 0; i < free.length && pool.length < MIN_VARIETY;) {
    const tier = free.filter(
      (o) => o.hit === free[i].hit && o.near === free[i].near,
    );
    // Recent private feedback is a bounded score penalty, so it reorders the
    // tier. It only removes an outfit from the first tier's walk when the
    // penalty itself was decisive: at least MIN_VARIETY penalty-free outfits
    // that it would otherwise have matched or beaten now outscore it. A
    // large score lead is never overturned this way (a piece's penalty is
    // capped at MEMORY_MAX_PIECE_POINTS, a whole combination's at MEMORY_POINTS).
    const clean = tier.filter((o) => !o.memory);
    const usable = pool.length
      ? tier
      : tier.filter((o) => !decisivelyDemoted(o, clean));
    // The first tier is used whole; later tiers only top the pool up to MIN_VARIETY.
    pool.push(
      ...(pool.length ? usable.slice(0, MIN_VARIETY - pool.length) : usable),
    );
    i += tier.length;
  }
  const picked = pool[Math.abs(context.variation) % pool.length];
  const core = [...picked.base.items, picked.shoe.g];
  const choice = [...core];
  const notes = [
    "Only items in your wardrobe are included.",
    "Colors and patterns are balanced with a simple outfit rule.",
  ];
  let layer: Garment | undefined;
  if (context.temperature < LAYER_BELOW || context.indoorAc) {
    layer = chooseLayer(groups, core, context);
    if (layer) {
      choice.push(layer);
      if (context.indoorAc && context.temperature >= LAYER_BELOW) {
        notes.push("A removable layer is included for indoor air-conditioning.");
      }
    }
    else
      notes.push(context.indoorAc
        ? "No suitable layer available for air-conditioning."
        : "No suitable layer available. Add one for this temperature.");
  }
  const suitability = explainChoice(notes, core, layer, choice, context);
  return {
    items: choice,
    complete: true,
    message:
      suitability === "mismatch"
        ? `Closest ${OCCASION_LABEL[context.occasion]} combination`
        : context.occasion === "everyday"
          ? "Your daily edit"
          : `Your ${context.occasion} look`,
    notes,
    suitability,
  };
}
/** How many replacements "Swap a piece" offers. */
export const SWAP_CHOICES = 2;
const SLOT_NOUN: Record<string, string> = {
  top: "top",
  bottom: "bottom",
  onepiece: "dress or one-piece",
  shoes: "pair of shoes",
  layer: "layer",
};
/** `mismatch`: tagged only for something else; offered only when nothing tag-compatible exists. */
export type SwapChoice = { garment: Garment; note: string; mismatch: boolean };
export type SwapChoices = { target: Garment; choices: SwapChoice[]; empty: string };

/**
 * Up to SWAP_CHOICES like-for-like replacements for one piece of the displayed
 * outfit, from the person's own Closet. Every other piece (a displayed layer
 * included) stays exactly as it is. A replacement must obey the same hard rules
 * as any recommendation (available, reviewed, formal plan, hot day, layer rule),
 * is never a piece already in the outfit, and is ranked by the same fit tiers
 * and score as the ranker, so recent private feedback applies. A piece tagged
 * for another plan is offered only when no tag-compatible one exists.
 */
export function swapChoices(
  wardrobe: Garment[],
  context: StyleContext,
  current: Garment[],
  targetId: string,
): SwapChoices | null {
  const target = current.find((g) => g.id === targetId);
  if (!target) return null;
  const slot = categorySlot(target.category);
  const inLook = new Set(current.map((g) => g.id));
  const sameKind = wardrobe.filter((g) => !inLook.has(g.id) && categorySlot(g.category) === slot);
  const ranked = sameKind
    .filter((g) => isSelectable(g, context))
    .map((g) => ({ g, fit: fitOf(g, context) }))
    .filter(({ g, fit }) => slot !== "layer" || layerFits(g, fit.miss, context))
    .map((entry) => ({
      ...entry,
      score: scoreItems(current.map((c) => (c.id === targetId ? entry.g : c)), context).score,
    }))
    .sort((a, b) => byFit(a.fit, b.fit) || b.score - a.score || a.g.id.localeCompare(b.g.id));
  const plan = planLabel(context);
  const tier = ranked.filter((r) => r.fit.miss === ranked[0]?.fit.miss);
  const choices = tier.slice(0, SWAP_CHOICES).map(({ g, fit }) => ({
    garment: g,
    mismatch: fit.miss > 0,
    note:
      (fit.miss
        ? `Not confirmed for ${plan}: ${mismatchReason(g, context)}.`
        : fit.hit
          ? `Tagged for ${plan}.`
          : fit.near
            ? `Suits ${plan} through a related tag.`
            : "No tag for this plan yet, so its fit is unconfirmed.") +
      (context.memory?.pieces.has(g.id) ? " You flagged it for a similar plan recently." : ""),
  }));
  const noun = SLOT_NOUN[slot] ?? "piece";
  return {
    target,
    choices,
    empty: choices.length
      ? ""
      : sameKind.length
        ? `No other ${noun} is eligible to replace ${target.name} for this plan. Pieces that are unavailable, still awaiting review or not suited to the plan are left out.`
        : `You have no other ${noun} in your Closet to replace ${target.name}.`,
  };
}

/** The visible outfit's ids with one piece replaced in place; everything else is untouched. */
export const swapIds = (current: Garment[], targetId: string, replacementId: string) =>
  current.map((g) => (g.id === targetId ? replacementId : g.id));

/**
 * The outfit the person composed, rebuilt from the live Closet, or null when it
 * is no longer valid: a piece was removed, made unavailable or unreviewed,
 * changed to a different kind, no longer suits the plan, or the pieces no longer
 * form a whole outfit. Never returns an outfit containing an unavailable piece.
 */
export function manualLook(
  wardrobe: Garment[],
  context: StyleContext,
  ids: readonly string[],
): LookResult | null {
  if (new Set(ids).size !== ids.length) return null;
  const byId = new Map(wardrobe.map((g) => [g.id, g]));
  const items: Garment[] = [];
  for (const id of ids) {
    const g = byId.get(id);
    if (!g || !isSelectable(g, context)) return null;
    items.push(g);
  }
  const slot = (name: string) => items.filter((g) => categorySlot(g.category) === name);
  const [tops, bottoms, ones, shoes, layers] = [slot("top"), slot("bottom"), slot("onepiece"), slot("shoes"), slot("layer")];
  const whole =
    shoes.length === 1 &&
    layers.length <= 1 &&
    items.length === tops.length + bottoms.length + ones.length + shoes.length + layers.length &&
    ((ones.length === 1 && !tops.length && !bottoms.length) || (!ones.length && tops.length === 1 && bottoms.length === 1));
  if (!whole) return null;
  const [layer] = layers;
  if (layer && !((context.temperature < LAYER_BELOW || context.indoorAc) && layerFits(layer, fitOf(layer, context).miss, context)))
    return null;
  const core = items.filter((g) => g !== layer);
  const notes = [
    "Only items in your wardrobe are included.",
    "You chose some pieces yourself, so this is not the suggested look.",
  ];
  const suitability = explainChoice(notes, core, layer, items, context);
  return { items, complete: true, message: "Your swapped look", notes, suitability };
}
export const suggestLook = (wardrobe: Garment[]) =>
  buildLook(wardrobe, { occasion: "everyday", temperature: 25, variation: 0 })
    .items;
