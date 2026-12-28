# Launch architecture

## 1. Decision

Keep the Next.js/React/TypeScript product as the shared application and API. Deliver web/PWA directly and package the same product with Capacitor for iOS and Android. A native rewrite would consume the launch window without improving the core learning loop.

Capacitor is acceptable only with meaningful native behavior; otherwise Apple’s minimum-functionality review risk remains high.

## 2. Logical design

```text
Web/PWA ───────────────┐
iOS Capacitor shell ───┼─ HTTPS ─ Caddy ─ Next.js app/API ─ SQLite/WAL
Android Capacitor shell┘                   │       │
  camera, secure storage,                 │       ├─ private photo storage
  notifications, deep links              │       ├─ job/lease tables
                                           │       └─ first-party events
                                           ├─ vision worker ─ provider adapter
                                           └─ mail worker ─ SMTP

Off-host: encrypted backups, uptime/error monitoring, optional cloud vision
```

## 3. Application boundaries

- UI never calls an AI vendor directly. API keys remain server-side.
- Upload admission validates size/type/quota, stores a normalized original, creates an idempotent extraction job, and returns immediately.
- Workers use leases, bounded retries, dead-letter state, and heartbeats. A slow model cannot block web requests.
- Recommendation is two-stage: hard eligibility filters, then explainable ranking. An AI model may enrich attributes but cannot override availability or user boundaries.
- Provider output is validated against a versioned JSON schema and normalized taxonomy before persistence.

## 4. Data model additions

Minimum entities:

- `extraction_jobs`: item, status, attempts, lease, provider/model, latency, error class.
- `field_edits`: item, field, suggested/final value, confidence band, source/version.
- `consents`: purpose, version, granted/revoked timestamps.
- `wear_events`: outfit/items, planned/worn date, outcome.
- `feedback_events`: action, reason codes, free note optional.
- `user_boundaries`: modesty, sensory, mobility, footwear, temperature, care constraints.
- `recommendation_runs`: context snapshot, candidates, selected look, explanations, algorithm version.
- `analytics_events`: pseudonymous event, properties allowlist, deduplication key.
- `feature_flags`: environment and cohort targeting with safe defaults.

Every table is user-scoped where applicable. Foreign keys and deletion behavior are explicit. Account deletion queues photos and derived data, then records only a non-identifying completion receipt.

## 5. Storage and scale

SQLite/WAL is acceptable for the capped invitation beta on one application host with short transactions, a single migration owner, queue back-pressure, and measured contention. Photos are not stored as database blobs.

Trigger a PostgreSQL migration plan when any of these occurs:

- multiple app instances are required;
- sustained database-busy/write failure exceeds 1%;
- p95 write latency exceeds 250 ms under representative load;
- active data approaches 10 GB;
- approximately 100–300 daily active users create material concurrent writes;
- operational recovery or analytics workloads interfere with serving traffic.

Use repository/service boundaries now so SQL dialect and identity changes are localized. Do not perform a rushed database migration solely for launch optics.

## 6. AI provider strategy

Implement adapters for local Ollama/Qwen and selected cloud candidates. Benchmark before choosing the default. Candidate brand names—including Kimi/Moonshot, Gemini, Claude, OpenAI, and hosted Qwen—are not approval.

### Provider gate

- Official commercial terms, data retention/training behavior, regional availability, pricing, rate limits, and subprocessors recorded.
- 80-image minimum rights-cleared launch set balanced across category, colour, pattern, lighting, background, and phone type; expand toward 500 real consented photos after beta.
- Blind human ground truth and per-field precision/recall or accuracy.
- Warm/cold latency, timeout, invalid JSON, refusal, cost, and edit rate recorded.
- Manual fallback at 60 seconds; no fabricated certainty.

Local Qwen remains a privacy/failure fallback until it passes latency and accuracy. Kimi is not selected until official multimodal API terms and regional handling are verified. Production default is the lowest-cost candidate that passes quality, privacy, and reliability gates—not simply the cheapest token price.

## 7. Security and privacy

- TLS only; secure, HTTP-only, same-site cookies; CSRF/origin protection; strict per-user authorization on every object.
- Secrets supplied at runtime and never exposed to client bundles, logs, backups, or screenshots.
- Rate limits cover upload, retry, provider switch, auth, recovery, and deletion.
- EXIF GPS is removed; MIME is sniffed; images are decoded/re-encoded; filenames are generated.
- Cloud AI requires a recorded disclosure/consent appropriate to the actual provider contract; revocation affects future processing.
- Logs use allowlists and correlation IDs, not raw prompts/photos or wardrobe text by default.
- Dependency, container, secret, authorization, and upload-abuse checks run in CI.

## 8. Reliability and observability

Track RED metrics for APIs, job age/depth, extraction success/latency/cost/edit rate, mail success, SQLite contention, disk capacity, backup freshness, restore duration, and recommendation validity. Alerts must name an owner and response action.

Objectives for beta:

- Web/API availability ≥99.5%.
- p95 non-AI API latency ≤750 ms.
- ≥95% extraction jobs reach review or clear fallback within 60 seconds.
- Zero cross-user data access in automated and manual tests.
- Recovery point ≤24 hours and demonstrated recovery time ≤4 hours.

