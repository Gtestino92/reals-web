# Authentication session review

Current invariants for Firebase identity, backend bootstrap and session persistence, plus the open iPhone Safari investigation. Module responsibilities are in the [architecture notes](frontend-architecture.md); the user-facing persistence policy is in [local development](local-development.md#authentication-persistence-policy); tab ownership is in [single active tab](single-active-tab.md).

## Session invariants

| Invariant | Mutation / response paths | Guard |
| --- | --- | --- |
| Firebase identity is distinct from backend readiness | Initial auth observer, restoration, email/register/Google completion, retry | Only bootstrap installs ready; active user and validated profile required |
| One bootstrap per identity/generation | Auth observer and operation completion, StrictMode restart | Synchronous operation lock, identity deduplication; deferred observer bootstrap checks generation |
| Old work cannot restore UI | Sign-out, user replacement, unsubscribe/unmount, HTTP/token completion | AbortController plus generation checks before every installation and next mutation; observer callbacks also check their subscription epoch |
| Account authority stays on backend | GET me, conditional provision, profile, local verification | Provision only on Android's missing-user cases; unknown/malformed states fail closed. Known account/auth errors override missing-resource handling, including inconsistent 404s |
| Errors release pending and preserve ownership | All auth/reset/bootstrap/sign-out success and failure paths | Atomic snapshot updates, safe Spanish errors; transient errors preserve the Firebase identity |
| No blind mutation retries | Provision, reset, local verification | Only `INVALID_TOKEN`/401 retries once with a refreshed token; reset never retries |
| Persistence belongs to Firebase | Startup, sign-in, sign-out, other-tab auth observer | SDK session/local persistence selected before authentication; no manual credential or token storage |
| Reset cooldown is advisory | 202 success, deadline, resume | Absolute-deadline presentation; only a successful reset sets 60 s |
| Authentication stays pending through bootstrap | Password/Google/restored login → bootstrap → ready or failure | The login operation remains pending through the owned bootstrap and is cleared on completion or failure; same LoginScreen nodes, no extra request or delay |

Cleanup and background never create business transitions. The auth observer owns session replacement; subscriber cleanup owns listener/fetch cancellation. Identity replacement during bootstrap aborts the old request; external sign-out during authentication invalidates its completion. Sign-up suppresses observer bootstrap until verification-email work finishes; verification failures remain recoverable. Timers never determine account status.

Shared subscription ownership: the tab-lease abort listener belongs to the controller's first/last subscription lifetime, not to an individual component subscription. Unsubscribing one component must not remove the callback other subscribers depend on (regression: real lease-transfer test in the session/ownership suites).

## Persistence choice

| Invariant | Mutation / response paths | Guard |
| --- | --- | --- |
| Checkbox choice reaches Firebase | Login submit → App → authenticate → email sign-in/sign-up | Pass the boolean unchanged; await SDK `setPersistence` before either credential operation |
| A persistence failure cannot authenticate with an old setting | Initial anonymous observer, email persistence setup/failure, sign-out completion, Google click | Reject with a safe error; never invoke the credential operation after setup failure; Google requires prepared session persistence |
| Restored identities keep their persistence | SDK initialization and auth observer | Initialize with session then local SDK providers; no `setPersistence` for authenticated observer events |
| Google popup retains user activation | Anonymous observer prepares session persistence; Google click opens the popup | Preparation finishes before the anonymous login is delivered; no `await` before `signInWithPopup`; the checkbox applies only to email |
| A failed email login cannot leave Google on local persistence | Email/register failure after selecting local | Restore anonymous session persistence before returning the error; if restoration fails, Google stays blocked until reload |
| Obsolete observer preparation cannot restore UI | New SDK event, unsubscribe/StrictMode | Active flag plus event revision, rechecked after async preparation; controller epoch/generation guards retained |

Browser storage and cross-tab synchronization belong to Firebase. Unit tests cover delegation and observer ordering; real tab/browser-close behavior is a browser smoke check.

## iPhone Safari session investigation

**Status: open.** The original report (session apparently lost after lock/unlock) is unconfirmed: it did not establish iOS version, provider, remember choice, suspension duration, document recreation or the screen shown. A separate BFCache defect was reproduced and fixed: a returning owner used the takeover handshake and displaced the tab that acquired the lock during its absence. Persisted return now performs one exclusive Web Locks vacancy check; current owners and queued contenders keep priority. See the [ownership review](single-active-tab.md#invariants-and-mutation-review).

| Path | Current behavior |
| --- | --- |
| SDK startup and restoration | Auth scans session then local storage and keeps the selected Web Storage implementation; the initial observer waits for initialization. SDK integration tests (`src/auth/persistence-sdk.test.ts`) restore both persistence types with the same Auth instance and identity. |
| Policy and anonymous preparation | Google and email without **Mantener sesión iniciada** use session persistence; email opt-in uses local persistence; the checkbox defaults off. An observer error is recoverable; an SDK initialization error before any identity is known may require a page reload. |
| Cold remount and background return | A visibility round trip leaves ownership, the observer and the Home DOM in place. An ownership interruption retires the in-memory controller; confirmed reacquisition mounts a fresh controller and bootstraps from the SDK identity. Explicit logout followed by remount stays signed out. |
| Expiration, network and App Check | The SDK refreshes an expired ID token on demand. A network error while restoring an expired stored session retains the identity; terminal renewal rejection removes identity and storage. Transient backend and App Check failures enter recoverable bootstrap with explicit retry; App Check rejection does not enter the `INVALID_TOKEN` retry path. |
| Security and pending work | `pagehide` and transfer abort the old grant synchronously. Old controllers, observer epochs and request generations cannot install results. Firebase revocation, explicit sign-out and backend restrictions remain authoritative. Administrative grants are cleared with the old controller. |
| Page lifecycle and storage loss | `pagehide` delivery is unreliable on mobile. Healthy same-document visibility return has no takeover listener. BFCache return and document recreation use different paths. When Safari destroys the tab's storage session, session persistence can legitimately restore no user. An installed Home Screen app has its own storage context. |

Evidence kinds: jsdom unit tests, real-SDK tests with synthetic HTTP, and `node tools/tab-ownership-browser.mjs` (real Chromium BFCache and Web Locks). None of these emulates physical Safari suspension or live credentials.

Remaining hypotheses: Safari process or storage-session termination, SDK storage initialization failure, a competing owner, attestation/network failure, or genuine Firebase/backend rejection. Device evidence is needed to distinguish them.

### Physical iPhone reproduction (not yet executed)

1. Record iOS/Safari version, provider, email remember choice, number of Reals tabs and whether the app runs in Safari or from the Home Screen. Use a test account on an authorized HTTPS test origin.
2. From ordinary Home, lock and unlock briefly with the same tab open. Repeat after an interval spanning token renewal, and while offline before reconnecting. Record whether Home stays up, the ownership gate appears, recovery offers retry or Login appears.
3. Compare navigation away and Back with Safari termination or forced tab recreation. In Web Inspector record a changed document time origin, lifecycle event names and `persisted` flags, observer outcome (present, absent or error) and allowlisted HTTP error categories only. Repeat with remember off/on and Google. Never collect identifying payloads, storage contents or authentication headers.
4. With two tabs, verify visibility alone leaves the blocked tab blocked and Back to a cached tab with a current owner leaves it blocked. Close the other tab and use **Usar Reals acá**. Confirm explicit sign-out followed by resume returns to Login. Verify Share → **Agregar a Inicio** separately, then launch the icon and confirm the notice is absent in standalone.

Sources: [Firebase persistence](https://firebase.google.com/docs/auth/web/auth-state-persistence), [MDN pageshow](https://developer.mozilla.org/en-US/docs/Web/API/Window/pageshow_event), [MDN pagehide](https://developer.mozilla.org/en-US/docs/Web/API/Window/pagehide_event), [WebKit web app storage](https://webkit.org/blog/14787/webkit-features-in-safari-17-2/#web-apps).

History: [pre-cleanup version with validation logs](https://github.com/Gtestino92/reals-web/blob/32b0a39cd28434c01844ac6e2ceab77ec1231ba0/docs/auth-session-review.md); [lifecycle UX review (login bounds, lease-listener fix)](https://github.com/Gtestino92/reals-web/blob/32b0a39cd28434c01844ac6e2ceab77ec1231ba0/docs/lifecycle-ux-review.md).

## Web App Check recovery

Hosted Web uses the Enterprise provider. In Firebase 13.5.0, App Check 0.14.0
reports the first failed HTTP exchange as `appCheck/initial-throttle` and a
later blocked exchange as `appCheck/throttled`. Both expose structured HTTP
status and deadline fields. A first 403 or 404 establishes rejection of the
exchange. The SDK applies one day of backoff for those statuses. The status
alone cannot distinguish registration, provider assessment or browser factors.

| Path | Owner and installation rule |
| --- | --- |
| Token acquisition | The SDK owns memory, IndexedDB, concurrent exchanges and proactive refresh. Every protected operation asks the public SDK for a token. Failure or an empty result stops the fetch. |
| Recovery screen and password reset | Only the current session generation installs the safe error. After a throttle, manual checks pause for at most one second through equality. The SDK deadline advises when a new exchange may succeed. An explicit check can use a cached token earlier, including for administrative status confirmation. Expiry of the interaction timer sends no request. Success, identity replacement or unmount retires the guidance. |
| Admin status | Only the current access revision installs the result. A local acquisition failure blocks privileged UI. An unexpired grant can survive status revalidation and its original expiry still applies. Actual Backend denials retire access. |
| Protected writes | Token acquisition runs alongside identity acquisition under the caller and tab abort signals. App Check failure cannot authorize provisioning, renew identity or trigger a resend. |

Local errors have kind `attestation` and status zero. Diagnostics are limited
to origin, category, a recognized SDK code, numeric HTTP status and an
optional integer throttle deadline from now through one day ahead. Unknown
codes, original messages, tokens and provider payloads are discarded.
Recovery uses a local date and time. Missing or stale metadata leaves explicit
retry available. A screen-level wait never blocks other consumers of an SDK
cached token. The Backend's own App Check 401 and 503 responses continue
through the HTTP error path.

The DEV WebKit incident involved Firebase project `reals-backend-firebase`.
The cause and physical Safari behavior remain unconfirmed. The independent
Google People/OAuth project does not supply application attestation.
