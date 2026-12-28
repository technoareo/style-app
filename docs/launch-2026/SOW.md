# Statement of Work

## 1. Delivery objective

Deliver a production-controlled consumer MVP that proves the Wardrobe Memory loop on the public web and in mobile store betas by 21 December 2026. Public store distribution follows approval and Google testing eligibility.

## 2. Workstreams and acceptance criteria

### WS1 — Release foundation

Deliver schema migrations and backfills for extraction jobs, field edits, consents, wear events, feedback reasons, analytics events, feature flags, and added item attributes.

Acceptance:

- Upgrade and rollback are tested on a production-like copy.
- Existing users/items remain usable.
- Capture, weather, feedback, Wear Test, notifications, and PWA cache each have independent kill switches.
- Audit records never contain image bytes, passwords, session tokens, or API keys.

### WS2 — Capture and AI review

Journey: tap Add → camera/gallery → immediate placeholder in Closet → background analysis → review low-confidence fields first → confirm.

Acceptance:

- Return to Closet within 5 seconds after upload admission.
- JPEG, PNG, WebP, and iPhone HEIC accepted; orientation normalized; GPS EXIF removed.
- Duplicate submission is idempotent; retry is rate-limited.
- High/Medium/Low confidence labels replace misleading percentages.
- Manual entry is always available; provider failure cannot lose the original item.
- Every changed field is recorded as model value, final value, confidence band, provider/version, and timestamp.
- On the launch benchmark: category ≥90%, coarse colour ≥85%, pattern ≥80%; median confirmed-item time ≤45 seconds; ≤25% fields corrected; no silent unsupported material/fit claims.

### WS3 — Closet

Screens/components: Rack home, search/filter sheet, status chips, processing/error card, item detail/edit, delete confirmation, empty/minimum-closet guidance.

Acceptance:

- 150-item wardrobe remains responsive on target phones.
- Search/filter results update in ≤300 ms locally after data load.
- Unavailable/laundry state is visible and respected everywhere.
- Deletion removes the item from looks and queues photo deletion per policy.

### WS4 — Today and Wardrobe Memory

Journey: open Today → see one complete look → understand why → swap an item or alternative → record outcome.

Acceptance:

- Main answer renders from cached wardrobe data in ≤2 seconds after authenticated shell load.
- One main look and up to two alternatives; never invent an item.
- Weather, occasion, indoor/AC, availability, comfort boundaries, repetition, and feedback influence rank.
- Show no more than three plain-language reason chips and, when relevant, one “not chosen” explanation.
- Wore / Swap / Not today supports reasons such as comfort, fit, temperature, modesty, sensory issue, formality, laundry, mood, and repetition.
- A deterministic test proves that feedback changes a later ranking without breaking hard constraints.

### WS5 — Looks and Wear Test

Launch saved-look parity; keep Wear Test behind a flag.

Acceptance:

- Create, edit, save, and delete a look using owned items; save within six taps from item selection.
- Wear Test never adds a candidate to the owned closet without confirmation.
- Output includes compatible owned looks, missing categories, confidence, and reasons; no body scoring or purchase claim.
- If beta usability or vision gates fail by 9 December, Wear Test moves to January without delaying launch.

### WS6 — Mobile delivery

Use Capacitor around the responsive application; do not rewrite in React Native/Flutter for this milestone.

Native value must include camera/photo picker, secure credential/session storage, local notifications, haptics where appropriate, deep links, native share, network/offline handling, and platform-correct safe areas/back behavior.

Acceptance:

- TestFlight and Play closed-test builds install, authenticate, capture, review, recommend, log feedback, delete account, and recover after network interruption on real devices.
- Store metadata, screenshots, privacy answers, reviewer account/instructions, and support/deletion URLs are complete.
- Apple submission describes native value; a thin website wrapper is not submitted.

### WS7 — Production and operations

Acceptance:

- Domain, trusted TLS, SMTP, host, production secrets, monitoring, error tracking, uptime alerts, and support inbox are live.
- Encrypted off-host backup runs automatically; restore onto a separate environment is witnessed and timed.
- Health checks cover web, database, queue, worker freshness, storage capacity, mail, and AI-provider failure.
- Incident, rollback, deletion, support, and store-release runbooks have named owners.

### WS8 — Analytics and beta

Core events: signup_started/completed, item_upload_started/accepted, extraction_completed/failed, item_confirmed, today_viewed, outfit_swapped, wear_feedback_recorded, look_saved, account_deleted.

Acceptance:

- Events are first-party, pseudonymous, documented, consent-compatible, and deduplicated.
- A funnel report can show activation, item correction, feedback, retention, latency, failure rate, and AI cost.
- 10–20 invited testers sign consent/feedback terms and cover iOS/Android plus accessibility and poor-network cases.

## 3. Explicit exclusions

Crowded-photo detection, social/public wardrobes, followers, messaging, resale, affiliate marketplace, shopping feed, avatar/full-body virtual try-on, body/beauty scoring, human styling marketplace, family accounts, and broad calendar/receipt integrations.

## 4. Definition of done

A workstream is done only when code, migrations, automated tests, real-device evidence, monitoring, rollback, documentation, and product acceptance are complete. A screenshot or local demo alone is not completion.

## 5. Change control

Scope freezes 25 November. Any addition must identify the removed item, schedule impact, privacy impact, test impact, and rollback. After 14 December only release-blocking fixes are accepted.

