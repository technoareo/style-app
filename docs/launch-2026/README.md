# Style Studio launch package

**Baseline date:** 23 November 2026  
**Target milestone:** 21 December 2026

This package is the agreed product and delivery baseline after repository audit, competitor research in the persistent Perplexity thread, and technical review in the persistent Claude thread.

## Executive decision

The original simultaneous public launch on web, Apple App Store, and Google Play is **NO-GO as a guaranteed commitment**. The credible staged commitment is:

- **21 December:** public responsive web/PWA, iOS TestFlight beta, and Google Play closed test.
- **12–19 January 2027 target:** public iOS and Android release, subject to store approval and the Google testing gate.

The web milestone is **AT-RISK but achievable** only if scope freezes immediately, production services are provisioned by 30 November, and all release gates pass. A date never overrides privacy, data recovery, vision accuracy, or real-phone acceptance.

## Product decision

**Positioning:** “Your wardrobe remembers what works.”

**Core promise:** one useful outfit for today, selected only from clothes the customer owns and can wear, explained using their plans, weather, comfort boundaries, and actual wear feedback.

**Smallest defensible wedge:** the **Wardrobe Memory loop**:

1. Add one garment quickly.
2. Receive an explainable daily look.
3. Record Wore / Swap / Not today and a reason.
4. Make tomorrow’s ranking visibly better.
5. Later use the same memory for a quantified pre-purchase Wear Test.

Competitors already cover digital closets, outfit boards, weather, packing, analytics, AI chat, and shopping. Style Studio should not compete by copying every surface. Its advantage is learning personal boundaries and real outcomes without exposing a public wardrobe.

## Documents

- [Business Requirements Document](BRD.md)
- [Statement of Work](SOW.md)
- [Architecture](ARCHITECTURE.md)
- [Launch plan and release gates](LAUNCH_PLAN.md)

## Governing rules

- One prominent garment per photo at launch; crowded-photo extraction is deferred.
- No social feed, resale, marketplace, virtual avatar, body scoring, or human stylist marketplace in launch scope.
- AI output is a suggestion requiring review, never silent truth.
- Provider selection follows a measured, rights-cleared benchmark; it is not decided by brand preference.
- Paid subscriptions are deferred until after the free beta validates retention and unit cost.
- All new launch features are independently reversible with feature flags.

## Source of truth and citations

Store requirements must be rechecked at submission time. Current primary references:

- [Apple App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)
- [Apple review status guidance](https://developer.apple.com/help/app-review/after-submitting-for-review/review-status/)
- [Apple publishing and availability](https://developer.apple.com/help/app-store-connect/manage-your-apps-availability/overview-of-publishing-your-app-on-the-app-store)
- [Google Play closed-testing requirement](https://support.google.com/googleplay/android-developer/answer/14151465)
- [Android target API requirements](https://developer.android.com/google/play/requirements/target-sdk)

