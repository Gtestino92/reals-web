# Home management

ACTIVE Home keeps matchmaking first and Actividad conditional on backend activity. Four compact cards (Tu perfil, Preferencias, Afinidades, Cuenta) open separate management surfaces. Native buttons reuse the responsive Home grid (one column on narrow screens, two from 700px), touch targets and focus styling. No routing dependency is used.

Profile and preferences reuse `Onboarding` in management mode, including `ProfileForm`, `PhotoGrid` and `CropDialog`; the retained management owner lives within the authenticated account/profile lifetime. ACTIVE management never offers activation. Preferences initialize from the complete saved profile and use the existing match-filter PUT contract. Afinidades opens the affinity questionnaire. Cuenta groups current documents, Contactos (ACTIVE only), Notificaciones (Web switches), password change (only when Firebase provider metadata confirms a password provider), sign-out with confirmation, and recoverable account deletion. Feature-level Android parity for these surfaces is in the [parity matrix](android-parity-matrix.md).

## Lifecycle and mutation review

| Path | Invariant and reconciliation | Failure / ownership |
| --- | --- | --- |
| Home → management | Entry requires a settled, unblocked Home read and ACTIVE status; queued/searching users keep the waiting screen. Management cards are disabled only by `busy`, not by Home's stale-data `blocked` flag. | Home's hook unmounts or is hidden, canceling its reads, listeners and polling. No queue mutation occurs on navigation. |
| Editor admission / foreground / manual refresh | Read and install authoritative profile status, then check the queue before exposing the editor. A queued result returns to Home, which reconciles and shows waiting. Activation of a retained owner blocks writes before paint while profile, queue, legal state and photos revalidate. | The owner lock serializes reads with writes. Invalid queue/profile/photo/legal data blocks edits and offers refresh/back. A failed revalidation keeps confirmed content with writes blocked. |
| Profile PATCH / filters PUT | Existing payloads and server validation remain authoritative. Every attempt, including failed writes, is followed by reconciliation. | No automatic mutation retries. Network/invalid outcomes require explicit refresh before another write. |
| Photo add / replace / delete / reorder | Existing crop, complete placements, moderation and serialized mutation lane are reused; profile and photo state refresh after every attempt. See [onboarding mutation review](onboarding-mutation-review.md). | Crop ownership and pending operations prevent navigation and overlapping writes. No local moderation or eligibility assumptions. |
| Status downgrade / profile removal | Install the profile read before dependent legal/photo reads so their failure cannot conceal a known status change. App routes DRAFT/INACTIVE/missing profiles to setup. | Home stays mounted only while a pending write, crop, uncertain result or chat blocks navigation; then setup replaces the ACTIVE-management entry with its main surface ([W7-R](android-parity-matrix.md#5-profile-setup-activation-and-activedraft-transitions)). |
| Back / refresh | Same-document history entries support browser/mobile Back and explicit return buttons. Pending editor work restores the navigation entry and keeps the editor. Headings receive focus; returning to Home restores its scroll origin. | Forward history cannot restore a form or identity. Reload bootstraps the backend and returns ACTIVE profiles to Home. Unsaved input is local to its screen. |
| Return to Home | Uses the status-based reuse rule in [Home read policy](home-review.md#read-policy). | Departure aborts the return read; an uncertain editor write forces a full Home read. |
| Sign-out / identity replacement | SessionController cancellation and generation checks reject obsolete responses; authenticated screens are keyed by account/profile identity. | Cleanup aborts owned resources and never cancels queue membership as a side effect. |

References: [backend profile contracts](../../reals-backend/docs/commons/api.md#profiles), [backend lifecycle](../../reals-backend/docs/commons/state-machine.md), Android `MatchmakingHomeScreen.kt`, `HomeCards.kt`, `HomeAccountSection.kt`, `ProfileDetailsSection.kt`, `MatchPreferencesSection.kt`, `NotificationSettingsScreen.kt` in `../reals-app`.

## Open items

- Open chats defer the ACTIVE→DRAFT transition by design; no test opens a chat during a status change. W7-R physical QA passed (developer-confirmed; see the parity matrix).
- Switching directly between details and filters changes their mode-specific form subtree; writes stay locked during revalidation.
- Physical touch, real mobile browsers, live Firebase and live backend moderation are not validated for these surfaces; existing evidence is unit tests and synthetic headless Chrome.

History: [pre-cleanup version (Stage D1.5)](https://github.com/Gtestino92/reals-web/blob/32b0a39cd28434c01844ac6e2ceab77ec1231ba0/docs/home-management.md).

In Tu perfil, a submitted YouTube link offers one explicit save action. Text searches show selectable results followed by Preview and a full-width save action. Starting another lookup clears the previous unsaved selection.
