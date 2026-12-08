# Admin backoffice security

Production readiness: **BLOCKED on external configuration and real integration validation** (see [Production release gates](#production-release-gates)). The Web MFA flow was implemented against backend `development` merge `fd99b5e5a7c0536fcf7c658e31d3877fd727e8e5`. The backend [Web admin handoff](../../reals-backend/docs/web-admin-integration-handoff.md), [operator runbook](../../reals-backend/docs/admin-auth.md), [API](../../reals-backend/docs/commons/api.md#administrative-authentication) and [OpenAPI](../../reals-backend/docs/commons/openapi.yaml) are authoritative.

Implementation: `src/admin/` (`AdminGate.tsx`, `access.ts`, `store.ts`, `model.ts`, `Admin.tsx`, `ReportList.tsx`, `ReportReview.tsx`, `reports.ts`), `src/auth/session.ts` (grant owner, display mode, eligibility, revoke), `src/auth/api.ts` (transport) and `src/auth/appCheck.ts`. The chronological investigation and validation transcripts are kept at [admin-security.md@32b0a39](https://github.com/Gtestino92/reals-web/blob/32b0a39cd28434c01844ac6e2ceab77ec1231ba0/docs/admin-security.md).

## Threat model and assumptions

- **Authority is server-side.** Spring checks, on every privileged call, the verified Firebase UID/email, an active local account, the Google provider, the Web App Check app ID, the TOTP factor and the grant binding. Client-side checks (provider, freshness, eligibility, display mode, timers) improve guidance and narrow what the client sends; they never create authority.
- **Adversaries considered.** Ordinary authenticated users reaching `/admin` or `/api/admin/**` directly; a hidden route or absent link is not a control. Stale tabs, late responses and identity replacement in the same browser. Abandoned sessions (expiry is the server safeguard). Hostile report content (all text rendered as React text; embedded URLs are never links). Leakage of grants or signed media URLs through storage, history, referrers, logs or analytics. TOTP replay and brute force (server-enforced; the client only respects `Retry-After`).
- **Not controlled by the application.** Browser/OS caches and devtools; delivery of revocation when a document closes, loses ownership or goes offline; CDN/edge headers; a full document reload (which legitimately requires new MFA).

## Authentication and authorization

`/admin` is a lazy chunk available only inside the ready session. Explicit login always starts in ordinary Reals; a restored session may still open the direct administrative URL. `AdminGate` uses `AdminAccess` to read `GET /api/admin-auth/status`, submits the six-digit string to `POST /api/admin-auth/verify`, then confirms the returned grant with status before mounting the backoffice. Diagnostics is an additional protected read after MFA, never an MFA substitute. There is no enrollment, QR, recovery, local TOTP check or local eligibility allowlist.

Normal users keep password and Google sign-in and the existing persistence/tab policy. The Firebase adapter reads the refreshed `getIdTokenResult` provider and `authTime`. Password sessions are told to sign out and use Google with the same Reals account. Google reauthentication calls `reauthenticateWithPopup` synchronously from a deliberate click, then refreshes and checks the token's provider and authentication age (strictly under 300 seconds, no future time). A token refresh alone is never treated as reauthentication. Recent Google authentication is required only to issue a new grant, not to reuse a backend-confirmed grant.

### App Check

`auth/appCheck.ts` initializes one App Check instance per Firebase app with automatic refresh. `OperationalApp` builds the shared `ApiClient` with `withAppCheck(appCheckToken)`, so **every backend request carries `X-Firebase-AppCheck`**, except `/ping` and `/local-dev/*`. The token and the Firebase ID token are acquired in parallel and both are raced against the request's abort signal; either failure rejects the request before any fetch.

| Initialization or request path | Invariant |
| --- | --- |
| `dev` / `prod` | Require `VITE_FIREBASE_APP_CHECK_PROVIDER=enterprise` and a matching `VITE_FIREBASE_APP_CHECK_SITE_KEY`. Missing configuration, attestation failures and empty tokens fail closed (`APP_CHECK_VERIFICATION_UNAVAILABLE`). |
| Administrative routes (`/admin/**`, `/admin-auth/**`) | Always request an `administrative`-scope token; a missing or empty token always fails closed, in every environment. |
| Local debug provider | Only with Reals `local`, Vite DEV=true and PROD=false, hostname exactly `localhost`/`127.0.0.1`, and `VITE_FIREBASE_APP_CHECK_DEBUG=true`. Only boolean `true` is set before SDK initialization; a configured debug-token string is never accepted. The SDK owns debug credential storage. Restart after changing modes. |
| Local loopback, debug off | Ordinary requests may skip attestation; administrative requests still require it. Local Vite also accepts `v3`. |
| Token acquisition | Only SDK `getToken()` results are used; there is no locally created or unverified fallback. |

Backend enforcement mode (MONITOR vs ENFORCED) and allowlists are external configuration; see the [local workflow](local-development.md#local-web-app-check-debug-provider) and [deployment settings](deployment.md). Stable missing/invalid attestation errors deny access; verification-unavailable is an actionable manual-recovery error. Never disable App Check or bypass backend filters for the backoffice.

### Grant lifecycle

- **Storage.** The grant lives only in a private in-memory field of `AdminAccess`, owned by `SessionController`, outside UI snapshots. It is never written to storage, cookies, URLs, history, logs or analytics. No grant survives a full document reload.
- **Header scope.** `X-Reals-Admin-Grant` is attached only to `/admin/**` and `/admin-auth/**`.
- **Absolute expiry.** The server `expiresAt` is installed with the token and enforced by a timer and on every `token()` read. Equality retires the grant. Status reads, remounts, mode switches and eligibility never extend or restart it.
- **What does not retire it.** Ordinary visibility changes, visual gate remounts, StrictMode effect replay, same-UID Firebase observer updates and switching between Reals and Admin. Foreground return rereads status without unmounting an already-authorized backoffice.
- **What retires it.** Actual `pagehide`, **Cerrar acceso administrativo**, logout, identity replacement, loss of tab ownership, operational-session invalidation, a password token context for the same identity, absolute expiry, a negative status (`configured=false` or `grantValid=false` for the same grant) and administrative 401/403.
- **Transient failures.** Network, 429 and 5xx status failures block privileged UI but keep only the unexpired grant for explicit status recovery, respecting `Retry-After`.
- **Revocation.** Explicit closure, actual pagehide and logout capture the identity and grant, clear locally first (synchronous and unconditional), then attempt `POST /admin-auth/revoke` with a five-second abort deadline. Logout waits for that attempt before Firebase sign-out. A failed revoke shows a safe operator warning; expiry remains the server safeguard. No unload beacon carries credentials or grants.

### Transport

Administrative requests use `cache: 'no-store'`, `redirect: 'error'` and `credentials: 'omit'`. TOTP and administrative requests are never retried, including after `401 INVALID_TOKEN` (no token refresh/retry on administrative routes). Administrative 401/403 clears grant and data; invalid Firebase sessions and account restrictions keep their existing domain handling. Other failures distinguish invalid/replayed codes, operator configuration/eligibility, App Check, unavailable verification and network errors. `Retry-After` creates an advisory absolute cooldown retained through status refresh and reauthentication; verification remains an explicit action. Backend response text is never displayed to expose diagnostics or secrets.

## Administrative invariants and response-installation review

| Path | Invariant and handling |
| --- | --- |
| Entry/status | Current identity generation and access revision only; boolean DTO validation; first entry requires an in-memory grant and backend `grantValid=true`. Foreground revalidation keeps an already-confirmed grant/panel mounted while pending; denial removes it. Transient failures block UI, keep only the unexpired grant for retry and respect Retry-After. |
| TOTP verify | Synchronous busy exclusion, string/leading-zero preservation, no local TOTP validation beyond six-digit format; context freshness checked again before POST; no automatic retries. Malformed or already-expired grant responses fail closed. |
| Grant installation/status confirmation | Token and absolute deadline installed together; status confirmation must succeed before private data can load. Grant stays out of snapshots. |
| Privileged reads/writes | Session readiness/domain restrictions, admin display mode, current grant and `allowed` phase required. Obsolete identity, grant or display-epoch responses cannot install data or retire a newer grant. |
| Reauthentication | Synchronous popup, no retained grant, same current identity and owned tab checked after awaits; unsuitable provider/freshness fails with sign-in guidance. |
| Expiry/denial/revocation | Abort access work, retire token/timer and unmount private stores/media; stale finalizers cannot reopen admin UI. Timers only remove local permission, never create server authority. |
| Logout/exit | Capture owned identity/grant for bounded revoke, clear locally first, then Firebase logout even on failure; the actionable warning persists through logout but never into a different identity's session. |
| Identity/tab/session disposal | Abort/revision ownership rejects late responses. SDK token acquisition is raced against abort so cancelled requests cannot later reach fetch. Listeners/timers clean up only their resources; no business transition is invented. |

## Administrative visibility/remount regression

Rule: **hidden documents and component cleanup never revoke**. `AdminGate` removes only its own listeners; on hidden it clears an unfinished code and stops audio, and on return it revalidates status. `access.ts` keeps the `allowed` phase while revalidating and rejects late successes after expiry or invalidation.

Rationale (historical defect): the gate's visibility listener and effect cleanup once called `leaveAdmin()` on every hidden event and visual remount, revoking a session-owned grant and forcing new TOTP after an ordinary tab switch. A synthetic Chromium reproduction showed no reload or pagehide (same `performance.timeOrigin`), so the cause was the listener, not a document reload, ownership transfer or backend expiry. Tab ownership listens to pagehide/pageshow and explicit transfer, not focus/visibility. Vite HMR full reloads can still legitimately require MFA in development. Candidate analysis: [admin-security.md@32b0a39](https://github.com/Gtestino92/reals-web/blob/32b0a39cd28434c01844ac6e2ceab77ec1231ba0/docs/admin-security.md#administrative-visibilityremount-regression).

## Confirmed Reals / Admin mode policy

The operator chose grant retention on internal mode changes: **switching the display mode is not terminating administrative authorization.**

- `ReadySession` owns the Home history hook for active-profile and setup surfaces. Its `admin` destination maps to `/admin` with same-document history; ordinary destinations map to `/`. Back/Forward use the same owner, trail and navigation guards. Stale entries cannot restore private screens. A login from a former `/admin` URL resets the URL to Reals before showing ready content.
- **Volver a Reals** unmounts the store and media and calls `AdminAccess.suspendView`; it never calls `leaveAdmin` or revoke. The token and absolute deadline stay in `SessionController` memory. Returning mounts a checking gate and revalidates status before private reads; a valid grant needs no new TOTP or fresh Google login. Expiry clears the token even while ordinary Reals is visible.
- A private display-mode flag and epoch in `SessionController` block `/admin/**` calls from the ordinary surface and reject responses from an earlier admin visit, even with the same token. They restrict requests only; they never establish eligibility or authority. No administrative store or private media is kept behind hidden ordinary DOM.
- `SessionController` owns pagehide handling in every mode.

| Response / mutation path | Invariant |
| --- | --- |
| Admin entry / return | Same-document navigation, existing guards first, then fresh backend status before privileged reads. No automatic TOTP or Google popup. |
| Mode exit | End the visual request revision, increment the display epoch and unmount private stores/media. Keep only the opaque token and original deadline in the session owner. Late responses from previous visits cannot install data. |
| Pending / unsaved work | Synchronous Account/profile/chat/search and admin-mutation locks feed the shared guard. An in-flight administrative mutation blocks mode exit and Back until reconciliation. Profile drafts block administrative entry while preserving ordinary Back. |
| Expiry / revocation / denial | Absolute timer, backend negative status and 401/403 remain authoritative. Eligibility cannot preserve a grant the backend reports unusable. Transient failures never authorize privileged reads. |
| Logout / full-page exit / identity / ownership | Session-wide retirement in both display modes. No credentials in history, persistent storage, URLs, analytics or logs. |

## Administrative entry, eligibility and MFA challenge

- **Eligibility hint.** `SessionController` checks eligibility after a ready ACTIVE bootstrap, independently of Home polling. It requires the actual Firebase token provider `google.com` and a strictly HTTP-200, well-formed status with `configured=true`; `grantValid=false` is acceptable. Linked providerData, emails/UIDs, client flags and stored grants never decide it. Password sessions never query it. A confirmed result is cached per token context (`provider`, `authTime`); identical observer contexts, renders and visibility do not re-fetch it. Changed contexts recheck; identity/ownership/logout/restriction clears it; confirmed denial invalidates it. Unknown or failed checks show no entry. Transient failures retry only at a later foreground/online boundary after Retry-After (default five seconds), with no timer or polling. A status sent without a grant cannot retire a grant issued afterward. Eligibility never creates authority.
- **Entry placement.** `Home.AdminEntry` places the control next to Inicio; unfinished setup shows it in the session header. Account has no duplicate.
- **Challenge.** An unfinished Google/TOTP challenge opens `AdminGate` as a native modal over the mounted ordinary UI. Cancel, Escape and Close discard the challenge and late responses, keep an already-issued grant and restore trigger focus. Navigating away during the pre-entry check aborts the challenge. Six visual slots front one accessible text input with numeric keyboard and `one-time-code` autofill. Completion or paste claims one synchronous submission; pending requests and cooldown disable input; submission clears the code; invalid/replayed codes need fresh input; nothing is retried. Only the `google` phase offers "Verificar nuevamente con Google", invoked directly by a click.
- **Success feedback.** Starts only after grant issuance **and** backend status confirmation, lasts 400 ms, and is cancelled by expiry, context replacement, page exit, cancellation or unmount. It never renews a grant. Revalidated retained grants skip it. The code stays only in component memory during the attempt.
- **Lifecycle.** pagehide clears unfinished input; a persisted pageshow rechecks status, not TOTP. Healthy admin lists refresh on foreground only when idle, unblocked and with no selected review, keeping evidence, forms and confirmations; failed reads keep contextual "Consultar estado".
- **Login continuity.** `LoginScreen` stays mounted across checking, authentication and backend loading, so the transition is not a component swap. Protected content still requires ready backend state.
- **Foreground reads.** `AdminStore.load(true)` is a non-destructive foreground GET: it keeps rows, diagnostics and pagination while awaiting the server, excludes overlapping foreground reads, and lets a deliberate selection or navigation supersede it. A transient failure keeps context, blocks stale decisions and offers explicit recovery; authorization failures still remove private data. Explicit post-mutation reconciliation keeps its blocking behavior. Pagination clamps to the available pages instead of resetting on each returned array.
- **OTP presentation.** States are idle, pending, invalid, confirmed success and complete. A sixth digit or a paste claims the request synchronously once. Digits stay visible only in component memory until the response; failures reset safely and are never retried automatically. The Admin presentation module loads during access checks (no privileged reads until entry) to avoid a Suspense replacement after success.

| Mutation/response path | Ownership and installation invariant |
| --- | --- |
| Eligibility/bootstrap/observer | Abort owner plus identity generation/context version reject obsolete responses; only actual Google plus configured HTTP 200 enables the hint. |
| Early status overlaps MFA | Invalidation applies only to the same captured grant. A stale denial cannot hide a replacement identity's entry. |
| Modal cleanup/admin retirement | Retiring privileged display advances the request-view epoch and disposes its store without aborting a newly mounted challenge. Native modal cleanup releases focus/listeners, not authorization. |
| Remounted entry | Entry commits read the live access snapshot and wait for pending backend revalidation even when a remounted component rendered a previously allowed state. |

### Retained Admin grant and Home return

An Admin entry requested while Home is verifying an ordinary return:

| Path | Entry and response ownership |
| --- | --- |
| Eligible return and explicit Admin click | Access verification and MFA preparation may run during the Home read. The pending intent keeps its auth context and Home revision. Private entry requires confirmed Home compatibility and a currently valid grant; whichever check finishes last completes the same intent. |
| Mandatory reconciliation or failed result | A version change, dirty status, due boundary or mismatched profile status retires the earlier intent (the revision survives batched renders). Failures, queue state and conversation locks also prevent entry. A queue or chat that becomes actionable during the access check retires the Admin intent. |
| Cancellation, departure or ownership change | The entry epoch and mounted session boundary retire stale callbacks. Grant expiration still requires fresh authorization. Direct Admin and ordinary entry keep their verification paths. |

Rationale (historical defect reproduced at `13f8d81`): private diagnostics and photo-review GETs started as soon as retained-grant verification finished, before Home could discover a new queue or chat. Regression: `src/admin/modes.test.tsx`; simulated browser: `node tools/runtime-refinements-browser.mjs --admin-race` (zero private requests before Home verification). Historical measurements: [lifecycle UX review @32b0a39](https://github.com/Gtestino92/reals-web/blob/32b0a39cd28434c01844ac6e2ceab77ec1231ba0/docs/lifecycle-ux-review.md).

## Exit actions

| Action | Invariant |
| --- | --- |
| Volver a Reals | Dispose private views; retain the original unexpired memory grant. |
| Cerrar acceso administrativo | Synchronously disable private requests and clear the grant, attempt one bounded revoke with the captured identity/grant, replace the internal route with Home. No automatic status check, MFA gate or Google popup. Eligibility remains a UI hint. |
| Revoke failure / late response | The safe warning reports unconfirmed backend revocation; local retirement is unconditional. Identity replacement cannot install the old warning into a new session. |
| Cerrar sesión | Explicit revoke, then Firebase sign-out. |

This browser-only flow has no Android administrative counterpart; Android's explicit Google callback in `LoginScreen` is the interaction reference.

## Privacy and media

Admin responses and drafts live only in an owned in-memory store. No localStorage, sessionStorage, IndexedDB, persistent application cache, telemetry or report URLs in history. Route exit, logout, identity replacement, ownership revocation and page disposal abort requests and discard state. History keeps only `/admin`, never selected IDs or evidence. Signed media fields accept HTTPS (loopback HTTP only in development) through `browserUrl`; URLs embedded in report text are never links. React renders all content as text.

Photo previews use no-referrer images; thumbnails are lazy. While the backoffice is mounted it installs a `<meta name="referrer" content="no-referrer">` document policy (media elements have no per-element referrer attribute) and removes it on disposal. Evidence audio is described under [W9](#evidence-audio-playback-and-renewal-w9). Backend/media/CDN must independently deliver private `Cache-Control: no-store`, correct MIME types and a suitable cross-origin policy, and exclude signed URLs and evidence from access logs and telemetry.

## Invariants and response installation review

Backoffice data paths (`AdminStore`):

| Path | Invariant and reconciliation |
| --- | --- |
| Authorization | Only a validated diagnostics HTTP 200 permits lists; 401/403 clears all admin data. No background polling. |
| List/detail GET | One generation owns each read; previous requests abort. Malformed data fails closed. Out-of-order results cannot install. A report detail must carry the exact requested report ID (initial selection, source report and renewal); a mismatch installs no selection and shows the retryable error. Filters and selection remain in memory. |
| Appeal source report | Atomically replace appeal rows/selection with an in-memory report context. Only the selected appeal's exact source link opens it, while authorized, idle and unblocked. Load and refresh only that report detail; no reports-list GET and no appeal items under Reports. Returning to Appeals cancels the detail generation and reloads pending appeals. Errors keep a retryable context without stale actionable detail; 401/403/disposal clears it. |
| Confirmation/write | Synchronous store lock plus confirmation claim exclude duplicate writes. UI validates PlainText and lengths; temporary duration is a positive safe integer. The exact selected `photoVersion` is sent. Report decisions require a backend-confirmed `PENDING` detail. |
| Success | Validate and install the confirmed response, then reconcile by GET. The appeal public DTO is parsed independently of queue items. Confirmed success survives a later refresh failure. No optimistic decisions. |
| Conflict/uncertain write | Clear actionable detail and block decisions until a successful authoritative GET. Never replay POST. Photo conflicts refresh the queue; appeals use the pending list, never an invented appeal-detail endpoint. Source-report decisions refresh the same report detail, preserving context. |
| Failed reconciliation | Keep the explicit confirmed/uncertain notice and block decisions. Manual refresh can recover. Switching sections loads authoritative data before decisions become available. |
| Disposal/identity/tab | Session and admin abort/generation ownership reject late responses, even when a fetch ignores cancellation. Old write finalizers cannot release a newer generation's lock. Page restore reauthorizes. |

## Pagination and scope

Photos: the backend returns at most 100 pending entries, oldest first; the Web pages them locally by 20. Reports: the backend filters, orders by `priorityReview DESC, createdAt DESC` and returns at most 100; the Web keeps that order and says when the cap is reached. Appeals also use local 20-item pages. Local pagination reduces neither network nor database work, and no page/size/offset/cursor parameters are invented; true server pagination is future backend work. Diagnostics is read-only and manually refreshed.

Out of scope: manual report creation, user/role management, suspended-user appeal UI in the backoffice, deployment resources, backend or Android changes.

## Safety-report moderation workspace (W8)

`ReportList.tsx`, `ReportReview.tsx` and the `reports.ts` view model present reports; Photos, Appeals and Diagnostics keep their field presentation. The store installs only validated server rows, and `detail()` rejects missing or duplicate message IDs.

- **List.** Spanish labels for reason, status, context and source (filters keep the API values), server priority/order, creation time, stable IDs as keys and a selected state. The copy states the 100-report cap and that 20-item pages are local.
- **Detail.** Summary, description, participants by role (Denunciante / Usuario reportado, IDs as secondary metadata, no profile fetches), the three reported-user counters (pending is not confirmed misconduct), conversation, recorded decision/penalty, an expandable technical section (UUIDs, transcript hash) and actions.
- **Conversation.** Available chat messages in ascending send time, React text with preserved line breaks, sender role in text and alignment, explicit unknown sender, unsupported type, invalid audio URL and empty/no-context states. Evidence metadata is shown separately; a count mismatch is stated as a fact, not as tampering. `CHAT` is not labelled First or Second Chat because the contract does not say which.
- **Actions.** Only for `PENDING`. Each action states its consequence; confirmation names the affected party (no one for ordinary dismissal, the reporter for abusive dismissal, the reported user for sanctions) and the exact payload. Notes, sanction reason and duration belong to one report mount, only in memory: they survive narrow list/detail navigation for that report and never carry over to another report. Selecting a different report, denial, uncertain-mutation reconciliation, an explicit authoritative refresh and disposal retire them.
- **Layout.** List and detail side by side on desktop. At 700 px or less (`matchMedia`, same breakpoint as `admin.css`) exactly one surface is shown; the inactive one carries `hidden`, so it is not visible, focusable or in the accessibility tree. «Volver a la lista de reportes» shows the list and restores focus to the selected entry; the report stays mounted (concealed) so its draft survives. Reopening the same report shows it again without a GET or remount and focuses its heading. Long text and IDs wrap.

Validation: `src/admin/reports.test.tsx` (synthetic DTOs, narrow mode via `matchMedia` stubs). **Physical QA: passed (developer-confirmed).**

## Evidence audio playback and renewal (W9)

`ReportReview` renders the shared `src/chat/MessageAudio.tsx` without a participant draft ref; admin-scoped rules in `admin.css` style it. No media element or audio request exists before an explicit play; one action starts playback with `preload=none`. The player shows the DTO duration, offers play/pause, loading cancellation, replay, seek and retry, stops other players when one starts (cancelling their pending play or renewal intent) and ignores late media callbacks. Media is released on concealment, hidden/pagehide, report or section change, denial, identity replacement and unmount. Decode (3) and permission (`NotAllowedError`) failures never renew; a network/unsupported (2/4) failure renews once, and a second 4 after a successful renewal reads as unsupported audio.

| Path | Ownership, cancellation and invariants |
| --- | --- |
| `AdminStore.renewAudio(reportId, messageId)` | Refused unless authorized, alive, idle, unblocked, without a mutation and with that report selected. Uses the current generation's abort signal and starts no generation, so `select`, `navigate`, `sourceReport`, `decide`, `load`, denial and `dispose` abort it and make its result stale. Concurrent calls for the same report and generation share one GET. |
| Valid refresh | Requires the same report ID in the response and still selected. Installs only `selected` (rows, page, filters, scroll and the mounted draft stay), then returns only the requested message's URL if it is still `AUDIO` and passes `mediaUrl`. A non-PENDING refresh hides actions and closes an open confirmation; `decide` also rechecks PENDING. |
| Leaving the detail (narrow) | Returning to the list stops every player in the concealed report through `stopAudioWithin`, cancelling pending play/renewal intent, so a renewal completing later cannot restart it. The shared GET may still install the same report's detail, which keeps the draft. An open confirmation closes. Reopening never autoplays. |
| Failure | 401/403 uses the existing denial. 404 clears the selection with an actionable error. Network, server and malformed responses leave the store untouched and the player shows a retryable error; no recursive retry. Renewal is refused while blocked or mutating. |

Validation: `src/admin/evidenceAudio.test.tsx` and `src/admin/store.test.ts` (mocked media events), plus the `MessageAudio` and recording-preview suites. **Physical QA: passed (developer-confirmed).** The root cause of the originally reported physical playback failure was **not established**: the confirmed Web defects (a second click was needed; retry reloaded the list and discarded notes) were fixed. Expired signed URLs, missing objects, codecs, autoplay policy and storage range/MIME behavior remain unverified hypotheses; no CSP, storage, signing, retention or backend change was made. If it recurs: with a synthetic DEV report, play once immediately and once after the signed-URL lifetime on desktop Chrome and the affected device; record the displayed error kind and the media response status, `Content-Type` and `Accept-Ranges`, without copying the signed URL or content.

## Negative test coverage

All automated identities, attestation tokens, TOTP values, grants and DTOs are synthetic.

| Denial or security property | Covering tests |
| --- | --- |
| Ordinary users and unauthenticated direct routes get no admin data | `Admin.test.tsx`: normal user neutral denial; unauthenticated direct route |
| No privileged request before MFA and status confirmation | `mfa.test.tsx`: no privileged requests before MFA; `store.test.ts`: only authorization GET before authorization; `access.test.ts`: status confirmation before access |
| Malformed or invalid server answers never grant authority | `access.test.ts`: invalid server-confirmation; `store.test.ts`: malformed diagnostics |
| Grant stays out of snapshots and persistent stores | `access.test.ts`; `Admin.test.tsx`: never writes to persistent browser stores |
| Transport: no cache, redirects or token/write replay | `Admin.test.tsx`: forbids persistent cache, redirects and token mutation replay; `src/auth/api.test.ts`, `src/auth/appCheck.test.ts` (headers, no retry, cancellation during token acquisition) |
| Absolute expiry; no sliding renewal | `access.test.ts`: absolute boundary; `lifecycle.test.tsx`: remount/status never extend, delayed status success cannot restore expired grant; `modes.test.tsx`: expiry in ordinary mode, expiry during success feedback |
| Provider and freshness | `access.test.ts`: password context removes grant, freshness re-checked before issuance, valid grant survives stale Google age; `mfa.test.tsx`: password session guidance; `modes.test.tsx`: synchronous Google action, no redundant Google action during TOTP |
| Rate limiting and duplicate submission | `access.test.ts`: Retry-After and simultaneous verifies; `modes.test.tsx`: leading-zero paste submitted once |
| Late responses after retirement | `access.test.ts`: late verify after ownership/route/identity retirement; `mfa.test.tsx`: late verification after cancel; `modes.test.tsx`: late eligibility after identity replacement, ungranted status cannot retire a later grant |
| Session, identity and tab ownership | `lifecycle.test.tsx`: new operational session cannot recover a grant, lease transfer retires it; `Admin.test.tsx`: identity replacement, logout, Back and ownership revocation clear data |
| Mode separation | `lifecycle.test.tsx`: ordinary mode blocks privileged calls and earlier-visit results; `modes.test.tsx`: mode switch removes private data and revalidates; in-flight mutation blocks exit/Back |
| Revocation paths | `lifecycle.test.tsx`: explicit revoke retires synchronously; `modes.test.tsx`: logout and full-page exit revoke before Firebase sign-out |
| Visibility never revokes | `mfa.test.tsx`: backoffice survives an unrelated tab; `lifecycle.test.tsx`: remount/StrictMode and same-UID observer keep the grant |
| Page lifecycle | `modes.test.tsx`: page exit clears unfinished code, bfcache rechecks; `evidenceAudio.test.tsx`: concealment and pagehide release evidence |
| 401/403 clear private data | `store.test.ts`: 401 clears every private field; `evidenceAudio.test.tsx`: renewal denial |
| Decision integrity | `store.test.ts`: stale photo conflict without retry, uncertain write needs GET, confirmed write survives refresh failure, nonpending report has no decision path, PlainText/penalty validation, mismatched report identity; `reports.test.tsx`: uncertain sanction never repeats the POST, decided report has no actions |
| Draft and context isolation | `reports.test.tsx`: no note inheritance across reports; `store.test.ts` and `Admin.test.tsx`: source-report scope and safe return |
| Evidence handling | `Admin.test.tsx` and `reports.test.tsx`: text rendered literally, no hyperlinks, audio opt-in; `evidenceAudio.test.tsx`: no media before play, single renewal, retired evidence cannot restart, no autoplay on reopening |
| Eligibility hint | `modes.test.tsx`: confirmed denial clears cache, same-UID context replacement invalidates, no unverified flash |

## Browser harnesses and verification limits

`node tools/admin-smoke.mjs` (fresh Vite on port 5175, native headless Chromium, 390×844 and 1440×900) drives the real UI with synthetic Firebase identity and HTTP: direct route, MFA (invalid code, Retry-After, App Check/grant headers, no privileged requests before MFA), pagination, confirmation focus/Escape, exact-version writes, authoritative refresh, report text, identity replacement, ordinary-user denial, storage, overflow, unrelated-tab switching, eligibility for Google/password/non-admin, mode round-trips and same-document Back/Forward. Use a fresh Vite process: manual module imports can duplicate error classes across HMR revisions. `node tools/lifecycle-smoke.mjs --quick` covers explicit revoke and retained-grant return. Captures go to ignored `artifacts/`. This is browser emulation, not real Firebase/backend or physical-device verification.

## Production release gates

1. Preserve Spring Security `ROLE_ADMIN` and backend authorization for **every** `/api/admin/**` route.
2. Configure verified-email and authorized-Firebase-UID eligibility in Spring Boot, requiring Google Sign-In for administrators.
3. Configure backend TOTP and allowlists through protected operator configuration; verify enforcement on every protected request. Register this exact Web Firebase app with the selected App Check provider and allow its Web App ID in both general App Check and `BACKOFFICE_ALLOWED_WEB_APP_IDS`; production requires **ENFORCED** mode.
4. Configure the frontend host to serve the app for direct `/admin` navigation and refresh.
5. Optional Cloudflare Access is an additional edge control, not a prerequisite and never a substitute for backend MFA. If deployed: cover `/admin`, `/api/admin-auth/**` and `/api/admin/**`; prevent direct-origin bypass (alternate hostnames and API origins); verify Access expiry returns usable 401/403 (redirects fail closed here); log in through an intentional top-level flow; verify gateway/cookie handling with `credentials: omit`. IP or trusted-device restrictions belong at the edge, never in React. No service token belongs in React.
6. Never rely on client-side email checks, an absent link or a hidden route. Keep secrets, allowlists, credentials and allowed IPs out of this repository and all `VITE_*` values.
7. Verify backend grant expiry/revocation returns the contract's authenticated denial and immediately stops administrative data access.
8. Media/CDN: verify private `no-store`, MIME types, cross-origin policy and exclusion of signed URLs from logs and telemetry on actual responses.
9. Real integration tests with eligible Google administrators and ordinary users: missing/expired/revoked Firebase credentials, unauthorized or mismatched UID, unverified email, non-Google sign-in, absent/invalid/replayed TOTP and lockout, grant expiry and revocation, backend role revocation, real App Check attestation, popup token provider/`auth_time`, Google/password-switch UID continuity, and ordinary users calling admin APIs directly. Also: real mode switching and history with the operator account, real 15-minute expiry in the background, physical mobile keyboards and OTP autofill, assistive technology and other engines.
10. Local App Check debug: each operator Chrome profile's SDK debug credential must be registered in Firebase Console before a real exchange succeeds (a historical attempt with an unregistered credential returned HTTP 403; no genuine token was obtained).

## Outstanding risks

- Production remains **BLOCKED** until gates 2, 3, 7, 8 and 9 are complete. Nothing in this repository establishes live attestation, server grant behavior, role enforcement or CDN behavior.
- Revocation is best effort when a document closes, loses ownership or goes offline; server expiry is the only guarantee.
- Browser/OS caches and devtools may retain responses or media despite in-memory cleanup.
- Reports and photos beyond the backend cap of 100 are not reachable from the Web until server pagination exists.
- The original W9 physical playback failure has no established root cause.
