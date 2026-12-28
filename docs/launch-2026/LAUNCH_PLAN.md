# Delivery and launch plan

## 1. Milestone schedule

| Dates | Outcome | Accountable role |
|---|---|---|
| 23–25 Nov | Freeze BRD/SOW, founder decisions, schemas, feature flags, provider benchmark protocol | Founder + PM + tech lead |
| 24–30 Nov | Capture v2, wear feedback foundation, analytics, Capacitor proof; buy domain/host, configure SMTP and monitoring | Engineering + founder |
| 1–5 Dec | Today/Memory loop, production deployment, privacy/terms/support, native integrations and store assets | Engineering + product |
| By 2 Dec | Start Google closed test if the personal-account rule applies; recruit ≥12 reliable testers | Founder |
| 6–9 Dec | 10–20 user beta, real-phone matrix, vision benchmark, load/security/accessibility, backup restore | QA + PM + engineering |
| 10 Dec | Submit iOS candidate/TestFlight review package; Android closed build already active | Release owner |
| 10–13 Dec | Fix beta blockers; remove/disable anything missing its gate | Engineering |
| 14 Dec | Release-candidate code freeze | Tech lead |
| 15–17 Dec | Regression, production rehearsal, support/incident rehearsal, final store metadata | QA + operations |
| 18 Dec | Formal go/no-go | Founder + PM + tech lead |
| 19–20 Dec | Staged web rollout, smoke tests, rollback readiness | Release owner |
| 21 Dec | Public web/PWA; TestFlight and Play closed beta; communicate store-public timetable honestly | Founder |
| 12–19 Jan target | Public stores after eligibility, approval, and release gates | Release owner |

## 2. Critical path

Production accounts/domain/SMTP → schema/flags → capture async flow → provider benchmark/default → Today feedback loop → real-phone beta → legal/store materials → recovery/load/security evidence → go/no-go.

Weather, Wear Test, notifications, and advanced motion are removable. Account/privacy, manual capture fallback, owned-item correctness, feedback, monitoring, and restore are not.

## 3. Test and release thresholds

### Automated

- Unit tests for taxonomy, hard filters, ranking, feedback, deletion, consent, and cost calculation.
- Integration tests for auth isolation, migrations, upload pipeline, retries, worker leases, mail, provider timeout, and backup/restore.
- End-to-end journeys on desktop and mobile widths, including empty/loading/error/offline states.
- Dependency/container/secret scans and authorization-negative tests.
- Axe/contrast checks; 4.5:1 normal text; keyboard and screen-reader critical journeys.

### Real-world

- At least two current iPhones and two Android devices, plus one older supported device per platform where available.
- Safari PWA install, TestFlight install, Play closed install, camera, HEIC, low bandwidth, interrupted upload, offline recovery, notification permission denial, and account deletion.
- 10–20 beta customers; no team member substitutes for consumer acceptance.
- Representative 150-item wardrobe performance and concurrent beta load.

### Launch gates

- Zero open severity-1/2 defects; no known cross-user disclosure, data loss, broken deletion, or unrecoverable migration.
- All critical E2E, security, accessibility, Docker, backup/restore, and mobile acceptance green.
- Vision meets the SOW benchmark and falls back safely within 60 seconds.
- p95 non-AI API ≤750 ms; Today useful content ≤2 seconds after shell/data load.
- Production email, TLS, monitoring, alerts, support, legal pages, and off-host restore verified.
- Store reviewer account/instructions and privacy/data-safety answers match real behavior.

## 4. Store constraints

Apple requires an accessible privacy policy, accurate data-use disclosure, in-app account deletion for account-based apps, working reviewer access, and adequate functionality. Apple aims to review many submissions quickly, but complex/new submissions can take longer and availability may take additional time after approval. See the [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) and [review status guidance](https://developer.apple.com/help/app-review/after-submitting-for-review/review-status/).

If the Play account is a new personal account, Google requires at least 12 opted-in closed testers continuously for the preceding 14 days before applying for production access. Review follows that test. This makes a guaranteed 21 December public Play release unsafe. See [Google’s official requirement](https://support.google.com/googleplay/android-developer/answer/14151465). New Android submissions must also meet the current target API rule; for the stated 2026 date, verify the [official target SDK page](https://developer.android.com/google/play/requirements/target-sdk) immediately before build submission.

## 5. Go/no-go meeting on 18 December

**GO web** only if every non-negotiable gate is evidenced and rollback is rehearsed.  
**GO mobile beta** only if native builds pass real-device critical journeys and privacy/store metadata is truthful.  
**GO public store** only if eligibility and approval exist; never describe a closed beta as a public launch.

Any failed privacy, isolation, recovery, deletion, provider-contract, or recommendation-correctness gate is an automatic NO-GO. A failed removable feature gate disables that feature.

## 6. First 30 days

- Daily for week one: error/latency/queue/disk/backup/support review and beta feedback triage.
- Weekly: restore sample, dependency review, funnel/cohort report, vision edit-rate and cost report, and release retro.
- Contact users only under agreed research consent; never inspect private wardrobe content casually.
- Pause invitations when extraction fallback exceeds 5%, p95 queue age exceeds 60 seconds, write failures exceed 1%, or support cannot respond within one business day.
- January decisions: public store rollout, paid-plan experiment, provider default, Wear Test continuation, and PostgreSQL timing.

## 7. Founder decisions due immediately

1. Confirm staged launch language and January store target.
2. Provide legal operator/company name, launch countries, support identity, and privacy contact.
3. Purchase domain/hosting/SMTP and confirm Apple/Google developer-account type/status.
4. Approve a small paid vision benchmark budget; no provider contract until benchmark and terms pass.
5. Recruit 12–20 testers able to remain enrolled and give structured feedback.
6. Accept free December beta and postpone subscription/IAP work.

