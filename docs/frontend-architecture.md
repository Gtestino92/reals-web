# Frontend architecture

This is the single current architecture document for Reals Web: system context, module boundaries, dependency rules, state and async ownership, and the architectural policies of individual features. Backend contracts and lifecycle state remain owned by [`reals-backend/docs/commons`](../../reals-backend/docs/commons/); Android remains the product reference ([Android reference](android-reference.md), [parity matrix](android-parity-matrix.md)). Workflow rules live in [AGENTS.md](../AGENTS.md); validation policy lives in [testing](testing.md).

Superseded stage narratives (Stages B, C and D1) are kept at immutable links: [architecture.md](https://github.com/Gtestino92/reals-web/blob/32b0a39cd28434c01844ac6e2ceab77ec1231ba0/docs/architecture.md) and [the previous version of this document](https://github.com/Gtestino92/reals-web/blob/32b0a39cd28434c01844ac6e2ceab77ec1231ba0/docs/frontend-architecture.md).

## System context

| Party | Role for the Web client |
| --- | --- |
| Browser application | A single-page React 19 app in strict TypeScript, built by Vite 8, with plain CSS tokens (`src/styles/`). There is no router library or global state framework. Navigation uses same-document History API entries owned by `home/useHomeNavigation.ts`. |
| Firebase | Only `firebase/app`, `firebase/auth` and `firebase/app-check` are imported. Firebase owns authentication persistence (`auth/firebase.ts`). App Check (`auth/appCheck.ts`) attests every backend request except `/ping` and local-development helpers. Administrative routes always require attestation ([admin security](admin-security.md)). DEV phone verification adds a separately named, in-memory secondary app used only as possession evidence ([Phone verification](#phone-verification-phone-01-w)). |
| Reals Backend (Spring Boot) | Authoritative for API contracts, domain lifecycle, eligibility, moderation and administrative authorization. Every backend call goes through `auth/api.ts` (`ApiClient`) to `/api/...`: through the Vite proxy to `localhost:8080` in `local`, or directly to the compiled HTTPS `VITE_API_BASE_URL` in `dev`/`prod`. See [deployment](deployment.md) and [local development](local-development.md). |
| Cloudflare Pages | Hosts the static `dist/` build. Security headers are in `public/_headers` and the install manifest in `public/manifest.webmanifest`. GitHub Actions validate only; they never deploy ([deployment](deployment.md)). |
| Other direct browser calls | Two scoped exceptions to the `ApiClient` rule: `contacts/providers.ts` reads the Google People API with a user-granted, short-lived OAuth token, and `legal/documentContent.ts` fetches published legal documents only from the configured legal-document origin. Both use `credentials: 'omit'`, `redirect: 'error'` and `no-store`. Separately, chat link previews load YouTube thumbnail images (not `fetch`) from `https://i.ytimg.com`, built only from a validated video ID ([WEB-LINKS-01](security-technical-debt.md#youtube-thumbnails-web-links-01)). |
| Reals Android | Product reference only; no runtime dependency. |

All `VITE_*` values are public client data.

## Module map

| Path | Responsibility |
| --- | --- |
| `src/main.tsx` | StrictMode root and global token/style imports. |
| `src/App.tsx` | `App` (optional `TabGate`), `OperationalApp` (one `SessionController` per operational mount), `SessionApp`/`SessionDestination` (login, loading, restricted and recovery states) and `ReadySession` (Home or setup, administrative mode, activity notifications). The administrative gate and backoffice are lazy chunks. |
| `src/SessionLoading.tsx` | `StartupBoundary`: startup visibility only (see [Initial presentation](#initial-presentation)). |
| `src/auth/` | Firebase adapter, App Check, `ApiClient` transport, `SessionController`, consolidated bootstrap, safe error mapping, login, sign-out, account suspension/appeal and deletion recovery. |
| `src/config/` | Reals environment resolution (`local`/`dev`/`prod`), build-time validation and deployed build identity (`buildIdentity.ts`). |
| `src/update/` | Safe application updates (WEB-UPDATE-01): `/version.json` reads, the update coordinator, and the safe-surface claim registry with its notice. Surfaces register claims through `useUpdateSafeSurface`; the coordinator never imports screens. Policy: [deployment](deployment.md#build-identity-and-safe-updates). |
| `src/tabs/` | Single-active-tab ownership (`TabOwnershipManager`, `TabGate`); see [single active tab](single-active-tab.md). |
| `src/legal/` | Legal gate (`LegalSession`), requirement parsing and the safe document reader. |
| `src/onboarding/` | Profile creation and editing, match preferences, photos, crop and activation. |
| `src/home/` | Home overview, queue and geolocation, account, navigation history, Second Chat cards and restoration, pull-to-refresh. |
| `src/chat/` | First Chat and Second Chat sessions and UI, delivery queue, audio recording and playback. |
| `src/visual/`, `src/scheduling/`, `src/profile/` | Visual review, Second Chat scheduling and partner profile, public profile, affinities and profile questions. |
| `src/contacts/` | Shared contacts (owner management, invitation, providers). |
| `src/phone/` | DEV-only phone verification in Cuenta: secondary Firebase session, operation owner, contracts and UI ([Phone verification](#phone-verification-phone-01-w)). |
| `src/notifications/` | Web activity notifications (title, favicon, unread projection). |
| `src/admin/` | Administrative MFA gate, backoffice store and moderation UI; see [admin security](admin-security.md). |
| `src/shared/` | Leaf helpers: browser URL validation, Google Calendar actions, timestamps. |

## State and async ownership

- **One authentication owner.** `SessionController` (`auth/session.ts`) is the only owner of Firebase identity, backend bootstrap state and the authenticated request bridge. Components observe it with `useSyncExternalStore`. The first subscriber installs the Firebase observer, page/visibility listeners and the tab-lease abort listener. The last unsubscribe removes them, aborts owned work and invalidates the identity generation.
- **One transport.** `ApiClient` (`auth/api.ts`) owns bearer and App Check acquisition, a single `401 INVALID_TOKEN` refresh/retry for ordinary routes (never for administrative routes), structured `ApiError`s, `Retry-After` parsing and cache/redirect policy. JSON and `FormData` share the same path; multipart leaves `Content-Type` to fetch. No write is retried after any other failure.
- **Generation and abort.** `SessionController.request` combines the caller's signal with the session's, rejects results whose identity generation changed and turns `409 LEGAL_ACTION_REQUIRED` into the legal gate. Feature sessions (`ChatSession`, `SecondChatSession`, `SchedulingSession`, `VisualSession`, `AdminStore`, the Home and notification coordinators) add their own generation/abort ownership on top. Late, aborted and malformed responses never install.
- **Bootstrap.** `auth/bootstrap.ts` reads `GET /api/me/bootstrap` (account, owner profile and legal requirements in one response). It provisions with `POST /api/me/provision` only on the Android-equivalent unprovisioned answers (`403 ACCESS_DENIED`, `404 USER_NOT_FOUND`) and then reads bootstrap again. Firebase authentication alone never means backend readiness. `DELETED` accounts route to deletion recovery. Unknown or malformed states fail closed. Transient failures keep the identity for explicit retry. Read ordering and request counts: [Home read policy](home-review.md#read-policy).
- **Authoritative refresh.** Backend state is refreshed after meaningful actions. Timers and local deadlines are advisory: they may hide indicators or prompt reads, but never synthesize terminal state, eligibility or moderation outcomes. Uncertain or malformed mutation results block further writes until an explicit authoritative read succeeds.
- **Onboarding writes.** Profile details, preferences, photos and Firebase verification share one synchronous operation owner. Profile, photos and legal state are reconciled together after writes, including failures. Unmount and identity replacement abort requests. Details: [onboarding mutation review](onboarding-mutation-review.md).
- **Local persistence.** Firebase persists the session. Application storage is limited to non-content preferences and indicators scoped per account: notification settings, the completion coachmark, the contact invitation and shared-contact indicator dismissals, install guidance, the calendar-opened marker and the First Chat guidance preference. Chat content, audio, admin data and grants are never persisted.
- **Resume.** Ordinary tab return revalidates silently and preserves DOM, selection, scroll, focus and drafts. Security or access loss, identity replacement and server-owned terminal state still fail closed. See the [resume review](resume-glitch.md).
- **Request cache mode.** `ApiClient` sends authenticated GETs to the allow-listed private read routes (`protectedReads`/`participantReads` in `auth/api.ts`) with `cache: 'default'` and every other user, administrative or private request with `cache: 'no-store'`; the backend's response-side `Cache-Control: no-store` protects private bodies either way. Rationale: authenticated requests carry `Authorization` and App Check headers (DELETE always needs preflight), Chromium keys preflight-cache entries by origin, URL, network partition, method and headers, and request-side `no-store` also bypassed preflight reuse. A controlled DEV experiment against public `/api/ping` measured three OPTIONS + three GETs (about 486 ms warm) with `no-store` versus one OPTIONS + three GETs (about 259 ms) with `default`. The hosted re-check is open ([testing](testing.md#hosted-and-device-checks)). Reference: [Chromium preflight controller](https://chromium.googlesource.com/chromium/src/+/main/services/network/cors/preflight_controller.cc).

## Dependency rules and the architecture check

`npm run check:architecture` runs `tools/check-cycles.mjs`. CI runs it after `npm ci` and before typecheck. It uses Vite 8's public `parseSync` API on Node 24; it adds no package. Focused guard tests: `npm run test:focused -- tools/check-cycles.test.mjs`.

**What the check enforces.** It follows production modules from `src/main.tsx`: relative imports, directory indexes, re-exports and literal dynamic imports. Tests and fixtures outside that graph are excluded. Every runtime cycle is prohibited, including self-imports and cycles through lazy chunks; there is no allowlist. Diagnostics print the cycle paths and exit nonzero.

- Explicit `import type`, `export type` and type queries create no runtime edge. Mixed imports remain edges. Under this project's `verbatimModuleSyntax`, `import { type T } from './module'` still retains the module's side effects; use `import type { T }` to remove the dependency.
- Imports are parsed as syntax, never matched with a regex over comments or strings.
- The resolver reflects today's relative-import layout, not a general TypeScript resolver. Packages and non-code assets are outside the graph. Unresolved relative code imports, parse failures, source-alias prefixes (`/`, `@/`, `~/`) and nonliteral dynamic imports fail closed. Adding aliases, glob imports, workers, extra entry points or new source extensions requires extending the checker and its fixture tests in the same change.

**What the check does not enforce.** There is no layering or allowed-direction rule between feature folders, and no feature-boundary framework. Feature folders legitimately import each other in both directions at module level (for example, `auth/session.ts` owns `admin/access.ts`, while `admin/` uses `auth/`; `home/` composes `chat/`, `contacts/` and `profile/`). The ownership rules that do apply are conventions verified by review:

- Backend requests go through `SessionController.request`/`ApiClient`; the only direct `fetch` calls are the two documented in [System context](#system-context).
- `config/` and `shared/` have no runtime imports from other application folders.
- Keep rendering presentational. Add hooks or API modules only when behavior needs them.

**Home / Onboarding composition.** `App` and `Home` pass the stable `Home` function to `Onboarding` as a required component prop, and `Onboarding` imports `Home` as a type only. This removed the former `Home -> Onboarding -> Home` runtime cycle while keeping JSX positions, keys, hidden retained subtrees, callbacks, mutation owners and navigation guards unchanged. Do not pass an inline component function: a new identity would remount the nested Home.

## Component independence (general invariant)

A local operation owns its own feedback. It must not remount, reload, move or disable unrelated sections. This rule applies across the Web app.

- Keep visual stability separate from interaction eligibility.
  - A control that only waits for another section's operation keeps its label and appearance. It uses `aria-disabled` and its action is refused.
  - `disabled` is reserved for genuine ineligibility: uncertainty, expiry, missing access, or the control's own pending operation.
- Keep an operation's local pending state separate from global session uncertainty. Pending text and errors render in the section that owns the operation.
- Preserve DOM identity, focus, scroll, drafts, image state and confirmed data across local refreshes and acknowledgements.
- When content legitimately shrinks, such as a write-once acknowledgement, keep its footprint and move focus inside it.
- Do not use a global loader for a local refresh.
- Keep real dependencies, and document why. Serialization stays internal; the UI does not present it as unrelated reloading.
- Security and access loss still retire content immediately. Never keep private content to avoid a layout change.

Examples:

- `VisualSession` keeps reading the partner message, saving one's own message and deciding serialized. A decision can retire access, and a read denied after a concurrent approval would report the wrong outcome.
- Home management cards are disabled only by `busy`, not by Home's stale-data `blocked` flag. Interaction cards keep the `blocked` guard.

## In-app navigation retention and loading presentation

Ordinary in-app navigation keeps confirmed content instead of replaying first loads. There is no minimum loading duration. Models are component memory, never browser storage; identity transitions dispose them.

| Transition | Policy |
| --- | --- |
| Login → Home | `LoginScreen` nodes and the pending authentication operation persist through backend bootstrap. Status text replaces content inside a reserved description area and the cancellation region is always reserved, so the form does not move. Coarse-pointer focus does not remove and reinsert the branding. |
| First authorized Home | Static structural placeholders (`aria-hidden`, non-interactive, no shimmer, pulse or timer) while the initial Home read is pending; the loading status stays accessible. Failure removes them and keeps recovery. |
| Home ↔ Profile / Preferences | The management owner (Onboarding in management mode) is created lazily and retained for the authenticated account/profile lifetime; countries stay in memory. Activation revalidates profile, queue, legal state and photos with writes blocked before paint; failure keeps confirmed content. Hidden management skips foreground refresh. |
| Home ↔ Affinities / Profile Questions | Catalog and answers are retained; static placeholder on first load only; later refresh status is visually hidden. Reads mark uncertainty synchronously and only a complete valid projection clears it; writes are rejected during reads, mutations or uncertainty. The Afinidades loading row appears only before a catalog exists. |
| Account → Notifications | Three static placeholder rows on the first read only; confirmed switches survive later reads and failures; focus returns to the Notificaciones entry. |
| Home ↔ Activity / Search / Chat | Activity reuses the mounted Home model. Search deliberately uses its own layout and authoritative queue reconciliation (no queue snapshot cache). Chat owns its session; terminal return reveals the same Home node. |
| Home ↔ Admin | The ordinary tree stays mounted but hidden; its readers are suspended and report locks stay held while Admin is displayed. Private Admin components, stores and evidence dispose on exit, and the MFA gate unmounts while Admin is displayed. Hidden ordinary callbacks cannot overwrite Admin's mutation lock or consume its resume revalidation. |

Known limits: placeholders approximate a variable final height, and actionable errors add recovery space. Historical frame measurements: [navigation flicker review @32b0a39](https://github.com/Gtestino92/reals-web/blob/32b0a39cd28434c01844ac6e2ceab77ec1231ba0/docs/navigation-flicker.md) and [lifecycle UX review @32b0a39](https://github.com/Gtestino92/reals-web/blob/32b0a39cd28434c01844ac6e2ceab77ec1231ba0/docs/lifecycle-ux-review.md).

## Initial presentation

`OperationalApp` scopes `StartupBoundary` to a single operational mount. The boundary owns visibility only. Firebase and the session controller select the session state, the legal gate authorizes entry, and Home, Onboarding and the chat sessions report when their destination or actionable error can be shown. The boundary releases before paint for the current authentication attempt. Explicit authentication and replacement identities advance its generation. A completion from an older generation cannot reveal a newer destination. After 30 seconds, authenticated bootstrap and destination loading can offer sign-out. Pending Firebase operations cannot be cancelled by this control. Ordinary startup presents the brand and progress indicator. Account and actionable recovery screens own sign-out. Tab ownership uses the same presentation for acquisition before the operational tree exists, with explicit contention and failure feedback.

See the [Home read policy](home-review.md#read-policy) for the backend read ordering and the return reuse rule; historical measurements are in the [pre-cleanup review](https://github.com/Gtestino92/reals-web/blob/32b0a39cd28434c01844ac6e2ceab77ec1231ba0/docs/navigation-flicker.md#startup-and-home-return). Automatic First Chat entry mounts one session while the search presentation is visible. The chat renders its timeline only after metadata, messages and exit requests are installed together. A failed read returns retry controls to the search surface. The queue cancellation handler is retired when the authoritative queue ends.

## Sign-out confirmation

`SignOutButton` uses a native `showModal` dialog with shared tokens and the title, body and actions of Android `SignOutConfirmationDialog.kt`, in Account, setup Account, root recovery/loading and the exceptional initial Home failure. Focus starts on Cancelar and returns to the trigger. Escape, Cancelar and owned-history Back dismiss an idle dialog; the dialog adds no synthetic history entries. Confirm closes once and delegates to the session controller, which owns errors and any later retry; pending operations disable interaction. Cleanup closes the dialog and removes the Back listener without signing out. Automatic invalid-session or external sign-out and the account-deletion confirmation are separate flows.

## Home and queue

ACTIVE profiles enter Home directly. Home validates projections, uses lightweight status polling (five seconds in the foreground) and reconciles queue mutations; see the [Home review](home-review.md). Confirmed queue cancellation overlaps the guarded leave with the conservative Home status baseline; the mutation owner installs the subsequent authoritative Home and compatible profile before releasing actions ([confirmed queue cancellation](home-review.md#confirmed-queue-cancellation)).

### Home pull-to-refresh

`home/PullToRefresh.tsx` is an application-owned gesture for the Home overview and Activity surfaces. `Home.tsx` enables it only while Home is the settled foreground surface: no open chat, startup, restoration, busy/blocked mutation, ordinary-return read, queue/search phase or First Chat preparation. While enabled it adds `home-pull-refresh` (`overscroll-behavior-y: contain`) to the document root and registers document touch listeners. `touchmove` is non-passive and calls `preventDefault` only after a single-finger downward pull starts at the document top, outside editable fields, dialogs and scrolled nested content. Horizontal, upward, multitouch and cancelled gestures are ignored. Disable or unmount removes the class, the listeners and the indicator, and ignores any late completion.

Release past the threshold calls `useHome().pullRefresh()`. It runs the ordinary polling read: a status GET, plus the conditional snapshot only when status changed or a boundary is due. A pull during an in-flight poll awaits that read and adds no request. A second gesture while refreshing is coalesced. Mutation ownership, a hidden or inactive Home, and account replacement refuse the pull or discard its result. The five-second cadence is unchanged. Failures use the existing Home error and Retry; the indicator always clears. The gesture never reloads the page or restarts authentication, and Home keeps the same DOM, focus and scroll.

Browser limits (UNVERIFIED on physical devices): Chrome Android honors `overscroll-behavior` and cancelable `touchmove`, so its native reload should be suppressed during a committed pull. Installed PWAs have no native reload gesture, so the app gesture is the only refresh. iOS Safari has no native pull-to-reload in ordinary tabs and may rubber-band before the document reports top scroll. The gesture still works at top scroll, but the bounce may be visible. Mouse and keyboard users keep the existing Retry and foreground refresh.

## Web activity notifications

`ReadySession` owns one coordinator under the authenticated account/profile key and the existing tab gate. `useHome` forwards successful validated Home installations and Scheduling forwards its existing validated reconciliation after rendering. The coordinator owns the unread projection, the tab title and favicon, and two read-only endpoints through `SessionController`. Its responses have no path to operational Home, matchmaking, restoration, navigation, or screen errors. The existing five-second foreground Home status poll remains in place. It remembers previously advertised boundaries even if another device clears or advances the shared marker. A successful full Home read retires boundaries through the triggering status's server time. The full read reuses that status sample, so a marker-triggered reconciliation adds no status GET.

| Context | Additional polling |
| --- | --- |
| Visible Home, Activity, or searching | Zero. Use the operational Home projection. |
| Hidden queue | One status GET per 10 seconds. |
| Hidden ordinary activity or management/interaction surfaces outside Home | One status GET per 30 seconds. |
| Otherwise eligible within five minutes of a known second chat or during its entry window | One status GET per 10 seconds. |
| Active chat, Administration, all Web categories disabled, restricted/signed-out session, non-owning tab, or setup with no Home | Zero. |

On eligible ticks, pending costs at most one additional GET when a version changes, an advertised or known activity boundary is crossed, recovery is due, or the last projection is about two minutes old. Pending has an independent parser and does not clear the shared dirty flag. The coordinator remembers a future refresh marker across status reads so another device consuming it does not erase the local wake-up. Mode transitions reuse the recent check time, operational reads and scheduling writes preempt complementary reads, and eligible resume checks status promptly. Transient failures preserve the usable projection and respect Retry-After when supplied.

| Installation or mutation path | Invariant |
| --- | --- |
| Initial/reloaded projection | A new account/browser establishes a seen baseline. Each re-enabled category independently treats its first fresh projection as seen, including an empty baseline. A reload retains an outstanding baseline and any still-relevant unread IDs from other categories. |
| Operational and complementary success | Validated records and projection are reconciled together. Complementary reads install only into the notification model. A scheduling projection without a Home version preserves the last observed version and yields to a newer projection. |
| Activity replacement, expiry or invalidation | At most one supported stage per match. Authoritative absence or replacement removes old records. A projected second-chat availability stage with eligible attendance can show immediately even if the preceding status predates the start. Known deadlines may hide indicators and prompt reads. They cannot authorize entry or change the business lifecycle. |
| Presentation | Each loaded destination acknowledges its own enabled ID while the document and surface are visible. Appointment cards acknowledge when their appointment text intersects the viewport. A successful local confirmation acknowledges before its Home reconciliation feeds notifications. |
| Hidden/foreground transitions, failed or obsolete reads | Resume preserves mounted DOM, selection, focus, scroll and drafts. One complementary read is owned at a time. Aborted, late, malformed and failed replies cannot clear good state. Automatic first-chat opening still uses operational Home and requires a visible document. |
| Disable, sign-out, restricted session, identity or ownership replacement | Disabling removes only that category's unread records and presentation receipts. Disabling the last category retires supplemental polling. Session teardown aborts owned work and restores the original title and icon attributes. SessionController retains App Check, authentication and tab ownership checks. |

Storage uses `reals:web-notifications:v2:<accountId>` per browser origin. It holds the five Web switches, categories awaiting baseline, up to 100 current IDs with seen bits, and up to 100 short-lived presentation receipts. The v1 master switch migrates to the same value for all five categories, preserving valid enabled history. v2 is written on the next change or reconciliation and takes precedence thereafter. A storage failure keeps the owning session's in-memory data and the settings page explains that changes are session-only. The settings page has only Web switches. The native Android client continues to own the existing server-backed push preferences.

The timer targets are best effort. Hidden documents can be throttled, frozen or discarded, and a closed PWA cannot run this coordinator. Favicon updates use the existing 32px PNG and Canvas. Image decoding or deployment CSP can prevent the dynamic icon while the title still updates. The installed PWA icon uses the existing manifest. See the [Android comparison and test limits](android-parity-matrix.md#8-notifications-activity-preferences-and-calendar).

## Shared contacts

Ordinary Account navigation owns Contactos. Only an active profile gets the entry. The optional Home invitation mounts after the ordinary summary is ready, with no active interaction, and only reads owner status when a provider is configured and usable. An account-scoped dismissal suppresses the invitation. Contact participation has no effect on onboarding or queue admission.

The management screen loads telephone metadata on demand. Reals initially selects every eligible unique E.164 number returned by either provider. The active owner's profile country supplies the initial national dialing region. International numbers retain their country. Users can adjust the region, select or deselect all, and review excluded entries. Duplicate aliases share one checkbox with the first nonempty name in provider order. Separate numbers remain individually selectable even when names match. Confirmation requires at least one telephone. Erasure has its own confirmed action. Backend normalization and the confirmed distinct count remain authoritative.

Owner requests use SessionController, App Check and the existing private transport. Consent, full selection and selection additions are the exact PUT routes that accept the revision header. A synchronized owner can add or replace. Initial import and required resynchronization use full selection. The review contains only the current provider batch. The additions endpoint atomically merges that batch and reports how many phones were added and the resulting total. The UI shows those counts in the confirmed result. Owner status supplies the synchronization timestamp and the current distinct phone count. Contacts displays the count for synchronized selections, including an explicitly empty set. During rollout, a response omitting the count leaves it undisplayed. Both import responses must agree with their nested status count when supplied. The import body contains unique selected E.164 strings. Contact identities, tokens and numbers live only in the active operation. Review [operation ownership](#contact-operation-ownership), [release configuration](deployment.md#shared-contact-providers) and the [owner contract](../../reals-backend/docs/commons/api.md).

### Contact operation ownership

| Event | State accepted or retired |
| --- | --- |
| Open Contactos / resume | A cancellable owner GET installs one validated status. A newer read or write aborts an older read. Compatible foreground reads preserve selection, scroll and the picker operation. A failed transient read disables confirmation until revalidation. |
| Accept consent | The explicit action sends the displayed required version and revision; success installs the next revision. A second gesture starts the provider. |
| Choose provider / confirm | The operation captures ADD or REPLACE, owner state, required consent version and revision; temporary rows and the cancellation signal belong to that choice. Background reads can invalidate the intent. Region changes recalculate canonical groups locally; exclusions follow source rows and canonical numbers when groups split or merge. Confirmation sends unique E.164 numbers with the captured revision, one write at a time. |
| Conflict, rejected or uncertain write | Drop the intent, read current status and show a safe outcome. Failed writes keep confirmed content and lock actions while reconciling (no skeleton). A duplicate-only addition can succeed with the same revision and timestamp. A full-replacement-required error returns the owner to a fresh decision after reconciliation. |
| Erase / withdraw | Confirm, unconditional DELETE, refresh after 204; both stay available during provider shutdown. A successful DELETE, consent withdrawal and identity resets clear data. |
| Leave, pagehide, session generation or tab-lease loss | Abort owned work and release rows; an obsolete popup callback cannot install data. Visibility changes during a Google account chooser trigger ordinary revalidation and do not cancel the popup. Whether the `pagehide` reset is a deliberate privacy decision is UNVERIFIED (W4 open item in the [parity matrix](android-parity-matrix.md#14-shared-contacts-deliberate-web-first-feature)). |
| First Chat metadata | Validate participant/match and read serial; remove changed social context before history and exits settle. Ordinary tab switches retain a confirmed range during revalidation; pagehide and failed refreshes clear it. Block, expiry, terminal state and disposal suppress disclosure. |

All owner contact requests use Fetch `redirect: 'error'`; a redirect rejection during a write reconciles like a network failure. Only the invitation dismissal and the per-account/per-chat presentation preference use durable storage; the Home invitation keeps its last confirmed visibility per account in memory and revalidates silently. There is no periodic contact sync, OAuth refresh token or selection cache.

A device Contact Picker invocation owns the document's native picker slot until its promise settles; retiring a Reals intent discards late results but cannot close Android's selector. Reals never retries permission prompts automatically. A selector-open `TypeError` does not identify the permission state; after earlier denials check Android Settings → Apps → Chrome → Permissions → Contacts. References: [Chrome Contact Picker](https://developer.chrome.com/docs/capabilities/web-apis/contact-picker), [selector exceptions](https://developer.mozilla.org/en-US/docs/Web/API/ContactsManager/select).

## Chats

### Chat feedback and composer stability

| Concern | Policy |
| --- | --- |
| Connection recovery | `RecoveryButton` reads "Reintentar", then "Reconectando…" (`aria-busy`, disabled) while the session's single recovery read runs. An explicit attempt probes the network even when the browser reports offline; if the browser is still offline, the offline copy returns. Overlapping clicks are ignored. A failed attempt keeps the error and success clears it. Automatic polling and online/foreground recovery are unchanged; there is no new retry scheduler. |
| Uncertain delivery | `DeliveryRetryButton` ("Reintentar", accessible name "Reintentar envío") acts on the failed or uncertain head of the [delivery queue](#chat-delivery-queue). It first aborts any stale read and performs a fresh reconciliation read. While that read runs the row shows "Verificando el envío…" and the button "Reintentando…". If the read finds the committed message, it is installed without a resend. Otherwise the same intent (same clientMessageId, content and reply) is requeued once, and only while eligibility still allows it. Both chats share this behavior. |
| Delivery retry after a failed poll | An explicit full read (delivery retry, audio renewal) that waits for an older in-flight poll still performs exactly one fresh reconciliation read when that poll fails. The same UUID is resent only if the fresh read leaves it unconfirmed and writable. |
| Second Chat loading | `SecondChatLoading` (header plus one status) covers explicit entry, restoration and initial preparation only. After the view has presented, polls, recovery, Join and lifecycle reconciliation keep the chat chrome. Readable but unverified history shows an inline "Cargando la conversación…". Initial failures replace the loader with an error and Retry. |
| Temporary write gates | An elapsed partner-inactivity claim, no-show claim or inactivity window keeps the Second Chat composer, draft, reply and focus mounted. Every send path is disabled: Enter, submit, the send button, a new recording and retry. A recording in progress is retained as unverified. A concise status appears unless the request panel already explains the wait. Terminal state, expiry, withdrawal and retention still retire content. A persisted PENDING `MUTUAL_COMPLETION` past `expiresAt` is not a gate: deployed and upcoming Backend accept the next message and time the request out, so writing stays enabled, the accept/reject actions are withdrawn and the panel reads "La solicitud venció. Pueden seguir conversando." No outcome is synthesized. |
| Completion coachmark | Acknowledgement is stored per account under `reals.second-chat.completion-coachmark.v1.<account>` as at most 32 chat IDs, with no content. Unavailable storage falls back to page-lifetime memory, bounded the same way (at most 32 chat IDs per account, at most 8 accounts, least recent dropped). Like the First Chat guidance preference, it is not cleared on sign-out, and other accounts never read it. The cooldown restriction still hides the proposal; the cooldown notice is not shown. |
| Audio durations | `audioDuration.ts` formats encoded-media seconds rounded up (1 ms tolerance), with 0:00 for missing or invalid metadata. Sent messages, reply quotes and the draft preview use it; the preview uses the shared `MessageAudio` player with no renewal instead of native controls. Loaded metadata can correct the label. The recording timer remains elapsed time. |
| Lifecycle dialogs | Dialog visibility derives from authoritative state (for example Second Chat `completion`/`inactivity`): it closes in the same commit that renders the banner or another outcome, and stays open with its feedback on rejection. Dismissing a dialog dismisses only its own lifecycle failure; connection errors stay. |
| Safety success return | Home return after a successful report or block runs in a layout effect so the emptied chat never paints, in both chats. Drafts and recordings of an ended or retired chat no longer trigger the leave warning. |
| Audio playback retirement | `stopAudioWithin(container)` stops every `MessageAudio` inside a container and cancels its pending play intent, including one waiting for a load or a signed-URL renewal. Recording start, draft-preview retirement, opening the Second Chat partner profile and leaving an administrative report use it. A plain DOM `pause` while loading is not a cancellation, because Chrome pauses loading media before reporting an expired URL. |

### Confirmed chat text sends

The message transaction can replay a committed clientMessageId before checking mutable eligibility. The POST alone cannot authorize another send. Both sessions capture the history cursor before the write, install the validated acknowledgement, then read authoritative participant state. The composer uses the session's current text eligibility for click, touch and Enter. Each draft edit advances a revision, and each selected reply is an object owned by its submission.

| Session path | Requests and installation |
| --- | --- |
| First Chat, initialized text | POST, then match, First Chat snapshot, exit requests and participant history concurrently. Validate the original account, match, chat and counterpart. Install the current lifecycle, exits and server clock together. Shared contacts require current foreground and media checks. |
| Second Chat, initialized text | POST, then attendance/lifecycle status, then history. Reuse the validated chat-to-connection/match binding only for the same readable chat. Replacement and terminal chats take the general metadata path. |
| Composer during delivery | The composer never waits for a send (see [delivery queue](#chat-delivery-queue)). Reconciliation runs once after the queue drains. Lifecycle actions keep the general busy guard. |
| Superseding a history body | Abort the complementary read, advance the generation and reuse its pre-send cursor. The next reconciliation must complete before yielding again. This bounds interruptions even during sustained input. Alternating history windows include earlier reaction changes. |
| Rejection, unreadable history or failed confirmation | Preserve confirmed bubbles. Retain unresolved intents (payload and ID) on their rows; they are never restored into the composer automatically. Explicit recovery checks authoritative history before a user-requested retry. Current owner and generation guard installations and cleanup. |
| Polling and resume | Skip an interval tick in the first 500 ms after successful text reconciliation. Explicit refresh and foreground revalidation bypass that debounce. |

### Second Chat status metadata

GET second-chat/status may carry optional `chatMetadata` (chat id, match id, connection id, chat type, status, timeout/expiry, ended and read-only deadlines). The backend omits it before the chat exists and from every mutation response, including Join. It is read separately from attendance, so it is not a transactional snapshot. See the [status contract](../../reals-backend/docs/commons/api.md).

| Case | Requests and validation |
| --- | --- |
| Readable chat, metadata present | Status, then history. The metadata replaces GET /chats/{id}. Web applies the same chat, match, connection and SECOND_CHAT checks, plus the `matchesLifecycle` check. Ordinary polling makes two requests instead of three. A restore whose participant check is still pending makes three requests instead of four. |
| Metadata absent (Join, older backend) | The detail GET is unchanged. On entry and restore it still overlaps the first history page. |
| Malformed or contradictory metadata | Status parsing rejects malformed fields, an unknown type or status, and an id that differs from the response's `chatId`. Wrong match, connection or type is rejected while parsing each status sample, including mutation responses, so it cannot reach an early pre-entry or Join decision. Both block the session with no fallback read. |
| Lifecycle disagreement | One status re-read. The new sample's own metadata must match both identity and lifecycle. Metadata from an earlier sample is never reused. An unreadable terminal state still withdraws history at once. Otherwise the read fails closed. The post-text-send fast path is used only when present metadata agrees with its sample. A disagreement takes this reconciliation without the overlapped page, then reads full history. |

### First Chat exit ownership

ChatSession validates exit acknowledgements, tracks the response window and serializes exit mutations. FirstChat owns the panel, tick and composer resources. Home owns account-scoped stale projection suppression and retires the interaction navigation entry. Absolute local expiry carries a provisional suppression reason. Confirmed server closure carries a permanent guard for the current mount. Details and mutation paths are in [the First Chat review](first-chat-review.md#mutual-exit-and-terminal-return).

### Chat delivery queue

`deliveryQueue.ts` holds the ordered message intents of one `ChatSession` or `SecondChatSession`. It lives only in memory and only for that session's lifetime. Content, audio bytes and the queue are never persisted. Disposal, account replacement, sign-out, lost tab ownership and terminal retirement clear it.

| Concern | Policy |
| --- | --- |
| Admission | The composer admits an intent and clears its draft at once. Each intent gets a stable `clientMessageId` and an immutable payload, including its reply target and quote. Admission requires current eligibility. Local backpressure allows at most 8 intents, 3 audio intents, 6 MiB of retained audio and the server's remaining audio quota. At capacity, the draft is kept and the composer explains the wait. |
| Audio quota | An acknowledged or poll-confirmed audio leaves the queue before the next policy sample shows it consumed. `AudioConsumption` counts each confirmed audio UUID once against `remainingMessages`, until a policy sample whose read began after that confirmation is installed. Queued, failed and uncertain audio intents count through the queue. No request is added. Text stays available. Server quota checks stay authoritative. |
| States | `preparing` (direct-send audio still encoding, position reserved), `queued`, `pending` (POST may be in flight), `failed` (`rejected` or `offline`), `uncertain` (ambiguous response). The sticky `ambiguous` flag marks an intent whose earlier attempt had no definitive outcome. A confirmed intent leaves the queue in the same installation that adds its bubble. |
| Preparation | `audioReservation.ts` returns an explicit outcome for each reserved recording: `queued`, `cancelled` (the user discarded it), `rejected` (type, size or byte capacity), `expired` (preparation exceeded 15 s and released its FIFO position), `restricted` (access revoked) or `retired` (session, account or chat ended). The composer offers only `rejected` and `expired` recordings back, as its single preview, and never over a newer recording or draft. Cancelled, restricted and retired bytes are dropped. A `preparing` row offers "Cancelar envío". The session's disposal or retirement clears the preparation timers. |
| Ordering | Message POSTs are serialized, head of line, in admission order. A later text never overtakes an earlier audio that is still preparing or uploading. The lane never sets the lifecycle `busy` flag and never aborts reads. |
| Confirmation | An acknowledgement or a poll confirms an intent by sender, UUID and normalized payload. Acknowledged rows are excluded from the history cursor until a read includes them. One reconciliation read runs after the queue drains. Second Chat text uses the status-plus-history fast path. |
| Failure and retry | Network failure, status 0, 5xx or an invalid response makes the intent `uncertain` and sets `ambiguous`. A rejection of a first attempt makes it `failed`. A later attempt's rejection never downgrades an ambiguous intent: 429, authorization, lifecycle conflicts or other pre-controller layers say nothing about the earlier attempt, so it stays `uncertain`. This includes `CHAT_MESSAGE_IDEMPOTENCY_CONFLICT`: the Backend also returns it for an unresolved idempotency race, so it withdraws Retry but never clears the ambiguity. Retryability and delivery certainty are separate. Absence from a bounded history never proves non-delivery. Nothing is resent automatically. A failed or uncertain head suspends dispatch and offers Retry (same UUID and payload, after a fresh reconciliation read). "Editar borrador" (definitively failed text, empty composer only) restores the draft with exactly its own reply: none, or its original target while that target is still eligible. Discard/Cancel is offered only for intents the server cannot hold. A later edit gets a new UUID. |
| Offline | Going offline holds every queued intent: the head becomes `failed`/`offline`. Reconnecting never uploads held content, including retained audio; only an explicit Retry resumes. |
| Reactions | HEART is per target, independent of message delivery and of other targets. At most 4 run concurrently, and a target already pending is not admitted again. No lifecycle reconciliation read follows. A failure stays on its target as a retry heart while the target stays eligible. A target can leave the server's latest incoming block before the server lock is taken, so a concurrent reaction can be refused. Polling removes the error once the target is ineligible and never shows a refused reaction as confirmed. |
| Revocation | `USER_PAIR_BLOCKED` from any request (message, HEART, read, lifecycle) or a `RESTRICTED` history page fences ordinary delivery at once. The pump stops dispatching. Admission, reservation fulfilment, Retry and new reactions are refused. Every intent that cannot have reached the server is retired with a counted notice ("El mensaje pendiente no se envió." / "Los mensajes pendientes no se enviaron."). A pending or ambiguous intent stays visible as unconfirmed. A late acknowledgement confirms only its own message and never restarts dispatch. Reads, safety reports and blocking stay available. In Second Chat, a late acknowledgement or reaction never reinstalls history into an unreadable or replaced chat. |
| Lifecycle actions | Ordinary lifecycle actions wait until delivery settles: in First Chat until no non-failed intent remains, in Second Chat until the queue is empty. Safety reporting and blocking stay available. They never resend or replace a retained UUID. |
| Terminal and authorization | Terminal outcomes and Home notices report each item: intents that may have reached the server are unconfirmed ("No pudimos confirmar la entrega del mensaje." / "…de N mensajes."), and the rest were not sent ("El otro mensaje pendiente no se envió." / "Los otros N mensajes pendientes no se enviaron." in a mixed queue). A mixed queue is never reported as wholly delivered or wholly unsent. A Second Chat audio is reported unsent only on its own definitive lifecycle rejection without an earlier unknown outcome. An unreadable terminal Second Chat keeps unresolved intents visible until the user leaves, and the leave confirmation carries the same outcome. Access denial and identity replacement fail closed and clear the queue. |
| Platform difference (W3) | Android gates the composer with a single `sendingMessage` flag (`ChatAudioComposer.kt`, `ChatAudioSession.kt`). Web deliberately queues, as the W3 requirement asks. Visible states and copy follow Android wherever an equivalent exists. |

Historical evidence and review: [runtime refinements @32b0a39](https://github.com/Gtestino92/reals-web/blob/32b0a39cd28434c01844ac6e2ceab77ec1231ba0/docs/runtime-refinements.md#chat-delivery-queue-and-w2w4-refinements-w3). Physical QA for the queue is still pending; see [testing](testing.md#physical-qa-scenarios-not-yet-executed).

### Second Chat terminal return and Home transitions

`SecondChatSession` records the chat it presented live (ACTIVE and joined).

- **Automatic return.** The session retires the live entry, with no "Volver a Inicio" and no further reads, at the first validated status that confirms that chat `FINISHED / SECOND_CHAT_MUTUAL_COMPLETION`.
  - That status can be the decision acknowledgement (responder) or the next ordinary or foreground status sample (initiator).
  - A contradictory consolidated `chatMetadata` sample keeps the bounded reconciliation instead.
  - An intent that may have reached the server (pending or uncertain) earns one history reconciliation first. The return never waits for more: a still-unresolved intent travels with the Home notice ("No pudimos confirmar la entrega del mensaje.").
  - The return runs in a layout effect, before the retired and emptied chat could paint. Leave confirmation and `beforeunload` never question a retired session.
- **Historical chats.** A deliberately opened historical chat never auto-returns.
- **Other terminal reasons.** Their presentation is unchanged.
- **Ambiguous acceptance.** The acceptance is never repeated. The post-write status read decides the outcome.
- **History.** Return replaces the chat entry with `['home']`. Back/Forward into an old `second-chat` entry is redirected to Home and never Joins.
- **Lifecycle conflicts on message writes.** `SECOND_CHAT_*_RESOLVED`, `SECOND_CHAT_EXPIRED` and `CHAT_NOT_AVAILABLE` leave the head intent pending until reconciliation. Only a still-unconfirmed result is then shown as failed. This removes the momentary failed/retry flash during closure.

Home protects the first visible frame in two ways:

- **Advisory clock.** `useHomeTime` corrects its value during render when Home becomes active, or when a visible Home finds its clock more than 1 s old. A frozen inactive or background clock can no longer present an expired chat as "ya empezó". No terminal state, end reason or capacity is fabricated. Exact equality with the deadline counts as expired.
- **Terminal evidence.** On return, the chat hands `SecondChatTerminal` evidence (connection, match, chat, account) to Home. It is sent for mutual completion, a confirmed safety cancellation and validated terminal statuses, but never for a local deadline, a block or an access denial.
  - Before Home is revealed, `home/secondTerminal.ts` removes only that interaction's live projection (`SECOND_CHAT_AVAILABLE`/`SCHEDULED`). Read-only and entry-expired history and unrelated activities stay.
  - The record is bounded (32 entries), scoped to the account and the Home mount, and kept like First Chat's `knownClosed`. An outdated snapshot or a failed reconciliation cannot re-expose the card.
  - The existing return reconciliation starts immediately and installs in place.

### Second Chat partner profile

The Second Chat header offers "Ver perfil" while the chat is live and readable and the pair is not restricted.

- **Authorization.** The backend authorizes `GET /matches/{matchId}/visual-profile` for a `VISUAL_APPROVED` match whose connection is `SECOND_CHAT` (or another non-closed state). It denies `CLOSED` connections and blocked pairs (`VisualResourceAccessPolicy`).
- **Rendering.** The view reuses `PartnerProfile`/`PublicProfileView` in place. The same `SecondChatSession` keeps polling.
  - The chat section is `hidden` and `inert`, not unmounted, so the text draft, reply, validated audio draft and composer DOM survive.
    - `.first-chat[hidden] { display:none; }` is required: the chat surface's own `display:flex` (and fixed visual-viewport positioning) otherwise overrides the native `[hidden]` presentation.
    - `useChatViewport` is suspended while the chat is concealed. It observes nothing, never records the hidden timeline's zero geometry and re-measures the viewport and composer on return. Scroll events from the concealed timeline cannot change the at-bottom versus history-reading state.
  - Opening stops chat playback and disables the composer. An in-progress recording is released, and its late completion cannot send. A validated audio draft is kept.
  - The profile scrolls with the document from the top. Closing restores the page offset, the timeline offset (or the bottom when following) and focus on the "Ver perfil" button, without focusing the text field.
  - No Join, entry intent or history entry is created. Browser Back closes the profile first, through the Second Chat navigation policy's `back` hook.
  - The profile is fetched only on explicit opening. It is concealed in the same render once the chat stops being live, is retired or becomes restricted. Denials stay inside the profile surface.
  - Safety actions are available from the profile menu and open over the restored chat.
- **Android difference.** Android opens the partner profile only from Home cards. The header entry is a requested Web extension.

## Phone verification (PHONE-01-W)

Optional possession verification of one phone number, shown in Cuenta. It is not login, registration, identity verification or KYC, and it changes no matchmaking or profile behavior. Backend contract: [phone verification](../../reals-backend/docs/phone-verification.md) section 11 and [api.md](../../reals-backend/docs/commons/api.md#phone-number-verification), read from backend branch `feature/phone-verification` at `279aa76` (PHONE-01-B plus the R1 corrections; the feature is not on backend `development`). Configuration: [deployment](deployment.md#phone-verification-dev-only). Android has no counterpart ([parity matrix](android-parity-matrix.md#16-phone-verification-deliberate-web-first-feature)).

**Secondary Firebase session.** `phone/secondaryAuth.ts` owns a second Firebase app named `reals-phone-verification` with the same public project configuration. Its Auth is created with `initializeAuth(app, { persistence: inMemoryPersistence })` before anything else can initialize Auth for it, so it never touches localStorage, sessionStorage or IndexedDB. It uses an invisible `RecaptchaVerifier` bound to the secondary Auth and `signInWithPhoneNumber` on that Auth with exactly the number returned by the start endpoint. After `confirm(code)` it returns `getIdToken()` of the confirmed secondary user. Then it clears the verifier, signs out the secondary Auth and deletes the secondary app. At most one session is live, and a new app is created only after the previous one has been deleted. Partial failures never leave a reusable instance. If `initializeAuth` fails, the session retires itself and deletes the app it created. A reCAPTCHA constructor failure removes its widget. A failed send retires the session, so an explicit retry uses a fresh one. A new session deletes any app still registered under the reserved name, and refuses to start if the name stays registered, because Firebase would otherwise return the existing app and Auth unchanged. Only that reserved name is ever deleted. The primary app is selected by its `[DEFAULT]` name and never reused for the secondary session. The primary Auth, its observer and `SessionController` never see the secondary sign-in. Nothing calls `linkWithPhoneNumber`, `linkWithCredential` or `updatePhoneNumber`. The secondary token travels only as `idToken` in the completion body. `ApiClient` still sends the primary bearer and App Check headers with `cache: 'no-store'`. Auxiliary Firebase users are never deleted or modified. The secondary app has no App Check instance, which matters only if Identity Toolkit enforcement is enabled ([deployment](deployment.md#phone-verification-dev-only)).

**Operation owner.** `phone/flow.ts` (`PhoneVerificationFlow`) owns the status and one operation. `PhoneVerification.tsx` renders inline in Cuenta, not in a modal, so Google's reCAPTCHA challenge overlay is never under a modal top layer. Stages: idle, editing, reauth, starting, send, sending, code, confirming, submitting, retry, checking, unknown, confirmRemove and removing. The full number, the code, the attempt and the secondary token exist only in memory for the active operation.

| Path | Invariant |
| --- | --- |
| Status read (attach, Account re-entry, tab return while idle, refresh after a mutation) | Each read takes a sequence number at start; an older read never overwrites a newer read or mutation result. Mutations abort the in-flight read. A failed background read keeps usable content; only the first load shows an error with Reintentar. |
| Start (`POST /attempts`) | Starts before any Firebase phone sign-in, as R1 requires. One request per explicit action; stages exclude duplicate clicks. `Retry-After` blocks the send button. A new attempt supersedes the previous one in the backend, so no cancel call exists. |
| Send / resend | Explicit action only, after a 30-second advisory cooldown. An attempt past its advisory deadline is replaced by a new start. A failed send keeps the attempt and offers an explicit retry with a fresh verifier. Network recovery, visibility changes and backend retries never send an SMS. |
| Confirm code | Incorrect codes stay on the same Firebase session, with no new attempt or SMS. The token is held for at most 270 s (backend freshness is 300 s from `auth_time`), and the secondary session is retired before submission. |
| Completion | 200 installs the returned status (definitive). A transient failure (`PROVIDER_UNAVAILABLE`, `UNAVAILABLE`, `RATE_LIMIT_EXCEEDED`) offers a retry with the same proof after `Retry-After` or 3 s. A network, malformed or 5xx response marks the outcome uncertain and allows a retry with the same proof. A later `ATTEMPT_STALE`/`PROOF_ALREADY_USED` (or proof expiry) then reads status and reports only what it shows: matching last digits and a `verifiedAt` after the attempt are stated as such, never as an exact replacement. `PROOF_INVALID`/`PROOF_STALE` request a new code on the same attempt. Attempt expiry, staleness and mismatch return to number entry. `ALREADY_ASSOCIATED` uses generic copy. `IDENTITY_REJECTED` is terminal. |
| Recent primary authentication | Replacement and removal compare the cached primary `auth_time` (no refresh) with `recentAuthenticationMaxAgeSeconds` minus 20 s and prompt only when stale. A 403 prompts once, using the current sign-in provider (password field or Google popup opened synchronously from the click), then retries the same request once with the same attempt and proof. A second rejection is reported and never looped. Cancelled or failed reauthentication keeps the association. Passwords are never retained. |
| Removal (`DELETE`) | Explicit inline confirmation. 204 installs an unverified projection, then reads status. An uncertain failure reads status before reporting. Removal stays available while `available` is false, and cancellation never calls the backend. |
| Cancel, leaving Cuenta, unmount, sign-out or identity change | The operation token changes, owned writes and reads are aborted, the secondary session is disposed, and attempt, code and proof are discarded. Late Firebase or HTTP results are ignored. A session generation change detaches the owner at once and starts a fresh one. The previous identity's status, notices and errors are dropped, and the new status loads visibly. Backend writes in flight lock Account navigation (Volver a Inicio, Back) without disabling unrelated Account actions. |
| Typed entries | Area code, number, international number, code and password live in the component for one operation only. Every path that ends an operation returns to idle and clears them: success, cancellation, terminal failure, leaving Cuenta and identity change. This matters because Cuenta stays mounted while hidden. Recoverable errors, number correction and tab visibility changes keep them. |
| Account mutual exclusion | `AccountSection` owns one synchronous exclusion shared by password change and account deletion (`run`) and by phone attempt, completion and removal writes and primary reauthentication. The phone side holds it exactly while it is `starting`, `submitting` or `removing`, or while a reauthentication is pending. Password change and deletion are disabled meanwhile, and refused if submitted. Phone write and reauthentication actions are disabled while a password change or deletion is pending, or while a deletion outcome is uncertain. A refused claim keeps a recoverable state with input and proof intact, and an explicit retry is needed. Number entry, code entry, status reads and recoverable failures leave other Account actions available. As defense in depth, `SessionController.reauthenticatePrimary` also refuses while the session's credential lock is held. |
| Tab return | The same DOM, input and code entry are preserved. Only an idle owner revalidates, silently. |

Advisory countdowns use `expiresAt − serverTime` and never decide outcomes. Shared-project limitations (auxiliary users in the same directory, project-wide phone provider, claims-only detection) are backend-owned ([phone verification](../../reals-backend/docs/phone-verification.md) section 3).

## Onboarding media

The browser cropper checks JPEG/PNG dimensions before decoding (15 MB / 32 MP / 16,000 px bounds), uses oriented `createImageBitmap`, provides drag and keyboard range controls, exports JPEG 1080×1350 at quality 0.9, and releases bitmap, object URL and canvas storage. Square thumbnails keep the Android presentation. Upload progress is an indeterminate busy state, because fetch does not expose upload-byte progress. Runtime parsers reject malformed DTOs, cross-account profiles, duplicate photo IDs/positions, unsafe media/document URLs and mismatched legal versions; legal catalog/status mismatches trigger one fresh read pair, never implicit acceptance.
