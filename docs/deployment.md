# Web environments and deployment

`VITE_REALS_ENVIRONMENT` selects the Reals environment independently of Vite's `DEV`, `PROD` and `MODE`. The same `npm run build` compiles both remote environments, normally with Vite `PROD=true`. Settings are compiled into the bundle. Rebuild to switch environments.

| Reals environment | Branch and frontend | API routing | Firebase App Check |
| --- | --- | --- | --- |
| `local` | Any working branch using `npm run dev` on loopback. See [local development](local-development.md) for ADB reverse. | Leave `VITE_API_BASE_URL` empty. Vite forwards relative `/api/...` to Spring Boot at `http://localhost:8080`. | Use the local Web app's registered provider. SDK debug is opt-in on localhost or 127.0.0.1. |
| `dev` | `development` on the existing Pages project at `https://reals-web.pages.dev`. | The deployed bundle calls `https://reals-backend-dev.up.railway.app` directly. | reCAPTCHA Enterprise for the development Firebase Web app. |
| `prod` | `main` on a future independent Pages project. | Enter the production backend's public HTTPS origin. | reCAPTCHA Enterprise for the production Firebase Web app. |

For local use, copy [`.env.example`](../.env.example) to `.env.local`, leave the API base empty and enter your local Firebase settings. Existing local setups can omit the selector on the Vite dev server. Compiled builds require an explicit remote environment, an HTTPS origin with a public DNS hostname, Firebase Web app settings and an Enterprise site key. Enter the origin alone, with an optional trailing slash. The client appends `/api/...`. URL validation rejects paths, user info, queries, fragments, IP literals, local-only names and reserved or common placeholder names. For a local shell build, supply remote values through the shell or Vite's ignored mode-specific env files and override any local flags inherited from `.env.local`. Preview uses the settings compiled into `dist/`.

## Integration and release workflow

Branch `feature/*` and `fix/*` from `development` and open PRs targeting `development`. Promote a tested release from `development` to `main` through a separate PR. The **Web validation** check runs architecture checks, typecheck, tests and both synthetic `dev` and `prod` builds on PRs and pushes to either integration branch. Where the repository plan and visibility support it, require PRs and a successful **Web validation** check on both branches with branch protection or repository rules. Restrict direct pushes and review who can bypass the rules. [CI details](testing.md#continuous-integration) · [GitHub protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)

When automatic deployments are enabled, Cloudflare Pages builds as its configured integration branch advances. GitHub Actions runs validation only. A push can trigger Pages while the push checks are still running, so GitHub branch protection must enforce passing PR checks **before** a change reaches the branch.

The **Dependency audit** workflow checks lockfile changes on pull requests to either integration branch and can run on demand. The weekly schedule scans `development`, the default branch. Enable scheduled scans of `main` once the audit workflow and runner are promoted to production. The PR check is path-filtered. See the policy, review date and upstream remediation trigger in the [security register](security-technical-debt.md#8-dependency-vulnerability-scanning). [GitHub Actions schedule behavior](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

## Cloudflare Pages settings

The existing project's **production branch** is already set to `development`. Its **Production** configuration scope is for **Reals `dev`** at the same Pages URL, using the existing development Firebase Web app and registration. Automatic deployments from `development` have been re-enabled for this Dev Pages project. Keep automatic Preview branch deployments set to **None**. Keep repository `Gtestino92/reals-web`, Node.js 24, build command `npm ci && npm run build` and output directory `dist`. When production is ready, configure a separate Pages project with `main` as its production branch, its own backend origin and its production Firebase configuration. [Pages branch deployment controls](https://developers.cloudflare.com/pages/configuration/branch-build-controls/) · [Pages build configuration](https://developers.cloudflare.com/pages/configuration/build-configuration/)

| Pages Production scope variable | Existing development project | Future production project |
| --- | --- | --- |
| `VITE_REALS_ENVIRONMENT` | `dev` | `prod` |
| `VITE_API_BASE_URL` | `https://reals-backend-dev.up.railway.app` | Production backend's public HTTPS origin |
| `VITE_LEGAL_DOCUMENT_ORIGIN` | Optional. Defaults to `https://reals-web.pages.dev` in dev and local. | Set to the production publisher's public HTTPS origin before enabling legal documents. |
| `VITE_FIREBASE_API_KEY` | Development Web app `apiKey` | Production Web app `apiKey` |
| `VITE_FIREBASE_AUTH_DOMAIN` | Development Web app `authDomain` | Production Web app `authDomain` |
| `VITE_FIREBASE_PROJECT_ID` | Development Web app `projectId` | Production Web app `projectId` |
| `VITE_FIREBASE_APP_ID` | Development Web app `appId` | Production Web app `appId` |
| `VITE_FIREBASE_APP_CHECK_PROVIDER` | `enterprise` | `enterprise` |
| `VITE_FIREBASE_APP_CHECK_SITE_KEY` | Registered development Enterprise site key | Registered production Enterprise site key |
| `VITE_FIREBASE_APP_CHECK_DEBUG`, `VITE_LOCAL_FIREBASE_EMAIL_AUTO_VERIFICATION` | Unset or `false` | Unset or `false` |

Keep Cloudflare's injected `CF_PAGES*` metadata intact. The build requires `CF_PAGES=1` and an exact supported `CF_PAGES_BRANCH` if any Pages metadata is present. It checks the branch against the resolved Reals environment regardless of Vite mode. Local and GitHub Actions builds without Pages metadata use the usual environment validation. Build validation checks the configuration shape. Verify that each backend and Firebase app actually belongs to the intended environment when configuring the project.

All `VITE_*` values are public browser data. Keep service accounts, passwords, private keys and debug credentials out of these variables. GitHub CI uses synthetic Firebase values and an HTTPS syntax fixture. Its bundles are for validation only.

## HTTP security headers

### Deployed development baseline

Unauthenticated GETs on 2026-11-23 returned the following headers from `reals-web.pages.dev`. “Absent” refers to the named header on that response.

| Header | HTTPS document `/`, JS, CSS, manifest, favicon and SPA fallback (200) | HTTP `/` (301 to HTTPS) | HTTPS `/index.html` (308 to `/`) |
| --- | --- | --- | --- |
| Content-Security-Policy | Absent | Absent | Absent |
| Content-Security-Policy-Report-Only | Absent | Absent | Absent |
| X-Frame-Options | Absent | Absent | Absent |
| X-Content-Type-Options | `nosniff` | Absent | Absent |
| Referrer-Policy | `strict-origin-when-cross-origin` | Absent | `strict-origin-when-cross-origin` |
| Permissions-Policy | Absent | Absent | Absent |
| Strict-Transport-Security | Absent | Absent | Absent |
| Cross-Origin-Opener-Policy | Absent | Absent | Absent |
| Cache-Control | `public, max-age=0, must-revalidate` | Absent | Absent |

A missing route and a missing `/assets/*.js` path both returned the SPA HTML with HTTP 200. The missing script's body matched the root document. A request to `/sw.js` also returned HTML. The observed 200 response headers match documented Cloudflare Pages defaults. The audited base commit had no `_headers` or Pages Functions, and neither its HTML nor Vite config configured these headers. Dashboard rules and the independent production environment were outside the audit. [Cloudflare Pages serving and default headers](https://developers.cloudflare.com/pages/configuration/serving-pages/)

### First increment in source

Vite copies [`public/_headers`](../public/_headers) to `dist/_headers`. Pages interprets the shared `/*` rule for static responses on its own host. The rule pins `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin` to their observed values. It sets `X-Frame-Options: DENY` because the Web app is a top-level destination with no embedding requirement identified. The policy applies to pages that embed Reals. Firebase Auth and reCAPTCHA frames are served by their own origins.

The Permissions Policy disables camera capture and Payment Request, which the current app does not use. Photo selection uses a file input and local canvas cropping. Geolocation and microphone are available to the same origin, subject to normal browser permission prompts, with no cross-origin delegation. The additional `https://reals-web.pages.dev/*` rule sends the [candidate policy](../public/_headers) in Report-Only mode. Pages combines both matching rules. Other hosts receive only the shared rule.

Railway keeps its own headers and CORS. For comparison, its public `/api/ping` returned JSON with `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, and `Cache-Control: no-cache, no-store, max-age=0, must-revalidate`. Pages applies redirects ahead of custom header rules. Its asset rules also have no effect on a Pages Function response. [Cloudflare Pages header scope](https://developers.cloudflare.com/pages/configuration/headers/)

### Verification and rollout

- The automated check asserts both rules with exactly the reviewed headers and permissions and compares the source file with the Vite build output. API transport tests exercise the separate Railway origin. Synthetic `dev` and `prod` builds both copied the file byte for byte.
- The deployed baseline rendered the login form without horizontal overflow in clean Chromium at desktop and mobile emulated viewports. The Google popup reached Google's sign-in page. No CSP violations were observed on anonymous startup, where both CSP headers were absent. Local Chromium with the built headers denied framing and confirmed the camera, payment, microphone and geolocation policy settings.

### Hosted DEV smoke checklist

Use a clean profile and an approved account after an authorized release. Inspect violations locally. Record only directive and origin, omitting paths, queries, tokens, console exports and HARs.

1. Check the document, fallback and assets for the exact Report-Only header and four baseline headers. Confirm the enforcing header is absent. Check redirects separately.
2. Complete email and Google sign-in, popup return and token refresh. Verify App Check exchange, refresh and authenticated Railway traffic.
3. Open profile images and verify the initial and final photo origins independently of audio. Exercise selection and crop.
4. In both chats play received audio, record, preview and send. Check microphone permission, geolocation and the tab favicon.
5. Open a legal document in the reader and its browser link. Open Google Calendar and return to Reals.

Enforcement requires separate review after these flows pass and unexplained violations, including provider styles and media redirects, are resolved. Inventory production independently. To roll back, remove the hostname-specific rule and its test expectation in a reviewed revision, release through the normal DEV process and recheck the shared headers. See the [resource inventory and local evidence](security-technical-debt.md#1-content-security-policy-csp).

## Build identity and safe updates

WEB-UPDATE-01 moves open tabs and installed apps to a newly deployed build without losing session, drafts or in-flight work. Implementation: [`src/config/buildIdentity.ts`](../src/config/buildIdentity.ts), [`vite.config.ts`](../vite.config.ts), [`src/update/`](../src/update/). Parity and evidence: [matrix area 1](android-parity-matrix.md#1-platform-build-environment-and-browser-integration).

**Build identity and marker.**
- A Pages build with `CF_PAGES=1` and a full 40-character `CF_PAGES_COMMIT_SHA` gets the identity `<sha40>-<16 hex nonce>`.
  - The nonce is generated once per build process, so a retried build of the same commit is a different identity.
  - The identity is compiled into the bundle as `VITE_REALS_BUILD_ID`. The same build emits `dist/version.json`, which contains exactly `{"schema":1,"environment":"dev"|"prod","build":"<identity>"}` and nothing else: no secrets, URLs, keys or user data.
  - The 7-character revision shown in Cuenta is unchanged.
- Builds without trusted Pages metadata emit no marker, and update detection stays off. This covers local development, GitHub Actions and Pages metadata without a valid SHA.
- `public/_headers` serves `/version.json` with `Cache-Control: no-store`.
- On Pages a missing file returns the SPA HTML with HTTP 200 (see [Deployed development baseline](#deployed-development-baseline)). The client therefore rejects any HTML or other non-matching body.

**Client policy.**
- **Transport.** A same-origin `GET /version.json` with `cache: no-store`, credentials omitted, redirects rejected and no referrer. It allows 10 seconds and accepts only HTTP 200 with a JSON content type, at most 1 KiB, the exact schema and the running environment. The 1 KiB bound counts the body bytes actually received while streaming; `Content-Length` is only an early rejection, and reading stops and cancels the body past the bound.
- **Cadence.**
  - The first check runs 15 seconds after start, then every 5 minutes while visible.
  - Foreground return and reconnect also trigger a check, at most once a minute.
  - Checks are coalesced to one request at a time. Hidden documents do not check.
  - A failed or invalid check changes nothing.
- **What counts as an update.** Identity equality, not ordering: any different identity, including a rollback, is an update.
- **Safe states.** Only two states may reload:
  - an untouched, idle sign-in form;
  - a settled ACTIVE Home overview in the owning tab.

  Every other state has no claim and waits. That includes startup, restoration, setup, chats, search, management, legal, admin, suspension, dialogs, visible entered or autofilled values, and non-owning or hidden tabs. A reload needs two consecutive safe evaluations 2 seconds apart and a recheck immediately before reloading.
- **Notice.** While waiting: «Hay una nueva versión de Reals. Se actualizará cuando termines lo que estás haciendo.» (non-modal, never in chats).
  - On an ACTIVE profile away from Home (management, Activity and other non-chat destinations), the notice adds «Ir a Inicio para actualizar». It performs the same guarded History return as Back: it is disabled while navigation is blocked by pending work, and retained drafts keep their own protection. It never reloads; the update then applies through the ordinary two-tick evaluation on the settled overview. It is not offered on Home itself, setup, login or admin.
- **Loop prevention.**
  - Before reloading, the tab stores only `{target, from}` in `sessionStorage` (`reals:update-attempt:v1`).
  - If the reloaded document still runs `from`, the target is not retried automatically. The notice instead offers «Actualizar ahora», which applies the same safety evaluation.
  - A later different identity is handled normally.
  - Without usable storage there is no automatic reload, only the explicit, safety-checked action.

**Hosted verification (after an authorized release; not yet performed).**
1. Request `/version.json` on the Pages origin. Expect HTTP 200, `Content-Type: application/json`, `Cache-Control: no-store`, the three fields, and a `build` whose first 7 characters match the revision in Cuenta.
2. With a tab open on an untouched login or the settled Home, release another build. Within about 5 minutes of visibility (or sooner after a foreground return), the tab reloads once into the new identity. A tab in a chat or with typed input shows the notice and waits.
3. Repeat with an installed PWA on Android and iOS, and with a backgrounded tab. Hidden tabs must not reload until they are visible and safe.

**Disable or roll back.** Removing the marker (for example, a build without Pages metadata) disables detection; clients treat its absence as invalid and do nothing. A rollback deployment is a different identity and is picked up as an update.

## Remaining rollout steps

1. Use the existing `development` branch for the workflow PR, wait for **Web validation** to pass on GitHub, and enforce required PR checks on both branches where supported before merging.
2. Verify the development variables above and the automatic build from `development`. Keep the existing development URL and Firebase settings.
3. Verify the Pages build and deployed browser against the development backend. Set up the independent production project when its backend and Firebase configuration are ready, then promote a verified release via a `development` → `main` PR.

## Remaining integration

1. The deployed Pages bundle points to Railway and `GET /api/ping` returned HTTP 200 on 2026-11-23. The database provider and private R2 integration require separate verification.
2. A Pages-origin preflight for `GET /api/me` with `Authorization` and `X-Firebase-AppCheck` returned HTTP 200 with the expected allowed origin and headers and exposed `Retry-After`. Verify other authenticated CORS paths and headers, including `Content-Type` and `X-Reals-Admin-Grant` where applicable. API fetches omit credentials.
3. Verify the existing development Firebase Auth and reCAPTCHA Enterprise registrations cover the unchanged Pages domain and exact development Web App ID. Confirm the backend trusts the matching Firebase project and Web App ID where required. See [Firebase Web App Check setup](https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider).
4. Verify a deployed browser can sign in, obtain and refresh real App Check tokens, and call a protected Railway endpoint. Confirm preflight, JSON errors and `Retry-After` where used.

## Development legal validation

The backend owns the immutable HTML and the opt-in Spring catalog. Every publication copy in `dev-legal/` uses its canonical backend category, immutable version directory and filename. The manifest lists all published versions. The backend catalog selects the current version of each type. Exact public URLs, action types and SHA-256 values are listed in the [backend fixture catalog](https://github.com/Gtestino92/reals-backend/blob/b4630ba1f2974b1260b42ca3aaa97c0c2a396bac/legal-documents/README.md#development-fixture-catalog). The opt-in catalog selects `dev-fixture-2026-11-24-v2`. Keep the three v1 routes public.

1. Check out both reviewed revisions. From Web run `node tools/verify-dev-legal.mjs --canonical ../reals-backend/legal-documents`, substituting the backend worktree path when needed. For a future version, copy each new canonical file byte-for-byte into a new version directory and append its SHA-256 and path to `dev-legal/SHA256SUMS`. Keep each historical file and its original digest. The build verifies every entry and emits every listed version. CI compares the manifest to the pull request base or previous push revision. To run that check locally, pass a saved copy of the previous manifest to `node tools/verify-dev-legal.mjs --previous <prior-SHA256SUMS>`.
2. With separate release authorization, publish Web on the existing development Pages project using the settings above. A `dev` build emits `dist/legal/<directory>/<version>/document.html`. A `prod` build omits the fixture assets. CI checks the emitted dev hashes and production exclusion.
3. Run `node tools/verify-dev-legal.mjs --origin https://reals-web.pages.dev`. It follows same-origin publication redirects, checks HTTP 200 and HTML content type and compares the body bytes with every pinned file. A successful status from an SPA fallback fails this check. Verify all six URLs before deploying the backend revision. If the opt-in profile is already active, that deployment immediately selects v2.
4. Deploy the reviewed backend revision to the **development** Railway service with the intended development profiles. For first activation, start with `SPRING_PROFILES_ACTIVE=dev`. Confirm readiness and the expected baseline catalog. Record the service revision and prior variable value. Set `SPRING_PROFILES_ACTIVE=dev,dev-legal-fixtures` on that service and redeploy. Confirm readiness and that the running revision includes the canonical files. The startup verifier rejects a missing or mismatched resource.
5. Using the development PWA with its normal App Check and a disposable account, inspect `GET /api/legal/documents/current` and `GET /api/me/legal-status`. Check all three types, v2 versions, URLs and required actions. An account that completed all three v1 documents must now have three pending requirements. Open each reader and its secondary browser link. On an ACTIVE account with known pending documents, choose Ahora no and then Buscar chat. Verify that the legal cards appear directly without a location request or queue admission. Complete the documents and verify that a fresh click on Buscar chat is required. With a previously satisfied client and a newly pending server version, verify that a protected write receiving LEGAL_ACTION_REQUIRED opens the same prompt. Verify account management, chat exit and safety controls are reachable after deferral. Check the Network panel for zero legal writes on deferral and one explicit POST per chosen action. Reopen after one action and verify partial completion. After deferring, open Cuenta → Documentos vigentes and explicitly complete a pending document there. Verify partial completion after the status reload. Complete the remaining actions, check that each completed document keeps its link and loses its action button, then use Volver a Cuenta. A second account has its own status. Use a disposable account for a confirmed deletion test.
6. To resume v1, restore the reviewed v1 backend revision with its prior development profiles. To disable fixtures, restore `SPRING_PROFILES_ACTIVE=dev` and redeploy. Verify the selected catalog after reload: three v1 entries when restoring v1, or an empty catalog and satisfied status when disabling fixtures. Keep versioned public files available. Existing action and audit rows survive the rollback. A future changed-text test requires a new version directory and digest.

For local HTTP rehearsal, serve a development build with `npm run preview` and pass its loopback origin to the same verifier. Browser UI checks use `npm run dev -- --port 5174` and `node tools/legal-browser.mjs` with a synthetic identity and transport.

The reader fetches UTF-8 HTML under `/legal/` on the origin selected at build time. Set `VITE_LEGAL_DOCUMENT_ORIGIN` to a single public HTTPS origin using the same syntax as `VITE_API_BASE_URL`. A malformed setting fails build validation. Leaving it unset or empty in production permits builds and sessions with an empty catalog. If a document is opened, the reader displays its load error before making a request.

On `*.pages.dev`, the reader requests the extensionless `/document` route for catalog files ending in `/document.html`. Other hosts must serve the exact catalog URL directly. Requests omit credentials, reject redirects and enforce a 512 KiB decoded-body limit. The secondary browser link retains the catalog URL and appears only when it passes the same publication destination check. Verify its final destination stays on the approved publisher during release. When switching publishers, review CORS and CSP and rebuild the Web bundle with the new origin.

The public catalog omits the canonical SHA-256. The reader can check the destination, response and supported formatting. It cannot compare the downloaded bytes to the backend's canonical digest. Use the publication verifier for that comparison during release.


## Phone verification (DEV only)

| Setting | Effect |
| --- | --- |
| `VITE_PHONE_VERIFICATION_ENABLED=true` | Compiles the phone factory into the Firebase adapter for `local` and `dev`. Cuenta then shows Verificación telefónica when the backend status reports `available: true` or an existing association. Anything else, including unset, disables it. |
| `VITE_PHONE_TELEGRAM_ENABLED=true` | Live Telegram OIDC requires the exact hosted DEV origin `https://reals-web.pages.dev`, the master phone flag and backend availability. Local validation uses synthetic fixtures because localhost and Pages have separate session storage. Defaults off. Production refuses this flag independently. The registered callback is `https://reals-web.pages.dev/phone-verification/telegram/callback`. Coordinate compatible Backend and Web revisions before hosted DEV activation. |
| Same variable in a `prod` build | Refused at build and runtime environment validation (`Unset or set to false for prod`). Production activation needs a reviewed change after the backend production blockers ([phone verification](../../reals-backend/docs/phone-verification.md) section 8). |

Backend availability is the second gate. While the backend flag is off, the status read returns `available: false` and the entry stays hidden, unless an association exists, in which case only its status and removal remain. The code ships in every bundle but is inert unless the flag compiles the factory. No secondary app, reCAPTCHA or request exists otherwise.

Provider-side requirements, observed from code and the backend handoff and not changed by this repository:

- Firebase Phone provider enabled, Argentina-only SMS region policy, daily SMS quota and fictional test numbers in the Firebase console (backend DEV activation). Never commit test numbers or codes.
- The Web origin (`reals-web.pages.dev`, and `localhost` for local testing) must be an authorized domain in Firebase Authentication, as reCAPTCHA phone verification requires. Hosted DEV confirmation is pending.
- The secondary app has no App Check instance. If App Check enforcement is ever enabled for Identity Toolkit, phone sign-in from this client would fail until a reviewed design attests the secondary app. Backend lists that enforcement as a production blocker.
- Disabling the backend flag does not disable the project-wide Firebase Phone provider (backend-owned).

CSP: the installed SDK (`firebase` 13, `@firebase/auth` 1.13.9) loads `https://www.google.com/recaptcha/api.js` (or `enterprise.js`) and calls `identitytoolkit.googleapis.com` and `securetoken.googleapis.com`. The existing Report-Only policy already allows these script, frame and connect origins, so no CSP change was made. reCAPTCHA's inline styles may appear as `style-src` reports, as they do for App Check (unverified in hosted DEV).

## Shared-contact providers

| Source | Public Web setting | Additional requirement |
|---|---|---|
| Local vCard | `VITE_VCARD_CONTACTS_ENABLED=true` | Enables a local file picker after consent. Supports UTF-8 vCard 3.0/4.0 and basic 2.1 text telephone fields, including grouped properties, folded lines and simple tel: URIs. Encoded name/telephone fields and legacy charsets require re-export. Extensions and URI parameters are excluded by telephone review. Limits per file are 4 MiB, 80,000 physical lines, 2,048 characters per property header, 4,000 phones, 200 characters per name and 64 per number. |
| Synthetic local | `VITE_CONTACTS_SYNTHETIC=true` | Loopback Vite DEV with local environment. Supplies two fictional numbers, taking precedence over real providers. Normal authentication, owner consent and Backend import controls still apply. |
| Device picker | `VITE_CONTACT_PICKER_ENABLED=true` | Secure top-level window, telephone support and direct user activation. Optional name property. |
| Google Contacts | `VITE_GOOGLE_CONTACTS_ENABLED=true` and `VITE_GOOGLE_CONTACTS_CLIENT_ID` | Separate public Web OAuth client, People API and explicit grant in the selected Google account. Works independently of the Reals login method. |

All flags default off. Leave dev/prod values off until [release review](security-technical-debt.md#release-gate-for-address-book-processing) and device validation. Prepare a dedicated Google Cloud project to isolate grants and permission removal from Firebase authentication and unrelated Google services. Enable People API, configure OAuth branding, audience, support contact, verified domains, privacy policy and test users. Register exact JavaScript origins (scheme, host and port for localhost testing, HTTPS for a hosted origin). Configure only `https://www.googleapis.com/auth/contacts.readonly`. Treat it as sensitive and verify the project's current classification on Google Auth Platform → Data Access. Record the indicated review/verification requirements and production approval. [OAuth setup](https://developers.google.com/identity/oauth2/web/guides/get-google-api-clientid) · [Google scope directory](https://developers.google.com/identity/protocols/oauth2/scopes)

After Reals consent, one click loads GIS and a second click opens account selection with a short-lived in-memory token. Only saved contacts are requested. The People API request selects names and telephone numbers, filters to contact sources, limits responses to necessary fields and follows up to 20 pages of 200 entries. It refuses oversized results and discards all pages after a failure. The selector accepts at most 4000 candidate telephone rows and 2000 estimated distinct numbers. Server limits remain authoritative. To remove Google permission, open Google Account → Security → Your connections to third-party apps and services, choose the contact app and remove access. This prevents further provider retrieval. To erase an existing Reals selection or withdraw participation, use Contactos. Reals withdrawal does not revoke a Google or Firebase grant. [GIS token model](https://developers.google.com/identity/oauth2/web/guides/use-token-model) · [People connections](https://developers.google.com/people/api/rest/v1/people.connections/list) · [Google connections](https://myaccount.google.com/connections)

The DEV Report-Only policy includes the GIS client script, GIS connections and frames, and the People API connection. Provider stylesheet compatibility remains a hosted verification gate. Test the Google authorization popup and opener callback independently of Firebase login, including a blocked popup. Pages currently sends no explicit COOP header and uses strict-origin-when-cross-origin. Verify actual headers and popup behavior on the approved origin, including whether same-origin-allow-popups is needed if COOP is enabled. Keep changes path/origin scoped and retain existing Admin, App Check and Firebase protections. [GIS CSP and COOP guidance](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)

### Local synthetic Backend

Use a synthetic-only local database and the existing V51/V52 Backend image from PR #235 or later. From the Backend checkout, place this override **outside the repository** (for example `$env:TEMP/reals-contacts-local.yaml`). It references a shell secret and contains no key material.

```yaml
services:
  backend:
    environment:
      SHARED_CONTACTS_ENABLED: "true"
      SHARED_CONTACTS_IMPORT_ENABLED: "true"
      SHARED_CONTACTS_DISCLOSURE_ENABLED: "true"
      SHARED_CONTACTS_SECRET: ${SHARED_CONTACTS_SECRET:?local synthetic key required}
      SHARED_CONTACTS_KEY_VERSION: ${SHARED_CONTACTS_KEY_VERSION:?choose an unused local version}
      MATCHMAKING_RANKING_SOCIAL_MODE: SHADOW
```

Generate an independent key for each fresh synthetic experiment. Choose an unused positive local key version for this database. Keep the same key/version pair throughout the experiment. Run in PowerShell with Docker Desktop running and the existing local dependencies healthy.

```powershell
$contactBytes = New-Object byte[] 32
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($contactBytes)
$rng.Dispose()
$env:SHARED_CONTACTS_SECRET = [Convert]::ToBase64String($contactBytes)
[Array]::Clear($contactBytes, 0, $contactBytes.Length)
$env:SHARED_CONTACTS_KEY_VERSION = Read-Host 'Unused local synthetic key version'
$contactOverride = Join-Path $env:TEMP 'reals-contacts-local.yaml'
docker compose -f docker-compose.yml -f $contactOverride up -d --build --no-deps --force-recreate backend
```

Avoid printing expanded Compose configuration, container environments or request payloads. SHADOW measures ranking without changing admission weights. Use ACTIVE only in an isolated controlled ranking experiment. In Web's ignored .env.local set VITE_REALS_ENVIRONMENT=local and VITE_CONTACTS_SYNTHETIC=true, leaving all real-provider flags false. Restart Vite on loopback. In separate browser profiles, sign in as two disposable active accounts, accept current legal requirements and contact consent, and confirm at least one common fictional number. Start a **new** match between them after both imports. Expect the 1–5 bucket. Withdraw one selection and revalidate the other user's chat. Clean up each participant through Contactos. Restore the ordinary local service without removing PostgreSQL volumes.

```powershell
Remove-Item Env:SHARED_CONTACTS_SECRET, Env:SHARED_CONTACTS_KEY_VERSION
docker compose -f docker-compose.yml up -d --no-deps --force-recreate backend
```

Return the Web synthetic flag to false and restart Vite. The [Backend settings](../../reals-backend/docs/configuration.md) describe rotation and disclosure at match capture.
