# Business Requirements Document

## 1. Purpose

Style Studio helps people use the clothes they already own more confidently and avoid purchases that do not fit their real life. It is a private daily decision tool, not a public fashion network.

## 2. Target customer and jobs

### Primary segment

Mobile-first adults with 30–150 wearable items who experience wardrobe friction: repeated outfits, forgotten garments, weather/occasion uncertainty, sensory or modesty constraints, or regret after buying.

### Initial beta persona

An urban professional aged roughly 22–45 who takes outfit photos on a phone, plans work and social occasions, and will give brief daily feedback. The beta deliberately recruits varied climates, body presentations, styles, and accessibility needs; it is not trained around a single gender or aesthetic.

### Jobs to be done

- “Help me decide what to wear in under a minute.”
- “Use only items I own and that are available.”
- “Remember what I reject and why.”
- “Help me see whether a possible purchase will create useful outfits.”
- “Keep my wardrobe photos and preferences private.”

## 3. Market baseline and differentiation

| Market pattern | Products demonstrating it | Style Studio decision |
|---|---|---|
| Fast wardrobe capture and background cleanup | Acloset, Whering, Alta | Required parity, single-item-first |
| Daily weather/occasion suggestions | Acloset, Alta, Cladwell | Required parity, explain every choice |
| Outfit boards and calendar | Indyx, Stylebook, Whering | Basic saved looks at launch; calendar later |
| Wear and cost-per-wear analytics | Whering, Indyx, Stylebook | Minimal wear history at launch; richer insights later |
| Social, resale, shopping, stylists | Whering, Combyne, Indyx and others | Explicitly excluded from launch |
| Personal learning from rejection reasons and comfort boundaries | No reviewed product clearly owns the complete loop | Primary wedge: Wardrobe Memory |
| Pre-purchase compatibility based on real wear history | Partial shopping tools exist | Post-launch extension: quantified Wear Test |

## 4. Business outcomes

The beta succeeds if customers build enough closet context to use the daily loop repeatedly. Vanity signups do not count.

### Funnel targets for a 10–20 person beta

| Stage | Target |
|---|---:|
| Account created → first item confirmed | ≥80% |
| First item → 10 confirmed items within 48 hours | ≥60% |
| Users receiving a valid daily look after minimum closet reached | ≥90% |
| Daily suggestion viewed → Wore/Swap/Not today response | ≥40% |
| Users recording ≥3 wear decisions in first 14 days | ≥50% |
| Day-7 retained among activated users | ≥40% |
| Median customer correction rate across extracted fields | ≤25% |
| Beta users saying the recommendation improved after feedback | ≥60% |

These are learning thresholds, not market forecasts. With 10–20 users, report counts as well as percentages.

## 5. Product requirements

### Must launch

- Email account, verification, recovery, sign-out, and in-product account deletion.
- Private per-user wardrobe and photo isolation.
- One-item camera/gallery capture, HEIC support, EXIF location removal, asynchronous processing, retry, manual fallback, and mandatory review.
- Editable attributes: category, subtype, colours, pattern, observable material, formality, warmth, season and occasion suggestions, status, laundry, and availability date.
- Closet browse, search, filter, edit, delete, and visible processing/error states.
- Today screen with one primary look, two alternatives when possible, weather/manual fallback, occasion, indoor/AC context, and short reason chips.
- Hard exclusion of unavailable, laundry, deleted, or incompatible items.
- Wore / Swap / Not today feedback, reason selection, yesterday correction, and a visible effect on later ranking.
- Saved looks and basic outfit assembly.
- Privacy policy, terms, support route, AI disclosure, consent record, analytics disclosure, and data-retention/deletion behavior.
- First-party event analytics, production monitoring, backup alerts, and an operator runbook.

### Should launch behind flags

- Live weather with location permission and manual city/temperature alternative.
- Minimal Wear Test marked beta if it passes user testing: photograph a candidate item and show owned-item pairings, gaps, confidence, and “why not.”
- Local notifications for an opted-in daily look.

### Later

- Calendar import, travel packing, advanced insights, cost per wear, receipt/retailer imports, and weekly coaching.
- Crowded closet photos, automated segmentation, full virtual try-on, and family closets.

## 6. Experience and visual direction

Use the current **“The Rack”** direction: tactile tailor’s-rail structure, chalk/denim/brass-inspired neutrals, large garment imagery, layered cards, and restrained physical motion. The app should feel like a useful personal object, not a dashboard or AI demo.

Navigation: **Today · Closet · Add · Looks · You**. “Add” is a prominent central action. Today must answer the question before showing analytics.

Motion is functional: a garment slides onto the rail after capture; alternatives fan or swipe; feedback produces a short confirmation. Respect reduced-motion settings. All targets are at least 44×44 px. Status is never communicated by colour alone. Buy/Wait/Skip use icon + word + colour with verified 4.5:1 text contrast.

## 7. Commercial model

Launch the December beta free. Do not introduce in-app payments before retention and cost are measured.

Working post-beta hypothesis:

- Free: 75–100 items, core closet, limited weekly recommendations.
- Plus: approximately US$4.99/month or US$39.99/year, localized later.
- Premium value: unlimited items/daily recommendations, memory insights, Wear Test history, advanced planning.

Required unit metrics before pricing: AI cost per confirmed item, infrastructure cost per monthly active user, recommendation cost, support time, store fee, refund rate, and gross margin. Target ≥70% gross margin before scaling paid acquisition.

## 8. Risks and assumptions

- The paid vision provider is undecided; Kimi/Moonshot, Gemini, Claude, OpenAI, hosted Qwen, and local Qwen require the same benchmark and terms review.
- Free local Qwen currently has consumer-unacceptable latency and is a fallback, not the default launch promise.
- A personal Google Play account may require 12 continuously opted-in testers for 14 days before production access.
- Store approvals and 2026 holiday timing are outside the team’s control.
- Legal text requires operator details and professional review appropriate to launch countries.

