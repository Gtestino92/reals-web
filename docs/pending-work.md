# Pending-work register

Compact index of open Reals work that Web tracks: physical QA, deferred features, release gates and cross-repository follow-ups. Each entry links to the document that owns its details; do not copy those details here. Update an entry's status only from observed evidence, and remove it once its owner closes it.

Status vocabulary: **physical QA pending**, **open** (work or investigation not done), **deferred** (product decision to do later), **release gate** (must hold before production), **backend-owned** / **Android-owned** (tracked in that repository). Snapshot: 2026-12-08, Web `development` `32b0a39` plus this documentation cleanup.

## Physical QA

| ID | Item | Status | Details |
| --- | --- | --- | --- |
| M5–M10 | M6 Second Chat absolute-expiry warning, M7 available audio quota, M8 preview horizontal overflow, M9 composer focus (BUG-06), M10 landscape overflow menu (BUG-05). M5 exposes the compiled frontend revision in Cuenta ([PR #122](https://github.com/Gtestino92/reals-web/pull/122)). | Physical QA passed (developer-confirmed) | Parity matrix areas [6](android-parity-matrix.md#6-profile-editing-photos-questions-affinities-preview-and-declared-location), [11](android-parity-matrix.md#11-first-chat), [12](android-parity-matrix.md#12-second-chat), [13](android-parity-matrix.md#13-shared-chat-behavior-delivery-focus-layout-and-terminal-navigation) |
| W8–W9 | Admin moderation workspace and evidence audio | Physical QA passed (developer-confirmed) | [admin security](admin-security.md) |
| W7 | Activation from the DRAFT details editor | Failed physical QA (misunderstood requirements); superseded by W7-R | [history](https://github.com/Gtestino92/reals-web/blob/96169f3f5b16eda7879e13f6e96e5523be661881/docs/android-parity-matrix.md#w7--activation-from-the-draft-details-editor-bug-08) |
| W7-R | Activation only on the main DRAFT setup surface; ACTIVE→DRAFT returns there after pending operations settle | Physical QA passed (developer-confirmed) | [matrix area 5](android-parity-matrix.md#5-profile-setup-activation-and-activedraft-transitions) |
| W7-R regression | A chat is open while the profile status changes (open chats defer the transition by design; no automated test covers it) | Open; needs test coverage | [matrix area 5](android-parity-matrix.md#5-profile-setup-activation-and-activedraft-transitions) |
| BUG-09 | DRAFT editor header alignment | Physical QA passed (developer-confirmed) | [matrix area 5](android-parity-matrix.md#5-profile-setup-activation-and-activedraft-transitions) |
| BUG-10 | Crop confirmation button width while processing | Physical QA passed (developer-confirmed) | [matrix area 5](android-parity-matrix.md#5-profile-setup-activation-and-activedraft-transitions) |
| W2 | Terminal/profile navigation and background recovery | Physical QA pending | [matrix area 13](android-parity-matrix.md#13-shared-chat-behavior-delivery-focus-layout-and-terminal-navigation); [testing checklist](testing.md#chat-delivery-queue-and-w2w4-refinements) |
| W3 | Delivery-queue concurrency, lost ACK and delayed-response cases | Physical QA pending | [matrix area 13](android-parity-matrix.md#13-shared-chat-behavior-delivery-focus-layout-and-terminal-navigation); [delivery queue](frontend-architecture.md#chat-delivery-queue) |
| W4 | Residual contact and onboarding transitions | Open; owner decisions needed (listed in the matrix) | [matrix area 13](android-parity-matrix.md#13-shared-chat-behavior-delivery-focus-layout-and-terminal-navigation), [area 14](android-parity-matrix.md#14-shared-contacts-deliberate-web-first-feature) |
| W5 | Reported defect not reproduced after refresh | Not reproduced; **not** confirmed fixed — reopen if it recurs | — |
| W6 | Report caused by a manually generated, incomplete DEV fixture | Dismissed; authorization intentionally unchanged | — |
| IOS-01A | Browser audio recording negotiation and per-attempt recovery, shared by both chats (iPhone Safari and installed PWA; Chromium/Android regression) | Implemented; physical QA pending. Not verified on iOS | [audio admission policy](first-chat-review.md#audio-admission-policy); [matrix area 11](android-parity-matrix.md#11-first-chat) |
| IOS-01B | Additional recorded format support (fixture-backed MP4 layout, or transcoding/multi-format storage) | Conditional: open only if IOS-01A physical QA shows genuine iPhone output rejected | [audio admission policy](first-chat-review.md#audio-admission-policy) |
| iOS / hosted | iOS Safari, hosted DEV and device checks (keyboard, safe areas, OTP autofill, request cache/preflight, startup timing) | Not yet executed | [testing](testing.md#hosted-and-device-checks) |

## Deferred features and product decisions

| ID | Item | Status | Details |
| --- | --- | --- | --- |
| P3.15 | iOS contact import: vCard implemented; native picker capability and file-dialog validation pending | Physical QA blocked: only Google appeared on iOS. Verify DEV vCard build flag and redeploy before retrying. | [matrix area 14](android-parity-matrix.md#14-shared-contacts-deliberate-web-first-feature) |
| — | Future phone ownership verification and contact exclusions | Deferred product decision; backend-owned | [shared contacts and exclusions](../../reals-backend/docs/technical-debt-prod.md#shared-social-contacts-and-contact-based-exclusions) |
| — | Scheduling action contract proposal (report only) | Future backend decision; not implemented | [matrix area 10](android-parity-matrix.md#10-scheduling-coordination) |

## Release gates and hardening

| ID | Item | Status | Details |
| --- | --- | --- | --- |
| CSP | Verify the Content-Security-Policy-Report-Only header in hosted environments before switching to enforcement | Release gate (Report-Only today) | [deployment](deployment.md); [security debt](security-technical-debt.md) |
| Contacts | Shared-contact privacy rules and production release gate (provider flags default off) | Release gate | [security debt](security-technical-debt.md#release-gate-for-address-book-processing); [deployment](deployment.md#shared-contact-providers) |
| Admin | Backend App Check ENFORCED mode, eligibility/TOTP allowlists and operator debug-credential registration | Release gate | [admin security](admin-security.md) |
| — | Memory, resource and cost measurements (earlier hosted observations are historical and unverified) | Open | Backend: [resource measurements](../../reals-backend/docs/technical-debt-prod.md#runtime-resource-and-cost-measurements) |
| — | Production observability, backups, recovery and security hardening | Open; backend/infrastructure-owned | [backend production debt](../../reals-backend/docs/technical-debt-prod.md); [backend security debt](../../reals-backend/docs/security-technical-debt.md) |

## Cross-repository follow-ups

| ID | Item | Status | Details |
| --- | --- | --- | --- |
| B1 | Residual ordinary-exit deadline precedence and timestamp-sensitive test | Open; backend-owned | [B1 follow-ups](../../reals-backend/docs/technical-debt-prod.md#lifecycle-deadline-follow-ups-b1), [test reliability](../../reals-backend/docs/technical-debt-prod.md#test-reliability) |
| Backend tests | `ChatMessageReactionIntegrationTest` reliability follow-up | Open; backend-owned | [test reliability](../../reals-backend/docs/technical-debt-prod.md#test-reliability) |
| B1 (Web) | `secondPolicy` in `src/chat/secondContracts.ts` may hide completion/inactivity actions where B1 asks clients to rely on `canRequestMutualCompletion` / `canClaimPartnerInactivity` | Open; found by code reading, unverified | [matrix area 12](android-parity-matrix.md#12-second-chat) |
| B2 | SQL query-count and performance investigation | Open; backend-owned; not started | [B2](../../reals-backend/docs/technical-debt-prod.md#sql-query-count-and-performance-investigation-b2) |
| Android | Backend contract changes not yet adopted by Android (shared contacts, targeted audio renewal, scheduling snapshot, bootstrap/Home snapshot, B1) | Android-owned | [Android contract notes](../../reals-app/docs/backend-contract-notes.md) |
