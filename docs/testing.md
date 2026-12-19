# Testing and validation

This is the current validation policy for Reals Web. It follows [AGENTS.md](../AGENTS.md); if the two ever disagree, AGENTS.md wins. Historical stage logs, test counts and measurement transcripts are kept at the [immutable previous version](https://github.com/Gtestino92/reals-web/blob/32b0a39cd28434c01844ac6e2ceab77ec1231ba0/docs/testing.md) (see [Historical validation records](#historical-validation-records)).

## Validation workflow

| Stage | What to run | Notes |
| --- | --- | --- |
| During implementation | `npm run test:focused -- <test-file paths>` for the smallest relevant set. | The wrapper (`tools/test-focused.mjs`) refuses a call without an existing test path, so an iterative command cannot run the whole suite by accident. `npm run test:watch -- <paths>` is available for interactive work. Run `npm ci` after every lockfile change: a stale `node_modules` (for example jsdom 30 instead of the locked 31, which runs the HTML focus-fixup rule) can pass or fail differently from CI. |
| After meaningful TypeScript changes | `npm run typecheck` | Covers application, tests and configuration. |
| Import structure changes | `npm run check:architecture` | Run when adding modules, moving code between folders, or adding lazy/dynamic imports. Rules and limits: [frontend architecture](frontend-architecture.md#dependency-rules-and-the-architecture-check). Guard tests: `npm run test:focused -- tools/check-cycles.test.mjs`. |
| Build | `npm run build` only when the change requires it (build configuration, environment validation, legal publication, headers) or when explicitly requested. | `build` repeats typecheck. A local build needs explicit public settings: use the synthetic values from the CI build step, or a valid remote configuration with both local-only flags (`VITE_FIREBASE_APP_CHECK_DEBUG`, `VITE_LOCAL_FIREBASE_EMAIL_AUTO_VERIFICATION`) set to `false`. See [deployment](deployment.md). |
| Before delivery | Review the diff, `git diff --check` (on WSL, CRLF working-tree noise can produce false positives; check the changed lines), and a UTF-8/mojibake scan of new or changed text. | Report the exact commands and results, and the untested limits. |
| Full regression and synthetic builds | CI (see [Continuous integration](#continuous-integration)). | Run the full suite locally only when explicitly requested. |
| Browser smoke and physical QA | Only when relevant to the change **and** authorized by the developer. | See [Browser harnesses](#browser-harnesses) and [Physical QA scenarios](#physical-qa-scenarios-not-yet-executed). |

Do not rerun the full suite to obtain a passing run. A flaky or timing-dependent test is a defect: fix its synchronization or ownership instead of repeating it, and never weaken timeouts or CI coverage to pass. Passing typecheck, unit tests and build does not establish Android parity or physical-device behavior.

### Test selection

Start from the tests beside the changed module, then add the integration suites for the paths your change can reach.

| Change | Start with |
| --- | --- |
| Queue/geolocation | `src/home/location.test.ts`, `src/home/Home.test.tsx` |
| Home polling, restoration, terminal return | `src/home/useHome.polling.test.tsx`, `src/home/useHome.secondChat.test.tsx`, `src/home/Home.secondRestoration.test.tsx`, `src/home/Home.terminalReturn.test.tsx`, `src/home/secondTerminal.test.ts` |
| Navigation/history | `src/home/useHomeNavigation.test.tsx`, `src/home/Home.nested.test.tsx`, `src/App.test.tsx` |
| Session/Firebase/App Check | `src/App.test.tsx`, `src/auth/firebase.test.ts`, `src/auth/persistence-sdk.test.ts`, `src/auth/api.test.ts`, `src/auth/api.tokens.test.ts`, `src/auth/appCheck.test.ts` |
| Tab ownership | `src/tabs/`, `src/App.ownership.test.tsx` |
| Sign-out/account | `src/auth/SignOutButton.test.tsx`, `src/home/AccountSection.test.tsx`, `src/home/Home.test.tsx`, `src/App.test.tsx`, `src/onboarding/Onboarding.test.tsx` |
| Account suspension/deletion recovery | `src/auth/AccountSuspension.test.tsx`, `src/auth/AccountDeletionRecovery.test.tsx` |
| Profile mutations | `src/onboarding/Onboarding.test.tsx` plus the changed field/photo/crop tests (`ProfileForm`, `PhotoGrid`, `PhotoSlot`, `CropDialog`, `AgeRangeSlider`, `contracts`) |
| First Chat | `src/chat/ChatSession.test.ts`, `src/chat/ChatSession.delivery.test.ts`, `src/chat/FirstChat.test.tsx`, `src/chat/textSend.test.tsx`, `src/home/hiddenFirstChats.test.ts` |
| Second Chat | `src/chat/SecondChatSession*.test.ts`, `src/chat/SecondChat*.test.tsx`, `src/chat/secondContracts.test.ts` |
| Chat audio and media security | `src/chat/AudioComposer.test.tsx`, `src/chat/MessageAudio.test.tsx`, `src/chat/recording.test.ts`, `src/chat/audio.test.ts`, `src/chat/mp4Recording.test.ts`, `src/chat/mp4Recording.timeline.test.ts`, `src/chat/postBlockMedia.security.test.ts` |
| Delivery queue | `src/chat/deliveryQueue.test.ts`, `src/chat/ChatSession.delivery.test.ts`, `src/chat/SecondChatSession.delivery.test.ts` |
| Shared contacts | `src/contacts/`, `src/chat/sharedContacts.test.tsx` |
| Scheduling, visual review, profiles | `src/scheduling/`, `src/visual/`, `src/profile/` |
| Activity notifications | `src/notifications/` |
| Administration | `src/admin/`; see the [coverage map](admin-security.md#negative-test-coverage) |
| Legal gate and documents | `src/legal/DocumentReader.test.tsx`, `tools/dev-legal-publication.test.mjs` |
| Tools and configuration | The `tools/*.test.mjs` beside the changed helper; `src/config/environment.test.ts`; `tools/pages-headers.test.mjs` for `public/_headers` |

## Test conventions

- Vitest with React Testing Library and jest-dom matchers, `jsdom` by default. Tool tests that need Node declare `// @vitest-environment node` (Android tunnel, monitor, architecture check, legal publication, Pages headers).
- Tests live beside the component or helper they exercise. `src/test/setup.ts` runs RTL cleanup after each test, provides a `HTMLDialogElement` shim (jsdom has no top layer; real modal focus trapping is checked in Chromium) and limits RTL DOM output to 1500 characters. The `dot` reporter keeps passing output compact. `clearMocks` is enabled.
- Prefer accessible role/name queries. Cover each materially distinct mutation path: success, rejection, uncertain/malformed response, failed reconciliation, overlapping and out-of-order responses, background/resume, identity replacement and sign-out.
- Count is not a coverage target. Remove a test only when another case covers the same contract at the same layer; keep boundary tables and layer-specific API/UI tests.
- No credentials, backend connection or phone are needed for unit and integration tests.

### Fake dependencies

- **Firebase**: session and App tests use a typed fake `AuthService`; adapter tests (`firebase.test.ts`, `appCheck.test.ts`) mock the modular SDK and inspect call order and returned claims. `persistence-sdk.test.ts` exercises the real Auth SDK browser build in jsdom (aliased in `vite.config.ts`).
- **HTTP**: inject a fake `fetch` into `ApiClient`. Fixtures (`src/chat/fixtures.ts`, `src/scheduling/fixtures.ts`) build a real `SessionController` over fake auth and `ApiClient`. Contract fixtures (`src/admin/fixtures.ts`, `src/chat/secondFixtures.ts`, `src/home/fixtures.ts`, `src/home/secondHome.fixtures.ts`) mirror backend DTOs with synthetic data only.
- **Startup and legal**: `src/test/startupSamples.ts` (bootstrap/snapshot samples) and `src/test/emptyLegalCatalog.ts`. `src/test/signOut.ts` confirms sign-out through the real dialog.
- **Media**: `src/chat/audio.test-support.ts` builds a synthetic ISO-BMFF admission fixture; `src/chat/mp4Fragments.test-support.ts` rebuilds the box structure and timing of real Chrome Android and Safari fragmented recordings with filler payloads (WEB-AUDIO-03); `src/chat/fixtures/` holds small synthetic recordings (see its README). Media element events are mocked; no real codec or device playback is exercised.
- **Time and browser APIs**: fake timers for cooldowns, polling and resume; `matchMedia` stubs for narrow layouts (jsdom applies no CSS layout); mocked GIS, People API pagination and `navigator.contacts` for contact providers.

### Tool tests

`tools/android-tunnel.test.mjs` and `tools/android-tunnel-monitor.test.mjs` use the Node environment, mocked subprocesses and fake timers. They cover discovery, literal serial arguments, authorized/unauthorized/offline/malformed rows, multiple devices, late connection, disconnect/reconnect, lost or incorrect mappings, failures, bounded execution, non-overlapping polls, shutdown and late responses. They do not verify a physical tunnel. Typecheck and build do not start ADB monitoring.

| Monitor path | Invariant / response handling |
| --- | --- |
| Discovery / device enumeration | Rediscover each cycle; inspect only authorized devices. Failed enumeration never installs a tunnel. |
| Mapping inspection / creation | Read actual device mappings each cycle; only successful inspection permits creation. Correct mappings are skipped; failed mutations wait for the next inspection before retrying. No other ports change. |
| Poll completion / failure | One cycle owns the next timer; schedule only after completion. Warn on issue transitions; no raw subprocess output or device serials are logged. |
| Server close / restart / shutdown | Abort only the owned client, clear the timer and detach the close listener. Aborted continuations cannot launch commands, log success or schedule another poll. Each server instance owns its cleanup. |

## Continuous integration

[CI](../.github/workflows/ci.yml) runs on pull requests targeting `development` or `main`, on pushes to either branch and on manual dispatch. The `Web validation` job runs on Ubuntu with Node.js 24, has only `contents: read`, needs no custom secrets or backend, and stops at the first failing step:

1. `npm ci`
2. **Preserve versioned legal URLs** (not on manual dispatch): when the base commit has `dev-legal/SHA256SUMS`, `node tools/verify-dev-legal.mjs --previous <base manifest>` checks that published legal URLs are preserved.
3. `npm run check:architecture`
4. `npm run typecheck`
5. `npm test -- --maxWorkers=2` (the complete regression suite)
6. **Build dev and prod** with synthetic public settings (no real Firebase project; `VITE_API_BASE_URL` is an origin fixture and nothing is served or deployed):
   - `VITE_REALS_ENVIRONMENT=dev npm run build`, then `sha256sum -c` of `dist/legal` against `dev-legal/SHA256SUMS`;
   - `VITE_REALS_ENVIRONMENT=prod npm run build`, then a check that `dist/legal` does not exist.

Inspect results in the run's **Web validation** job or the pull request's **Checks**. Require **`Web validation`** on both integration branches where branch protection or repository rules are available ([release workflow](deployment.md#integration-and-release-workflow)).

[Dependency audit](../.github/workflows/dependency-audit.yml) runs `node tools/dependency-audit.mjs` on pull requests to either integration branch that change `package.json`, `package-lock.json`, the audit tool or its workflow; weekly against `development`; and on demand.

### CodeQL analysis scope

[CodeQL](../.github/workflows/codeql.yml) runs for PRs targeting `development` or `main`, pushes to either branch, weekly and manually. It loads [the analysis configuration](../.github/codeql/codeql-config.yml), which excludes the root `tools/**` directory from analysis. This is an analysis exclusion, not a trigger filter: changes under `tools/` still run CI, and the regression suite still tests those helpers. JavaScript/TypeScript and GitHub Actions remain analyzed with the default query suite.

Activation (environment configuration, last observed 2026-11-16, UNVERIFIED since): the repository used CodeQL **default setup**, which a checked-in configuration file does not customize. To adopt this workflow, switch to **advanced setup** under Settings → Advanced Security → Code scanning → CodeQL analysis, using this workflow rather than creating a second one; the workflow and configuration must be present on the analyzed branch. Until then, default setup is authoritative and the exclusion is inactive. Hosted CodeQL execution and file coverage must be verified on the first advanced-setup run. See [GitHub's setup instructions](https://docs.github.com/en/code-security/how-tos/find-and-fix-code-vulnerabilities/configure-code-scanning/configuring-advanced-setup-for-code-scanning) and [configuration reference](https://docs.github.com/en/code-security/reference/code-scanning/workflow-configuration-options#specifying-directories-to-scan).

## Browser harnesses

`tools/` contains manual browser harnesses (native Chrome over CDP, and Playwright Chrome/WebKit for chat-send timing, chat transition, First Chat exit and shared contacts). CI never runs them. Each one drives the real React components through a synthetic session and synthetic HTTP, so never point one at a hosted backend or a real account. Start Vite on the port the harness expects (`npm run dev -- --host 127.0.0.1 --port <port> --strictPort`), then run `node tools/<harness>.mjs`. Generated screenshots and JSON go to the ignored `artifacts/` directory; reviewed captures worth keeping are committed under `docs/evidence/` or `docs/shared-contacts/` (`first-chat-exit-browser.mjs` writes into `docs/evidence/first-chat-exit/` directly). Run only the harnesses relevant to a change, and only when authorized. A harness result is simulated browser validation, not physical-device QA. A `--baseline`/`--before` mode reproduces historical comparison evidence and needs the matching older checkout. Ports, engines, flags, environment variables (including the external Playwright anchors `CONTACT_PLAYWRIGHT_ANCHOR`/`PLAYWRIGHT_MODULE`; never install Playwright into this project), fixtures, outputs and cleanup candidates are listed in [tools/README.md](../tools/README.md). The subsections below keep only what each harness is for and its historical results.

Diagnostics policy: `tools/browser-diagnostics.mjs` records CDP runtime exceptions (including unhandled rejections), console errors and warnings, browser log entries, failed or canceled resources and HTTP ≥ 400 as category/count reports only — never console arguments, URLs, payloads or credentials. Uncaught exceptions fail the run. Expected negative-scenario statuses (for example scripted 403/409/503) must be classified explicitly, never suppressed. Chromium's `beforeunload-no-user-gesture` intervention in synthetic reload scenarios is a harness diagnostic, not an application exception. Measurement assertions must test the measured object.

For the phone badge, start `npm run dev -- --host 127.0.0.1 --port 5179 --strictPort` and run `node tools/phone-badge-smoke.mjs` with Playwright available (or set `CONTACT_PLAYWRIGHT_ANCHOR` to its package.json). The synthetic First Chat fixture exercises a long partner name, mouse and emulated touch, keyboard activation, Escape, tooltip bounds and composer focus in Chrome at 320, 390 and 1280 px in light and dark themes.

PHONE-UX harness (simulated browser evidence, not physical QA): `tools/phone-verification-browser.mjs` drives AccountSection, Home history, first-status settlement, Back focus, benefits popover bounds and dismissal, and the phone operation modal over a synthetic controller and factory at 320/390/1440 px in light and dark. A body-level element with a very high z-index stands in for Google's challenge; it stays on top of the modal and receives a genuine click while the application root is inert. The harness checks that the primary action stays visible during each step, the verified and unverified benefit triggers work, and leaving the subsection restores focus to its entry. Real reCAPTCHA was not exercised.

WEB-FINAL-02 harnesses (simulated browser evidence, not physical QA):
- `tools/second-chat-synthetic.mjs` imports the production MP4 parser through `tools/node-typescript-hooks.mjs`, so the synthetic Second Chat harnesses (`mobile-chat-browser.mjs`, including `--focus-taps`) run again.
- `tools/audio-hold-browser.mjs` checks hold-and-release recording with emulated touch and a mouse (permission granted through CDP), including the WEB-AUDIO-02 upward lock and an explicit send.
- `tools/audio-duration-browser.mjs` (WEB-AUDIO-03) records natively on Chromium's fake device for ~5/15/25 s and up to the 30 s and a 60 s test limit, ordinary and locked, and checks one send, the admitted duration, unchanged payloads and decode times with its own box parser, and a full Chromium decode. Desktop Chromium reproduces Chrome Android's 681/682-tick fragment gaps from ~21.3 s; it does not produce Safari's edit list, which only the fixture tests cover.
- `tools/webkit-audio-probe.mjs` (IOS-01B) uses an isolated Vite bundle of the production recorder and admission modules. Run the **WebKit audio probe** workflow manually against the reviewed branch or push a matching experimental tag. Locally install `playwright-core@1.66.0 vite@8.4.1` into a temporary npm prefix, install WebKit with that prefix?s Playwright CLI, set `PROBE_PREFIX` to the prefix and run `node tools/webkit-audio-probe.mjs`. Use a fresh `PROBE_OUTPUT` directory for each local run.
  The six independent tone recordings cover 5, 15, 25 and 29.5 seconds under the 30-second policy, 59.5 seconds under a 60-second test policy, and five seconds with native defaults. Each uses the 2 MiB admission limit. Inspect `report.json`, `summary.txt` and the scenario directories in the three-day artifact. The native file is saved before decoding or admission. An MP4 signature alone cannot identify AAC. Consult macOS afinfo for codec evidence. Admission, browser decoding, muted playback progress and independent fragment/sample checks are separate observations. An unsupported inspection layout is recorded separately. macOS WebKit exercises a synthetic stream. Physical iPhone Safari microphone QA remains necessary to close IOS-01B.
- `tools/audio-native-browser.mjs` (WEB-AUDIO-01-R) uses Chromium's native `getUserMedia` on its fake audio device with permission states set through CDP (undecided → one direct request per hold, granted holds, blocked never requested) and saves idle, recording, dragged and discard screenshots (mobile, landscape, dark, desktop) to `artifacts/audio-gesture/`. Chromium's fake permission UI is not Android's permission UI.
- `tools/update-browser.mjs` builds two real production identities and checks safe reloads.

WEB-LINKS-01 harness (simulated browser evidence, not physical QA): `tools/chat-links-browser.mjs` renders the real First Chat over a synthetic in-page API (`tools/chat-links-fixture.html`) and drives emulated touch at 320 and 390 px and 844×390 landscape, and mouse and keyboard at 1440 px, in light and dark. It checks the reserved thumbnail frame before and after a late load, the failed-thumbnail fallback, no-referrer requests for validated thumbnail URLs only, no overflow with a long URL, tap/click/Enter destinations in a new tab without opener access, swipes and cancelled swipes from links and previews, vertical scrolling from a link, the kept draft and focus, an unchanged scroll position on load, and pending → confirmed rows without a new thumbnail request. Chromium resolves every non-loopback host to NOTFOUND and `i.ytimg.com` is answered by Fetch interception, so no third-party request leaves the machine; screenshots go to `artifacts/chat-links/`.

See [tools](../tools/README.md).

Known broken legacy harnesses (per the pre-cleanup navigation review; results must not be counted as passing): `tools/first-chat-navigation.mjs` (incomplete standalone controller mock; fails Home-ready) and `tools/home-account-transitions.mjs` (stale affinity text selector). `tools/navigation-flicker-smoke.mjs` covers terminal Chat return through the actual App.

### Synthetic shared-contact validation

Focused suites: `src/contacts/` plus `src/chat/sharedContacts.test.tsx`, the FirstChat/ChatSession and Account/Home navigation tests. The provider suite mocks GIS, People API pagination and `navigator.contacts`; all names, numbers and OAuth responses are synthetic, and the local fixture never contacts a real provider or Backend.

Browser: with Vite on port 5177, `node tools/shared-contacts-smoke.mjs` (Account navigation, native-style selection with region, select-all, deselection, replacement, stale revision, withdrawal, unavailable providers, First Chat collapse/dismiss/reload). `--additions` runs the additive import journey in Chromium and WebKit at 390×844 and 1280×800 in light and dark themes; `--picker-transitions` and `--region-history` cover delayed picker settlement and country-dialog navigation. For a temporary Playwright installation: `npm install --prefix <temp-directory> --no-save playwright`, install WebKit with that installation's CLI and point `CONTACT_PLAYWRIGHT_ANCHOR` at its `package.json`. Reference captures are in `docs/shared-contacts/`. For a browser connected to a local Backend with fictional entries, see [local configuration](deployment.md#local-synthetic-backend). Independent Backend coverage (`SharedContactsPostgresIT`) belongs to the Backend repository.

### Chat transition browser evidence

`node tools/chat-transition-browser.mjs` (Vite on 5187, installed Chrome and Playwright WebKit) measures pending/confirmed bubble geometry, login-to-queue and queue-to-chat transitions, the heart target, popup bounds, header stability, focus restoration and reduced motion in Chromium and WebKit at 320, 360 and 1280 px. `--baseline` runs the task's fixtures against base application code. `node tools/mobile-chat-browser.mjs --geometry` repeats the composer-focus and geometry check.

Historical result (synthetic fixtures with injected delays, base `3ac0c250`): pending and confirmed bubbles now share the same geometry; manual login to an existing queue shows one status and no sign-out frames; automatic queue exit shows no intermediate Home or incomplete chat frame, with the same four initialization reads. Tables and captures: [previous version](https://github.com/Gtestino92/reals-web/blob/32b0a39cd28434c01844ac6e2ceab77ec1231ba0/docs/testing.md#chat-transition-browser-evidence) and `docs/evidence/chat-visual-responsiveness/`.

### Synthetic confirmed cancellation

With Vite on 5174 and local ownership opt-in disabled, `node tools/runtime-refinements-browser.mjs --cancellation` exercises the full Home surface against a loopback cross-origin server with 260 ms latency per OPTIONS and application response.

Historical result (simulated latency, three fresh pages per condition): click to operational Home fell from about 1.67 s to about 1.14 s, and critical application calls from five in three stages to four in two. Cold TLS, Firebase credentials, radio startup, hosted and physical-device timings were not measured. Full table: [previous version](https://github.com/Gtestino92/reals-web/blob/32b0a39cd28434c01844ac6e2ceab77ec1231ba0/docs/testing.md#synthetic-confirmed-cancellation); design rationale: [confirmed queue cancellation](home-review.md#confirmed-queue-cancellation).

### Measuring post-send responsiveness

With Vite on 5187, `node tools/chat-send-timing.mjs` (external Playwright, installed Chrome/WebKit, `CONTACT_PLAYWRIGHT_ANCHOR`; `CHAT_TIMING_URL` selects the Vite origin) mounts each real chat with a synthetic controller and 520 ms per application request (modelling 260 ms each for preflight and application). Each engine sends once after initialization and three more times as soon as Send is usable; each sample requires the next draft, an enabled Send button and a confirmed bubble, timed at the first matching animation frame. Reconciliation is measured from POST completion to the last application response; a null value means a response was still outstanding when Send became usable. After each burst it counts poll reads for six seconds. `CHAT_HISTORY_BODY_MS=700` delays the history body after the participant-access header to exercise the text-only lane. Real OPTIONS timing, token acquisition and hosted latency are outside the model; pagination is covered by focused media/session tests.

### First Chat mutual exit

With Vite on 5187 and `CONTACT_PLAYWRIGHT_ANCHOR` set, `node tools/first-chat-exit-browser.mjs` exercises requester creation, responder acceptance, elapsed timeout, delayed mutations and terminal return in Chrome and WebKit, plus a signed-in Home fixture with a dirty draft, absolute expiry and a stale projection. Screens pair 390×844 light with 1280×900 dark. `--before` runs the fixture against the base revision for comparable captures.

### Administration

`node tools/admin-smoke.mjs` (fresh Vite on 5175, native headless Chromium) and `node tools/lifecycle-smoke.mjs --quick`. Scope and limits: [admin security](admin-security.md#browser-harnesses-and-verification-limits).

## Physical QA scenarios (not yet executed)

Status of developer-confirmed physical QA: **M5–M10, W7-R, W8, W9, BUG-09, BUG-10, WEB-AUDIO-02 gesture interaction (including hands-free recording) and WEB-AUDIO-03 recording on Android Chrome and Windows passed** (developer-confirmed; see the [parity matrix](android-parity-matrix.md), [admin security](admin-security.md) and the [pending-work register](pending-work.md)). The checklists below describe remaining or broader scenarios; developer-confirmed checks listed above are no longer pending. Synthetic browser harnesses and jsdom do not establish these results.

### WEB-FINAL-01/02 physical QA checklist

Historical consolidated checklist for WEB-FINAL-01/02. At the 2026-12-12 functional closure, the developer confirmed ordinary W3 queue, WEB-LINKS-01 and WEB-UPDATE-01 QA; do not repeat these accepted features just to reconcile documents. W2/W4 residuals are targeted regression references, not reported active defects or blockers. Individual adversarial cases (lost ACK, delayed response), unlisted device/accessibility coverage and the separate iPhone checklist are not thereby verified. Previously approved M5–M10, W7-R, W8, W9, BUG-09 and BUG-10 remain accepted.

Use Android Chrome and a desktop browser, plus an installed PWA where noted. iPhone-only items are in the separate list below. Tags mark setup needs: **[2 accounts]**, **[deadline]** (a controlled fixture or manipulated deadline), **[delay]** (delayed responses, e.g. DevTools throttling), **[2 builds]** (two deployed frontend versions). Automated and simulated results recorded in the [parity matrix](android-parity-matrix.md) do not count as physical QA.

**1. Login and session**
1. *Autofill (WEB-LOGIN-01).*
   - Setup: a saved password manager entry; signed out.
   - Do: autofill email and password on login, then in Cuenta → change password.
   - Expect: labels stay above the values, with no blue fill, in light and dark themes.
2. *Restoration.*
   - Setup: signed in.
   - Do: close and reopen the tab or PWA.
   - Expect: the branded shell, then Home, with no intermediate login form.

**2. Profile and onboarding**
1. *In-place creation (W4-R).*
   - Setup: a disposable account with no profile.
   - Do: complete creation.
   - Expect: setup appears without a full-screen reload flash; the same session stays signed in.
2. *Post-save verification (W4-R).*
   - Setup: DRAFT profile.
   - Do: save details, then preferences.
   - Expect: one feedback after save; focus on the save status (or on the button after a failure).
   - Network: PATCH plus 5 parallel reads.
3. *Nested DRAFT Home.*
   - Setup: DRAFT with an operational interaction.
   - Do: background the tab during a failed `/me/home`.
   - Expect: record the observed behaviour (open product decision; no expected result yet).

**3. Contacts**
1. *Delete and import (W4-R).*
   - Setup: ACTIVE, with contacts.
   - Do: delete one contact, then import.
   - Expect: «Actualizando tus contactos» instead of the skeleton, no stale count, controls disabled until settled, and the outcome shown in its section.
2. *Privacy reset.*
   - Do: leave Contacts via `pagehide` (switch apps, then return).
   - Expect: the list is cleared and re-read (intentional).

**4. First Chat** **[2 accounts]**
1. *Hold to send (WEB-AUDIO-01).*
   - Do: press and hold the mic about 2 s, then release.
   - Expect: the mic grows into a circle centered on itself, a strip with a red dot, «0:01…» and «‹ Deslizá para cancelar» covers the text row (the draft remains when it ends; the keyboard does not reopen); on release the circle returns to the mic, exactly one audio bubble appears, and the remaining count goes down by one.
2. *Too short.*
   - Do: hold under 1 s.
   - Expect: «El audio fue demasiado corto. No se envió.», no bubble, quota unchanged.
3. *Slide to cancel.*
   - Do: hold, then slide left about 2 cm.
   - Expect: the circle and its hint follow the finger together and moving back reverses it; past halfway «Seguí deslizando para cancelar» turns red and the dot becomes a trash can; on cancel the circle drops into the trash and the ordinary composer returns with no visible notice (WEB-AUDIO-02), nothing sent and the draft kept. Hold again at once: the circle is centered on the mic, not displaced downward (also right after a «demasiado corto» error). Check light and dark themes, a narrow phone and landscape.
4. *Tap still works.*
   - Do: a short tap on the mic.
   - Expect: the ordinary recording with Detener, then the preview; keyboard Enter/Space behaves the same.
5. *Long press and scrolling.*
   - Do: on Android Chrome, hold the mic.
   - Expect: no context menu, text selection or page scroll.
6. *Interruptions.*
   - Do: hold, then switch apps, lock the screen or get a call; separately, disconnect a Bluetooth or USB microphone while holding.
   - Expect: nothing is sent and no preview remains; «La grabación se interrumpió…» when returning to the page after an interruption it did not cause; releasing afterwards does nothing; the composer is usable on return.
7. *First permission.*
   - Setup: microphone permission not decided (site settings → Microphone → Ask, or reset permissions).
   - Do: hold the mic; release.
   - Expect: the hold requests access directly; the browser's own permission UI may appear, and Reals shows no «Habilitar micrófono» step. If the prompt leaves the press alone, allowing records under the same press and release sends once. If the prompt takes the press away, or you release before answering, nothing is recorded or sent, even if you then allow. The message is «El pedido de permiso interrumpió la grabación…» or «Soltaste antes de habilitar el micrófono…», and the next deliberate hold records. A plain tap still prompts and records.
   - IOS-AUDIO-04 (iPhone Safari and installed PWA, both chats): with the site microphone on Ask, hold several times in a row with pauses of seconds and of minutes. For each hold, record whether Safari prompted again, whether recording started under the finger, and whether release sent exactly once; the microphone indicator goes out between recordings. Repeat with the site set to Allow. Check explicit cancellation and dismissing the native sheet separately: dismissing shows recovery guidance without «Detalle técnico». If Safari prompts on every hold so that a hold cannot record, report it as a platform limitation for an owner decision (tap still records); do not record it as passed.
   - Blocked: set the site's microphone to Block. A hold or a tap shows «El micrófono está bloqueado para Reals…» with «Detalle técnico: no se solicitó · permiso bloqueado» and never prompts.
   - **WEB-AUDIO-01-R evidence:** on the Android device that showed «No pudimos acceder al micrófono», note the actionable message and any displayed «Detalle técnico», Chrome's site setting for the microphone, and Android's app permission for Chrome; this establishes the cause.
8. *Limit.*
   - Do: hold past the server policy duration limit.
   - Expect: exactly one automatic send.
9. *Playback recovery.*
   - Setup: an audio older than its signed URL lifetime.
   - Do: play it.
   - Expect: it plays after a silent renewal, or shows a retry that works.
10. *Mode-switch focus (M9-R).*
    - Do: with the keyboard, start a recording, stop it, and send from the preview; once more with the microphone permission prompt open, then allow.
    - Expect: focus moves to the next control each time and never jumps into the text draft.
11. *B1-R exit deadline* **[deadline]**.
    - Do: request an ordinary exit when the chat deadline is already due.
    - Expect: the exit is not shown as accepted, and the chat shows the backend's deadline outcome after the refresh.
12. *Lock (WEB-AUDIO-02).*
    - Do: hold the mic; a small pill with a lock and «^» chevrons sits right above the circle. Slide up slowly, come back down, then slide up about 2 cm and release.
    - Expect: the circle and the pill follow the finger up and back down; the pill's outline turns to the accent color past halfway and «‹ Deslizá para cancelar» fades; past the threshold the row becomes a compact locked recording (red dot, lock, running `m:ss`, trash, ■ Detener, Enviar) and releasing does not stop, send or restart it. Nothing under the finger is activated by the release. A diagonal movement that started toward the left never locks, and one that started upward never cancels.
    - Then: Enviar sends exactly one audio; on another locked recording, ■ shows the preview; on a third, the trash discards with nothing sent. A locked recording under 1 s is still rejected as too short. Check a narrow phone (320 px: «‹ Cancelar»), landscape, dark theme, and the system's reduce-motion setting.
13. *Locked recording lifecycle.*
    - Do: lock a recording and release; then, separately: switch apps or lock the screen; let it reach the policy limit; send a text from the other account so the quota or access changes, if practical.
    - Expect: leaving the page discards it (nothing sent); the server policy limit sends exactly one audio; the microphone indicator turns off whenever the recording ends.
14. *Long recordings (WEB-AUDIO-03).*
    - Do: on Android Chrome, send recordings of about 5, 15, 25 s and one that reaches the server policy limit, both ordinary (tap) and locked; repeat on desktop Chrome.
    - Expect: each sends exactly one audio whose duration matches the recording and plays to the end for both accounts (Web and Android app). No «no produjo un audio MP4/AAC compatible» message.
    - If a recording is rejected: note the «Detalle técnico: admisión …» line exactly (code, requested and recorder MIME, container, bytes); it identifies the cause without sharing the recording.
    - Status: passed on Android Chrome and Windows (developer-confirmed, 2026-12-10). iPhone: iOS checklist item 1.

**5. Second Chat** **[2 accounts]**
1. *Hold recording.*
   - Do: repeat 4.1–4.3 and 4.12 in Second Chat.
   - Expect: the same results.
2. *B1-W* **[deadline]**.
   - Setup: a PENDING mutual completion whose `expiresAt` has passed.
   - Do: open the chat.
   - Expect: completion and inactivity actions are offered again; a live request still hides them.
3. *W2 terminal return.*
   - Do: accept a completion while holding a draft, a recording and a pending send.
   - Expect: Home without a leave prompt; the notice reports uncertain delivery when applicable.
4. *W2 partner profile.*
   - Do: open the partner profile from the header and go Back.
   - Expect: the chat returns with its draft and scroll.

**6. Delivery concurrency and interruption (W3)**

Ordinary delivery-queue QA passed (developer-confirmed, 2026-12-12); individual interruption/ambiguity cases below are not all independently evidenced.
1. *Rapid mix.*
   - Do: send text, a hold-recorded audio and text in quick succession.
   - Expect: order preserved, no duplicates, keyboard stays open.
2. *Short hold in a queue.*
   - Do: send a text, then immediately make a too-short hold, then send another text.
   - Expect: both texts arrive in order and no audio is posted.
3. *Offline* **[delay]**.
   - Do: go offline mid-send, then reconnect.
   - Expect: «Falló el envío. Sin conexión.», no upload until Reintentar, and no server duplicate after a retry.
4. *Background with a pending send.*
   - Do: background the app during a slow send, then return.
   - Expect: the row resolves to sent, failed or uncertain with Reintentar, Editar borrador or Descartar envío available.

**7. Automatic application updates** **[2 builds]**

Ordinary safe-update QA passed (developer-confirmed, 2026-12-12); do not infer that every numbered case or iOS was tested.
1. *Marker.*
   - Do: open `/version.json` on the Pages origin.
   - Expect: HTTP 200 JSON with `Cache-Control: no-store`, fields `schema`, `environment` and `build`, and `build` starting with the Cuenta revision.
2. *Safe Home.*
   - Setup: a tab on the settled Home.
   - Do: release a new build and wait up to 5 min while visible (or switch tabs and return after 1 min).
   - Expect: one reload into the new revision (check Cuenta); session kept.
3. *Blocked states.*
   - Setup: one tab in a chat with a draft, one in Cuenta, one on login with a typed email.
   - Do: release a new build.
   - Expect: «Hay una nueva versión de Reals…» outside chats; no reload until the user returns to the settled Home or an empty login.
   - Do: in the Cuenta tab, use «Ir a Inicio para actualizar».
   - Expect: the same navigation as Back to Home, then one reload once the overview settles; no button on Home itself.
4. *Hidden and non-owning tabs.*
   - Do: keep one tab hidden and one tab not owning the session.
   - Expect: neither reloads while hidden or not owning.
5. *Installed PWA.*
   - Do: repeat 7.2 in the installed app on Android.
   - Expect: the same single reload.
6. *Rollback.*
   - Do: redeploy the earlier build.
   - Expect: it is detected and installed the same way.

**8. Chat links and YouTube previews (WEB-LINKS-01)** **[2 accounts]**

Ordinary links/preview QA passed (developer-confirmed, 2026-12-12); specific gestures and iPhone coverage are not independently established.
1. *Links.*
   - Do: send «Mirá https://example.com/a?b=1#c, www.example.org y (https://es.wikipedia.org/wiki/Reals_(prueba)).» in First Chat and in Second Chat, then tap each link on the other account.
   - Expect: only the URLs are underlined (no trailing period, comma or parenthesis); each opens in a new browser tab with the exact destination; the chat stays open behind it with its draft and selected reply; nothing is sent; the virtual keyboard does not reopen on return.
2. *YouTube.*
   - Do: send a `https://youtu.be/…` link, a `https://www.youtube.com/watch?v=…` link and a Shorts link (each in its own message) and tap the previews on Android Chrome.
   - Expect: one compact card per message with the video thumbnail, a play badge and «YouTube»; no title; the textual URL is still shown. Tapping opens the video (Android may offer or open the YouTube app; the OS decides). A message with an invalid video ID shows no card; a video without a thumbnail shows the neutral frame.
3. *Gestures.*
   - Do: on an incoming message, swipe right starting on a link and starting on a preview; start a swipe and come back before the threshold; scroll the timeline vertically starting on a link; long-press a link.
   - Expect: the swipe selects a reply and opens nothing; the cancelled swipe does nothing; scrolling works; the long press shows the browser's link menu (where the platform offers it).
4. *Layout.*
   - Do: send a very long URL; view on a narrow phone, in landscape, in dark theme and on desktop; send a link while offline, then retry.
   - Expect: no horizontal scrolling; the preview never jumps the conversation while loading; the pending, failed and confirmed rows show the same link and card.

#### iOS checklist (physical iPhone; later)
1. IOS-01A/IOS-01B (WEB-AUDIO-03): record in Safari and in the installed PWA, in both chats, ordinary and locked, short (~5 s) and near the server policy limit. The audio sends and plays back for the partner on Web and on the Android app, with no audible click or missing start. If one is rejected, record the «Detalle técnico: admisión …» line (IOS-01B evidence).
2. WEB-AUDIO-01 in Safari and the PWA: hold to send, too-short, slide to cancel, tap, and permission released mid-prompt. No callout or magnifier, no page scroll, and no stuck recording after the app is locked.
3. Login autofill with iCloud Keychain (WEB-LOGIN-01). The keyboard and safe areas stay correct on the login and chat screens.
4. WEB-UPDATE-01-R: hosted DEV on Windows and Android Chrome detected the new build but the populated external `display:none` reCAPTCHA response textarea vetoed reload. With the fix installed, deploy another build while settled on ACTIVE Home. Verify one automatic reload into the new build, session continuity and no reload loop. Repeat with a real draft or open dialog and confirm the update waits. Inspect only field identity, placement and display. In the installed PWA: a new build is picked up from the settled Home after returning to the app, and a background app never reloads while hidden.
5. IOS-02A and P3.15: open «¿Cómo obtengo este archivo en iPhone?» beside the vCard action, follow the steps in Contactos, save to Files and import the file, in Safari and in the installed PWA. Also cancel the file picker and reselect the same file. On Android and desktop, the collapsed guide adds no extra step to the existing sources.
6. WEB-LINKS-01 in Safari and the installed PWA: checklist section 8 (links open in a new tab or the YouTube app per iOS; long-press shows the link preview/menu; swipes from links reply without opening).

### Login presentation (Chrome Android, Safari iOS)

Run through the team's device-accessible development setup.

- Compare both modes against Android at narrow portrait and landscape widths in light/dark themes; confirm original seal/icon, Spanish copy, spacing, field outlines and focus/disabled contrast.
- Open/dismiss the virtual keyboard for each field, switch fields, rotate, expand/collapse browser chrome and verify scrolling reaches every action without clipping, horizontal overflow or trapped focus. Check safe areas on a notched iPhone.
- Verify email keyboard, password masking, password-manager fill/save, new-password suggestions in sign-up, and that the remember preference does not promise browser storage control.
- Check external-keyboard Tab/Shift+Tab/Enter/Escape, visible focus, 200% zoom/text scaling and TalkBack/VoiceOver labels, headings, busy state and error/feedback announcements. Countdown changes must not create repetitive live announcements.
- With pending/feedback/deadline states, verify all actions lock, feedback ownership and cooldown recovery after background/resume.
- With real Firebase: OAuth authorization, real mail delivery and device persistence (see [local development](local-development.md)).

### Android tunnel hardware regression

Start `npm run dev -- --host 127.0.0.1` without a phone; connect and authorize it, open Android Chrome at `http://127.0.0.1:5173/`, disconnect/reconnect and remove only the 5173 mapping to check restoration. Stop Vite and confirm monitoring stops. See [local development](local-development.md#android-chrome-over-usb-or-wireless-adb).

### Onboarding with a disposable account (Windows Chrome and physical Chrome Android)

Only backend/MinIO health, Vite reachability and an unauthenticated `/api/me` 401 through the proxy were ever executed.

1. Start the local Firebase/PostgreSQL/MinIO/Spring Boot setup and Vite. Confirm `/api` requests and the optional MinIO ADB mapping ([local development](local-development.md)).
2. Register a disposable account. Inspect the legal gate only when requirements are unsatisfied; open each current document, perform its required action, reload and confirm persisted completion. Test an updated version from authorized backend configuration separately.
3. Search `espana` and select España; verify required fields, invalid dates, underage input, age range and plain-text errors. Create once with rapid repeated clicks; confirm DRAFT and restoration after reload.
4. For email/password, verify resend cooldown, delivery and **Ya verifiqué** with refreshed token. Separately test verified Google and the local-only auto-verification flag.
5. Select JPEG/PNG on desktop and phone. Drag crop, use keyboard sliders, reset, cancel and confirm. Check orientation, vertical output and square thumbnails. Reject HEIC, corrupt and oversized inputs safely.
6. Add at least four suitable disposable photos; confirm backend validation/moderation classifications. Replace one by ID, delete with cancel/confirm, reorder all photos and reload. Test offline upload and refresh authoritative state before retrying; check there is no duplicate photo. Check pending/rejected guidance and refreshed storage URLs.
7. Edit profile details and match preferences separately; reload. Attempt activation before meeting prerequisites and review actual backend errors. With requirements met, activate and confirm **Tu perfil está activo**, **Ir a Inicio**, reload into Home and sign out.
8. Check DRAFT with existing interactions against Android. Verify account restrictions, legal gate after version changes, sign-out during slow load/upload, background/resume, keyboard navigation, touch drag, narrow layouts, light/dark themes and Spanish accents.

No Safari/iOS or HEIC compatibility is claimed.

### Age range slider

Interactive Windows Chrome on the full Create Profile and persisted match-filter screens; physical Chrome Android gestures and the virtual numeric keyboard; TalkBack; light/dark contrast; 200% text scaling. Headless Chrome and touch emulation passed historically; emulation does not establish device compatibility.

### Shared contacts (after provider/legal approval)

Chrome Android native selection, multi-number contacts, cancel/deny and refocus; Safari iPhone with the unsupported-picker state and Google popup; installed-PWA popup return, pagehide/BFCache, tab lease loss and sign-out during pagination; soft keyboard, screen reader focus and chat controls on a small screen. WebKit on Windows and viewport emulation exercise engine/layout behavior only.

### Chat transitions and First Chat exit

Physical Android/iOS keyboards, assistive technology, real Firebase, hosted-backend latency, hardware audio and authenticated two-device timing.

### Chat delivery queue and W2/W4 refinements

Focused jsdom tests cover these paths. Ordinary W3 queue QA was accepted by the developer on 2026-12-12; exact physical lost-ACK and delayed-response scenarios are not established. W2/W4 residual scenarios are historical targeted regression references, not active defects or a mandatory repeat pass. Paint timing, individual keyboard/network cases and iOS coverage remain bounded by actual evidence. Use the following only for relevant future regression checks against DEV:

- **Rapid sends.** Send several texts and audios in quick succession, in both chats. Order stays intact, there are no duplicates, the composer and keyboard stay open, and the scroll follows your own sends.
- **Direct-send audio.** Stop a recording with direct send, then type text right away. The text appears after the audio.
- **Offline.** Throttle to offline mid-send, then reconnect. Queued items show "Falló el envío. Sin conexión." and upload nothing until Reintentar. Repeat after backgrounding the app.
- **Retry and discard.** Use Reintentar, Editar borrador and Descartar envío on failed and uncertain rows. A server-side duplicate must never appear.
- **Hearts.** Tap hearts on several messages quickly while a send is pending. Each target fills independently.
- **Completion request.** Propose completion. There is no frame with both the dialog and the "Cierre propuesto" banner. After expiry with a slow scheduler, writing stays enabled and the copy says the conversation continues.
- **Safety and block.** Report and block. Closing the dialog, cancelling during "Verificando…" and the Home return show no flash.
- **Automatic Home return.** Accept a completion with a draft, a recording and a pending send. Home appears without any browser leave prompt, and the notice reports uncertain delivery when applicable.
- **Contacts.** Return Home repeatedly: the contact invitation does not pop in again. A failed Contacts write keeps the card visible.
- **Profile and preferences.** Save details and preferences with keyboard navigation. Focus lands on the save button (after a failure) or on the save status.

### Hosted and device checks

- Request cache and CORS preflight: from the deployed Web build with normal caching, repeat the same-URL sequence, switch accounts and withdraw access; correlate OPTIONS/GET counts with backend logs; verify fresh account-specific responses, denial and cache directives. Record aggregate timings and counts only.
- Startup: cold and warm DEV navigation to Home response completion, recording the time before the first API request separately.
- First Chat UI: Android/iOS virtual keyboard, real safe areas, touch and screen reader, long real conversations and authenticated history traversal across document boundaries (two-user protocol in [First Chat review](first-chat-review.md)).
- Login and OTP: real Firebase/App Check/backend with the configured operator, physical keyboard and OTP autofill, assistive technology and other engines.
- iOS Safari: shared-contact sources (P3.15 happy path developer-confirmed; IOS-02A guide and edge cases pending), installation guidance and chat keyboard behavior.
- Physical mobile toolbar/IME/safe area, full browser zoom (executed 200% cases scale root text only) and native tab favicon rendering.

### Phone verification DEV QA (PHONE-01-W)

Live Telegram authorization is supported only on hosted DEV at `https://reals-web.pages.dev`. Local validation is synthetic. For hosted QA, check the child opens on click, cancellation and provider denial preserve the previous association, and a blocked popup offers explicit same-tab continuation. Verify app switching and lost browser context on physical devices. Telegram fixtures cover provider selection, return ownership, errors and one-shot exchange. With both phone flags set for a local Vite process on port 5193, run `node tools/phone-verification-browser.mjs --telegram` for synthetic callback capture, keyboard/touch layouts and SMS regression. Run the existing harness without flags for legacy SMS.

Hosted DEV QA requires coordinated revisions and owner activation. Inspect the exact callback response for no-store and no-referrer, then exercise consent, refusal, Back, refresh, lost connectivity and switching accounts on Windows, Android and iPhone in browser and installed PWA. Confirm return to the original tab, fail-closed restart in a different context, retained prior association on failure and identical backend benefits on success. Keep callback query values out of screenshots, logs and QA reports.

Prerequisites: backend DEV with `PHONE_VERIFICATION_ENABLED=true`, a Web DEV build with `VITE_PHONE_VERIFICATION_ENABLED=true`, Firebase console test numbers (never written in tickets or code) and disposable accounts. Mocked tests do not verify any of the following.

Acceptance update (2026-12-12): developer confirmed DEV test-number association/removal in capacity and ranking QA and the final WEB-PHONE-UX-03 list (see [verified-phone preference](#verified-phone-search-preference)). The full numbered checklist below was not independently established case by case; real SMS, visible reCAPTCHA challenge, OTP autofill, iPhone and screen-reader coverage are not claimed. Do not repeat accepted ordinary QA solely for documentation reconciliation.

1. Cuenta shows a short skeleton, then the «Verificación telefónica» entry with «Número sin verificar». Open the subsection and verify a test number in the modal: start, invisible reCAPTCHA, code, «Verificaste tu número.» with «Listo», status shows Argentina and the last two digits.
   - reCAPTCHA over the modal: force a visible challenge (for example repeated attempts or a fresh browser profile). The challenge must appear above the dimmed modal and accept clicks and keyboard; the background Cuenta must not react to clicks or Tab.
   - Code slots: leading-zero test code, paste of a complete code and SMS autofill fill the six slots; nothing is confirmed until «Verificar código» is pressed.
2. Primary session unaffected: Home, chats and requests keep working; DevTools Application storage has no `reals-phone-verification` entries; reload keeps the primary session and no phone sign-in.
3. Wrong code, then the correct one; resend after 60 seconds; correct the number before delivery or cancel and restart after delivery; cancel during sending and code entry. Escape and browser Back close the modal during number and code entry, do nothing while «Preparando…», «Confirmando…» or «Desvinculando…» is shown, and focus returns to the button that opened it. Check that the primary action remains visible above the virtual keyboard and while scrolling long errors.
4. Replace within five minutes of sign-in (no prompt), and again after more than five minutes: password prompt (email account) and Google popup (Google account), including a cancelled popup and a wrong password.
5. Second account verifying the same number: generic «Este número no se puede usar con esta cuenta.».
6. Remove (with and without recent sign-in); disable the backend flag: an existing association stays visible and removable, an unverified account hides the entry.
7. Switch tabs and lock the phone during code entry: the modal, the code field and the attempt stay, and no SMS is sent automatically. Leave Cuenta mid-flow: the operation ends and the modal closes.
8. Network loss during completion: «Reintentar» resubmits; the outcome is confirmed from status.
9. Account exclusion: while the modal is open the rest of Cuenta is inert, so a password change or deletion cannot be started from the UI during a phone operation (the underlying exclusion stays and is covered by unit tests). Start a password change and confirm the phone entries cannot be opened meanwhile. Cancel or finish a verification, leave and return to Cuenta: no typed number remains.
10. Hosted CSP reports for reCAPTCHA (Report-Only) and Firebase authorized-domain behavior on `reals-web.pages.dev`.
11. Mobile Chrome, iPhone Safari and installed PWA: OTP autofill, numeric keyboards with the modal resized above the keyboard, the `+54 9` / Área / Número row on a narrow phone, light/dark themes, keyboard-only and screen reader (dialog name, background not reachable).

### Administration (release gate)

Real Firebase/Google, App Check, backend TOTP, grant expiry/revocation, CDN/media and optional edge checks: see [admin security](admin-security.md#production-release-gates).

## Historical validation records

Immutable at [testing.md@32b0a39](https://github.com/Gtestino92/reals-web/blob/32b0a39cd28434c01844ac6e2ceab77ec1231ba0/docs/testing.md): Stage B and Stage C validation logs and counts; the Stage B `npm audit --omit=dev` assessment of high entries inherited from Firebase's Firestore/gRPC dependency (App/Auth/App Check are the only Firebase imports; re-evaluate before extending Firebase usage — current dependency checks run through `tools/dependency-audit.mjs`); age-slider headless Chrome checks; the 2026-11-16 CodeQL configuration validation; the chat-transition, confirmed-cancellation, post-send and First Chat exit runs with their focused command lists and counts.

## Physical-device audio probe

1. Build the [standalone tool](../tools/README.md#standalone-physical-audio-diagnostic). Once the developer chooses and authorizes a trusted HTTPS origin, serve the contents of `artifacts/physical-audio-probe/dist/` together as static files there. Open its index in iPhone Safari. An HTTP LAN address does not provide microphone access. Loopback on the phone refers to the phone itself.
2. Inspect the capability report, including secure context, microphone and MediaRecorder availability and advertised MIME support. Choose **Physical microphone**, **Production negotiation** and **5 seconds**. Start explicitly and allow microphone access. Use silence or a deliberately generated sound and keep the page in the foreground.
3. After inspection, export **JSON report** and **Original recording**, including after admission rejection. On a supported iPhone choose Save to Files in the share sheet. If sharing fails or is canceled, select **Download**, press the desired artifact button and check Safari downloads. Each recording ID appears in the JSON and all filenames. If neither mechanism works, copy the visible report and record the missing binary as a limitation.
4. On rejection, discard after export and repeat five seconds with browser defaults, then with the synthetic source. Keep each run in its own Files folder to preserve the matching report and binary. Supported explicit MP4 MIME choices can isolate negotiation differences.
5. On acceptance also export **Normalized recording**. If the five-second production microphone run succeeds, repeat with the same source and configuration at **25 seconds** and **29.5 seconds**, exporting each result before drawing a conclusion about reproduction in the harness. Compare SHA-256 values when available. Transfer only deliberately created fixtures. Discard when finished.

The JSON contains bounded labels, sizes, timings, admission, layout, decode and playback observations. The original is the concatenation of native chunks; normalized MP4 is available only after production admission. Sharing a file transfers it to the destination the operator selects. Decode and muted playback depend on browser capabilities and playback policy. A recognized MP4 container alone says nothing about its codec. The independent fragmented-layout reader handles a subset of MP4 and reports its limitations separately. The harness uses the backend configuration defaults of 60 seconds and 2 MiB, without fetching a live chat policy. Capture has a separate 29.5-second target ceiling and a 4 MiB retention ceiling to allow size rejections to be exported. A browser can delay timer delivery.

An interrupted capture releases the source. Discard retires the current attempt, including a late permission grant. Export a completed run before starting another. This tool supplies local evidence for IOS-01B; physical Safari and installed-PWA validation in Reals remain pending.

### Verified-phone search preference

Run `npm run test:focused -- src/home/SearchPreference.test.tsx src/home/useHome.polling.test.tsx src/home/AccountSection.test.tsx`. With local Vite on port 5174, run `node tools/search-preference-smoke.mjs`. The synthetic controller opens the Home Preferencias route with verified eligibility, checks suspension, retention of the saved preference, verification navigation, Back focus and restoration after reverification, checks normal search access, toggles using touch or Space, and reopens settings. Chromium checks computed switch dimensions, checked color, focus outline, label target and text fit at 320 and 1280 CSS pixels in light and dark themes. The harness deliberately blocks the production app entry on each of the four page loads.

Developer-confirmed QA (2026-12-12, WEB-PHONE-UX-03): Windows switch ON/OFF and Android Web; unified Preferences and persistence; right-aligned return button and horizontal Account phone status; Home invitation navigation and persistent dismissal; saved preference restored after reverification. Capacity QA confirmed unverified limit, verified additional capacity and restored limit after unlink. This is DEV test-number evidence, not real SMS or exhaustive provider/availability, screen-reader, iPhone or display-scale coverage. Exact served Cloudflare SHA not independently verified at closure.

The Preferences integration cases in `src/onboarding/Onboarding.test.tsx` hold the real management requests and the optional preference GET independently. Exercise both completion orders, 404, inactive/false and failed-read retry. The Chromium search-preference smoke holds both reads again on return and checks that confirmed content remains visible. Run with Vite on 5174 as above.

Both settings smoke scripts measure the Chromium thumb border box against the track. Preferences also checks 125% desktop layout zoom at DPR 1.25 and right-aligned Back at 320 px. Home invitation regressions use synthetic owner status and storage failures.
