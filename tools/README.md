# Reals Web tools

Everything under `tools/` is development, CI or test tooling. Nothing here is bundled into the production
application, but some files are imported by `vite.config.ts` (and therefore by `npm run typecheck` and
`npm run build`) or run in CI. Do not remove a script just because `package.json` does not reference it:
most browser harnesses are run manually, are cited as validation evidence in `docs/`, and some modules are
only imported by other harnesses.

Inventory at base `32b0a39`: 72 tracked files plus this README.

| Category | Files |
| --- | --- |
| Build/dev helpers (production-adjacent) | 4 |
| CI-required checks | 3 |
| Vitest test files (run by `npm test` and CI) | 6 |
| ADB tooling | 3 |
| Shared browser-harness modules | 6 |
| Browser scenario harnesses (manual) | 35 |
| Browser fixtures (HTML entry + TSX) | 15 |

"Run in cleanup" records what the December 2026 documentation cleanup executed: nothing was run except
`node --check tools/admin-smoke.mjs` after its selector fix. A "no" there says nothing about whether the
tool currently passes; see the cited `docs/` pages for the last recorded results.

## Coverage boundaries

- Vitest's default include discovers `tools/*.test.mjs`; `npm test` (and CI) runs them.
- `npm run typecheck` covers only `vite.config.ts` and what it imports: `dev-legal-fixtures.ts`,
  `dev-legal-publication.ts`, `android-tunnel-monitor.ts`, `android-tunnel.mjs` (typed by `android-tunnel.d.mts`).
  Fixture `.tsx` files and harness `.mjs` files are not typechecked; drift against `src/` surfaces only when a
  harness is run.
- `npm run check:architecture` follows production modules from `src/main.tsx`; it does not scan `tools/`.
- CodeQL excludes `tools/**` (`.github/codeql/codeql-config.yml`).

## Build/dev helpers

| File | Purpose | Invocation | Depends on | Run in cleanup | Status |
| --- | --- | --- | --- | --- | --- |
| `dev-legal-fixtures.ts` | Vite build plugin: emits `dev-legal/` documents under `legal/` only when `VITE_REALS_ENVIRONMENT=dev` | Imported by `vite.config.ts` (`npm run build`, CI build) | `dev-legal-publication.ts`, `dev-legal/` | No | Current |
| `dev-legal-publication.ts` | Reads `dev-legal/`, parses `SHA256SUMS`, enforces that published legal URLs never change bytes | Imported by the plugin and `verify-dev-legal.mjs` | `dev-legal/` | No | Current; preserve |
| `test-focused.mjs` | Runs Vitest on explicit paths; exits 2 without a path argument | `npm run test:focused -- <paths>` | Installed `vitest` | No | Current |
| `generate-browser-icons.mjs` | Regenerates favicons, PWA and Apple Touch icons from the Android adaptive launcher artwork | Manual: `node tools/generate-browser-icons.mjs [--favicons-only]` | Sibling `../reals-app` (read-only), Chrome (`CHROME_PATH` honored); **writes tracked `public/` files** | No | Current; review the `public/` diff after running |

## CI-required checks

| File | Purpose | Invocation | Depends on | Run in cleanup | Status |
| --- | --- | --- | --- | --- | --- |
| `check-cycles.mjs` | Rejects production runtime import cycles, including lazy imports, ignoring erased type imports ([architecture](../docs/frontend-architecture.md)) | `npm run check:architecture`; CI "Check architecture" | `src/` | No | Current; preserve |
| `dependency-audit.mjs` | npm audit gate with reviewed, expiring exceptions ([security debt](../docs/security-technical-debt.md)) | `node tools/dependency-audit.mjs`; `dependency-audit.yml` (PR path filter `tools/dependency-audit*`, weekly schedule) | npm registry audit endpoint | No | Current; preserve |
| `verify-dev-legal.mjs` | Verifies the DEV legal publication against the prior manifest (`--previous`), canonical backend files (`--canonical`) or a served origin (`--origin`) ([deployment](../docs/deployment.md)) | CI "Preserve versioned legal URLs" (`--previous`); the other modes are manual | `dev-legal-publication.ts`; `--canonical` reads a local backend legal directory; `--origin` fetches the given URL | No | Current; preserve |

## Vitest test files

All run in the Node environment through `npm test` (CI "Test"), or individually with `npm run test:focused -- <path>`.

| File | Covers | Run in cleanup | Status |
| --- | --- | --- | --- |
| `android-tunnel.test.mjs` | One-shot ADB helper: discovery, device parsing, literal serials | No | Current |
| `android-tunnel-monitor.test.mjs` | Dev-server ADB monitor lifecycle with mocked subprocesses and fake timers | No | Current |
| `check-cycles.test.mjs` | Cycle-checker resolution rules (type-only, side-effect, lazy, barrel imports) | No | Current |
| `dependency-audit.test.mjs` | Accepted advisories only for reviewed versions until the review date; new/production findings block; malformed reports fail | No | Current |
| `dev-legal-publication.test.mjs` | Legal URL history immutability, digest mismatch, DEV-only emission (excluded in prod) and byte verification | No | Current |
| `pages-headers.test.mjs` | Exact `public/_headers` rules for Pages (baseline and DEV report-only policy); also runs a real Vite build to check the copy in `dist` | No | Current |

## ADB tooling

Preserve: used by local Android-device development ([local development](../docs/local-development.md)).

| File | Purpose | Invocation | Depends on | Run in cleanup | Status |
| --- | --- | --- | --- | --- | --- |
| `android-tunnel.mjs` | One-shot `adb reverse` for port 5173 on authorized devices; never kills the shared ADB server | `npm run android:tunnel` | `adb` from PATH / `ANDROID_SDK_ROOT` / `ANDROID_HOME` / Windows SDK default | No | Current |
| `android-tunnel-monitor.ts` | Non-overlapping five-second monitor started by the Vite dev server | Imported by `vite.config.ts` (`npm run dev`) | `android-tunnel.mjs`, `adb` | No | Current |
| `android-tunnel.d.mts` | Type declarations for `android-tunnel.mjs` | Used by `npm run typecheck` | None | No | Current; required by typecheck |

## Shared browser-harness modules

Imported by harnesses; not run directly.

| File | Purpose | Imported by | Run in cleanup | Status |
| --- | --- | --- | --- | --- |
| `browser-diagnostics.mjs` | Records CDP exception/console/resource categories without serializing sensitive text | `first-chat-smoke`, `identity-chrome`, `scheduling-smoke`, `second-chat-browser`, `visual-review-smoke` | No | Current |
| `identity-chrome.mjs` | Launches Chrome over CDP (`CHROME_PATH` or the default Windows path); optional `args` adds Chromium switches for one harness; `run` also receives the page `socket` for CDP events | `api-preflight-browser`, `audio-composer-focus-browser`, `audio-hold-browser`, `audio-native-browser`, `chat-links-browser`, `check-browser-identity`, `contacts-transition-browser`, `generate-browser-icons`, `legal-browser`, `mobile-chat-browser`, `notification-settings-smoke`, `phone-verification-browser`, `ux-runtime-browser` | No | Current |
| `second-chat-synthetic.mjs` | Synthetic chat lifecycle scheduler and DTO-shaped HTTP contract | `second-chat-browser`, `chat-transition-browser`, `chat-send-timing`, `mobile-chat-browser` | No | Current. Repaired by `node-typescript-hooks.mjs` (WEB-FINAL-02): the server started and served the fixture normalized by the production `flattenRecording`, and `mobile-chat-browser.mjs --geometry` completed (2026-12-09, Windows Node 22.23.1, Chrome) |
| `node-typescript-hooks.mjs` | In-process Node hooks so plain-Node harnesses can import production `src/` TypeScript as Vite does: an unresolved extensionless relative specifier from a `.ts` module gets `.ts`, and `.ts` sources go through Node's built-in `stripTypeScriptTypes` in transform mode (parameter properties). No dependency; production code and module resolution are unchanged. Import it first and load `src/` modules with a dynamic `import()` | `second-chat-synthetic`, `first-chat-playback` | No | Current (WEB-FINAL-02). Plain type stripping failed first on `./audioFailure` (`ERR_MODULE_NOT_FOUND`) and then on the `AudioFailure` parameter property (`ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`) |
| `home-parity-browser-cases.mjs` | Home frozen-clock/background-resume cases | `second-chat-browser` | No | Current |
| `second-chat-reload-browser-cases.mjs` | Real `Page.reload` with test-only sessionStorage auth coordinates | `second-chat-browser` | No | Current |
| `startup-home-browser-cases.mjs` | Startup Home presentation cases (`--startup-home`) | `runtime-refinements-browser` | No | Current |

## Browser scenario harnesses

Manual only; never run by CI. All use synthetic identities and synthetic HTTP: never point them at a hosted
backend or a real account. Most launch Chrome from the hard-coded Windows path `C:/Program Files/Google/Chrome/Application/chrome.exe`
(only `identity-chrome.mjs` users honor `CHROME_PATH`). Start Vite first with
`npm run dev -- --host 127.0.0.1 --port <port> --strictPort` unless the row says otherwise. Generated output goes to
the ignored `artifacts/` directory unless noted. Playwright harnesses need an external Playwright installation
(`CONTACT_PLAYWRIGHT_ANCHOR` or `PLAYWRIGHT_MODULE`, see [testing](../docs/testing.md)) plus installed Chrome and Playwright WebKit.
`--baseline` / `--before` modes compare against an older checkout or historical behavior and are evidence-reproduction modes.

None was executed in the cleanup; `admin-smoke.mjs` only received `node --check`.

| File | Purpose | Port / engine | Notable modes, env, writes | Status |
| --- | --- | --- | --- | --- |
| `account-deletion-recovery-smoke.mjs` | Account deletion recovery and confirmation flow | 5174 / Chrome CDP | `artifacts/account-deletion-recovery/` | Current |
| `account-suspension-smoke.mjs` | Suspension screen: request text entry and count, Back, uncertain-write reconciliation, rejected/approved states | 5174 / Chrome CDP | `artifacts/account-suspension/` | Current |
| `admin-smoke.mjs` | Admin entry, MFA modal, photo queue, appeal source report, mode switching, identity replacement ([admin security](../docs/admin-security.md)) | 5175 (fresh Vite) / Chrome CDP | `REALS_SMOKE_URL`; `artifacts/admin/` | Current; source-report selector updated to `aria-labelledby` in the cleanup |
| `affinities-smoke.mjs` | Affinity questionnaire flows, history and keyboard | 5174 / Chrome CDP | `artifacts/affinities/` | Current |
| `api-preflight-browser.mjs` | Two-origin CORS preflight caching and revocation | Starts its own Vite and API server / Chrome via `identity-chrome` | `CHROME_PATH` | Current |
| `audio-composer-focus-browser.mjs` | M9-R audio-composer mode-switch focus (mic → Detener → Enviar audio → mic) with real Chromium keyboard, mouse and emulated touch input and `MediaRecorder` on a synthetic oscillator stream; renders the real `AudioComposer` | 5174 / Chrome via `identity-chrome` | `--url`, `--before` (records without asserting); stdout only | Current |
| `audio-hold-browser.mjs` | WEB-AUDIO-01 hold-and-release with real Chromium input (emulated touch at 390 px, mouse at 1440 px), the real `AudioComposer`, Chrome `MediaRecorder` on a synthetic oscillator and production byte preparation; the reservation only records calls. Tap → ordinary recording, hold → one send, short hold → rejected without a reservation, slide to cancel, release outside the control, upward lock → explicit send, touch cancel | 5174 / Chrome via `identity-chrome` | `--url`; stdout only | Current (WEB-FINAL-02; microphone granted through CDP since WEB-AUDIO-01-R). A synthetic source needs a real tap first because a touch `pointerdown` grants no user activation for `AudioContext.resume()`; real `getUserMedia` does not depend on it |
| `audio-duration-browser.mjs` | WEB-AUDIO-03 real-duration native recordings: Chromium's fake audio device through the real `AudioComposer` and production byte preparation; ~5/15/25 s ordinary sends, 25 s locked send, automatic sends at the 30 s limit and a 60 s test limit (ordinary and locked). Checks one reservation and one send, the admitted duration against the source timeline, unchanged payloads and decode times with its own box parser, Chromium's full decode and media-element duration, and reports the fragment gaps/edit lists produced | 5174 / Chrome via `identity-chrome` (`args`) | `--url`, `--quick` (5 s and locked 30 s only); stdout only | Current (WEB-AUDIO-03; ~5 min). Desktop Chromium reproduces Chrome Android's fragment gaps but not Safari's edit list |
| `audio-native-browser.mjs` | WEB-AUDIO-01-R/WEB-AUDIO-02 hold recording with Chromium's native `getUserMedia` on its fake audio device (`--use-fake-device-for-media-stream`, fake permission UI) and CDP `Browser.setPermission`: undecided hold → one direct native request that records and sends (IOS-AUDIO-04), granted hold with drag geometry (control centered on the mic, hint beside it, follows the finger, reversible), release outside → one send, slide → discard, tap → ordinary recording, limit → one send, blocked → never requested; WEB-AUDIO-02: the control's measured center on the resting mic after a cancellation and an error, upward follow and lock (release keeps recording; explicit send, discard, review), reduced motion, no document scroll; screenshots (narrow, mobile, landscape, dark, desktop: idle, recording, left drag, upward drag, locked, discard) with the composer at the bottom of a full-height `.first-chat`; a second run without the fake UI records what headless Chromium does with a prompt. Not Android's permission UI | 5174 / Chrome via `identity-chrome` (`args`) | `--url`, `--no-screenshots`; `artifacts/audio-gesture/` | Current |
| `update-browser.mjs` | WEB-UPDATE-01 safe updates against two real production builds of the working tree (synthetic Pages metadata and Firebase config, distinct identities) served by a local host that can deploy build B or keep a stale entry document. Same build → no reload; typed login input → pending notice and no reload; cleared login → one real reload into build B with the attempt record cleared; stale entry → one reload, then the manual notice and no loop | Own server on a random loopback port / Chrome via `identity-chrome` | None; builds into the OS temp directory and removes it; stdout only | Current (WEB-FINAL-02). A CSP on the served page blocks Firebase, reCAPTCHA and backend traffic; Home safety is covered by jsdom integration tests, not here. Not evidence for Safari, iOS or installed PWAs |
| `auth-controls-smoke.mjs` | Login/account controls in light, dark and forced colors; WEB-LOGIN-01 autofill: genuine Chromium address autofill of the email field (`Autofill.trigger`, synthetic value) and forced `:autofill` state emulation for the unexposed password-manager value (not a password-manager fill) | 5174 / Chrome CDP | `REALS_SMOKE_URL`; fixture `auth-controls-fixture.html`; `artifacts/auth-controls/` | Current |
| `phone-verification-browser.mjs` | PHONE-UX phone verification modal in the real component: 320/390/1440 px, light/dark; inert application root, a simulated body-level challenge on top and clickable with a genuine CDP click, aligned number row, six slots, no automatic confirmation, stable primary action, no horizontal overflow, focus returned to the opener. Not evidence for real reCAPTCHA | 5193 / Chrome via `identity-chrome` | `--url`; fixture `phone-verification-fixture.html`; `artifacts/phone-verification/` | Current |
| `chat-links-browser.mjs` | WEB-LINKS-01 links and YouTube previews in the real First Chat: emulated touch at 320/390 px and 844×390 landscape, mouse and keyboard at 1440 px, light/dark; reserved/failed thumbnails, no-referrer validated requests, new-tab destinations without opener, swipes from links, scrolling, draft focus, pending → confirmed rows ([testing](../docs/testing.md#browser-harnesses)) | 5191 / Chrome via `identity-chrome` | `--url`; non-loopback hosts resolve to NOTFOUND and `i.ytimg.com` is served or failed by Fetch interception; fixture `chat-links-fixture.html`; `artifacts/chat-links/` | Current |
| `chat-layout-check.mjs` | First Chat synthetic send with a guidance question, then six-viewport populated/empty screenshots and layout geometry | 5173 / Chrome CDP on fixed port 9444 | `artifacts/first-chat/` | Conditional consolidation candidate with `first-chat-smoke.mjs` (see below) |
| `chat-send-timing.mjs` | Pending/confirmed send timing for First and Second Chat | 5187 / Playwright Chrome + WebKit | `CHAT_TIMING_URL`, `CHAT_HISTORY_BODY_MS`, `CONTACT_PLAYWRIGHT_ANCHOR` | Current |
| `chat-transition-browser.mjs` | Manual login, queue exit and First→Second Chat transition frames | 5187 / Playwright Chrome + WebKit | `PLAYWRIGHT_MODULE`, `--baseline`; fixtures `second-chat-fixture.html`, `tab-ownership-fixture.html`; `artifacts/chat-transition/` (curated copies in `docs/evidence/chat-visual-responsiveness/`) | Current |
| `contacts-transition-browser.mjs` | W4-R contact transitions: per-frame delete reconciliation (no initial skeleton, no deleted data, kept privacy node, placed outcome, focus), delayed and failing post-delete reads, import focus | 5174 / Chrome CDP via `identity-chrome` | fixture `shared-contacts-fixture.html` (`settle-delay`, `settle-fail`); `artifacts/contacts-transition/` | Current |
| `check-browser-identity.mjs` | Manifest/icon identity against the Android launcher artwork ([browser identity](../docs/browser-identity.md)) | `--url` (default 5175) / Chrome via `identity-chrome` | `--android-reference`, `--visible`, `--scale`; reads `../reals-app`; `artifacts/identity/` | Current |
| `first-chat-composer.mjs` | Composer, quote, guidance and native AAC recording geometry | 5174 / Chrome CDP | `--corrections`, `--navigation`, `--playback`; `--capture-audio-fixture` **overwrites tracked `src/chat/fixtures/chrome-aac-fragmented.mp4`** | Current |
| `first-chat-corrections.mjs` | Pending states and mouse/touch question movement | 5174 / Chrome CDP | `artifacts/first-chat-corrections/` | Current |
| `first-chat-exit-browser.mjs` | First Chat exit request/accept/timeout/terminal return | 5187 / Playwright Chrome + WebKit | `CONTACT_PLAYWRIGHT_ANCHOR`, `--before`; fixture `tab-ownership-fixture.html`; **writes versioned `docs/evidence/first-chat-exit/`** | Current; review the evidence diff after running |
| `first-chat-interactions.mjs` | Native touch/mouse/key swipes, reactions, selection under StrictMode | 5174 / Chrome CDP | `--composer`, `--corrections`, `--navigation`, `--playback`, `--diagnose` | Current |
| `first-chat-navigation.mjs` | Real tab activation and Home/Search/Chat stability; notice rendering | 5174 / Chrome CDP | `--baseline`, `--notice`; `artifacts/first-chat-navigation/` | Known broken per the [pre-cleanup navigation review](https://github.com/Gtestino92/reals-web/blob/32b0a39cd28434c01844ac6e2ceab77ec1231ba0/docs/navigation-flicker.md); results do not count as passing — conditional cleanup candidate |
| `first-chat-playback.mjs` | Native audio playback, seek, pause/resume, single-player switching | 5174 / Chrome CDP | `--baseline`, `--navigation`; `artifacts/first-chat-playback/` | Current; its Node-side `flattenRecording` import goes through `node-typescript-hooks.mjs` (same fix as `second-chat-synthetic`); not re-run in WEB-FINAL-02 |
| `first-chat-smoke.mjs` | Native MediaRecorder output admitted/rejected by `inspectAudio`, synthetic send at 390 px, desktop overflow, browser diagnostics | 5173 / Chrome CDP on fixed port 9444 | stdout only | Conditional consolidation candidate with `chat-layout-check.mjs` |
| `home-account-transitions.mjs` | Account management transitions and approvals | 5174 / Chrome CDP | `--baseline`, `--management`, `--notice`; `artifacts/home-account/` | Known broken per the [pre-cleanup navigation review](https://github.com/Gtestino92/reals-web/blob/32b0a39cd28434c01844ac6e2ceab77ec1231ba0/docs/navigation-flicker.md); results do not count as passing — conditional cleanup candidate |
| `home-availability-browser.mjs` | Home availability with real intervals and tab background/foreground | 5177 / Chrome CDP | fixture `home-availability-fixture.html` | Current |
| `home-navigation-polish.mjs` | Per-frame management header geometry and returns | 5174 / Chrome CDP | `--baseline`, `--notice`; `artifacts/home-navigation-polish/` | Current |
| `legal-browser.mjs` | Legal viewer Back/Escape, focus, constrained-height scrolling | 5174 / Chrome via `identity-chrome` | fixture `ux-audit-fixture.html` | Current |
| `lifecycle-smoke.mjs` | Admin grant lifecycle, revoke, ownership on/off | 5175 (fresh Vite) / Chrome CDP | `--baseline`, `--quick` (skips four 60 s waits); `artifacts/lifecycle/` | Current |
| `mobile-chat-browser.mjs` | Mobile chat touch, focus and geometry for both chats | 5187 / Chrome via `identity-chrome` | `--url`, `--baseline`, `--geometry`, `--focus-taps`, `--focus-baseline`; `artifacts/mobile-chat/` | Current |
| `my-profile-preview-smoke.mjs` | My Profile preview for ACTIVE/DRAFT | 5174 / Chrome CDP | `--url`, `--overflow`; fixture `ux-audit-fixture.html`; shares `artifacts/profile-questions/` | Current |
| `navigation-flicker-smoke.mjs` | Navigation flicker across management, affinities, notifications, Chat return | 5174 / Chrome CDP | `--baseline`; `artifacts/navigation-flicker/` | Current |
| `notification-settings-smoke.mjs` | Notification settings in light/dark at 320/390/1440 px | 5174 / Chrome via `identity-chrome` | `artifacts/notification-settings/` | Current |
| `profile-questions-smoke.mjs` | Profile questions nested flows and ordered PUT | 5174 / Chrome CDP | `--url`, `--draft-only`; fixture `ux-audit-fixture.html`; `artifacts/profile-questions/` | Current |
| `runtime-refinements-browser.mjs` | Queue latency baseline vs current, local login/ownership, cancellation, search return, startup Home, admin race | 5174 / Chrome CDP plus a loopback API server | `--opt-in`, `--cancellation`, `--search-only`, `--startup-home`, `--admin-race`; fixtures `queue-latency-fixture.html`, `tab-ownership-fixture.html` | Current; default mode is conditional (see below) |
| `scheduling-smoke.mjs` | Scheduling picker, DST handling and review | 5174 / Chrome CDP | `artifacts/scheduling/` | Current |
| `second-chat-browser.mjs` | Second Chat with two synthetic participants, reload and Home cases | 5175 / Chrome CDP | `--case`, `--home-only`; fixture `second-chat-fixture.html`; `artifacts/second-chat-refinements/` | Current |
| `shared-contacts-smoke.mjs` | Shared-contacts import, picker and region history | 5177 / Playwright Chrome + WebKit | `CONTACT_PLAYWRIGHT_ANCHOR`, `--additions`, `--picker-transitions`, `--region-history`; fixture `shared-contacts-fixture.html`; `artifacts/shared-contacts/` (curated copies in `docs/shared-contacts/`) | Current |
| `tab-ownership-browser.mjs` | Single-active-tab ownership, BFCache Back, install guidance | 5174 / Chrome CDP plus a local server | `--install-guidance`; fixture `tab-ownership-fixture.html` | Current |
| `ux-runtime-browser.mjs` | Synthetic login, legal acceptance, create and slow write | 5174 / Chrome via `identity-chrome` | `--before`; fixture `ux-audit-fixture.html`; `artifacts/ux-audit/` | Current |
| `visual-navigation-browser.mjs` | Tab visibility, cached content, Web Locks transfer | 5176 / Chrome CDP | `--audit`, `--layout-audit`, `--scheduling-audit`; fixture `visual-navigation-fixture.html`; `artifacts/visual-navigation/` | Current |
| `visual-review-smoke.mjs` | Visual review order, image retention, ownership transfer | 5174 / Chrome CDP | `artifacts/visual-review/` | Current |

## Browser fixtures

Each `*-fixture.html` is served by the Vite dev server at `/tools/<name>.html` and loads the matching
`/tools/<name>.tsx` (except `auth-controls-fixture.html`, which only loads styles; its harness injects the
components). They are not production entry points and are not included in `vite build`. All use synthetic
identities and APIs.

| Files | Used by | Run in cleanup | Status |
| --- | --- | --- | --- |
| `auth-controls-fixture.html` | `auth-controls-smoke` | No | Current |
| `chat-links-fixture.html` / `.tsx` | `chat-links-browser` | No | Current |
| `phone-verification-fixture.html` / `.tsx` | `phone-verification-browser` | No | Current |
| `home-availability-fixture.html` / `.tsx` | `home-availability-browser` | No | Current |
| `queue-latency-fixture.html` / `.tsx` | `runtime-refinements-browser` | No | Current |
| `second-chat-fixture.html` / `.tsx` | `second-chat-browser`, `chat-transition-browser` | No | Current |
| `shared-contacts-fixture.html` / `.tsx` | `shared-contacts-smoke`, `contacts-transition-browser` | No | Current |
| `tab-ownership-fixture.html` / `.tsx` | `tab-ownership-browser`, `runtime-refinements-browser`, `startup-home-browser-cases`, `chat-transition-browser`, `first-chat-exit-browser` | No | Current |
| `ux-audit-fixture.html` / `.tsx` | `ux-runtime-browser`, `legal-browser`, `my-profile-preview-smoke`, `profile-questions-smoke` | No | Current |
| `visual-navigation-fixture.html` / `.tsx` | `visual-navigation-browser` | No | Current |

## Conditional cleanup candidates

Nothing is proposed for unconditional removal. These are candidates only after the stated condition is met.

- **`chat-layout-check.mjs` and `first-chat-smoke.mjs`.** They share the Chrome/CDP setup, the fixed CDP
  port 9444 (they cannot run concurrently) and an almost identical synthetic First Chat send fixture. Coverage
  is distinct: `first-chat-smoke` uniquely records native MediaRecorder output through `inspectAudio` and
  browser diagnostics; `chat-layout-check` uniquely uses a guidance-question chat and captures a six-viewport
  populated/empty screenshot and geometry matrix. Merge them only into one runner that keeps both, after both
  pass against the current `FirstChat` and the outputs have been compared.
- **`runtime-refinements-browser.mjs` default (baseline) mode.** It temporarily writes
  `tools/latency-before-location.ts` and `tools/latency-before-home.ts` from historical commit `a6864fe` and
  deletes them afterwards. These files are untracked and not ignored: delete them if a run is interrupted and
  never commit them. The baseline mode can be retired when queue-latency comparison against `a6864fe` is no
  longer needed; the flag modes are independent.
- **Duplicated CDP launch code.** About 25 harnesses repeat the same Chrome launch with a hard-coded Windows
  path. A shared launcher (like `identity-chrome.mjs`) would be a refactor, not a removal, and is not required.

## `artifacts/` vs versioned evidence

- `artifacts/` is ignored (`/artifacts/` in `.gitignore`). Harnesses write screenshots, JSON results and
  temporary fixtures there. It is local, per-developer output: do not commit it, and do not delete someone
  else's local results as part of a cleanup. Some `docs/` pages link to `artifacts/...` paths; those links
  resolve only on the machine that produced them.
- Versioned evidence lives in `docs/evidence/` (for example `first-chat-exit/`, `chat-visual-responsiveness/`)
  and `docs/shared-contacts/`. These are curated, reviewed captures referenced from [testing](../docs/testing.md).
  `first-chat-exit-browser.mjs` writes directly into `docs/evidence/first-chat-exit/`; the others are copied
  from `artifacts/` deliberately. Commit regenerated evidence only when it is intended to replace the reviewed version.

## Standalone physical audio diagnostic

From the repository root, run `npm ci`, `npm run probe:audio:build`, then `npm run probe:audio:serve`. Open http://127.0.0.1:4186 on Windows. The preview binds only to loopback. The independent Vite root under `tools/physical-audio/` writes only to ignored `artifacts/physical-audio-probe/dist/`. Its relative assets permit hosting under a subdirectory. See the [physical-device runbook](../docs/testing.md#physical-device-audio-probe).

For the optional local Chromium check, run `node tools/physical-audio/smoke.mjs` after building, with port 4186 free. It starts and closes its own loopback preview and uses a fake microphone and synthetic stream.
