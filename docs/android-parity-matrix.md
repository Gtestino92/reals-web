# Android-first migration and First Chat parity

## Web build identification

PLATFORM-LIMITED. Android revision `83e4ef7` defines native application
versions in `app/build.gradle.kts`; its `HomeAccountSection.kt` does not
display a Cloudflare deployment revision.

Web Account displays the validated short commit SHA embedded at build
time from Cloudflare Pages metadata, or an explicit unidentified-build
fallback. No network request, account mutation or authentication change
is introduced. Focused environment and Account tests cover the metadata
validation and presentation. Hosted mobile verification remains pending.

## Shared contacts review search and sorting

No equivalent contact-review surface was found in Android revision
`83e4ef7` during the repository tree and Home/Account source inspection.
Web-specific contact review remains PLATFORM-LIMITED for cross-platform parity.

`src/contacts/Selection.tsx` sorts the visible canonical phone groups by
Spanish name and number, with unnamed contacts last. Local search matches
names, aliases and raw/canonical phone formats without changing selection,
deduplication, submission order, consent or API contracts. Bulk selection
remains global. Search state is component-local and is not persisted.

Excluded phone rows display the original name and number separately,
with guidance for unsupported formats, missing reference countries,
invalid local numbers and invalid international numbers. The existing
phone validation and submission rules are unchanged.

Contact management separates ordinary import actions from destructive
privacy actions. Each operation has an accessible description; provider
guidance appears next to its corresponding action. Existing dialogs,
provider activation, consent, revision checks and reconciliation are
unchanged. The owner notice retains its existing lifecycle and position.

Focused regression coverage is defined in `Selection.test.tsx` and
`contacts.test.tsx`. Physical browser, mobile keyboard and provider-import
QA remain pending.

## iOS Safari installation guidance

Android revision `83e4ef7` was audited through
`RealsApp.kt`, `MatchmakingHomeScreen.kt`, `HomeCoordinator.kt`,
`HomeScreenModel.kt` and the Home routing, card and accessibility tests.
The launcher assets and existing editorial surfaces are the visual reference.
Android's native app installation has no equivalent in-app Home step.

| Area | Parity and scope |
| --- | --- |
| Ordinary Home layout and surface routing | COMPLETE for this addition. `App.tsx` and `Home.tsx` reuse the active profile, restored Home and administrative boundaries. Search stays above the card. Existing Back, scroll, and protected destinations are reused. |
| iOS installation and storage | PLATFORM-LIMITED. `InstallGuidance.tsx` adds a Web-only, nonmodal editorial card with native Share instructions. Safari owns installation and isolated Web Storage. |
| Input and lifecycle | COMPLETE in focused tests for native buttons, focus return, delayed/failing foreground reads, account replacement and protected navigation. The Chromium fixture exercised 320, 390 and 820 px widths. Physical Safari and VoiceOver remain unverified. See [Browser identity](browser-identity.md#instalar-reals-web). |

## First and Second Chat counterpart audio access (2026-11-24)

| Area | Android reference at `97827fbb` | Web behavior and evidence |
| --- | --- | --- |
| Participant history, mutations and resume | `ui/root/ChatMessageCollection.kt` merges by ID, preserves reaction metadata and derives cursors from sender order. `ChatMessageActionHandler.kt` reconciles message actions. | **PARTIAL across platforms**. Web deliberately consumes the backend access header ahead of Android. Both Web chat sessions keep sender boundaries while retiring restricted counterpart audio. `postBlockMedia.security.test.ts` exercises bounded, incremental, failed and superseded reads. |
| Playback and reply drafts | `ui/chat/ChatAudioPlaybackController.kt` owns player release, refresh cancellation and retry. | **COMPLETE for local Web retirement**. `FirstChat.test.tsx` covers an active reply target and retained draft. `MessageAudio.test.tsx` covers loading, paused, playing and delayed renewal. The synthetic Second Chat Chromium case exercises source removal at 390 and 1280 CSS pixels. |
| Platform validation | Native playback and Compose lifecycle require Android runtime evidence. | **PLATFORM-LIMITED**. Desktop Chrome emulation exercises browser media ownership. Physical devices and hosted services remain unverified. |

Deployment order and residual signed-URL exposure are recorded in [security technical debt](security-technical-debt.md#participant-chat-playback-after-a-block).

## Editorial visual audit — 2026-11-23

Android source revision `97827fbb` and Web base `d2230fd`. Android filenames below are relative to [the Android UI source](../../reals-app/app/src/main/java/com/reals/app/ui/). [Asset provenance and theme mapping](android-reference.md#editorial-background-and-asset-provenance) record the PNG sources, encoding and root composition. Statuses here describe visual parity. Existing behavioral entries remain the references for Back, gestures, lifecycle, requests and recovery.

| Area | Android reference and expected appearance | Web result and evidence |
| --- | --- | --- |
| Application chrome and theme | `root/RealsApp.kt`, `theme/{RealsColors,Theme,RealsTypography,RealsShapes}.kt`, `common/RealsEditorialComponents.kt`. Center-cropped thematic artwork, normal serif display roles, opaque editorial cards, fine outlines, gold separators, rounded controls. | Root backdrop **MISSING → COMPLETE** for Chromium emulation in [global CSS](../src/styles/global.css). Touch layouts paint portrait artwork on the scrolling document canvas. Wide desktop layouts preserve the two outer architectural strips at native CSS scale and extend the center behind the cards. Physical iOS and Android edge scrolling remains unverified. The named colors and explicit semantic roles already match in [tokens](../src/styles/tokens.css). Existing card surfaces keep their opacity. Fonts, browser control rendering and insets remain **PLATFORM-LIMITED**. |
| Login, sign-up, recovery | `auth/LoginScreen.kt` inherits the artwork, uses the canonical seal and field opacities, and compacts the layout for IME. | **PARTIAL** overall. The background now sits behind all modes. The segmented mode selector, browser autofill and compact header are Web adaptations. Login, sign-up, recovery feedback and short-viewport focus were checked with synthetic Chromium fixtures. Desktop login and startup reserve the same scrollbar space as Home. In Windows Chrome at 1280 CSS pixels wide, the backdrop center stayed fixed through synthetic Google and password sign-in with classic scrollbars. |
| Home, matchmaking, search | `matchmaking/{MatchmakingHomeScreen,HomeCards,HomeLoadingScreens}.kt`. Primary-color search hero with inverted action, editorial cards and centered searching state. | **PARTIAL**. [Home CSS](../src/home/home.css) now uses the Android hero's primary/on-primary roles, 82% supporting text, 42% SoftGold outline and hero radius. Web retains its existing hero hierarchy, focus, layout, queue copy and reduced-motion dots. Android's hero seal and local architectural-line ornament have no Web counterpart. Home captures and focused tests cover the corrected card. The active queue screen was reviewed in source. |
| Onboarding and profile management | `profile/{CreateProfileScreen,ProfileStatusScreen,ProfileDetailsSection,ProfilePhotosSection,ProfilePhotoCropDialog,OwnerProfilePreviewDialog}.kt`. Paper sections, dark photo-crop workspace, native photo selection, dedicated preview surface. | **PARTIAL / PLATFORM-LIMITED**. [Onboarding CSS](../src/onboarding/onboarding.css) uses themed cards, opaque form controls and a dark crop workspace. Web retains the grid, file controls, responsive sections and existing preview route. This pass reviewed the layouts in source. |
| Search preferences, affinities and public questions | `profile/{MatchPreferencesSection,ProfilePreferenceSliders,AffinityQuestionnaireScreen,ProfileQuestionScreen}.kt`. Bounded filters, editorial question cards and a full-screen opaque Android questions dialog. | **PARTIAL / PLATFORM-LIMITED**. Web uses HTML selections, a dual-thumb range, browser focus and route-based editing. The public-question route inherits the root artwork between opaque cards. Reviewed [preferences](../src/onboarding/onboarding.css), [affinities](../src/profile/affinities/affinities.css) and [questions](../src/profile/questions/profile-questions.css) in source. |
| First and Second Chat | `chat/{ChatScreen,ChatChrome,FirstChatPanels,SecondChatPanels}.kt`. First Chat uses a stronger canvas tint than Second Chat, with distinct light/dark message surfaces. | **PARTIAL → COMPLETE** for canvas and message fills and outline colors in [chat CSS](../src/chat/chat.css). Light Second Chat retains a transparent 1 px border to keep timeline geometry. Chromium verified both timelines, scrolling and a Second Chat confirmation. The browser's composer, reaction presentation and keyboard handling remain **PLATFORM-LIMITED**. |
| Visual Review and scheduling | `chat/{VisualApprovalScreen,VisualProfileCard}.kt` and `scheduling/SchedulingScreen.kt`. 4:5 portrait presentation, themed cards and native scheduling controls. | **PARTIAL / PLATFORM-LIMITED**. [Review](../src/visual/visual.css) and [scheduling](../src/scheduling/scheduling.css) keep the portrait ratio, opaque photo and control surfaces, and Web's overflow actions and native selects. Chromium captures cover both surfaces in light and dark. |
| Activity, account, notifications | `matchmaking/{HomePendingScreens,HomeAccountSection}.kt`, `account/NotificationSettingsScreen.kt`. Grouped actions, paper rows, switches and Compose confirmations. | **PARTIAL / PLATFORM-LIMITED**. Web uses card groups, [styled checkbox switches](../src/home/notification-settings.css) and keyboard-accessible browser dialogs. Activity was captured in Chromium. Account and notification layouts were reviewed in source. |
| Loading, empty, error and dialog states | `root/RealsApp.kt`, `matchmaking/HomeLoadingScreens.kt`, `chat/ChatChrome.kt` and the screens above. Root artwork under ordinary content, with opaque cards and dialog surfaces. | **PARTIAL / PLATFORM-LIMITED**. Web keeps reduced-motion-aware skeletons, status/alert content and native modal top-layer behavior. The Second Chat dialog retained focus and hit testing above its backdrop in Chromium. |
| In-app seal and browser identity | `common/RealsEditorialComponents.kt` uses `drawable-nodpi/ic_notification_large.png`. Android launchers use the adaptive foreground and their own mask. | **COMPLETE** for the byte-identical in-app seal. **PLATFORM-LIMITED** for launch and tab rendering. Chromium verified both favicon sizes and ICO contents, Apple touch icon, PWA manifest and maskable ring within the safe-area circle. The install manifest uses Ivory, and [browser metadata](../index.html) selects Ivory or DarkInk by theme. The existing assets preserve the Android launcher mark with platform-specific padding and masks. |

The changes are CSS and static assets. Theme selection is browser-owned, decorative painting is independent of DOM and scroll state, and the existing browser safe-area and VisualViewport paths handle content. No stateful response, action, timer, focus handler or route was added.

Synthetic Chromium before/after captures at 390×844, 360×740 and 1440×900 cover both themes. Additional checks cover landscape, short login and chat viewports, safe-area emulation, blocked-image fallback, forced colors, stationary artwork during scrolling and modal focus/hit testing. Captures are local under `artifacts/android-visual-parity/`. The five focused suites passed (195 tests) and the full suite passed (2,018 tests). Typecheck, architecture check, dev/prod fixture builds and diff checks passed. Native Compose rendering, Chrome Android and iPhone Safari hardware, installed PWA chrome, physical keyboards and assistive technology still need device verification.

Follow-up on title spacing. The signed-in Web shell now provides 16 px below the brand divider for routes sharing it. Visual Review and scheduling retain their 24 px total gap. Login, account restrictions and matchmaking search have their own existing spacing, and the chat shell has its own header. Affinities follows the Android `AffinityQuestionnaireLazySurface` title/Back row with the title wrapping on the left and Back aligned to the right. Chromium verified the Affinities row, focus and Back at 320, 360, 390 and 1440 px, plus the shared gap on Home, Activity, Account, Notifications, Scheduling and Visual Review at 390 and 1440 px. The Home and Affinities focused suites passed (118 tests).

## Cross-browser UX refinements

Web base `b7a7a22`, Android `97827fb`, backend `dfbef8d`. Reviewed the corresponding root routes and coordinators, profile photo geometry and presentation tests, Visual Approval lifecycle and accessibility tests, scheduling round and responsive tests, and the Android gallery's [Cuenta](../../reals-app/docs/assets/2.jpeg) and [First Chat with keyboard](../../reals-app/docs/assets/4.jpeg). The [source map](android-reference.md), [resume audit](resume-glitch.md), and [backend state machine](../../reals-backend/docs/commons/state-machine.md) supply the lifecycle and ownership context.

| Behavior | Before → after | Evidence and differences |
| --- | --- | --- |
| Photo display and skeletons | **PARTIAL → COMPLETE** for tested Web loading, error, retry and renewal paths. | Android [VisualProfileCard](../../reals-app/app/src/main/java/com/reals/app/ui/chat/VisualProfileCard.kt) uses a 4:5 Coil frame and separate compact browse selection. Web uses the same portrait ratio, a reduced-motion-aware shimmer, and a square management frame. Owner and partner view tests cover delayed media, selection, signature changes and revocation. Chromium verified slow success and failure, reduced motion, and owner Back alignment at narrow and desktop widths. Android and Safari image rendering remain unverified. |
| Visual Review and scheduling | **PARTIAL → COMPLETE** for tested control continuity, feedback and names. | Android [VisualApprovalScreen](../../reals-app/app/src/main/java/com/reals/app/ui/chat/VisualApprovalScreen.kt) lays decisions out in content; [SchedulingScreen](../../reals-app/app/src/main/java/com/reals/app/ui/scheduling/SchedulingScreen.kt) has a dedicated scheduled card. Web uses the shared chat overflow icon and a single confirmation with the scheduled time. DOM tests verify scroll, delayed polls, read supersession, terminal changes and stale proposal feedback. |
| Chat keyboard and scrolling | First Chat **PARTIAL**, Second Chat viewport integration **MISSING** → **PLATFORM-LIMITED** for both. | Android [ChatScreen](../../reals-app/app/src/main/java/com/reals/app/ui/chat/ChatScreen.kt) uses IME and safe-drawing insets with a weighted list. Web uses VisualViewport height and top offset, layout-viewport fallback, shrinking chrome and an independently scrolling timeline. Mocked events cover focus, offset, resizing, zoom, rotation and reply continuity. Physical Safari verification is pending. |
| Crop controls | Pinch **MISSING → COMPLETE** for simulated pointer gestures, **PLATFORM-LIMITED** for native touch delivery. | Android [ProfilePhotoCropDialog](../../reals-app/app/src/main/java/com/reals/app/ui/profile/ProfilePhotoCropDialog.kt) supports two-pointer zoom and pan. Web retains keyboard sliders and canvas export, clamps zoom to 1×–4×, and anchors the crop to the moving centroid. Confirm is a right-aligned primary action in the browser dialog. Real Android Chrome touch remains unverified. |
| Setup and owner preview | **PARTIAL → COMPLETE** for tested Web routing and requested hierarchy. | Android [CreateProfileScreen](../../reals-app/app/src/main/java/com/reals/app/ui/profile/CreateProfileScreen.kt) provisions the profile, then [ProfileStatusScreen](../../reals-app/app/src/main/java/com/reals/app/ui/profile/ProfileStatusScreen.kt) nests activation in Photos and keeps collapsible profile/search sections. Web opens a dedicated history-backed edit step and places activation above private preview and Cuenta. Browser Back/Forward respects the session owner, and reload restores the server-derived stage. Existing DRAFT/INACTIVE, ACTIVE management and private-preview eligibility apply. |

| Mutation or response path | Invariant |
| --- | --- |
| Visual Review poll, resume, expiry and action | Healthy reads leave enabled controls, draft, focus and image DOM intact. A foreground action or retry supersedes the read. Generation and abort checks reject its response. A transient error keeps readable content with recovery and blocks decisions. Expiry removes protected DOM while authority is checked. |
| Signed photo retry, removal and identity | Pin the loaded request by resource identity. A failed image may adopt a renewed signature, or retry after an explicit confirmed read. Removal, access denial and a different resource or owner retire the prior image. Owner preview installs a complete batch. Partner gallery applies authorization before requesting the separate personal message. |
| Scheduling confirmation | Install the confirmed negotiation and clear stale feedback together. Existing mutation priority rejects obsolete poll results. A confirmed negotiation cannot be reopened by a pending snapshot. An authoritative closure still applies. Errors retain recovery where relevant. |
| Layout and pointer cleanup | Viewport listeners and observers belong to the mounted chat. Layout adjusts the timeline only for followers and does not update chat state. Crop commits zoom and position together, releases captured pointers on cancellation/export/exit, and uses the same source rectangle for preview and export. |
| Creation, edit, activation and navigation | Only the missing-profile form can POST creation. The setup editor uses PATCH and match-filter PUT. Setup and edit keep mounted drafts within the same owner; History stores destinations only. Write guards cover legal, verification, account, crop and nested navigation. ACTIVE must reconcile before setup retires. |

Validation used 13 affected Vitest files with two workers. The larger focused run passed 450 of 451 tests, with one malformed signed-URL fixture failing. The corrected scheduling and final chat subset passed 89 of 89, including an additional viewport regression. Typecheck, architecture (90 production modules and zero runtime cycles), and the production build with synthetic settings passed. Headless Windows Chrome passed 12 targeted synthetic checks across 390×844 dark/reduced-motion and 1440×900 light/default-motion viewports. This Chromium probe covered setup and preview, while chat viewport and crop event paths used automated simulation.

### Manual verification for device refinements

| Device / condition | Check and expected result |
| --- | --- |
| Windows Chrome, desktop, light and dark | Open discovery, tab to Más acciones, open with Arrow Down, then Escape back to the button. Scroll past decisions several times and wait across a poll. Controls stay in document flow and the same draft and scroll position survive. Confirm a schedule in another session and verify one confirmed heading with its date and time. |
| Android Chrome, physical phone, portrait and landscape | Open crop on a portrait and a landscape photo. Drag, add a second finger, pinch in/out near an edge, lift one finger, continue dragging, then reset. Sliders track the crop, pinch stays inside the frame, and Usar foto stays reachable at the right. Compare the saved 4:5 image to the preview. |
| iPhone Safari, physical phone, both chats | Open a populated chat and follow the latest message. Focus the composer, type a multiline reply, expand/collapse Safari's toolbar and rotate. Verify the focused field, send and applicable audio controls remain reachable above the keyboard, with an independently scrollable timeline. Scroll back into older messages, close/reopen the keyboard, and verify your reading position and draft. Repeat while following the latest message, then try browser zoom and ordinary Back. |
| Narrow and desktop, reduced motion, slow and failed images | Delay or fail only the media request. Profile copy appears with a reserved photo frame. No persistent shimmer appears with reduced motion enabled. Error affords recovery, renewed signatures retain ready images, and loss of access removes protected media. Resume a background tab with another photo selected and check that selection and scroll survive. |
| Setup, supported widths and themes | Create once, edit saved DRAFT details/preferences, test Back and Forward, and reload from the edit screen. Confirm the server restores setup and preserves saved changes. With an unverified email or backend activation error, follow the inline guidance and retry/reconcile. Activation precedes the private preview and Cuenta; account actions still confirm and return focus on cancel. |

## Initial profile creation footer

Web base `c8b9d45`. Reviewed Android `development` at `97827fb`, including [CreateProfileScreen](../../reals-app/app/src/main/java/com/reals/app/ui/profile/CreateProfileScreen.kt), its country and preference controls, [DeleteAccountSection](../../reals-app/app/src/main/java/com/reals/app/ui/profile/DeleteAccountSection.kt), and the Ready → Missing routing and create ownership in [RealsApp](../../reals-app/app/src/main/java/com/reals/app/ui/root/RealsApp.kt) and [ProfileOperationHandler](../../reals-app/app/src/main/java/com/reals/app/ui/root/ProfileOperationHandler.kt). Reviewed Android validation, repository and account-dialog tests, the screenshot gallery (including the collapsed Cuenta card in [2.jpeg](../../reals-app/docs/assets/2.jpeg)), and the [profile API contract](../../reals-backend/docs/commons/openapi.yaml#L499). The gallery does not depict initial creation.

| Behavior | Before → after | Evidence and remaining differences |
| --- | --- | --- |
| Footer order and feedback | **PARTIAL → COMPLETE** for distance → validation/API feedback → create, with a single API alert and its status action in the footer. | [ProfileForm](../src/onboarding/ProfileForm.tsx), [Onboarding](../src/onboarding/Onboarding.tsx) and focused tests verify DOM order, field descriptions, first-invalid focus, and pending/disabled states. Web uses semantic alerts and can retain distinct local validation and API recovery feedback together. |
| Pending, empty, and recovery states | **PARTIAL → COMPLETE** for tested creation and status-check paths. | Web retains its existing country loading, draft, and confirmed profile transitions. Web checks server state after the POST and exposes a read-only recovery action when a write cannot be confirmed. |
| Cuenta and navigation | **COMPLETE** for the collapsed card after the form and confirmed sign-out/recoverable deletion. **PLATFORM-LIMITED** for Compose scrolling and Android system Back. | [AccountSection](../src/home/AccountSection.tsx) uses the existing browser expansion and modal dialogs. Tests cover cancel, focus return, confirm, and no account write on cancel. |
| Styling, input controls, gestures and responsive layout | **PARTIAL** overall. | Existing Web field groups, theme tokens, single/two-column breakpoints, explicit initial choices, native date/country controls and preference interactions carry forward. Footer order applies at both breakpoints. Live mobile/desktop, screen-reader and Android rendering remain unverified. |

| Mutation or response path | Invariant |
| --- | --- |
| Client validation, POST, definitive rejection | Validation focuses the first invalid field and sends no request. One owned foreground operation may write. A definitive rejection with confirmed absence keeps the draft editable and shows one backend alert. |
| Uncertain POST or failed reconciliation | Network loss, malformed or inconsistent responses, conflict with no confirmed profile, and failed post-write reads keep creation disabled. Consultar estado only reads. A confirmed profile retires the creation form. |
| Resume and explicit recovery | Silent reads retain the same draft and focus. A background 404 cannot release the creation gate. A foreground check can supersede a silent read and release the gate after confirmed absence. Repeated visibility events cannot interrupt a write. Failed reads retain the draft and inline recovery. See [resume review](resume-glitch.md). |
| Account actions, sign-out and identity replacement | The account dialog lock excludes a concurrent write or check. Abort and session ownership discard late responses, drafts and creation feedback from the previous account. |

Validation: `npm run test:focused -- src/onboarding/ProfileForm.test.tsx src/onboarding/Onboarding.test.tsx --maxWorkers=2` passed 159 tests. `npm run typecheck`, `npm run check:architecture` (88 modules, zero runtime cycles), and `npm run build` for both `dev` and `prod` with the CI fixture configuration passed. Vite reported the existing chunk-size advisory. Test requests use simulated HTTP and identity. The full test suite and live browser/device checks were outside this run.

## Post-creation setup and activation

Web task base `27635b1`. Android `development` `97827fb` references include [ProfileStatusScreen](../../reals-app/app/src/main/java/com/reals/app/ui/profile/ProfileStatusScreen.kt), [ProfilePhotosSection](../../reals-app/app/src/main/java/com/reals/app/ui/profile/ProfilePhotosSection.kt), [ProfileOperationHandler](../../reals-app/app/src/main/java/com/reals/app/ui/root/ProfileOperationHandler.kt), [ProfileReadPolicy](../../reals-app/app/src/main/java/com/reals/app/ui/root/ProfileReadPolicy.kt), and Android email, profile management, photo progress and resume tests. Backend `development` `18906a6` references include the [activation API](../../reals-backend/docs/commons/openapi.yaml#L534), [ProfileService](../../reals-backend/src/main/kotlin/com/reals/backend/service/ProfileService.kt) and [photo requirement messages](../../reals-backend/src/main/kotlin/com/reals/backend/service/photo/ProfilePhotoService.kt#L134).

| Behavior | Before → after | Evidence and differences |
| --- | --- | --- |
| Setup hierarchy and responsive styling | **PARTIAL → COMPLETE** for the requested Web order. | [Onboarding](../src/onboarding/Onboarding.tsx) shows distinct status copy, conditional email, expanded Fotos, optional questions where supported, details, preferences, private preview where supported, activation and collapsed Cuenta. Android nests verification and activation within Photos and presents its activation button for Draft. Web keeps the backend-supported Inactive activation flow. |
| Email, photo operations and activation errors | **PARTIAL → COMPLETE** for tested UI and recovery paths. | Firebase controls email visibility and refreshes the token. Web keeps photo operations and the backend's activation decision. Exact 409 photo message formats yield server-supplied counts. Unknown formats use Spanish fallback copy. Static authenticity status and local minimum-count guidance were removed. |
| Preview, questions, focus and navigation | **COMPLETE** for the tested supported-status entry and return flows. **PLATFORM-LIMITED** for Android system Back and dialog presentation. | Draft preview uses saved data, is private, and preserves History, focus, and parent drafts. Inactive does not support owner preview or profile questions under the existing policy. |

| Mutation or response path | Invariant |
| --- | --- |
| Verification and activation | Firebase resend/check cooldowns and fresh token remain in the session flow. A reload reporting unverified prevents the POST. The owned foreground operation excludes overlapping writes and respects crop, account and nested navigation locks. |
| Definitive rejection / confirmed activation | Show one action-scoped alert and leave the confirmed profile authoritative. A confirmed active profile exits setup even when the activation response was lost. |
| Uncertain write / failed read | Network, malformed or inconsistent responses, server failures and failed reconciliation retain a blocked activation lane. Consultar estado performs a read. A silent refresh with a non-active profile cannot unlock another POST. |
| Resume, supersession and identity | Same-owner silent reads retain DOM, focus and expansion, while the explicit check may abort and supersede a delayed read. Sign-out or account replacement aborts pending work and drops the previous result. See [resume review](resume-glitch.md). |

Validation: `npm run test:focused -- src/onboarding/Onboarding.test.tsx src/onboarding/contracts.test.ts src/onboarding/ProfileForm.test.tsx --maxWorkers=2` passed 219 tests. The subsequent `npm run test:focused -- src/onboarding/Onboarding.test.tsx -t 'retains failed activation recovery' --maxWorkers=1` passed the added failure/identity regression. `npm run typecheck`, `npm run check:architecture` (88 modules, zero runtime cycles), and `npm run build` for both `dev` and `prod` with synthetic CI settings passed. The existing Vite chunk-size advisory remains. Headless Chrome checked 390×844 and 1440×900 in light and dark with simulated verified/unverified Firebase identities and a simulated 409. Section order, primary button width, inline error placement, and absence of horizontal overflow passed. Android pixel parity, a physical device, assistive technology and live DEV activation/photo analysis were outside the run.

### W7-R — ACTIVE→DRAFT navigation and setup activation (BUG-08, supersedes W7)

Web base `96169f3`. Physical QA rejected W7: activation does not belong in «Datos y preferencias», and a profile that leaves ACTIVE must leave ACTIVE management. W7's editor activation, its «Guardá los cambios…» gate, the synchronous dirty record and the editor's email-verification link were removed. Kept from W7: a top-level Home replaces a retired `setup-details` entry after activation.

| Behavior | Status | Evidence and differences |
| --- | --- | --- |
| Confirmed ACTIVE→DRAFT/INACTIVE | **COMPLETE** (simulated browser). | [App](../src/App.tsx) keeps Home mounted for a non-ACTIVE profile only while a Home surface or chat still blocks navigation (pending write, crop, uncertain result). Without that block, it renders setup. [Onboarding](../src/onboarding/Onboarding.tsx) then retires any ACTIVE-management trail in place through `retireToHome` in [useHomeNavigation](../src/home/useHomeNavigation.ts). This applies after photo, profile, preference and delete writes and resume reads, with no new entry or bootstrap. Status comes only from backend responses. |
| Home revalidation finds DRAFT/INACTIVE | **COMPLETE** (simulated browser). | A settled, unblocked Home read with no open chat, restoration or automatic First Chat installs the confirmed status, so App shows setup without «Completar perfil». Interactions stay available through the setup's nested Home. A nested Home never hosts ACTIVE-management surfaces. |
| Activation placement | **COMPLETE**. | The setup surface has the only activation section. The editor has forms and «Volver a fotos y activación» only. Activation uses the persisted profile: unsaved editor input neither blocks activation nor is submitted. Email verification, the owned request lane, crop/account/nested locks, uncertainty recovery, «Consultar estado» and lost-success reconciliation are unchanged. |
| Dirty-state consistency | **COMPLETE** (unit). | [ProfileForm](../src/onboarding/ProfileForm.tsx) reported raw differences as dirty while «Guardar cambios» compared normalized, order-independent values. A reordered gender selection or padded text could block Admin navigation (and W7 activation) while Save stayed disabled. Edit modes now use one comparison for both. Compatible refresh merges equivalent drafts, and creation keeps raw drafts. The developer's exact input was not reproduced. |
| Back/Forward and reload | **COMPLETE** (simulated browser). | After a transition, Back/Forward stay on the setup surface. After activation, Forward does not reopen the editor. Reload starts a new history owner, so earlier entries map to the setup surface. An unchanged-status refresh keeps an open DRAFT editor. |

Invariants: one owner per mutation completes reconciliation before Home is unmounted. Retirement replaces the current entry and never pushes. Ordinary refresh with the same status never redirects. Identity replacement and sign-out still drop late responses. Tests: `Onboarding.test.tsx` (photo replacement, uncertain write, Home revalidation, resume trail, reload, editor without activation, unsaved edits, unchanged refresh, unverified, rejected/uncertain, lost success, sign-out, INACTIVE), `Home.test.tsx`, `ProfileForm.test.tsx`, `useHomeNavigation.test.tsx`. Open chats defer the transition by design. No test opens a chat during a status change. Physical-device validation remains pending.

### BUG-09 — Setup header alignment

«Volver a fotos y activación» lacked the `.profile-setup` header rule, so it moved left when it wrapped. Both setup headers now share `.setup-heading` in [onboarding.css](../src/onboarding/onboarding.css) (`h2` margin 0, button `margin-inline-start: auto`). Other `.home-heading` rules are unchanged. **Pending physical QA:** narrow portrait (wrapped button stays right-aligned), landscape, 200% zoom without overflow or clipping.

### BUG-10 — Crop confirmation width while processing

The crop confirm button grew when its label switched to «Procesando…» and could wrap to another row. [CropDialog](../src/onboarding/CropDialog.tsx) now renders both labels in one grid cell, hiding the inactive one with `visibility: hidden` and `aria-hidden`. The button is always as wide as the longer label, with the same node and row before and during processing. Decode, crop, upload and lifecycle are unchanged. jsdom verifies the DOM, labels and duplicate prevention, not geometry. **Pending physical QA:** narrow portrait, landscape, increased text size/zoom. «Procesando…» must appear in the same place without moving to another row or out of view.

## Email verification recovery

Reviewed Android [SessionCoordinator](../../reals-app/app/src/main/java/com/reals/app/ui/root/SessionCoordinator.kt), [FirebaseAuthRepository](../../reals-app/app/src/main/java/com/reals/app/data/repository/FirebaseAuthRepository.kt), and [ProfileOperationHandler](../../reals-app/app/src/main/java/com/reals/app/ui/root/ProfileOperationHandler.kt) at `97827fb`. Android attempts delivery on signup and then provisions the session. Resend and check remain explicit, session-owned actions.

| Path | Before → after | Invariant / evidence |
| --- | --- | --- |
| Signup delivery and backend bootstrap | **PARTIAL → COMPLETE** for recoverable failure and retry. | [SessionController](../src/auth/session.ts) attempts delivery once during explicit signup. Transient delivery errors let bootstrap continue and leave a safe message in creation, then near verification controls. Retrying bootstrap never repeats the send. Terminal Firebase errors retain the existing session recovery. |
| Resend and check | **PARTIAL → COMPLETE** for tested feedback and guards. | [Onboarding](../src/onboarding/Onboarding.tsx) displays mapped Firebase errors inline. Success follows confirmed delivery. Firebase rate-limit responses apply the existing local action windows. Checking uses reload and forced token refresh. If token refresh fails after reload, activation stays gated and the check remains available. |
| Resume, overlapping actions and identity | **COMPLETE** for tested Web ownership paths. | The existing foreground lock excludes overlapping actions. A silent refresh preserves the mounted controls. Session generation and abort checks reject stale results, including before refreshing an old identity's token. Android controls use Compose and Web uses semantic alert/status regions. |

Validation: `npm run test:focused -- src/App.test.tsx src/onboarding/Onboarding.test.tsx --maxWorkers=2` passed 209 tests. `npm run typecheck`, `npm run check:architecture` (88 modules, zero runtime cycles), and `npm run build` for both `dev` and `prod` with synthetic CI settings passed. Tests simulate Firebase and backend responses. Live email delivery and inbox verification remain unverified.

## Web environment configuration

Audited Android's [flavor and dependency isolation](../../reals-app/app/build.gradle.kts), [App Check installers by source set](../../reals-app/docs/local-development.md#firebase-app-check), and the [backend API contract](../../reals-backend/docs/commons/api.md). This change concerns build configuration and request destinations. Existing visual, navigation, accessibility, lifecycle and session parity is tracked in the relevant product sections below.

| Behavior | Before → after | Web evidence and remaining differences |
| --- | --- | --- |
| Explicit environment, backend and Firebase selection | MISSING → COMPLETE for configuration and routing | [Environment resolver](../src/config/environment.ts), [Vite build validation](../vite.config.ts) and [ApiClient](../src/auth/api.ts). Focused tests cover local proxy paths, normalized remote URLs, missing settings and invalid combinations. Synthetic `dev` and `prod` builds pass. Real Railway HTTPS and CORS remain unverified. |
| Attestation in remote environments | PARTIAL → COMPLETE for provider selection, PLATFORM-LIMITED for Android's Play Integrity | Android remote release flavors use Play Integrity and remote debug flavors use the Android SDK debug provider. [Web App Check](../src/auth/appCheck.ts) uses Enterprise in both remote environments regardless of Vite mode. SDK mocks verify provider selection and debug suppression. Live Enterprise attestation and backend acceptance remain unverified. |
| Local development and local verification | COMPLETE → COMPLETE for Web policy | Android disables App Check in its local flavor. Web retains its opt-in loopback SDK debug provider and locally gated email verification. Focused ADB and Firebase persistence tests passed. Desktop Chromium sent a real request through Vite to a loopback HTTP fixture. The compiled development bundle rendered the login form at desktop and mobile widths with external requests blocked. Physical ADB and real Firebase verification remain unverified. |

| Path | Invariant |
| --- | --- |
| Build and app initialization | An invalid environment or destination fails before normal API use. Remote flags cannot enable local verification or debug. Firebase projects and host registrations remain deployment inputs. |
| Client creation, cloning and retry | The client captures a single destination. Ownership and App Check clones preserve it. Every attempt uses the same origin and existing authorization, abort, cache and error rules. |
| Response, sign-out and resume | Destination selection adds no asynchronous work, timers or mutable session state. Existing response installation, tab ownership, session identity and cancellation paths continue to apply. |

## Browser URL validation hardening — 2026-11-12

Scoped audit against main `531f277`: Android `src/prod/res/xml/network_security_config.xml` forbids cleartext; local permits localhost, 127.0.0.1 and emulator 10.0.2.2. Inspected `ProfilePhotoImageRequests.kt` and `ProfilePhotoUrlHelpersTest.kt` (signed URLs remain unchanged), `LegalMappers.kt` / `LegalMappersTest.kt` / `LegalRequirementsScreen.kt` (backend URL passed to external URI handler), and `ChatAudioPlaybackController.kt` (URL passed to playback). Backend commons API photo/audio contracts require fresh read URLs and no client persistence. No Android or backend changes.

| Relevant behavior | Before → after / Web locations | Evidence / remaining differences |
| --- | --- | --- |
| Production transport; local media | PARTIAL → COMPLETE for tested URL boundaries: shared `browserUrl.ts`, onboarding `safeUrl`, chat `parseMessage`, admin `mediaUrl` require HTTPS, allowing HTTP only in development on localhost/127.0.0.1. | `browserUrl.test.ts` covers photos, legal, chat and admin. Android emulator-only 10.0.2.2 is intentionally excluded from the documented browser/ADB workflow. Actual deployed transport remains unverified. |
| Signed URLs | COMPLETE → COMPLETE: preserve original paths/query strings exactly, without URL serialization. | Complex signed HTTPS and MinIO HTTP strings tested across all four boundaries. No real storage signature/deployment test claimed. |
| Rejected input / recovery | PARTIAL → COMPLETE within this scope: reject malformed, relative, unsupported-scheme and credential-bearing URLs before consumption; retain existing invalid-response errors and admin media omission. | Focused contract and existing onboarding/chat/admin tests; no new retry or lifecycle policy. |
| Visual structure; gestures/animation; navigation/Back; loading/disabled/empty states; focus/keyboard/accessibility/scroll; mobile/desktop layout; timers/polling/background and backend actions | Existing parity classifications unchanged: no presentation, navigation, state mutation, resource ownership or request-ordering changes. | Browser checks and screenshot comparison not repeated for this pure URL boundary change; wider gaps remain in their existing entries below. Legal opener/referrer and media referrer protections unchanged. |

## Preventive modularity refactor — 2026-11-12

Scope: composition only, based on Web `7ccf106`; no Android/backend changes.
Android references inspected: `ui/matchmaking/MatchmakingHomeScreen.kt`,
`ui/profile/CreateProfileScreen.kt`, `ui/root/HomeProfileRoutingRules.kt`,
`ProfileEntryCoordinator.kt`, `RealsRootUiState.kt`, and profile-routing/system-Back
tests. This was a bounded preservation comparison, not a new full-product audit.

| Behavior | Parity / refactor result | Evidence / remaining differences |
| --- | --- | --- |
| Home, profile/preferences structure, loading/error states, scrolling/focus, mobile/desktop | **COMPLETE** for preservation of existing Web behavior; DOM/CSS unchanged. `App.tsx` and `Home.tsx` supply the stable Home component to `Onboarding.tsx`. | Existing Home/Onboarding tests; Chromium `navigation-flicker-smoke.mjs` and `home-navigation-polish.mjs` passed at 390×844 and 1440×900, including retained form DOM, error/revisit states and notification focus. No claim of new pixel parity. |
| Navigation/Back, retained lifecycle and active-chat return | **COMPLETE** for preservation of existing Web behavior; no new component boundary, state owner, key or effect. | Browser Back/Forward, nested notification return, automatic First Chat entry and terminal return to the same Home passed; existing tests cover guards, stale responses, profile writes and resume. |
| DRAFT interactions and profile completion | **PARTIAL**, unchanged: Android `ProfileEntryCoordinator` can route DRAFT operational interactions directly to Home; Web retains its existing setup checkpoint and nested Home. | Onboarding tests include shared history ownership, auxiliary Home failure, authoritative retry and stale sign-out responses. This architectural change does not close existing product parity gaps. |
| Gestures, animations, keyboard/assistive technology, backend/session behavior | Existing statuses below remain unchanged. No handlers, requests, timers, polling or auth initialization changed. | Full Vitest: **1162/1162**, 49 files (`npm test -- --maxWorkers=2`). Typecheck, build, dependency check (60 modules / zero cycles), and diff whitespace checks passed. Browser fixtures simulate API/auth; real OAuth, backend and physical-device validation were not run. |

Focused validation: `npm run test:focused -- src/home/Home.test.tsx src/onboarding/Onboarding.test.tsx src/App.test.tsx` (**234/234**) and `npm run test:focused -- tools/check-cycles.test.mjs` (**4/4**). Browser commands: `node tools/navigation-flicker-smoke.mjs` and `node tools/home-navigation-polish.mjs`, with Vite on port 5174. Standalone `npm run typecheck`, `npm run build`, `npm run check:architecture`, and `git diff --check` passed. Main JS before/after: **564.70 / 564.74 kB**, gzip **170.44 / 170.13 kB**; effectively unchanged. The existing 500 kB warning remains visible. See [composition invariants and guard policy](frontend-architecture.md).

Audit date: 2026-11-08 UTC (2026-11-07 Argentina). Android reference HEAD: `565e7d9`; Web task base: `b293e86` on `fix/first-chat-lifecycle`, initially clean. Android and backend were read only. The reference screenshot [4.jpeg](../../reals-app/docs/assets/4.jpeg) was inspected directly. Source, not a screenshot alone, specifies invisible states and interactions. Android tests were inspected, not executed.

## Permanent migration methodology

1. Read the complete Android entry point and trace delegated composables, modifiers, coordinators, callbacks, domain presentation helpers, lifecycle owners and resource cleanup. Record reference revision and screenshots.
2. Inventory all visible states and transitions, gestures, animation, accessibility, pending/failure paths, navigation and tests. Include behavior hidden behind conditions.
3. Compare actual Web behavior, source and tests. A matching endpoint or button is insufficient. Keep separate visual, interaction and lifecycle findings.
4. Implement Android behavior by default. Adapt density, viewport, keyboard, pointer and browser media capabilities only with an explicit reason. Backend contracts remain authoritative if Android locally predicts a business transition.
5. Test the corresponding behavior, including cancellation, obsolete work, negative cases and real browser event arbitration. Distinguish jsdom, browser emulation and physical devices.
6. Update this matrix and document justified differences and outstanding work before delivery. New migrations must repeat the process rather than inherit an assumption of completeness.

Status: **COMPLETE** means the narrowly described behavior is implemented and covered; **PARTIAL** means differences remain; **MISSING** means absent; **PLATFORM-LIMITED** means browser capability constrains parity. Rows describing a whole flow remain PARTIAL when any material state or visual treatment differs.

Android source paths below are relative to `../reals-app/app/src/main/java/com/reals/app/`. Android test names refer to `app/src/test/java/com/reals/app/`; Web tests are in `src/`. Shared sources can contain Second Chat behavior; that behavior is explicitly outside this migration.

## Parity matrix after this change

| Feature / Android source | Expected Android user behavior | Web implementation and status | Tests / adaptation |
| --- | --- | --- | --- |
| Header, approval, overflow — `ui/chat/ChatChrome.kt`: `ChatHeader`, `FirstChatApprovalAction`, `ChatOverflowMenu`; `ui/root/RealsApp.kt` | Small phase, large partner name, diamond divider and approval diamond; cohesive menu, conditional options. | **PARTIAL**: dedicated shell, prominent approval, cohesive keyboard menu exist. Divider/approval diamonds, exact spacing and copy differ. Web follows Android's mutual exit, rejection, safety and block options. Decisions submit directly. Mutual exit, safety and block retain confirmations. No photos. | Web `FirstChat.test.tsx`, `home/Home.test.tsx`. Browser toggle verified in prior change. Chromium and WebKit exercise the mutual exit dialog. |
| Guidance — `FirstChatPanels.kt`: `firstChatGuidancePanelState`, `FirstChatGuidancePanel`; `ChatScreen.kt` | Ordinal plus question in compact card; next chevron or Complete only when available, waiting copy, dismiss after requesting/completing, keyed by chat/question. Hidden in decision-only. | **PARTIAL**: immutable question swipe implemented; authoritative next/waiting/completed state retained. Web now uses a compact ordinal/question card and a 56 by 48px chevron only for permitted next progression; COMPLETE has a distinct labelled control. Transient busy controls disable; waiting/completed state remains visible. Explanatory paragraphs were removed and guidance remains hidden in decision-only. Completed-panel dismissal now survives restoration for the most recent 32 dismissed conversations per account. | Android `FirstChatGuidancePanelStateTest`; Web `FirstChat.test.tsx`. No local progress simulation. |
| Message layout/grouping — `ChatChrome.kt`: `MessageList`, `MessageBubbleCard`, `MessageTextWithTimestamp`; `ui/root/ChatMessageCollection.kt` | Sorted `(sentAt,id)`, individual asymmetrical bubbles, inline timestamps, no repeated sender headings; lazy list, arrival slide (10dp/170ms), empty-state copy. Incoming runs determine reaction eligibility, not merged bubbles. | **PARTIAL**: sorted separate bubbles, incoming/outgoing colors, external lane; removed repeated sender headings and compacted padding. Web uses block timestamps, symmetric corners, no arrival animation or Android empty state, maximum 560px versus Android 340dp. | Android `ChatMessageTextPresentationTest`, `ChatMessageCollectionTest`; Web `contracts.test.ts`, `FirstChat.test.tsx`. Wide desktop reading limit is intentional; virtualized history remains deferred. |
| Swipe reply — `ChatChrome.kt`: `replySwipeTarget`, `resistedReplySwipeOffset`; `ChatReplyPresentation.kt` | Right drag question or confirmed incoming TEXT/AUDIO; 60dp threshold at release, cap 150dp, 20% resistance above 60; cancellation never selects; own/unsupported messages cannot be cited. | **COMPLETE** for target eligibility, threshold, resistance and one selection per gesture. `ReplySwipe.tsx` supplies pointer capture and 180ms snap-back (Android resets offset immediately). No permanent visible reply buttons. | Android `ChatReplyPresentationTest`; Web `ReplySwipe.test.tsx`, `FirstChat.test.tsx`, browser script. 60 CSS px substitutes dp. Native `pan-y pinch-zoom`, 8px slop and horizontal dominance protect scroll. Right drags start on text or padding. Native double-click, left drag and Shift-drag preserve mouse text selection; the target tooltip explains Shift-drag. |
| Accessible reply — modifier custom semantics action `Responder` | TalkBack can reply without dragging. | **PLATFORM-LIMITED**: focus-only native button accessible to screen readers and Tab/Enter/Space; appears when keyboard focused, not in every bubble at rest. Touch assistive technology may expose it via its virtual cursor. | Web gesture tests and actual Chrome Enter. Physical TalkBack/VoiceOver testing remains required; no claim of identical accessibility rotor semantics. |
| Reply preview / clear — `ChatReplyPresentation.kt`, `ChatChrome.kt`: `ComposerReplyPreview`, `InlineReplyQuote` | Question or sender label; shallow target content, audio label; composer preview two lines with accent and close icon; saveable reply per chat, clear on accepted send. | **PARTIAL**: immutable IDs and validated optional quoted sender/type metadata are retained. History and composer share labelled two-line citations, including audio duration (m:ss) when available from the target or backend reply metadata; the preview is structurally above input, with accent and close SVG. Unknown author uses neutral Respuesta, as explicitly requested, rather than Android's partner fallback. Clear retains text; exact reply/file confirmation clears only matching payloads. Saveable recreation remains absent. | Android `ChatReplyPresentationTest`; Web `ReplyQuote.test.tsx`, parser, text/audio and direct-target tests. No nested quote payloads or inferred authors. |
| Hearts — `ChatChrome.kt`: `chatMessageReactionPresentation`, `IncomingMessageBubbleLayout`, `HeartReactionChip`, `PassiveReceivedHeartBadge`; `ui/root/ChatMessageActionHandler.kt` | 48dp external incoming lane, bottom aligned +4dp; eligible outline, pending/confirmed filled non-clickable heart; own received badge below bubble, 150ms scale feedback. TEXT/AUDIO share presentation. | **PARTIAL**: external 48px lane, outline, confirmed filled animated heart and passive own badge implemented. Web keeps pending outline with busy/disabled semantics until confirmed (avoids falsely claiming success). Reserved badge extent avoids geometry jumps. Web serializes all mutations; Android tracks pending IDs independently. Reaction-specific feedback suppresses the global loading row and presents errors without resizing the timeline; metadata alone never scrolls the list. | Android `ChatMessageReactionPresentationTest`, `ChatMessageActionHandlerTest`; Web `FirstChat.test.tsx`, `ChatSession.test.ts`, browser script. Backend HEART is irreversible; no toggle/removal or optimistic persisted state. |
| Text composition/delivery — `ChatAudioComposer.kt`: `MessageComposer`, `messageComposerUiState`; `FirstChatCoordinator.kt`: `sendMessage`; `ChatMessageActionHandler.kt` | Compact input, mic/send icons, 1000 chars; accepted optimistic message, retry same logical send, authoritative acknowledgement and reconciliation. | **PARTIAL**: length, retained drafts, stable client ID, uncertain delivery protection, reply contract and post-write reload exist. Web now has the cohesive input/mic/send SVG tray, expanding textarea, desktop Enter and Shift+Enter, IME guards and contextual delivery errors. A conservative pointer/hover/key-code policy preserves touch multiline input without UA/width checks. Only one outstanding message is supported; Android's optimistic queue is not reproduced. | Android `ChatAudioComposerUiStateTest`, `FirstChatCoordinatorTest`, `FirstChatAsyncResultReconciliationTest`; Web `ChatSession.test.ts`, `FirstChat.test.tsx`. Do not rewrite messaging within gesture migration. |
| Audio capture — `ChatAudioComposer.kt`, `ChatAudioSession.kt`, `ChatAudioRecorderController.kt` | Permission, native MPEG4/AAC mono 44.1kHz/64kbps, limits, preview/delete/send, send while recording, progress bar, background cancellation and stale callback rejection. | **PLATFORM-LIMITED**: `AudioComposer.tsx`/`audio.ts` probe MP4/AAC, inspect actual bytes/duration/size, no transcoding; preview/delete/send and resource ownership retained. Both participant chats retain local capture and preview during transient read failures. Browser offline events gate new capture and upload immediately until an authoritative read succeeds. Confirmed history clears the matching send error during silent recovery. A duration-limit stop while offline prepares a draft for explicit send. Focused recorder and session tests simulate these transitions, silent polling, and overlapping manual recovery. Integrated mic, permission/checking, elapsed/max timer, recording progress, cancel/stop/direct send, validated preview/delete, exact-file confirmation and indeterminate upload/error/reconcile controls now exist. Text survives recording. No browser upload percentage or physical encoder compatibility is assumed; Chrome fragmented AAC is finalized into progressive M4A without changing sample/codec bytes; unchanged binary admission still rejects unsupported layouts. Recording uses one final segment to avoid native timeslice decode gaps. | Android recorder/composer tests; Web `AudioComposer.test.tsx`, `audio.test.ts`. Unsupported devices show explicit fallback. Native Chrome encoder output and playback are validated separately using WebAudio; physical microphone validation remains open. |
| Audio playback — `ChatAudioPlaybackController.kt`, `AudioPlaybackRow` | Single player, progress/time, pause/resume, fresh URL retry once on failure, release on background/dispose, stale generations rejected. | **PARTIAL** overall: persisted messages now use `MessageAudio.tsx`, an Android-style play/pause/loading/time/progress row with seek, ended/replay, actionable errors and one automatic URL renewal on network/unsupported-source errors. Playback requires native playing evidence, keeps a working source across signed-URL polling changes, and releases owned media on switching/background/unmount. Recorded-draft preview still uses browser-native controls; physical device validation remains open. | Android `ChatAudioPlaybackControllerTest`; Web `MessageAudio.test.tsx`, `AudioComposer.test.tsx`, audio reply integration and controlled HTTP 200/206/403 browser fixtures. Gesture excludes playback buttons/sliders. Browser playback UI is a justified platform adaptation; lifecycle gaps are not. |
| Scroll, keyboard and focus — `ChatChrome.kt`: `MessageList`, scroll helpers; `ChatScreen.kt` IME/bottom-bar measurement | Initial bottom, own send scrolls bottom even when reading old messages; incoming only scrolls near bottom, otherwise indicator; reactions/composer preserve bottom only when previously near bottom; message arrival does not focus input. | **PARTIAL**: independent timeline, existing indicator/near-bottom logic, VisualViewport and safe areas retained; an owned ResizeObserver preserves previous bottom anchoring for reply/input/audio/viewport size changes and leaves older-message reading positions alone. Reaction rows have fixed geometry and metadata changes do not scroll. Message busy/errors no longer insert header rows. Older-message reaction changes do not reset scroll. Web own-send-away behavior differs; no full native IME equivalence. | Android `ChatMessageScrollBehaviorTest`, `ChatReplyPresentationTest`; Web focus tests and real touch scroll script. Real keyboard/safe-area verification remains open. |
| Timers, expiry, inactivity — `ChatLifecycleUiState.kt`, `FirstChatCoordinator.kt`, `RealsRootViewModel.handleFirstChatLocalExpiry` | Last-minute reason-specific warning; Android dispatches local-expiry return Home/hide; decision-only ignores inactivity. | **PARTIAL**: server-offset countdown and controls lock, authoritative refresh/terminal handling retained. Validated absolute expiry returns Home immediately with provisional suppression. Web verifies inactivity because a counterpart message can extend the deadline. | Android `ChatLifecycleUiStateTest`, `FirstChatRulesTest`; Web `contracts.test.ts`, `ChatSession.test.ts`, Home terminal tests. Backend authoritative rule takes priority over Android's local route prediction. |
| Decision-only — `FirstChatInteractionPolicy.kt`, `FirstChatPanels.FirstChatDecisionOnlyPanel` | Pause composer and guidance; unresolved participant gets Approve / No aprobar together; persisted approval routes Home; safety/block stay available. | **COMPLETE** for the scoped partner-approved presentation: named decision card, equal-width filled Approve/outlined No aprobar, direct decision requests, no duplicate overflow rejection, hidden ordinary composer/guidance, readable history and retained safety/block. Own persisted decision reconciles to Home with existing suppression. Hidden composer ownership retains unsent drafts; an explicit audio-draft discard control resolves the existing audio-busy decision gate without uploading or silently losing the draft. Physical accessibility verification remains open. | Android `FirstChatInteractionPolicyTest`, coordinator tests; Web decision-only, session and Home tests. No business policy changes in this task. |
| Mutual/unilateral exits — `ChatChrome.TimedExitRequestCard`, `FirstChatCoordinator.runExitAction` | Mutual request pauses, advisory 20s response card, timeout refresh; accept/reject both close; coordinator also supports unilateral cancellation and reliability rules. | **COMPLETE** for tested mutual-exit presentation and controls. The createdAt-based response timer drives automatic resolution with bounded reconciliation. Web deliberately hides guidance, global countdown and all composition. Ordinary rejection uses the authoritative decision endpoint. | Android coordinator tests and `core/time/ChatExitTimeoutTest`; Web `ChatSession.test.ts`, `FirstChat.test.tsx`. No inferred penalty or closure from a timer. |
| Safety/block — `ChatSafetyDialogs.kt`, `ChatSafetyReportFormState.kt`, `ChatAudioSession.cleanupForSafetyAction`; root manual-block coordinator | Reason/details, optional permanent block explanation, confirmation; clean audio resources before form; independent block errors; details survive dialog recreation. | **PARTIAL**: calls/forms/confirmation and optional block retained. Web lacks explanatory reason descriptions and permanent-block copy, form saveability, pre-form recording cleanup and separate block error channel. | Android `ChatSafetyReportFormStateTest`, coordinator tests; Web safety payload/confirmation tests. Changing audio ownership during safety needs dedicated follow-up. |
| Lifecycle/navigation — `RealsApp.kt`, `RealsRootUiState.canRecoverFirstChatToHome`, `FirstChatCoordinator`, `HomeCoordinator`, `FirstChatRules` | Open pending active First Chat, no casual Home escape; return on actual persisted decision/terminal result, suppress stale activity; failed initial load may recover to Home when no chat loaded. | **PARTIAL**: active Back retention, suppression, terminal routing, identity ownership and disposal retained. Browser can navigate outside document/close tab; not a cancellation. Web has no initial-load recovery Home action; only retry. | Android coordinator/reconciliation/rules tests; Web `home/Home.test.tsx`, `hiddenFirstChats.test.ts`, `ChatSession.test.ts`. Browser cannot reproduce Android system Back exactly. |
| Loading, errors, retry, offline — `LoadingChatScreen`, `ApiErrorFeedbackCard`, coordinator refresh/error handling | Named loading surface; contextual errors; silent refresh preserves feedback; 2s polling while eligible, pause during audio work; retries reconcile snapshots. | **PARTIAL**: error-scoped retry, explicit network failures, 5s visible polling, online/resume refresh and serial/abort guards exist. Exit writes use local pending labels and share the session mutation lock. Android can preserve independently loaded messages/exits after partial failure. | Android `FirstChatCoordinatorTest`, `FirstChatAsyncResultReconciliationTest`; Web `ChatSession.test.ts`, Home network tests. Do not blindly retry mutations. |
| Unanswered suggestion — `FirstChatUnansweredSuggestionState.kt`, `FirstChatPanels.FirstChatUnansweredSuggestionCard`, dismissal store | After first unanswered own message: 30s with no previous incoming, otherwise 3min; suggest consensual exit, dismiss per user/chat/period; no local cancellation. | **MISSING**: no suggestion or scoped dismissal storage. | Android `FirstChatUnansweredSuggestionStateTest`, preference-store tests, reconciliation tests. Implement only as advisory presentation using confirmed messages/server clock. |
| Plain First Chat text — `ChatChrome.chatMessageTextPresentation`, `SelectableMessageText` | Safe selectable text, no telephone links during First Chat. | **COMPLETE** for this narrow requirement: React text, no raw HTML or telephone linkification; mouse text selection retained. | Android `ChatMessageTextPresentationTest`; Web safe-text regression and gesture text-selection test. Second Chat linkification is outside scope. |

## Further findings and recommended work

| Gap / expected behavior | Recommendation | Complexity / regression risk |
| --- | --- | --- |
| Guidance keyed dismissal | Add dismissal keyed by chat/question while retaining the compact conditional controls and backend state; test remounts. | Small–medium / low–medium; must not hide a new question or invent progression. |
| Decision-only layout and loading/initial failure recovery | Use Android decision panel and composer visibility policy; distinguish uninitialized failure from a valid active conversation before offering recovery navigation. | Medium / medium–high navigation risk; requires explicit lifecycle regressions. |
| Reply draft recreation | Labelled citations and validated metadata are implemented. Assess safe draft persistence across browser recreation separately. | Medium / medium, affects parser/contracts and privacy of persisted drafts. |
| Remaining audio platform/playback gaps | Integrated recorder flow is implemented. Evaluate compatible browser encoders without weakening byte gates; consider bounded one-time URL renewal and safe safety-action cleanup in a dedicated follow-up. Native playback controls remain an adaptation. | Medium?large / high where codecs or ownership change. |
| Delivery queue/partial reads/versioned snapshots | Compare coordinator and async reconciliation tests before changing Web serialization or optimistic queue. Preserve acknowledged sends when refresh fails and enforce identity/version ordering. | Large / high, not a UI cleanup. |
| Scroll/empty-state/arrival details | Add own-send-away bottom behavior, native keyboard checks, empty copy, shape/timestamp and baseline-aware arrival animations; never animate all history on load. | Medium / medium scroll/focus risk. |
| Unanswered suggestion | Add advisory state and account/chat/period-scoped dismissal with authoritative server clock and confirmed-message identity. | Medium / medium; no automatic exit or penalty inference. |
| Exit countdown/retry and safety detail copy | Port advisory countdown plus owned bounded retry; complete reason descriptions and permanent-block copy; retain server closure truth. | Medium / medium–high if retry/cleanup behavior changes. |

No Visual Review, Second Chat, backend or Android changes were made. The later First Chat exit revision removed the redundant unilateral menu entry. Exact visual identity is not claimed for the whole screen.

## Mutation and resource review for this implementation

| Path | Invariant / response installation |
| --- | --- |
| Pointer down/move/up | One pointer owner, horizontal lock after slop, raw distance capped at 150; select only at release >=60. Clear ownership before invoking callback; duplicate release cannot select again. No deferred reply callback. |
| Vertical/left/tap/cancel/lost capture | No reply, reset transform. `touch-action:pan-y pinch-zoom` leaves vertical scrolling to browser. Interactive children and Shift-drag mouse selection are excluded; ordinary text is a valid swipe target. |
| Eligibility/question/identity/unmount | Disable cancels gesture, question instance key remounts target, message identity keys stable; capture is acquired on down, child capture-loss events are ignored, and the captured element is released using its owner reference even after ref detaches. Native capture handles release outside target. No global listeners or gesture timers. |
| Reply installation/clear/send | Existing `beginReply` selects immutable ID and direct preview and focuses composer only after intentional action. Submission validation/confirmation and uncertain-send safeguards unchanged. |
| Heart click/pending/completion | Ref synchronously rejects duplicate clicks; pending controls disabled, confirmed response alone fills heart. Existing ChatSession write lock, errors, canonical merge, reload, serial and lifetime cancellation remain authoritative. No new API or optimistic reaction truth. |
| Unmount during heart request | Local generation rejects obsolete pending-state completion; session owns request cancellation and response rejection. No unmounted component installs response state. |
| Reaction/reply geometry | Fixed 48px lane and reserved outgoing badge space; reaction metadata never sets scrollTop; only reply-composer changes preserve bottom when previously near bottom. No new-message indication or focus from a reaction update. |

## Initial migration validation record

Automated behavior: `ReplySwipe.test.tsx` covers threshold/resistance/cap, mouse/touch/pen, tap/left/vertical/diagonal, cancellation/lost capture, disabled/unmount, keyboard alternative and text/audio exclusions under StrictMode. `FirstChat.test.tsx` covers immutable question and audio-message targets, existing text replies, external hearts, passive own badge, duplicate/pending/confirmed state and prior menu flows. Existing ChatSession, audio and Home suppression tests remain regression coverage.

Real browser: `node tools/first-chat-interactions.mjs` (run Vite on `127.0.0.1:5174`) drives headless Chrome with native CDP touch/mouse/key events under StrictMode at 390×844 and 1440×900. Checks incomplete/cancelled/completed swipes, question/message selection, own-message exclusion, keyboard activation, external lane/duplicate protection, real vertical touch scrolling, old-message scroll preservation and horizontal overflow. Synthetic fixtures make no backend calls. Screenshots: `artifacts/first-chat-interactions/`.

Physical Android Chrome/iOS keyboard, touch-capable desktop hardware, pen hardware, screen-reader gestures and actual recording/playback remain unverified. Browser emulation is not real-device verification. Android instrumentation discovery found `VisualApprovalActionsAccessibilityTest`, which exercises Visual Review controls, not First Chat gestures; no existing First Chat gesture instrumentation was found in that folder. Unit test existence is not evidence of rendered gesture parity.

Final commands/results:

- `npm run typecheck`: passed.
- `npm test -- src/chat/ReplySwipe.test.tsx src/chat/FirstChat.test.tsx src/chat/ChatSession.test.ts src/chat/AudioComposer.test.tsx src/home/Home.test.tsx`: 159 passed across five files.
- `npm test`: 598 passed across 26 files; no failures.
- `npm run build`: passed, including TypeScript check.
- `node tools/first-chat-interactions.mjs`: passed native browser interaction checks described above.
- `git diff --check`: passed; changed Spanish strings scanned for encoding damage.

Diff scope: FirstChat presentation/tests/CSS; new ReplySwipe and ReactionLane components plus gesture tests; browser interaction script and four synthetic screenshots; this audit and a permanent methodology link in AGENTS.md. ChatSession, contracts, audio implementation, Home and ADB recovery were not modified. No new dependencies, commits, pushes or deployment.


## Focused correction: reaction geometry and realistic swipe starts

Web base `6d0d4a1`, initially clean. Re-read Android `ChatChrome.replySwipeTarget`, reaction/scroll helpers, `FirstChatPanels`, `ChatReplyPresentation`, corresponding reply/scroll unit tests and backend HEART/reply contracts. Android accepts drags on content, not just padding, and does not scroll on given-heart metadata when lane geometry is unchanged. Existing screenshots/source from the audit remain canonical. No unrelated parity gap was implemented.

Confirmed causes reproduced in isolated Chrome fixtures before application edits:

- The global busy status entered normal flow during HEART writes. At 390px the timeline moved down 30px and shrank from 422 to 392px; at 1440px it moved 32px and shrank from 492 to 460px. Errors in normal flow added further displacement (130px mobile / 84px desktop relative to baseline).
- The metadata-dependent layout effect forced a reader 30px from the bottom to the absolute bottom after success. Bubble dimensions themselves stayed constant; their anchoring/available viewport changed.
- The mouse text-element exclusion rejected legitimate starts. Late capture also missed a quick move outside a short bubble. Touch implicitly captured the text child; its bubbling `lostpointercapture` during transfer reset the wrapper's active gesture. Pointer traces distinguish this from a genuine `pointercancel`.
- Reply selection used only the last move's distance. A release at 90px after the last delivered move at 18px failed. Browser event coalescing on physical devices remains a possible trigger, not a verified device-specific cause.

Fixes and invariants:

| Path | Correction / retained invariant |
| --- | --- |
| Reaction pending / error / recovery | `ChatSession.reactionFeedback` is presentation metadata installed atomically with existing busy/error fields. Locks, canonical PUT response, post-write server reconciliation, abort/serial guards and retry semantics remain unchanged. Suppress the global status for both pending and error reconciliation; keep contextual errors/retry in an absolute overlay, outside timeline flow. Explicit successful refresh clears the feedback. No mutation replay was added. |
| Reaction success / existing metadata | Remove reaction metadata from the scroll effect. Fixed incoming lane and reserved outgoing badge extent remain unchanged; no sorting or backend-contract changes. ReactionLane retains pending/duplicate ownership. |
| Down / fast move / release | Capture on down for eligible non-interactive content; accept text starts. Keep 60px threshold, 150px cap and 20% resistance. Sample the release endpoint without reviving rejected vertical/cancelled gestures. Clear ownership before one callback. |
| Capture transfer / cancellation / cleanup | Ignore child capture-loss notifications; genuine owner loss/cancel still clears the gesture without selecting. Release owned capture on disable/unmount, including StrictMode cleanup. No gesture timer or document listener added. |
| Selection / scrolling / accessibility | Native pan-y/pinch-zoom retained; vertical intent cancels reply. Mouse double-click, left-drag and Shift-drag support native selection; ordinary right-drag replies. Audio/buttons/links remain excluded. Focus-only keyboard alternative remains available. |

Browser regression script now starts at visible text ranges (short and multiline messages, guided question) and bubble padding, not only wrapper corners. At both 390?844 and 1440?900 it tests touch/mouse ? fast/slow: 32 successful gesture combinations, each with exactly one reply selection and visible displacement, plus release-endpoint, insufficient/cancelled gestures, native vertical scrolling, Enter/Space, Shift-drag and double-click selection. It uses an isolated Chrome profile and dynamically allocated debug port, never the developer's authenticated chat. Three scroll positions (bottom, 30px from bottom, older content) ? success/failure ? two viewports cover 12 reaction scenarios with duplicate clicks, pending, reconciliation and recovery. Assertions compare scrollTop, scrollHeight, client height, timeline top and every bubble rectangle. Baseline and corrected measurements: [before](../artifacts/first-chat-interactions/regression-before.json), [after](../artifacts/first-chat-interactions/regression-after.json). Error-overlay screenshots are stored alongside them.

The old browser check passed because it dragged wrapper padding and checked scrollTop after completion without measuring pending layout. It was insufficient evidence for text-start reliability or stable reaction anchoring. Physical hardware, browser-specific coalescing, mobile keyboard and screen-reader gesture verification remain outstanding.

Correction validation results:

- `npm test -- src/chat/ReplySwipe.test.tsx src/chat/FirstChat.test.tsx src/chat/ChatSession.test.ts src/chat/AudioComposer.test.tsx src/home/Home.test.tsx`: 169 passed. Updated UI tests also hold failed-reaction reconciliation open to check that errors do not reinsert the global busy row.
- `npm test`: final run 608 passed / 26 files. First run had 607 passed and one unrelated CropDialog context-loss test failure; `npm test -- src/onboarding/CropDialog.test.tsx` passed all 40 separately, then the full suite passed. No onboarding files were changed.
- `npm run typecheck`, `npm run build`, `git diff --check`: passed.
- `node tools/first-chat-interactions.mjs`: passed. All 32 realistic gesture combinations moved and selected exactly once. All 12 reaction scenarios had zero bubble displacement and unchanged timeline geometry at pending, reconciliation and completion; error recovery also preserved geometry. Failures retained actionable retry. Native Shift-drag/double-click selection, vertical text scrolling, cancellation and Enter/Space checks passed.

Changed scope: ReplySwipe ownership/endpoint handling; presentation-only reaction feedback in ChatSession; FirstChat status/error/scroll presentation; narrowly scoped CSS; focused tests, browser script and evidence; relevant entries in this matrix. No request ordering, API, message sorting, approval/safety/exit policy, Home suppression or ADB behavior changed. No commit, push or deployment.


## Shared chat interaction polish

- Disabled send retains native disabled semantics and intercepts pointer focus transfer without permitting a duplicate send.
- Second Chat uses the same invalid-text feedback as First Chat.
- Internal Second Chat diagnostics are retained in session state but not rendered.
- Audio playback retains bounded automatic signed-URL recovery per attempt; the separate manual URL-renewal control is removed.

## Cohesive composer, citation and compact-guidance migration

Task base `c943255`; its swipe/reaction corrections were explicitly pushed before these additional edits. These composer edits remain uncommitted. Re-read Android `ChatAudioComposer` (text/recording/draft/supporting states), `ChatReplyPresentation`, `ComposerReplyPreview`, `InlineReplyQuote`, `ChatAudioSession` (permission, stop disposition, background, ownership), recorder/player controllers, coordinator reply/upload paths and their tests. `ic_send`, `ic_mic`, `ic_close` and `ic_stop` vector paths are reused as SVG. Backend optional reply metadata and multipart contracts were read; no API change.

| Mutation / resource path | Invariant and review |
| --- | --- |
| Guide request | Server canRequestNext + action + pending/completed state determines control visibility. Explicit COMPLETE differs from next. Transient busy disables; question instance ID and swipe ownership remain unchanged. |
| Text keyboard / send icon | Both use the same validated form and ChatSession.send. Enter requires a concrete Enter/NumpadEnter code and fine-pointer/hover capabilities; Shift, composition (including 229), repeated keydown and mobile/touch modes cannot create a mutation. Existing service write/idempotency gates reject simultaneous events. This is conservative input policy, not physical-keyboard detection. |
| Quote parsing / installation | Optional author/type fields are validated and retained; absent author is neutral, never inferred from the containing message. Cached metadata is retained only for the same immutable target. Payload serialization still sends only type/targetId. React text rendering remains safe. |
| Text/audio confirmation | Reply/file identity and confirmation version install atomically in acknowledgement and polling reconciliation paths. Clear only the matching reply/file; failed/uncertain sends retain drafts and existing retry UUID. Text is not cleared by audio confirmation. |
| Permission / record / stop / direct-send / max limit | Synchronous owner phase rejects overlaps; generation gates every recorder callback and permission/byte-read completion. Stop preview and direct send share binary inspection. Duration limit uses the existing conservative stop margin, with Android-style send disposition. Size excess is rejected. No transcoding. |
| Upload / retry / error | One local operation lock plus existing service serialization. Accurate indeterminate progress, never an invented percent. Uncertain payloads cannot be deleted/replaced. Retry delegates existing reconcile-first service flow and preserves bytes/ID. Message busy/error feedback stays at the composer rather than shifting timeline top. |
| Background / policy changes / unmount | Cancel permission/recording, release tracks/timer, ignore obsolete completions; pause playback. Blob URLs revoke on discard/exact confirmation/unmount. A policy change never synthesizes a lifecycle transition. Confirmed-file cleanup does not discard unrelated drafts. |
| Layout / focus | Flex-column form explicitly puts quote above the row, never implicit Grid placement. Input expands up to 128px; SVG controls remain 44px. Owned observer handles layout/viewport changes only, preserving prior bottom intent; it disconnects on unmount. Incoming messages and reactions do not acquire focus. |

Native-vs-browser differences remain explicit: unknown quote author is neutral by request; browser media controls replace Android player chrome; fetch provides indeterminate upload status; capabilities cannot universally identify attached keyboards. Physical IME/virtual keyboards and microphone hardware still require device checks. Native Chrome encoding is checked separately from synthetic media UI tests; no claim of full audio parity is made for a browser whose output fails strict admission.

Validation for this migration:

- Focused composer, reply, audio, contracts, ChatSession and Home tests: 217 passed. Final complete run `npm test -- --maxWorkers=2`: 655 passed across 27 files. An earlier default-worker run timed out in two unrelated CropDialog/Onboarding tests under concurrent browser load; both files passed separately (134 tests). No onboarding source changed.
- `npm run typecheck`, `npm run build` and `git diff --check`: passed.
- `node tools/first-chat-composer.mjs`: passed in isolated Chrome at 390 × 844, 768 × 1024 and 1440 × 900. Measured positions verify quote above input, two-line clipping, compact guidance, icon order, touch targets and no overlap/overflow. Tests cover text/IME/capability modes, permission/recording/preview, uncertain upload/retry identity, older-content positioning and conditional bottom anchoring. Eighteen representative composer screenshots and [measurements](../artifacts/first-chat-composer/validation.json) are saved in `artifacts/first-chat-composer/`.
- `node tools/first-chat-interactions.mjs --composer`: passed all 32 realistic touch/mouse swipe combinations and 12 reaction geometry scenarios, including failure/recovery and repeated clicks; [measurements](../artifacts/first-chat-composer/regression-after.json). Existing lifecycle/Home regressions remain covered by the suite.
- Recording UI uses synthetic permission/recorder dependencies with the admitted AAC fixture documented in `src/chat/fixtures/README.md`. Actual native Chrome playback of that fixture succeeded; its very short decoded duration is not recording-quality evidence. A separate native MediaRecorder/WebAudio probe produced fragmented MP4 (`ftyp/moov/moof/mdat`) rejected by the unchanged inspector; the UI rejection/no-upload/text-fallback path also passed. Neither probe tests a physical microphone. No developer conversation or database was mutated.

Remaining gaps: actual microphone/device permissions and mobile virtual keyboard/IME checks; browser-native rather than Android playback controls; automatic signed-media-URL recovery and saveable draft restoration remain documented gaps. Recording cleanup now stops/pauses owned media when a confirmation opens, while preserving validated drafts. No unrelated parity feature, lifecycle transition, API, approval, exit, safety, Home suppression or ADB behavior was changed. New edits remain uncommitted and unpushed.

## Composer, guidance and mutation-feedback corrections

Base `b5aa9d0`, clean tree on `fix/first-chat-lifecycle`. Re-inspected Android `ChatAudioComposer` tray/field and recording states, `FirstChatPanels.firstChatGuidancePanelState` and panel tests, `ChatChrome.replySwipeTarget`, recorder controller and `FirstChatCoordinator.requestNextGuidanceQuestion`. Android installs the returned authoritative guidance immediately; it still requires both participants to request progression. Backend audio/next-request contracts and `ChatAudioValidationService` were read only.

Confirmed in isolated Chrome before edits: the textarea had a 0px border; every mutation changed approval opacity from 1 to .5 and disabled the text input; a next-request inserted a status row, shifting the timeline 30px mobile / 32px desktop. Native Chrome AAC was rejected because its MP4 used fragments/empty initialization tables, not because its encoded codec was unsupported. The code also discarded the authoritative guidance POST response. No assertion is made that the user's physical-device swipe displacement was reproduced: emulation did not reproduce that initial symptom; focus without ancestor scrolling and clipped card movement now prevent the identified browser mechanisms.

| Path | Correction / invariant | Status and evidence |
| --- | --- | --- |
| Frame / writes | Always-visible token border around textarea. Eligible approval/next controls keep their appearance while physically disabled during a write. Text input retains focus/editability; existing service gates still prevent duplicate sends. Only matching acknowledged text clears. | COMPLETE for these scoped presentation corrections; FirstChat tests and before/after computed styles. |
| Guidance request | Dedicated pending flag removes global layout status; 56×48 minimum target, local busy indicator. Validated POST guidance installs atomically into chat before reconciliation, matching Android. No optimistic eligibility or invented progression. Malformed/rejected response remains actionable; a failed following GET retains confirmed guidance and blocks further writes until recovery. | COMPLETE for response installation/pending presentation, PARTIAL for whole panel (existing keyed dismissal gap). ChatSession/FirstChat tests cover duplicate suppression, acknowledgement + failed reconciliation and immutable next-question identity. |
| Question swipe / focus | Translate only within a clipped guidance viewport. Reply input uses preventScroll; owned resize/bottom-intent logic remains. Vertical scrolling and keyboard reply remain available. | Mouse + CDP touch preserve older timeline scrollTop and root scrollLeft at mobile/desktop sizes. Real virtual keyboard remains unverified. |
| Native recording finalization | `mp4Recording.ts` copies encoded AAC samples and stsd bytes unchanged into progressive sample tables; derives duration from trun timing, supports v0/v1 headers and contiguous single-track fragments. Checks track/codec/data references, bounds, overlaps, sample count and timing; unsupported/encrypted/multitrack/discontinuous layouts fail closed. Existing inspector enforces actual final duration/size/codec/payload before a Blob can upload. No transcoding, new dependency or backend/API change. | PARTIAL / PLATFORM-LIMITED for full audio parity. Actual Chrome WebAudio → MediaRecorder → finalized M4A → native playback and synthetic upload passed. Mic hardware and other encoders remain unverified. `mp4Recording.test.ts` covers native bytes, byte identity, consecutive fragments, overlap/gap/truncation/size/duration failures. |
| Recording cuts / ownership | Use one final recorder segment. A separate native timeslice probe showed decode gaps of ~23 ticks between cuts; these remain rejected rather than rewriting timestamps. Duration timer, final size guard, generation checks, late permission/callback cleanup, captured reply, UUID/retry and exact-file acknowledgement remain unchanged. | Existing AudioComposer and ChatSession regressions pass. Synthetic oscillator files contain no personal audio. |

Container reference: [W3C ISO-BMFF initialization and media segments](https://www.w3.org/TR/mse-byte-stream-format-isobmff/). This explains empty initialization tables versus fragment media; backend admission remains authoritative. New fixture provenance is recorded in `src/chat/fixtures/README.md`.

Validation: focused six-file regression run 177 passed; `npm test -- --maxWorkers=2` 672 passed / 28 files; `npm run typecheck`, `npm run build` and `git diff --check` passed. `node tools/first-chat-corrections.mjs` measures pending states and mouse/touch question movement at 390×844 and 1440×900; [before](../artifacts/first-chat-corrections/before.json) and [after](../artifacts/first-chat-corrections/after.json). `node tools/first-chat-composer.mjs --corrections` passed at 390×844, 768×1024 and 1440×900, with screenshots and [native encoder/playback evidence](../artifacts/first-chat-corrections/composer/validation.json). Synthetic permission/recording UI is distinguished from the native oscillator encoder probe; neither uses a physical microphone or developer chat. Previous evidence is preserved.

`node tools/first-chat-interactions.mjs --corrections` also passed 32 realistic swipe combinations and 12 reaction geometry scenarios; [results](../artifacts/first-chat-corrections/interactions/regression-after.json). After accounting for the permanent border in textarea autosizing (prevents a 2px overflow scrollbar), the affected two-file regression run passed 64 tests, build/typecheck passed again, and composer/correction browser checks were rerun successfully. Other Android gaps remain as recorded above. No commit, push or deployment was performed for these corrections.

## Persisted audio playback and final screenshot polish

Base `ba2612d7fc7c02fd27e546ea213dba3ffe7702e0`, initially clean on the requested branch. Inspected Android `ChatChrome.AudioPlaybackRow`/overflow, `ChatAudioPlaybackController` and its stale/prepared/error/refresh/pause tests, `ChatAudioComposer` supporting-message keys/visibility/state tests, and permission/ownership callbacks in `ChatAudioSession`. Read the backend message DTO, `ChatController.audioReadUrl`, private-storage signing and commons audio contract without modifying them. Signed URLs are transient response data; refreshing the full message list renews them. The previous recording finalizer, lifecycle, guidance rules, Home suppression and ADB recovery remain unchanged.

Confirmed independent causes in the **baseline implementation**, reproduced using an isolated StrictMode chat and local synthetic media server at all three requested sizes:

- Effect cleanup removed the DOM audio `src`; StrictMode's subsequent effect setup did not restore it. Play stayed pending with no MediaError and **no HTTP request**, even for a decodable file.
- The native control shrank to **61.5px** inside an **83.5px** bubble, explaining the clipped/overflow-menu appearance independently of decoding.
- A changed signed URL triggered that same destructive cleanup, interrupting a working player on refresh. Source inspection identifies the path; the regression now changes a URL during actual playback and asserts media identity/continuity.
- Restoring the fixture source manually made both the existing fragmented native AAC fixture and the new finalized M4A play (decoded duration about 0.682s). Invalid bytes served as audio/mp4 and expired HTTP 403 sources each produced MediaError 4. That code alone cannot distinguish expiry from an unsupported file. No conclusion about the developer's particular stored object is inferred from these fixtures.

Evidence: [baseline](../artifacts/first-chat-playback/before.json), [corrected browser results](../artifacts/first-chat-playback/after.json). The controlled server records only fixture labels, HTTP status, range/type/length and numeric media state, never signed URLs/tokens. Real 200 and 206 responses, Content-Type/Content-Length/Content-Range, container duration versus decoded duration and actual media position were checked. Native Chrome/WebAudio-generated AAC is passed through the unchanged finalizer before playback; historical valid fragmented and deliberately invalid fixtures are tested separately. These tests exercise media transport and decoding, not a real S3 deployment/database or physical microphone.

| Path / Android behavior | Web correction / invariant | Parity and validation |
| --- | --- | --- |
| Header / next icons | Centered 24px SVG; Android more/play/pause geometry, SVG next chevron replacing the font glyph. Existing 44px overflow and 56×48px next targets, pending state and service calls retained. | COMPLETE for scoped icon correction. Rendered centering plus native touch actions, menu keyboard/Escape/focus tests. COMPLETE does not apply to the whole header's existing styling gaps. |
| Native permission callback | Composer retains text controls while waiting; compact spinner/status and text cancellation, no prominent close icon. Escape, policy change, send/background/unmount or a 30s unresolved-request timeout abandons ownership; late tracks release without recording. Permission rejection remains actionable. Browser prompt itself cannot be cancelled programmatically. | PARTIAL / PLATFORM-LIMITED for native permission parity. Native browser prompt preserved; simulated grants/denial/delay/late cleanup and no composer geometry change verified. Physical prompts remain unverified. |
| Persisted player ownership | Each attempt owns a fresh hidden native media element and listener cleanup. Serial + identity + intent gates reject obsolete events, play promises and URL refresh results. Pending cancellation, another player's play, background and unmount invalidate/release the resource; an explicit play on another player also cancels this one's pending renewal (W9 follow-up), so an abandoned renewal cannot restart it. Polling only updates the next candidate URL, never interrupts working playback. | COMPLETE for tested ownership paths under StrictMode; `MessageAudio.test.tsx` and actual Chrome media tests. No new global state or media dependency. |
| Playback / recovery | Native playing/timeupdate/metadata/ended events drive UI; no simulated progress. Play/pause/resume/seek/replay, time and labelled range control; loading can be cancelled. One automatic read-only URL renewal for network/unsupported-source errors, explicit retry thereafter. Decode/autoplay errors receive distinct safe copy. | PARTIAL for full Android playback parity: browser seek is an accessible adaptation; draft preview retains native controls. Valid persisted audio, signed-URL recovery, invalid old media, narrow bubbles and one active player verified in Chrome emulation. Other browsers/device output remain open. |
| Quota / supporting copy | Dismissal keys are presentation state only. Dismissible policy copy does not repeat on polling; a later confirmed TEXT version hides the limit notice. Failed/uncertain/audio sends do not count as that confirmation. Disabled microphone retains an accessible explanation/title after copy dismissal; guidance/feature gates and authoritative quota remain enforced. | COMPLETE for scoped feedback behavior. AudioComposer tests and rendered dismiss/poll/confirmed-text paths; no quota or API mutation added. Supporting-message restoration across page recreation remains part of the existing saveable-state gap. |

M7 — Available audio quota: **PARTIAL — intentional Web presentation extension.** Android `83e4ef7`, `ChatAudioComposer.kt`, presents unavailable-policy copy but no positive remaining count. Web presents finite positive effective quota in the shared AudioComposer, with singular/plural and per-count dismissal. Pending audio intents, unverified writes, restricted access and unavailable recording suppress positive copy. The existing AudioConsumption and DeliveryQueue accounting, unavailable notices, permissions and recorder ownership are unchanged. Focused component and session regressions cover presentation and quota accounting; local, CI and physical-device validation pending.

The WHATWG [media element contract](https://html.spec.whatwg.org/multipage/media.html#media-elements) is the browser-platform reference. MediaError 4 does not identify a particular HTTP status; production UI therefore avoids claiming that every failed source is expired or corrupt.

Outstanding diagnosis for the developer's original audio: its actual stored bytes and browser response metadata were not available in this task. If it still fails after these client corrections, the remaining discriminators are URL reachability/expiry, 200/206 headers and range correctness, MediaError and payload decodability. Historical objects were neither modified nor tested against the active conversation. Physical Windows audio output, Android/iOS microphone/keyboard and screen-reader verification remain open.

Validation for this screenshot-polish task:

- `npm test -- src/chat/MessageAudio.test.tsx src/chat/AudioComposer.test.tsx src/chat/FirstChat.test.tsx src/chat/ChatSession.test.ts src/chat/mp4Recording.test.ts src/home/Home.test.tsx --maxWorkers=2`: 216 passed. Permission timeout uses fake time; media-state unit events are simulated, not decoder evidence.
- `npm test -- --maxWorkers=2`: final run **688 passed / 29 files**. An earlier run had one unrelated Onboarding sparse-photo-placement timing failure under simultaneous browser load (685 passed); `npm test -- src/onboarding/Onboarding.test.tsx --maxWorkers=2` passed all 94 separately, and subsequent full runs passed. No onboarding source changed.
- `npm run typecheck`, `npm run build`, `git diff --check`: passed. Latest player/metadata changes were covered again by the focused run and build.
- `node tools/first-chat-playback.mjs`: passed at **390×844, 768×1024, 1440×900**. Native playing events, seek position, pause/resume, ended/replay, single-player switching, polling continuity, automatic signed-URL renewal and invalid-file failure were checked. DTO duration/size agree with decoded duration and HTTP length. Icons have zero measured SVG centering offset; touch actions and Escape focus restoration passed. Pending permission preserved composer height/top and text; late grants released tracks. Limit dismissal/polling and confirmed-text removal preserved disabled recording. Fifteen screenshots and before/after HTTP/media evidence are in `artifacts/first-chat-playback/`.
- `node tools/first-chat-composer.mjs --playback` and `node tools/first-chat-interactions.mjs --playback`: passed. Prior composer/reply/desktop Enter/audio-finalization checks, all 32 realistic mouse/touch swipe combinations and 12 reaction success/failure geometry scenarios remain intact. New evidence lives under this task's artifact directory; prior committed evidence is preserved.

Changed scope: `FirstChat` wiring/icons; `ChatIcon`; `AudioComposer` pending/supporting UI and confirmed-text signal; new owned `MessageAudio` row/tests; scoped CSS; focused tests, browser checks/evidence and this matrix. Backend/Android, MP4 finalization, messaging contracts/idempotency, action policies, navigation, Home suppression and ADB tunnel recovery were not changed. No commit, push, merge or deployment.

## Home notice lifetime, foreground reconciliation and direct decisions

Baseline `d5f530f1498b22f60b8d08ca32348f236fc3941a`, clean requested work branch. Audited Android `FirstChatDecisionOnlyPanel`, interaction/overflow/composer policies and tests, `ChatScreen` delegated approval/rejection callbacks, lifecycle deadline policy, `FirstChatCoordinator.submitDecision` and its pending/error/terminal/approval-too-early tests, and Home refresh ownership. Android submits both decisions directly, presents partner-approved choices in a standalone card, hides duplicate overflow rejection and ordinary composition, and retains safety/block flows. Backend Home status/version/dirty/wake-up and chat-decision contracts remain authoritative.

Before state changes, coupled paths and invariants:

| Path | Required invariant / intended correction |
| --- | --- |
| Terminal notice / overview → search/activity/management | Retire only local completion copy outside overview. Preserve backend passive notices and session-owned closed-match/suppression sets. No new storage or changed terminal inference. |
| Foreground / version unchanged | Keep rendered model, controls, focus and component identity; use status-only Home check. Resume cannot reset uncertain mutation ownership or replay a write. Initial/manual recovery remains explicit. |
| Version/dirty/due change or read failure | Load authoritative state without visual reset; failed reads remain actionable/blocked and can be reconciled again even with unchanged version. Preserve serial/abort/account guards. |
| Chat foreground | Read authoritative chat quietly, keep message/audio nodes and draft state; actual partner decision/terminal states still update. No new playback or encoding implementation. |
| Direct decision / pending / acknowledgement / failure | Existing API and eligibility; synchronous service write lock suppresses doubles. Add coupled local pending metadata only. Reconcile reads before lifecycle transition; ambiguous results are not optimistically accepted or blindly replayed. |
| Partner approval during an existing interaction | Hide ordinary controls and obsolete ordinary-exit dialog; retain safety/block dialog. Preserve draft resources and uncertain-send safeguards, with an explicit discard path for an audio draft that otherwise prevents deciding. No silent payload loss. |

Initial parity: notices and resume PARTIAL; direct decision UX MISSING; partner-approved card/composer/overflow presentation PARTIAL. Baseline Chrome instrumentation uses real hidden/visible tab transitions, HTTP fixture fetches, navigation counts, node identity, mount/cleanup counts, focus, scroll and computed button geometry/style. Results/remaining validation will be recorded below.

Result and confirmed root causes:

- Local terminal copy belonged to `Home`, outside `HomeOverview`'s nested search/activity switch. Baseline expired-chat copy remained visible in Search and reappeared on returning. It now renders only inside overview, can be explicitly dismissed, and retires on search/activity/management. Backend notices and closed-match guards are untouched. **COMPLETE** for this scoped notice lifetime.
- This was **not a document reload**. At both 390×844 and 1440×900, there was one initial Document request and no additional navigation. React/root node identity stayed stable. A normal resume set Home busy/blocked, disabled controls, lost focus and inserted a status row that moved the search button **72px**. Resume now uses the cheap Home status check when a model exists; unchanged versions issue only `/me/home/status`, with **0px** displacement and unchanged control style/focus. Version/dirty/due changes still load authoritative data. Explicit read-reconciliation ownership allows recovery after failed/aborted reads even when version is unchanged; uncertain writes remain blocked until explicit reconciliation. **COMPLETE** for tested foreground paths.
- Chat did not reproduce the same visual reset in the baseline: its valid-model refresh already avoids initial loading. Foreground now deliberately uses a quiet owned read that supersedes an obsolete read, never a mutation. Existing message nodes, draft/scroll and playback ownership remain; actual partner approval/terminal updates are still installed. Failure feedback is not silently cleared by a foreground event.
- Both native decision callbacks are direct. Web's extra decision dialog and generic read-only banner were presentation discrepancies. Approval/rejection now share the original API/write lock, with coupled pending metadata and local processing labels, no global loading row or optimistic mutual approval. Exit/safety/block confirmations remain separate. **COMPLETE** for direct decision behavior tested here.
- The partner-approved pending-user card now matches the native copy, hierarchy and action placement. It hides normal approval, guidance, composition and duplicate overflow rejection; retains history, safety/block, and disables ordinary gestures/reactions. Obsolete ordinary-exit UI closes on transition, while safety-report details stay open. Composition is hidden but remains mounted to retain owned drafts and uncertain payloads. The explicit audio-draft discard action is a Web adaptation to that requested hidden-composer rule; the audio implementation is unchanged. Existing draft-discard safeguards can still delay leaving after a registered decision; they do not add a decision-confirmation step.

Browser evidence: [before](../artifacts/first-chat-navigation/before.json), [after](../artifacts/first-chat-navigation/after.json), [mobile decision card](../artifacts/first-chat-navigation/after-390-decision.png), [desktop decision card](../artifacts/first-chat-navigation/after-1440-decision.png). `node tools/first-chat-navigation.mjs` uses actual Chrome tab activation and real local HTTP fixture requests, not a synthetic visibility event. It measures unchanged Home/Search/Chat, stale terminal activity, changed-version Search → Chat, an approval arriving during an exit dialog, direct approve/reject, duplicate suppression and authoritative return Home. Synthetic fixtures never use the developer's account/chat or database. Focus is measured without logging personal text.

Validation:

- `npm test -- src/chat/FirstChat.test.tsx src/chat/ChatSession.test.ts src/home/Home.test.tsx src/chat/AudioComposer.test.tsx src/chat/MessageAudio.test.tsx --maxWorkers=2`: **228 passed**. Additional coverage includes hidden draft retention/explicit discard, safety-dialog preservation, obsolete reads, failed/uncertain decisions, eligibility errors, both expiry reasons, background failures and uncertain queue admission.
- `npm test -- --maxWorkers=2`: final **711 passed / 29 files**. The first run had 710 passed and one unrelated CropDialog missing-context alert failure; `npm test -- src/onboarding/CropDialog.test.tsx --maxWorkers=2` passed all 40 separately before the full rerun passed. No crop/onboarding implementation changed.
- `npm run typecheck`, `npm run build` and `git diff --check`: passed.
- `node tools/first-chat-composer.mjs --navigation`, `node tools/first-chat-interactions.mjs --navigation`, `node tools/first-chat-playback.mjs --navigation`: passed. Existing reply/composer/native AAC finalization, all 32 realistic swipes and 12 reaction geometry cases, plus actual native media playback/URL renewal at 390×844, 768×1024 and 1440×900 remain covered. Evidence is stored in this task's artifact directory; prior evidence was not overwritten.

Remaining limits: browser emulation is not physical Android/iOS keyboard, tab suspension, TalkBack/VoiceOver or device audio validation. No new claim of full Android parity for unrelated gaps above. Changed scope: Home notice ownership/status-resume hook; FirstChat presentation and scoped CSS; ChatSession foreground-read ownership and decision-pending metadata; focused tests, isolated browser tools/evidence and this matrix. App/SearchingScreen were inspected and needed no change. Audio encoding/playback, backend/Android repositories, APIs/domain rules, terminal suppression and ADB recovery were not modified. No commit, push, merge or deployment.

Notice polish: the overview's terminal notice now reuses `ChatIcon.close`, like Android `ComposerSupportingRow` and the audio-limit notice, in a trailing centered 44px button instead of the word Cerrar. Scoped Home CSS keeps text flexible without overlap; the accessible name and dismissal/lifetime behavior are unchanged. Home tests: 64 passed; build/typecheck and diff check passed. `node tools/first-chat-navigation.mjs --notice` verifies actual rendering and dismissal at 390×844 and 1440×900; [geometry](../artifacts/first-chat-navigation/notice-polish.json) and screenshots are saved alongside the other evidence. Existing pending changes were preserved.


## Home / Account corrections audit (2026-11-07)

Base: `026ad3f`, clean `main`, remote HEAD matched; branch `fix/home-account-ux-parity`. Read-only references: Android HomeAccountSection, MatchmakingHomeScreen, SupportRealsNavigator, NotificationPreferencesCoordinator, SessionCoordinator, FirebaseAuthRepository, ProfileStatusScreen/ProfileDetailsSection, FirstChatCoordinator and account/password/support tests; backend commons/api, MeController and rate-limit filters.

Pre-implementation audit: Account actions MISSING (placeholders); decision notice privacy PARTIAL; mutation exclusion COMPLETE in existing profile/search/chat lanes, manual refresh PARTIAL (supersedes repeated reads); global sign-out PARTIAL; dedicated preference disclosure/profile order PARTIAL; navigation PARTIAL (explicit Home buttons depend on history); transition stability PARTIAL (management unmounts Home/useHome); obsolete Activity notice MISSING correction. Responsive/accessibility, pending/errors, browser Back and quick approval require browser evidence below. Native gestures, system Back and Firebase dialogs need browser adaptations; no business rules inferred from timing.

Pre-change request/mutation review:

| Path | Ownership and invariant |
| --- | --- |
| Home read/poll/resume/management | Existing lifetime, serial and account mount own installation. Keep model mounted through management; refresh authoritatively on return without showing stale Home. Never auto-open chat from a hidden management surface. |
| Profile/filter/photo writes | Existing synchronous resource lock, abort, authoritative reconciliation and uncertain-result blocking retained. Dedicated details move before photos; setup order retained. |
| Notifications GET/PUT | Account mount owns abort; synchronous single lane; validate all three booleans; install complete returned state. Failed writes require explicit read before another write; never replay. |
| Password reauthentication/update | Capture Firebase identity; reauthenticate email credential, recheck identity before update/token refresh. Session generation rejects obsolete completion. No credentials stored/logged; do not retry ambiguous updates automatically. |
| Recoverable deletion/sign-out | Confirm first, single lane; DELETE /me returns empty 200, not JSON. Sign out only after confirmed success. Uncertain deletion blocks replay; explicit authoritative session reconciliation. Never Firebase deleteUser/finalization. |
| Chat approval/rejection | Existing write lock, eligibility, reconciliation and terminal suppression retained. Neutral registered-decision notice. Presentation grace only after authoritative success; abort/visibility owns delay; errors immediate. |
| Back/return | Explicit Home callbacks, browser pop listener retained; profile crop/write lock prevents escape. Active chat retains its own lifecycle guard. No external history traversal for explicit Home. |

Reference verification: Android local `565e7d9` equals remote `development`. Backend local `4a5ea00` is on `feature/local-docker-network-hardening`; remote/local `origin/development` is `1bf015c`. `git diff origin/development HEAD` for commons/api, MeController, MeNotificationPreferenceController, UserService and rate-limit sources was empty. No sibling files or branches were changed. Additional delegated sources inspected: `ui/account/NotificationSettingsScreen`, `RealsRootViewModel` Back routing and `RealsApp` navigation. Android account layout/support/password tests and notification coordinator tests define conditions; Android tests were not run.

| Issue | Result and parity within scope | Evidence / remaining differences |
| --- | --- | --- |
| 1 Account | **COMPLETE** for supported actions: initially collapsed near Home bottom, notifications GET/whole-state PUT, eligible password-provider dialog, Firebase email credential reauthentication before password update and token refresh, confirmed sign-out, confirmed recoverable DELETE /me then sign-out, dev-only Cafecito URL. | `home/AccountSection`, `auth/firebase`, `auth/session`, `auth/api`. Notification rows retain canonical descriptions; separate presentation and Back. **PARTIAL** visual parity: browser checkboxes/native confirmation chrome differ from Compose switches/dialogs. Production build removes support via DEV, never a client-secret flag. No unsupported action is represented as implemented. |
| 2 Decision privacy | **COMPLETE** for scoped completion copy: persisted own decision says “Tu decisión quedó registrada.”; passive terminal reconciliation says “El chat terminó.”, without counterpart disclosure. | `ChatSession` tests cover active/mutual terminal state; authoritative lifecycle/Visual Review destinations unchanged. |
| 3 Duplicate actions | **COMPLETE** for tested in-flight exclusion: profile/filter/photo resource lock, ChatSession write lock, search admission/cancellation lane retained. Home refresh now excludes overlapping reads. Account uses synchronous shared lane and disabled controls; notification/deletion uncertainty blocks replay. | Existing idempotency and reconciliation remain. No mutation cooldown or automatic replay added. A later deliberate retry after a definitive error is not an overlapping request. |
| 4 Sign-out location | **COMPLETE** for normal active Home/management/Activity/chat paths: only expanded Account exposes sign-out. Initial setup/restriction/loading/recovery retains existing recovery control. | App/Home tests, CDP native confirmation cancel/accept and one sign-out, keyboard expansion. Account is inaccessible while active chat owns the shell. |
| 5 Preferences | **COMPLETE** scoped disclosure removal: dedicated form is a section, not details. Initial setup retains closed details. | Onboarding regression and CDP mobile/desktop; full preference redesign excluded. |
| 6 Navigation | **COMPLETE** for scoped explicit Home intent and tested browser Back: local return callbacks replace unconditional history.back; one management back control; profile write/crop lock preserved. Notifications Back returns Account; active chat keeps original lifecycle Back policy. | Profile/Preferences/Home tests and real history.back from management. **PARTIAL** broader navigation: no new URL router or Forward restoration introduced. Full page departure remains browser-owned, with existing draft safeguards. |
| 7 Transitions | **COMPLETE** for reproduced Home remount flash: retain model/node through management/chat, pause hidden polling, abort/reject obsolete hidden reads, refresh on return before admitting actions/auto-opening chat. Management owns its shell through authoritative profile demotion. Chat shell callback runs before paint. | Baseline CDP: Home greeting/search disappear during delayed return at both sizes; corrected: greeting/search/node retained while reconciliation is explicitly busy. No arbitrary transition timer. Other alleged flickers not reproduced are not claimed fixed. |
| 8 Profile order | **COMPLETE** scoped order: dedicated details/bio precede photos, setup order unchanged. Existing photo operations and accessibility retained. | DOM order regression, existing upload/reorder/replacement/delete tests, screenshots and CDP. Android source supplies order; no Profile/Account native screenshot was available for pixel comparison. |
| 10 IP review | Report only; see below. | No backend change, no per-IP identity restriction. |
| 11 Approval progress | **COMPLETE** for tested quick/delayed/error paths: pending label lasts through request/reconciliation. After authoritative success only, minimum total 300ms presentation; error is not delayed. Ownership cancellation/background releases timer; disposal prevents completion callback. | CDP quick/delayed/error, repeated clicks, unit fake-time/dispose/visibility tests. The persisted decision is never synthesized. Browser instrumentation caught policy hiding the approval button on newly installed own decision; installation now follows presentation completion. |
| 12 Activity notice | **COMPLETE** obsolete hardcoded disclaimer removed. | Home regression; known-closed match suppression and honest unavailable destinations retained. |

Confirmed causes versus hypotheses: the pre-change delayed Home return actually unmounted useHome and lost its model (not a document reload). The fast-approval browser probe independently showed the control disappearing when the reconciled own decision changed policy. Profile installation can change App's ACTIVE-only branch before the editor completes reconciliation; retaining management ownership was validated with actual synthetic HTTP PATCH → DRAFT. Attribution of every originally reported visual flash to these causes would be a hypothesis. Loading labels still honestly report real reconciliation; no unrelated loading shell replaces an already loaded Home. Comparison with Android `docs/assets/4.jpeg` and source preserves existing First Chat geometry gaps recorded above; this task changes pending presentation, not that screen's design.

Final ownership review: account request abort belongs to its mount; session generation and Firebase identity checks reject switched identities; password text stays only in mounted dialog state and clears on dismissal/success or wrong-current-password feedback. Notifications validate all three returned fields and install them together. Deletion uncertainty is separate from notification uncertainty and cannot be cleared by a preference read. Empty HTTP 200 is accepted only for DELETE /me; other JSON validation remains strict. No read can cancel/replay a search write. Home's hidden model cannot navigate while management/chat is active, and return first requires authoritative reconciliation. Chat completion still owns suppressed/known-closed match sets. Presentation timers remove listeners on completion, visibility or abort. Backend state remains authoritative throughout.

Backend-only security findings: `RateLimitFilter` keys pre-auth token buckets by rule and `request.remoteAddr`; `PostAuthenticationRateLimitFilter` keys post-auth limits by backend user ID/Firebase UID (local-dev identity where applicable). Defaults in RateLimitProperties: pre-auth 600/minute; default authenticated 180/minute; provision 10/minute; messages 60/minute; profile photos 12/minute; safety reports 5/day. Actual deployment overrides remain deployment-owned. UserService provisions explicit Firebase identities with normalized email uniqueness/provider checks, rather than enforcing one identity per IP. App Check and production runtime guardrails are additional existing controls; their presence is not a penetration-test result. Shared NAT/public IP must allow multiple identities. Future server work could consider distributed limiter storage/coordination, trusted-proxy client address configuration, risk-based registration challenges and abuse signals with privacy/retention limits. Prefer local/dev-scoped test identities, quotas and exemptions; no personal production IP allowlist is recommended. No independent backend defect was established or fixed.

Validation and artifacts:

- `npm run typecheck`: passed.
- `npm test -- src/auth/api.test.ts src/home/AccountSection.test.tsx src/auth/firebase.test.ts src/chat/ChatSession.test.ts src/chat/FirstChat.test.tsx src/home/Home.test.tsx src/onboarding/Onboarding.test.tsx --maxWorkers=2`: **350 passed / 7 files**.
- `npm test -- --maxWorkers=2`: **726 passed / 30 files**. Intermediate runs under concurrent browser load exposed existing photo-test timing failures; final full/focused runs passed. An implementation regression where initial already-decided chat did not install its snapshot was fixed before final validation.
- `npm run build`: passed, including typecheck. `git diff --check`: passed after final documentation cleanup. Changed Spanish strings scanned for mojibake.
- `node tools/home-account-transitions.mjs`: passed in real headless Chromium/CDP at **390×844 and 1440×900**, with isolated synthetic HTTP fixtures through the actual App/SessionController/ApiClient (baseline used Home directly). [Before](../artifacts/home-account/before.json), [after](../artifacts/home-account/after.json), and eight screenshots in `artifacts/home-account/` preserve new evidence without replacing First Chat history. Explicit Home and actual browser Back, native confirmation cancel/accept, keyboard Account expansion, notification duplicate suppression, profile order, PATCH → DRAFT editor continuity, non-collapsible preferences, no horizontal overflow, pending/neutral decision feedback and terminal suppression were exercised. Quick return completed around 0.4s, delayed around 0.8s, definitive error around 0.1s in these fixtures; these are observations, not business deadlines. Native dialog style is browser-owned.

Diff scope: App shell/sign-out eligibility; AccountSection and focused tests; auth service/controller password support and exact empty-delete response handling; Home retained ownership/navigation/read exclusion; ChatSession neutral feedback/presentation ownership; dedicated Onboarding presentation/order; related tests/CSS; browser fixture script/artifacts; this matrix. No dependencies added. No account feature is independently blocked by an unknown contract. Real Firebase password update/reauthentication, real account deletion/recovery, deployed notification delivery, physical Android/iOS keyboard/Back/background suspension, TalkBack/VoiceOver and other browsers remain unverified. Fixtures never change developer credentials, real media, conversations or database records. No commit, push, merge or deployment.

## Follow-up: Account destination and remaining Home flicker

Base `4a56361`, clean requested task branch matching its remote. Explicit user override: Account is a peer Home card opening a screen, replacing Android's expandable account presentation. Re-read Android HomeAccountSection, ProfileStatusScreen title/Back row, RealsRootViewModel nested Back routing and the existing Web source/tests. Pre-change parity: Account destination MISSING for the new requirement; common management Back placement PARTIAL (Profile/Preferences have a lower button outside header); transitions PARTIAL despite retained Home ownership.

Before state edits:

| Path | Invariant / ownership review |
| --- | --- |
| Account entry/return | Home management mount owns Account; shared synchronous account lane and abort still own requests. Do not permit explicit or browser Back to dispose a pending password/deletion/notification operation. Preserve uncertain-result exclusion across nested notification navigation. |
| Notifications/password nested Back | Account handles nested history before Home handles the management entry; exactly one navigation owner consumes a pop. Busy modal/write remains blocked. No unrelated external history traversal or mutation replay. |
| Profile/filter/photo navigation | Onboarding remains owner of its busy/crop header and synchronous navigation lock; move its sole Back next to title, including initial loading. Preserve all mutation/reconciliation paths and initial onboarding. |
| Home reconciliation | Same authoritative read/serial/identity guards, hidden polling pause and terminal suppression. Keep a loaded Home's geometry stable while genuinely disabled/reconciling; do not use timers to hide loading or infer domain state. |
| Layout/focus | Stabilize authenticated Home panel width/top and scrollbar gutter across initial management loading and loaded content. Focus headings before paint without implicit scrolling; no login/onboarding redesign. |

Baseline real Chromium/CDP frame samples at 390×844 reproduced Profile heading Y **166 → 431 → 166** during delayed load. The panel uses vertical auto margins, so a short initial loading surface is recentered before its form arrives. Competing `.login-panel:has(.home)` / `:has(.onboarding)` width rules were a source-level risk, but the baseline frame sample retained 960px desktop width; a width flicker was not reproduced. The loaded Home's temporary update row adds another displacement on return. Evidence: `artifacts/home-navigation-polish/before.json`; these causes were missed by the prior post-transition/node-identity checks. Validation results follow below.

Additional review scope: initial failed Home reads must offer confirmed exceptional sign-out; Setup-mode draft/inactive profiles reuse AccountSection's existing deletion lane/confirmation/uncertainty, exposing only setup actions. Android `profileManagementPresentationPolicy(Setup).showAccountManagement` confirms the missing setup action. History ownership is unified across management/Activity/nested notifications using identity-owned entries/trails; explicit return traverses to the owned ancestor, Forward restores destinations, busy Back restores the current owned entry without pushing duplicates. Foreign identity entries never restore another account's screens. Account stays mounted for this authenticated Home so uncertain deletion/notification state cannot be discarded by returning Home. Password/deletion/notification pending state and profile writes/crop guard both browser and explicit navigation. Firebase's malformed access-method error is corrected without changing auth behavior.

Final results: **COMPLETE** for the requested peer Account card/screen override and common single header Back in Profile, Preferences, Affinities and Account. Notifications retains one nested “Volver a Cuenta”. Account actions/contracts remain unchanged; Setup reuses that same component's confirmed recoverable-deletion implementation and exposes only setup actions. **COMPLETE** for tested initial-Home-failure sign-out, draft/inactive deletion and uncertainty, owned Back/Forward/explicit-return behavior, and the corrected “Método de acceso no disponible.” string. Pending setup account operations also exclude concurrent profile/photo writes. Idle password-dialog Back dismisses the modal; pending operations remain guarded. The normal sign-out entry is the Account screen (explicit user override), while Setup's Account remains collapsible and exceptional read/session recovery keeps sign-out available.

Confirmed flicker correction: loaded Home no longer inserts a transient updating row on return; disabled eligible controls retain their presentation while authoritative reads still block actions. The Home panel is top-aligned at a stable width/gutter throughout management loading, loaded content and return. Frame sampling now includes X/Y/width and heading position: Profile heading previously moved **166 → 431 → 166px** on mobile and **166 → 459 → 166px** on desktop; corrected samples remain **166px** at both sizes. Entry loading stays inside the destination with its header/Back already present, rather than recentering an unrelated short shell. No presentation timers were added. These measurements establish the reproduced layout correction, not a guarantee about every device/browser flash.

Validation: `npm run typecheck` passed; `npm test -- src/home/useHomeNavigation.test.tsx src/home/AccountSection.test.tsx src/home/Home.test.tsx src/onboarding/Onboarding.test.tsx src/auth/firebase.test.ts --maxWorkers=2` passed **198 tests / 5 files**; `npm test -- --maxWorkers=2` passed **739 tests / 31 files**; `npm run build` and `git diff --check` passed. All four review findings have focused regressions, including external sign-out races retained through observer-driven tests. Spanish strings were scanned for encoding damage.

`node tools/home-navigation-polish.mjs` passed actual Chromium/CDP at **390×844 and 1440×900**. It records per-frame geometry and verifies four management headers/returns, three repeated open/return/Back/Forward cycles without history growth, nested Account/notification Back and Forward, Activity restoration, Home-failure sign-out, successful setup deletion, uncertain deletion and authoritative recovery without replay. [Baseline](../artifacts/home-navigation-polish/before.json), [corrected frames](../artifacts/home-navigation-polish/after.json) and before/after screenshots are preserved separately. `node tools/home-account-transitions.mjs --management` also passed the prior approval quick/delayed/error, duplicate, terminal-suppression, profile-order, preferences and native confirmation checks; evidence is under `artifacts/home-navigation-polish/regression/`, without overwriting earlier audit artifacts.

Diff scope: Home navigation owner/new focused hook tests; Account screen/setup presentation and navigation locks; exceptional Home recovery and stable loading/layout; App/Onboarding recovery ownership and shared setup deletion guards; malformed Firebase copy/test; related regression tests, two browser tools/evidence, and this matrix. No auth/deletion contract or First Chat domain-policy change. Remaining limits: synthetic authenticated HTTP fixtures are not real account deletion/Firebase updates; no physical Android/iOS, screen-reader or non-Chromium validation. Larger Android styling/functionality gaps remain in the prior matrix. The final user explicitly authorized commit/push after completion; Android/backend, deployment resources and local environment files remain untouched.

## Web-specific single-active-tab requirement

This requirement has no Android multi-tab equivalent. Android remains authoritative for existing login, Home, onboarding and First Chat UX; their visual/navigation/business contracts are unchanged. Audit references: `SessionCoordinator.kt` (identity restoration/backend bootstrap), `HomeCoordinator.kt` (explicit queue cancellation), `FirstChatCoordinator.kt` (explicit decisions/exits), existing coordinator/reconciliation tests and `Theme.kt`. Backend lifecycle remains owned by [state-machine.md](../../reals-backend/docs/commons/state-machine.md).

| Area | Prior Web status | Implementation / status | Evidence / remaining differences |
| --- | --- | --- | --- |
| Cross-account root ownership, login/onboarding/Home/Activity/First Chat gating | MISSING | COMPLETE for supported Web APIs: `src/tabs/TabOwnershipManager.ts`, `TabGate.tsx`, `App.tsx`; exclusive browser lock, directed release, explicit return button, no focus stealing. | Dedicated manager/gate tests and same-context Chromium two-page integration; [architecture and manual checks](single-active-tab.md). |
| Session, async requests and cleanup | PARTIAL (existing generation/abort guards; no tab authority) | COMPLETE within application request paths: ownership-bound ApiClient, synchronous session revocation, fresh authoritative bootstrap; no transfer-generated domain writes/sign-out. | Deferred read/mutation/auth/bootstrap tests; existing Firebase persistence tests. Live different-account Firebase validation remains unverified. |
| Visual, keyboard, navigation, pending and recovery states | MISSING for tab transfer | PARTIAL: existing login tokens/layout, Spanish heading/action, semantic button/status/alert, pending and retry, pagehide/BFCache event handling. | jsdom accessibility semantics; Chromium mobile/desktop fixtures. Physical screen readers, devices and actual BFCache eligibility not verified. Operational screens preserve existing parity gaps above. |
| Frozen owners and unsupported browsers | PLATFORM-LIMITED | Fail closed; queued takeover times out with close/resume/retry guidance; no forced lock stealing or storage mutex. | Simulated timeout/API failures. Process freeze/crash and other browser engines need manual checks. |

Final ownership review (2026-11-08): `App.ownership.test.tsx` covers remounting App with a new manager; `auth/persistence-sdk.test.ts` confirms singleton Auth and identity/storage retention when wrappers are recreated. Root wrapper binding was fixed without changing the tab protocol or Android-defined screens. CropDialog/navigation test synchronization was corrected after both failures reproduced on unchanged main `298f131`; production crop/navigation behavior is unchanged. See [review evidence](single-active-tab.md#final-review-against-main-298f131-2026-11-08-argentina) for baseline and repeated-suite results.

## Queue preparation, local ownership and sign-out refinement (2026-11-08)

| Feature / Android source | Expected behavior | Web status and evidence | Differences / remaining validation |
| --- | --- | --- | --- |
| Location and admission: `matchmaking/HomeLocation.kt`, `root/HomeCoordinator.kt`, `SearchLocationResolverTest` | Prefer validated recent location, distinguish resolving/joining/searching, ignore obsolete attempts | PARTIAL: coarse/cache first then one precise fallback, explicit preparation copy, parallel validated reconciliation. `home/location.test.ts`, `home/Home.test.tsx`; controlled real-HTTP Chromium before/after measurement in [runtime review](runtime-refinements.md). | Existing Web 5-km versus Android 1-km limit retained; GPS/live SQL/device timings unverified. No domain rule changes. |
| Sign-out: `common/SignOutConfirmationDialog.kt`, `matchmaking/HomeAccountSection.kt`, `profile/DeleteAccountSection.kt` | Exact title/body, Cancel/Confirm, busy disabled, dismiss then invoke existing action | COMPLETE for tested confirmation paths: reusable `auth/SignOutButton.tsx`, Account/setup/root/Home error integration; focus, Escape, duplicate prevention, pending recovery, unmount and owned Back tests. Chromium 390/1280px modal screenshots inspected. | Native HTML dialog replaces Compose semantics. Physical screen readers/mobile Back/device interaction remain unverified; deletion and automatic/external sign-out unchanged. |
| Environment tab ownership | Web-specific requirement; no Android equivalent | COMPLETE for tested policy branches: loopback Vite dev bypass, explicit local opt-in/test manager, enforced remote/build. `tabs/policy.test.ts`, `App.ownership.test.tsx` and same-context Chromium. | Actual deployment/preview smoke remains manual. Firebase persistence semantics unchanged; cooperative client restriction only. |

**System Back during search (Web).** Android routes search cancellation through `MatchmakingHomeScreen.kt` and `SearchingChatScreen`. Web creates a same-document history entry while the search screen is visible. Back during location resolution cancels the pending attempt. After admission, Back uses the existing serialized queue cancellation and authoritative Home reconciliation. Forward cannot enqueue again. **COMPLETE in simulated Web navigation** for new and restored searches. `Home.test.tsx` and `node tools/runtime-refinements-browser.mjs --search-only` cover the return. Installed Android PWA hardware Back remains unverified.

Stable search presentation review (base `6e8ef9b`): prior phase-specific presentation was PARTIAL against the requested stable Web UX. `SearchingScreen.tsx` now retains the same heading/body/logo/dots/container through all normal phases including pending cancellation; only controls/busy semantics change. Errors remain actionable. Internal `useHome` phases, coarse-first location, parallel reads, serialized writes and backend-authoritative match/cancellation transitions are unchanged. Android reference: `matchmaking/HomeLoadingScreens.kt` (`SearchingChatScreen`/dots); Web preserves the explicitly requested body, which differs from Android's body. COMPLETE for focused tested stability paths: expanded existing `Home.test.tsx` regression (no new duplicate cases), direct-chat assertion, and focused Chromium smoke (74 samples, same three CSS animations, one POST/DELETE). Mobile/desktop hardware and assistive-technology checks remain unverified; no styling or unrelated parity changes.

## Package A — Affinities (2026-11-08)

Scope reference: Android `development` at `565e7d9`, specifically `ui/profile/AffinityQuestionnaireScreen.kt`, `AffinityQuestionnairePresentation.kt`, `ui/root/AffinityQuestionnaireOperationHandler.kt`, `ui/matchmaking/HomeCards.kt`, domain models/mappers and presentation/operation tests. Backend `development` contracts at `5ed46b3`: [API](../../reals-backend/docs/commons/api.md), [OpenAPI](../../reals-backend/docs/commons/openapi.yaml). References are read-only; no cross-feature audit or First Chat scope added.

| Behavior / previous gap | Web implementation / resulting status | Evidence / remaining differences |
| --- | --- | --- |
| Home placeholder, summary and entry: MISSING | COMPLETE: `Home.tsx` shares the questionnaire hook's confirmed snapshot; optional/private copy, context-sensitive title/action and valid progress. | Home tests plus Chromium navigation and authoritative progress after reload. Existing Home remains mounted. No affinity polling. |
| Overview, empty/partial/complete, supported types and version rules: MISSING | COMPLETE: `profile/affinities/contracts.ts`, `presentation.ts`, `AffinityQuestionnaire.tsx`. Semantic/code validity; content-only edits preserve validity. Unsupported types and fewer than two options excluded. Canonical array order preserved. | Pure validation/presentation tests. Malformed snapshots fail explicitly instead of installing partial progress. |
| Categories, one-question flow, draft, skip/revisit, no-wrap Continue: MISSING | COMPLETE: category continuation switches to all-question review only when category is complete. Explicit save, unchanged-answer no-op, source-aware completion and Back. | RTL behavior and Chromium skip/revisit/save/edit/remove paths. Browser native radio keyboard replaces Compose interaction; no gesture-specific Android affordance was found in this flow. |
| Grouped saved-answer review, edit/remove: MISSING | COMPLETE: valid entries only, ordered by catalog categories/questions; edit then PATCH/DELETE. Obsolete answers have no management surface. | RTL mutation tests and Chromium grouped review/edit/remove. Review uses an explicit accessible edit button instead of a Compose clickable card. |
| Ownership, failures and recovery: MISSING | COMPLETE for covered paths: one owned hook, synchronous mutation gate, read invalidation, full returned snapshots, uncertain-write reconciliation, identity/mount/session/tab rejection. | Focused deferred-response, replacement/sign-out, unmount, actual SessionController/ApiClient revocation and failure tests. No automated mutation retries. |
| Browser hierarchy and history: MISSING | COMPLETE for covered paths: `useHomeNavigation.ts` stores identifiers/context only. Automatic advances replace entries; explicit Back consumes the owned entry. Missing refreshed questions fall back to source parent. | RTL missing-question regression; Chromium Back/Forward and pending-write navigation. Reload deliberately starts at Home and reads authoritative progress. |
| Visual, focus, scrolling, desktop adaptation | PARTIAL visual parity / PLATFORM-LIMITED native styling: existing paper/gold tokens, responsive cards, one header Back, semantic fieldsets/radios, focused route heading, stable selection focus. | Actual headless Chrome at 390×844 and 1440×900: screenshots in ignored `artifacts/affinities/`, no horizontal overflow, keyboard radio arrows/Tab. Overview screenshot inspected against Android source structure. No Android screenshot/device comparison, physical touch/keyboard, TalkBack/VoiceOver, Safari or exact system-font equivalence claimed. |

Mutation/invariant review:

| Path | Invariant and response installation |
| --- | --- |
| Initial/open/manual/resume read | Catalog and answers install atomically after complete validation. Read serial + lifetime + current account/profile/phase reject stale responses. Visibility listener is removed by its owner; no timer/poll. |
| Draft / skip / unchanged | Local selection never updates confirmed answers or Home progress. Skip writes nothing. Unchanged valid answer advances without HTTP. Drafts are identity/question/semantic-version scoped and option validated. |
| PATCH / DELETE | Synchronous single gate precedes awaiting; outstanding reads abort and serial advances. PATCH contains only deliberate upsert; DELETE targets one encoded ID. Entire server answer list replaces confirmed answers. No follow-up read can erase successful snapshot on failure. |
| Ambiguous failure / retry | Network, malformed and server failures keep confirmed state and local draft; gate stays uncertain until successful authoritative read. Explicit definite 4xx rejection reports failure. Read retry never replays a write. |
| Navigation while pending | Write belongs to Home's feature owner, not screen lifetime. Completion advances only the same route visit; navigation away/back cannot redirect an unrelated visit. Browser history never contains selected answer content. |
| Replacement / sign-out / tab revoke / unmount | SessionController/ApiClient supply identity/lease cancellation; feature checks profile/account/phase and lifetime before installing. Owner cleanup aborts owned resources without inventing domain transitions; editing state clears on identity transition. |

Validation commands and final totals are recorded below after final checks. Live backend persistence and physical-device parity remain unverified; the Chromium runner uses synthetic HTTP responses with the actual Web React components, SessionController and ApiClient.

Final Package A validation: `npm run typecheck` PASS; focused affinity files PASS (23 tests total, also included in the full suite); `npm run test:focused -- src/home/Home.test.tsx src/onboarding/Onboarding.test.tsx` exercised integration (the obsolete polling expectation was corrected and Home's 69 focused tests rerun PASS); final `npm test` PASS **803/803 in 37 files**. The first full run exposed four obsolete placeholder/foreground-read expectations; the final full run followed those test corrections. `npm run build` PASS (80 modules); `git diff --check` PASS. `node tools/affinities-smoke.mjs` PASS using native headless Chromium/CDP against Vite on port 5174: overview/categories/question/review, skip/revisit/save/edit/remove, Back/Forward, automatic history replacement, delayed write then Back, actual page reload with authoritative progress, radio ArrowDown with stable focus, Tab and no overflow at both viewport sizes. The runner saves screenshots/results under ignored `artifacts/affinities/`; launch Vite separately with `npm run dev -- --host 127.0.0.1 --port 5174`. No physical-device or live account/backend result is claimed.

## Package B — Profile Questions (2026-11-08)

Stacked implementation: `feature/profile-questions` from fetched `origin/feature/home-affinities` at `1edf8b6`; fetched `origin/main` remained `5d1d9b9`. Affinities production files and its tests remain unchanged. No First Chat, partner/visual screens, backend or Android changes.

Focused Android reference (`development`, `565e7d9`): `ui/profile/ProfileQuestionScreen.kt`, `ProfileQuestionPresentation.kt`, `ProfileStatusScreen.kt` entry/presentation policy, `ui/root/ProfileQuestionOperationHandler.kt`, domain models, DTO mapper, repository and presentation/operation tests. Shared editorial components/tokens inform paper cards, serif headings, gold outlines and 48px controls. Backend contracts (`development`, `5ed46b3`): [API](../../reals-backend/docs/commons/api.md), [OpenAPI](../../reals-backend/docs/commons/openapi.yaml), [SingleLinePlainText](../../reals-backend/src/main/kotlin/com/reals/backend/validation/SingleLinePlainText.kt). Only this feature was reviewed; no new general migration audit.

| Behavior / previous status | Web implementation and resulting status | Evidence / platform differences |
| --- | --- | --- |
| Entry and caller retention: MISSING | COMPLETE for tested paths: `Onboarding.tsx` exposes Android's optional/public entry after creation for DRAFT/ACTIVE, within details management, subject to existing legal/operation/crop locks. `Home.tsx` retains the same Onboarding instance throughout nested routes; no fifth Home card. | Existing Onboarding integration suite extended for unsaved name/bio/filter preservation, same DOM, original caller focus, crop/profile-write exclusion and DRAFT interaction Home history ownership. Chromium confirms ACTIVE/DRAFT parent bio and node preservation. |
| Overview/list/editor: MISSING | COMPLETE for tested paths: `profile/questions/{contracts,presentation,ProfileQuestions,useProfileQuestions}`. Sorted displayOrder/ID; outdated answers count toward answered total, but cannot be selected until updated. Current/content/semantic distinctions, selected position, safe text previews, empty state, character count, save/delete and scoped feedback. | Pure and integration tests cover invalid DTOs, outdated resave/current no-op, full authoritative snapshots, server-compacted positions and catalog removal/semantic refresh. Android stays in the editor after answer save/delete; Web does too. |
| Validation: MISSING | COMPLETE against supplied backend text policy: raw input rejects control ranges U+0000–001F/U+007F–009F, line/paragraph separators and markup characters. Submit trims, requires nonblank, maximum 160 UTF-16 units. | Table tests include raw leading/trailing disallowed characters and 160/161 including surrogate pairs. Web uses a short textarea so invalid pasted newlines remain visible and receive feedback, instead of native singleLine behavior that strips them. No silent truncation. |
| Public selection: MISSING | COMPLETE for tested paths: separate ordered draft, zero to three unique active/current/nonblank answers; Agregar/Quitar/Subir/Bajar/Limpiar/Guardar; no-op/invalid saves disabled. Successful selection returns to overview with scoped feedback. | Pure validation plus real component integration and Chromium ordered replacement/clear. If refresh invalidates a selected draft ID, a notice allows removing it; no obsolete-answer administration screen is added. |
| Navigation/ownership/recovery: MISSING | COMPLETE for tested paths: existing `useHomeNavigation.ts` extended with minimal route metadata; one enabled history owner for each caller, including existing DRAFT interaction Home. Native hierarchy, Back/Forward, identifier-only history; drafts stay in memory. | Delayed responses, stale read rejection, synchronous gate, sign-out/replacement/disposal and real SessionController/ApiClient tab-abort tests. Chromium covers Back/Forward, pending write navigation, refresh/reopen and persisted synthetic state. No polling or automatic mutation retry. |
| Visual/keyboard/mobile/desktop | PARTIAL visual parity / PLATFORM-LIMITED native controls. Existing editorial tokens/cards and responsive controls; route heading focus and caller focus/scroll restoration. | Native headless Chromium/CDP at 390×844 and 1440×900 for ACTIVE and DRAFT. Overview, long-answer editor and selection screenshots inspected against Android source structure; no horizontal overflow. Tab/Enter selection entry and editor Tab verified. Android screenshot comparison, physical touch/virtual keyboard, TalkBack/VoiceOver and Safari remain unverified. |

Invariant and mutation review (applied to all write paths):

| Path | Invariant / response installation |
| --- | --- |
| Initial/open/manual/resume reads | Feature-local hook loads only when opened. Catalog/complete answer list validate and install atomically. Read serial, lifetime, account/profile/phase reject obsolete results. Visibility listener is owner-cleaned; no timer. Identity mismatch renders empty state immediately and resets drafts. |
| Parent/nested navigation | Profile details/photos/filters remain mounted while hidden. The existing Home owner supplies ACTIVE history; setup owns DRAFT history and shares it with its pre-existing interaction Home. Nested Home mutation/chat locks propagate to setup; profile/photo/crop/account operations cannot be bypassed by entry. History stores destinations and question ID only. |
| Upsert/delete/selection | One synchronous gate covers all three endpoints. It invalidates outstanding reads before awaiting; no optimistic answer/position installation. Upsert sends trimmed deliberate text (unchanged current is a no-op; outdated can resave), delete targets one encoded ID, selection replaces the complete ordered ID list including empty. All successful responses replace the full private snapshot. |
| Failure/reconciliation | Definite structured 4xx rejects explicitly; network, malformed or server outcomes retain drafts/confirmed state and block conflicting writes until a successful authoritative read. Retry consults only GETs. A failed later refresh preserves a successful mutation snapshot. Terminal session restrictions remain owned by SessionController. |
| Completion/navigation/draft ownership | Completion always checks feature lifetime/identity; screen feedback and selection return additionally check the originating route visit. Navigating away and back cannot redirect a later visit. Successful completion only retires the submitted draft; reads never replace dirty local answer/selection drafts. Missing catalog question returns to the list; semantic refresh retains text and requires current eligibility for public selection. |
| Sign-out/replacement/revocation/disposal | SessionController/ApiClient provide generation and tab-lease cancellation. Cleanup aborts only owned reads/lifetime and listeners, without domain transitions. No private answer text is stored in history, persistent browser storage or logs. Private saved-answer and future public DTOs remain distinct. |

Validation: focused pure/hook tests PASS (35); existing Onboarding/Home focused integration PASS (173 tests combined). Final regression, production build and final browser evidence are recorded after validation below. Browser HTTP fixtures are synthetic; no live backend/account/device result is claimed. Reproduce with `npm run dev -- --host 127.0.0.1 --port 5174`, then `node tools/profile-questions-smoke.mjs`; generated screenshots/results live in ignored `artifacts/profile-questions/`.

Final Package B results: `npm run typecheck` PASS; one final `npm test` PASS **845/845 in 39 files** (42 new cases; Affinities regressions retained); `npm run build` PASS, 85 modules (Vite warns about the 508.20 kB minified application chunk; 154.44 kB gzip); `git diff --check` PASS. `node tools/profile-questions-smoke.mjs` PASS across ACTIVE/DRAFT × both viewport sizes: all nested flows, ordered public PUT, clear, selected-answer deletion/compaction, long text and invalid pasted-content simulation, Back/Forward, delayed write/navigation, same parent node and unsaved bio, refresh/reopen persistence, keyboard Tab/Enter and narrow controls. Input-content checks dispatch controlled React input events; they do not exercise an OS clipboard. `node tools/affinities-smoke.mjs` PASS unchanged at both sizes. No API/dependency or sibling-repository modifications; changes remain uncommitted for review.


### Home profile copy refinement (2026-11-08)

Final user preference: keep the four original clickable management cards and mention public questions only in the Tu perfil description: “Datos personales, bio, fotos y preguntas públicas.” The secondary Home button and direct-entry navigation changes were removed before commit. The entry inside Tu perfil and DRAFT setup retain the Android hierarchy and existing state ownership. Home regression asserts the reference is plain text with no nested questions button.

Validation after this preference change: focused Home/Onboarding PASS (173 tests); `npm test` PASS (845/845, 39 files); `npm run typecheck`, `npm run build` and `git diff --check` PASS. Existing >500 kB bundle warning remains. Updated `node tools/profile-questions-smoke.mjs` PASS for ACTIVE/DRAFT at 390×844 and 1440×900, including Home text-only reference, nested entry and retained parent drafts. Synthetic HTTP/Chromium evidence only; physical-device/live backend limitations unchanged.

## Package C — Notification Settings visual parity (2026-11-08)

Base: freshly fetched `origin/main` at `d846eb7`, branch `feature/notification-settings-ui`, no upstream. Focused Android reference (`development`, `565e7d9`): `ui/account/NotificationSettingsScreen.kt`, `NotificationSettingsPresentationTest.kt`, instrumentation `NotificationSettingsScreenTest.kt`, `NotificationPreferencesCoordinator.kt` and shared typography/radii/colors. Backend reference (`development`, `5ed46b3`): `MeNotificationPreferenceController.kt`, `NotificationPreferenceService.kt` and [notification/push contracts](../../reals-backend/docs/commons/api.md). Sibling repositories remain read-only.

| Area / previous status | Result / implementation | Validation / differences |
| --- | --- | --- |
| Heading, rows, spacing and toggles: PARTIAL stacked checkboxes | COMPLETE for source-based layout: `AccountSection.tsx`, `notification-settings.css` use the Reals serif heading/divider and token palette, 18px section gaps, three outlined 12px-radius rows (minimum 72px), 16px row padding, title/description left and switch right. | Canonical intro and Spanish category descriptions unchanged. Chromium screenshots inspected at 320px light/dark; all six 320/390/1440 × light/dark scenarios checked right alignment, row size and no overflow. Exact Android font/Material-switch pixel equivalence remains PLATFORM-LIMITED. |
| Semantics, input and focus: PARTIAL | COMPLETE for tested paths: one native checkbox with `role=switch` per label row. `useId` gives unique name/description associations. Full-row label click, Tab/Space, checked/disabled and visible focus; reduced-motion and forced-colors CSS adaptations. | Chromium accessibility tree exposes exactly three switches with canonical titles/descriptions. Real pointer click and keyboard Space each generate one PUT. Home no longer overrides AccountSection's restored Notifications-entry focus on explicit/browser Back. RTL integration covers both returns. Physical TalkBack/VoiceOver, forced-colors rendering and touch hardware remain unverified. |
| Platform expectation: MISSING | COMPLETE: concise text explains current Android push applicability and separate future browser setup. | User-global backend booleans unchanged. No Web Push, permission request, subscription, service worker, inactive placeholder control or backend channel implementation introduced. |
| Loading, saving and errors: PARTIAL | COMPLETE for tested display states: presentation-only read/write marker distinguishes loading/refreshing/saving status and actionable read/write error copy. Reserved feedback space keeps loaded rows stable. Initial loading/failure contains no fake switches. | Unit tests plus Chromium delayed GET/PUT, initial failure, write failure, failed/successful reconciliation and stable row coordinates. Confirmation reflects the returned snapshot. |
| API, ownership and recovery: existing implemented behavior | PRESERVED: unchanged URLs, full three-boolean PUT body, parser, synchronous `run` lock, server-response installation, cancellation, uncertainty gate and deletion-uncertainty lock. | Each category covered by deferred PUT tests; all confirmed fields follow an authoritative response even if different from the request. Existing password, sign-out, deletion and late-read tests retained. SessionController/ApiClient still own identity/tab restrictions; this package adds no separate state owner or request path. |

Invariant/mutation review:

| Path | Preserved invariant / presentation change |
| --- | --- |
| GET / explicit reconciliation | Existing owned `run`, abort signal and parser; only successful GET installs preferences and clears notification uncertainty. A read marker supplies contextual copy; failed reads never unlock uncertain writes. |
| PUT from switch or row | Single label/input handler; existing synchronous lock excludes duplicate requests. Payload includes all confirmed fields with one deliberate change; only parsed server response installs confirmed values. Read/write marker is presentation metadata, never confirmed preference state. |
| Uncertain failure | Existing uncertainty remains until authoritative read. Retry sends GET only; all switches remain disabled. Deletion uncertainty is independent and still blocks notification actions. No mutation retry or new error-recovery flow. |
| Navigation / lifecycle | Existing Home → Account → Notifications history and identity ownership remain. Back during an operation remains blocked. On return, AccountSection owns entry focus; unmount aborts owned work. No listeners, timers or subscriptions were added. |

Focused validation: `npm run test:focused -- src/home/AccountSection.test.tsx src/home/Home.test.tsx` PASS (82 tests); `npm run typecheck` PASS. `node tools/notification-settings-smoke.mjs` PASS with actual React/SessionController/ApiClient and synthetic HTTP, at 320×844, 390×844 and 1440×900 in light/dark. Run Vite separately on 5174. Ignored captures/results: `artifacts/notification-settings/`. Live backend delivery, Android device, Safari and physical assistive-technology checks remain unverified. Final regression/build results follow below.

Final Package C: one full `npm test` PASS **850/850 in 39 files** (password/sign-out/deletion/auth/tab regressions retained); `npm run typecheck`, `npm run build`, `git diff --check` PASS. Build: 86 modules, existing >500 kB chunk warning (509.64 kB minified / 154.78 kB gzip). Chromium smoke PASS in all six width/theme combinations; no complete-suite rerun was needed. Eight scoped changed/new files: AccountSection and tests, Home focus restoration and test, notification CSS, notification smoke, scoped artifact ignore and this matrix. No dependency, API contract, Android/backend or unrelated profile/chat changes. Implementation remains uncommitted at `d846eb7` for review.

Follow-up — saving flicker and quiet completion: Chromium frame sampling reproduced every switch changing opacity from 1 to .5 and both action buttons from 1 to .38 on each PUT, then back. The screen now marks pending notification saves with presentation-only `data-saving`; CSS retains full opacity during those writes while native disabled semantics and the existing synchronous gate remain intact. Loading/uncertain failure still use disabled styling. Removed “Preferencias guardadas.”; completion leaves the status area empty. No request or response-installation changes. Extended smoke samples live DOM connectivity, screen geometry and every control's opacity across animation frames, asserting no saving flash/remount/layout jump and no success notice, while retaining single-PUT/reconciliation assertions. PASS at 320/390/1440 in light/dark; focused tests 82/82, final full suite 850/850, typecheck, build and diff-check PASS after this follow-up. Existing bundle warning and synthetic-HTTP/device limitations remain.

## Backend rate-limit compatibility (2026-11-08)

Base: fetched `origin/main` at `d846eb7`; local branch `feature/backend-rate-limit-contracts` in the separate Web worktree `../reals-web-rate-limit`. The existing notification-settings worktree and all sibling repositories were preserved. Backend reference: remote `development` verified at `17288aaf2ec38e6bc49e209685c962d21f7a2d12`; inspected via its already available `origin/development` object without modifying the backend checkout. Canonical contract: [provisioning rejection](https://github.com/Gtestino92/reals-backend/blob/17288aaf2ec38e6bc49e209685c962d21f7a2d12/docs/commons/api.md#provisioning-quota-rejection), `GlobalExceptionHandler`, `AccountProvisioningLimiter`/properties and pre-/post-auth rate-limit filters/properties. No duplicated backend contract file or client-side quota enforcement.

Android's current `core/network/ApiExecutor.kt` and `ApiError.kt` were inspected read-only: delta-seconds metadata, provisioning-quota Spanish copy and generic rate-limit copy inform Web parity. Previous Web status: PARTIAL (recoverable bootstrap already worked; retry metadata and focused copy were missing). Result: COMPLETE for covered compatibility paths, without changing layout/navigation or successful DTOs.

| Area / invariant | Implementation and review |
| --- | --- |
| Error contract | `auth/api.ts` adds optional numeric `ApiError.retryAfterSeconds` as a backwards-compatible fifth constructor parameter. ASCII nonnegative whole seconds only, whitespace trimmed; missing, dates, signs, fractions, duplicate/comma values and unsafe/excessive numbers are ignored, never clamped. A one-year advisory display bound covers the backend's configurable provisioning window maximum (365 days); larger general hints fall back to safe copy. No deadline, timer or eligibility inference. |
| HTTP/refresh | Existing request bodies, success parsing and 401 INVALID_TOKEN refresh stay unchanged. A 429 throws once with structured metadata; no refresh or automatic retry. Malformed envelopes remain invalid-response errors, optionally retaining a safe header. |
| Bootstrap quota | Existing `bootstrap`/`SessionController.load` behavior stays recoverable, with account/profile null until full bootstrap succeeds. Firebase identity is retained; quota is not a terminal code or an account-ban state. Existing retry/sign-out actions remain. `auth/errors.ts` supplies safe connection-limited copy and optional approximate wait; never IP, account-count or server diagnostic text. |
| Ready-session request | `SessionController.request` excludes HTTP 429 from account-prefix/terminal rebootstrap handling. Rate limiting cannot invalidate a ready identity or trigger background bootstrap, including the `ACCOUNT_PROVISIONING_LIMIT_EXCEEDED` prefix. Other auth/restriction handling remains unchanged. |
| Password reset | Only 429 RATE_LIMIT_EXCEEDED uses a neutral recovery-specific context in the existing error surface. Error metadata produces advisory text only. A rejected reset never sets `resetAt` or claims delivery. HTTP 202 retains the generic message and existing 60-second client cooldown. No automatic reset retry, Firebase change or new state. |
| Other consumers | Shared `safeMessage` recognizes generic rate limiting. Existing safe/actionable generic component fallbacks remain untouched; no per-chat/profile/photo/matchmaking edits or global retry infrastructure. |
| Async ownership | Existing generation, abort, observer epoch, StrictMode cleanup and tab ownership remain authoritative. Late quota failures after sign-out/replacement do not install error/session state. Manual retry reuses the owned Firebase user and reruns normal bootstrap; no new listeners, storage, polling or persistent countdown. |

Validation uses the existing API/error/App tests (including registration, restoration, manual retry, empty snapshots, pending/terminal auth, stale responses and password-reset success/error). A temporary native Chromium/CDP harness on Vite port 5175 exercised actual App/SessionController/ApiClient with synthetic Firebase/fetch responses at 390 and 1440px: quota with/without header, preserved Firebase/no ready UI, manual retry, neutral reset 429 without success cooldown, subsequent generic 202 and normal cooldown, and no overflow. This is browser verification with simulated responses, not a real backend/quota, email-delivery or physical-device test. No UI/CSS or Firebase persistence changes. Final commands/results follow below.

Final results: `npm run test:focused -- src/auth/api.test.ts src/auth/errors.test.ts src/App.test.tsx` PASS (122); `npm run typecheck` PASS; one final `npm test` PASS **900/900 in 39 files**; `npm run build` PASS (85 modules; existing >500 kB chunk warning, 508.80 kB minified / 154.65 kB gzip); `git diff --check` PASS. Temporary Chromium command `node "$env:TEMP\reals-rate-limit-smoke-6dwsvzl0.mjs"` PASS (16 checks, 390/1440px), with `npm run dev -- --host 127.0.0.1 --port 5175`; no persistent browser fixture or browser behavior changes added. Only API/error/session modules, their existing tests and this matrix changed. All work remains uncommitted for review.


## Account deletion recovery (2026-11-08)

Base: verified remote `origin/main` `ce9670d`, clean checkout, `feature/account-deletion-recovery` with no upstream. Read-only canonical references: Android `development` checkout `87e2979`, backend `development` checkout `5ed46b3`. Android `ui/account/AccountDeletionRecoveryScreen.kt`, its presentation tests, `ui/profile/DeleteAccountSection.kt` and sign-out instrumentation, `ui/root/SessionCoordinator.kt`, `RealsRootUiState`, reactivation/finalization use cases, `MeRepository` and API mappings; backend `MeController`, `FirebaseTokenFilter`, `UserService`, `UserDtos`, `GlobalExceptionHandler` and [API contracts](../../reals-backend/docs/commons/api.md). Android screenshot/device comparison remains unverified.

Audit before implementation: recovery layout/actions/errors/deadline were MISSING (generic restriction only); existing DELETE behavior PARTIAL (native confirm); generation, tab lease and Firebase ownership COMPLETE in the existing normal session path. No unrelated ban or appeal scope added.

| Area | Result / parity | Evidence and differences |
| --- | --- | --- |
| Dedicated screen / copy | COMPLETE for source-based structure: `auth/AccountDeletionRecovery.tsx`, responsive CSS, Reals tokens, recovery deadline, profile/photos retained and connections not restored warning, three Android actions. | Missing/invalid/reversed metadata explicitly requests refresh and blocks writes; does not invent a 30-day deadline. Visual pixel equivalence remains PARTIAL pending Android screenshot/device comparison. |
| Reactivation / DRAFT | COMPLETE for synthetic tests: typed restricted operation selects POST reactivation, validates same account ACTIVE, then fresh owned bootstrap. Only backend profile selects the next flow. | No optimistic profile, restoration claim or normal UI while DELETED. Session shell navigation flags reset outside ready to avoid carrying an earlier Home destination into DRAFT. |
| Keep / finalize | COMPLETE for tested behavior: keep only signs out. Finalization requires accessible destructive confirmation and validated same-account DELETED response with explicit null deadline before sign-out. | No claims about erasing retained audit data. Uncertain response requires read; a finalized GET with no usable deadline blocks further writes, without claiming that network/auth failure proves deletion. |
| Existing recoverable DELETE | COMPLETE for tested dialog paths: `auth/DeletionConfirmation.tsx`, `home/AccountSection.tsx`. Canonical 30-day explanation, Cancel / Programar eliminación, unchanged recoverable endpoint. | Native browser modal focus containment, cancel-first focus, Escape/Back dismissal and trigger focus restoration replace Android AlertDialog. Browser leaving the document remains platform navigation. |
| Errors / reconciliation / timers | COMPLETE for tested state paths: explicit finalized conflict, safe errors, uncertainty gate, manual GET; owned visibility/pageshow refresh. | Clock never decides eligibility; no polling or automatic write retry. Invalid metadata cannot unlock a write. Generic auth, network and 429 never prove finalization. |
| Accessibility / lifecycle / layout | COMPLETE for covered keyboard and simulated lifecycle paths; PLATFORM-LIMITED native dialog/system fonts. | RTL and focused synthetic Chromium scenarios; physical touch, TalkBack/VoiceOver, Safari, real Firebase and live backend remain unverified. |

Invariant / mutation review:

| Path | Ownership and installation rule |
| --- | --- |
| Bootstrap DELETED | `DeletedAccountError` retains parsed private account metadata; session installs account and null profile together in deletionRecovery. No profile/legal/local-verification endpoint is requested for DELETED. Invalid dates are sanitized and never formatted as valid deadlines. |
| Restricted operation entry | Only enum operations refresh/reactivate/finalize; normal `request` still requires ready. Requires owned Firebase identity, recovery phase, DELETED account, active tab lease and synchronous controller lock. Mutations additionally require valid ordered metadata and no uncertainty/terminal result. |
| Read / resume / retry | Same controller generation, abort signal and lock as writes. Only GET reconciles uncertainty; failed reads retain gate. Listener cleanup belongs to recovery mount. No private history or persistent storage. |
| POST reactivation | Exactly one request (including no INVALID_TOKEN refresh retry); parse and match account ID, require ACTIVE, invalidate old generation and bootstrap afresh before installing account/profile. Overlapping clicks/reads cannot race this operation. |
| POST finalization | Same exclusion and no retries; require server-confirmed DELETED and explicit null finalization deadline. Success delegates to owned sign-out, invalidates requests and clears account/profile; malformed success remains uncertain. |
| Error / terminal | Failed writes block all recovery writes until authoritative read; safe error copy never exposes payloads. ACCOUNT_DELETION_FINALIZED is distinct and disables recovery; 429/auth/transient errors do not establish terminal deletion. An uncertain write is never automatically repeated. |
| Sign-out / replacement / tab loss / StrictMode | Existing generation and lease abort reject late results, including fetchers ignoring abort. Replacement clears private account/profile; cleanup aborts only resources it owns and never changes deletion schedule. Sign-out failure remains explicit and retryable. |

Validation results follow after final checks. Browser fixtures are synthetic and do not establish real backend retention, Firebase deletion/disable, scheduler timing, OAuth or device parity.

Focused validation: `npm run test:focused -- src/auth/AccountDeletionRecovery.test.tsx` PASS (27 new scenarios); `npm run test:focused -- src/home/Home.test.tsx src/onboarding/Onboarding.test.tsx` PASS (174), with existing account deletion regressions adapted to the accessible dialog. Initial full suite found four old native-confirm test interactions; those were updated without removing regression assertions. Chromium command `node tools/account-deletion-recovery-smoke.mjs` PASS (24 checks at 390×844 and 1440×900) on Vite 5174; inspected recovery and confirmation screenshots against Android source structure. Browser covers cancellation/focus, Escape, Back, uncertain POST → GET reconciliation → actual DRAFT setup, finalization and keep/sign-out. Ignored artifacts: `artifacts/account-deletion-recovery/`. Native dialog and browser system fonts remain justified platform adaptations. No device or Android screenshot equivalence claimed.

Final results: `npm test` PASS **932/932 in 40 files**; `npm run typecheck` PASS; `npm run build` PASS (89 modules, existing >500 kB bundle warning: 516.92 kB minified / 156.94 kB gzip); final `node tools/account-deletion-recovery-smoke.mjs` PASS (24 checks); `git diff --check` PASS. UTF-8/malformed-accent scan of added UI/test/session text is clean. Fourteen scoped changed/new files: App; auth API/session, recovery screen/tests/CSS and shared deletion dialog; AccountSection and account/Home/onboarding regression tests; Chromium fixture; artifact ignore; this matrix. No dependencies, sibling repository changes, commits, pushes, PRs or deployment. Live backend/Firebase, permanent-retention effects, real-device accessibility and Android screenshot comparisons remain outstanding. Recovery writes deliberately stay disabled for missing/malformed metadata until a valid owned read; this conservative error adaptation differs from Android's fallback 30-day copy.

## Account suspensions and permanent ban appeals (2026-11-09)

Base/HEAD: fetched `origin/main` `f74d749b2d31039c0c8b9a934fc42bfeb49c2683`; clean initial tree; `feature/account-suspension-appeals`, no upstream. Read-only fetched references: Android `origin/development` `87e297942308b8fa9bbad1efe8df8f0450df1300`, backend `origin/development` `17288aaf2ec38e6bc49e209685c962d21f7a2d12`. Inspected current Git objects, not just historical documentation.

Android audit: `ui/account/PermanentBanAppealScreen.kt` and presentation tests; `SessionCoordinator.kt` appeal handling and coordinator test scenarios; `RealsRootUiState.kt` suspension/Back policy; appeal DTO, repository and mapper. Backend audit: `FirebaseTokenFilter`, `SecurityConfig`, `PenaltyService`, `AccountBanPolicyService`, `PenaltyAppealService`, `MePenaltyAppealController`, DTOs, `PlainText` validation and appeal integration tests; [shared API contract](../../reals-backend/docs/commons/api.md). Existing deletion recovery source/tests and sign-out confirmation remain the Web styling/ownership references.

Pre-implementation audit: suspension layout, appeal form, statuses, loading/disabled/error recovery and restricted API operations MISSING; generic restriction handling PARTIAL; ready-session generation/abort/tab isolation COMPLETE. No suspension gestures or application Back destination in Android; browser document navigation is PLATFORM-LIMITED. No polling/countdown is required.

| Area | Result and implementation | Evidence / outstanding differences |
| --- | --- | --- |
| Temporary suspension | COMPLETE for simulated behavior: dedicated heading, neutral copy, sanitized optional timestamp, manual bootstrap and sign-out; `auth/AccountSuspension.tsx`, `suspension.ts`, `session.ts`. | Invalid/missing/impossible dates omitted. Past and future timestamps never authorize access; only full bootstrap does. No timer, polling or background retry. |
| Permanent appeal states | COMPLETE for tested transitions: explicit GET `/api/me/ban/appeal`, AVAILABLE/PENDING/REJECTED/APPROVED; inconsistent or unknown status/banActive fails closed with refresh. | No profile/Home/chat requests while restricted. Optional appealedAt/reviewedAt are unused presentation metadata and never authorize transitions. |
| Form / submission | COMPLETE for covered behavior: canonical Android title/body/field copy, multiline, UTF-16 1000-unit cap and count, trimmed nonblank plain text, one deliberate POST expecting 201; authoritative GET after success/conflict/uncertain failure. | Backend control-character/markup validation applied locally. Draft retained through transient errors. Failed GET preserves uncertainty and disables writes; failed POST followed by AVAILABLE retains actionable error. Manual refresh is also offered in AVAILABLE for explicit reconciliation. |
| Approved bootstrap | COMPLETE for covered behavior: APPROVED requires banActive=false, fresh identity-owned normal bootstrap. Failure retains approval with explicit retry; newer temporary/permanent/deletion state wins. | No optimistic active account/profile, resubmission or navigation loop. Backend alone chooses normal flow. |
| Accessibility / layout / navigation | COMPLETE for tested focus, semantic label/count, alerts/status, keyboard and cancellation; responsive editorial CSS and existing sign-out modal. | Browser Back cannot install normal UI. Sign-out remains available during requests so owned work can be canceled. Fonts, browser textarea/resize, desktop width, retained Reals header, extra refresh and plain-text helper differ from Compose; exact visual parity PARTIAL. No Android screenshot/device, Safari, screen-reader or virtual-keyboard equivalence claimed. |

Invariant / mutation review:

| Entry / response path | Ownership / atomic state rule |
| --- | --- |
| Initial or later domain ban | Retire generation and abort concurrent requests immediately; install restriction with null account/profile together, then only explicitly allowed appeal GET. General `request` still requires ready. |
| GET / POST entry | Owned user, active tab, phase and synchronous controller lock. POST additionally requires confirmed AVAILABLE, valid draft and no uncertainty. No arbitrary restricted URL/method exposed. |
| POST / reconciliation | No INVALID_TOKEN POST replay. Confirmed 201, malformed success, network failure and already-submitted conflict reconcile via GET; GET may refresh INVALID_TOKEN once using existing ApiClient rules. All other failures remain safe and explicit; terminal identity failures use normal auth recovery. |
| GET install / approval | Validate status plus banActive before installing. Only valid GET clears uncertainty. Approved bootstrap uses a new generation; transient failure preserves approval, profile remains null. A restriction from bootstrap supersedes approval. |
| Sign-out / identity / tab / cleanup | Existing generation, abort and observer epoch reject late results, including synthetic fetch ignoring cancellation. Identity replacement clears appeal metadata and draft via unmount. StrictMode cleanup cancels the first scheduled load; no new lifecycle listeners or timers. |

Validation is synthetic HTTP/Firebase with actual React/session/API components, not live backend or device validation. Focused `npm run test:focused -- src/auth/AccountSuspension.test.tsx src/auth/AccountDeletionRecovery.test.tsx src/App.test.tsx` PASS (109). `npm run typecheck` PASS. Chromium `node tools/account-suspension-smoke.mjs` PASS at 390x844 and 1440x900, using Vite on 5174: focus, real text entry/count, Back, uncertain write reconciliation, rejected state, approval failure/retry into actual DRAFT setup, past expiry remaining restricted, sign-out modal cancellation/confirmation and no overflow (20 explicit checks plus awaited state assertions). Captures/results ignored under `artifacts/account-suspension/`; mobile AVAILABLE screenshot inspected against source structure. Real Firebase tokens, backend transactions, Android screenshots and physical devices remain unverified.

Initial full regression: 962/963 passed; one older onboarding assertion expected the replaced generic ban alert. Updated that assertion to require the dedicated suspension heading, preserving no-ready/sign-out checks. No implementation failure or removed coverage. Final results follow below.
Final validation: `npm test` PASS **963/963 in 41 files** after updating the obsolete onboarding assertion; `npm run test:focused -- src/onboarding/Onboarding.test.tsx` PASS (104). `npm run typecheck`, `npm run build`, final `node tools/account-suspension-smoke.mjs`, `git diff --check` and UTF-8/mojibake scan PASS. Build: 92 modules, 522.75 kB minified / 158.69 kB gzip; existing >500 kB warning remains. Eleven scoped files changed/new: App and its regression test; session controller; suspension UI, CSS, parser/validation and 31-scenario test file; onboarding regression assertion; Chromium smoke; artifact ignore; this matrix. No dependencies, backend/Android edits, commits, pushes, PRs or deployments. Remaining work is live integration and device/visual validation described above.


## Administrative backoffice (2026-11-09)

Scope: new Web-only administrative surface, separate from suspended-user appeals. Android audit searched current `app/src/main` UI/navigation/network and unit/instrumentation tests for admin controllers, moderation queues, diagnostics and appeal review. No Android admin flow or admin API client was found; `ProfilePhotosSection.kt` / "Administrar fotos" is the ordinary user's own-photo editor and is outside this scope. The existing Android palette/tokens and Web session/dialog conventions are reused. There is no Android admin screenshot/gesture flow against which to claim exact visual parity.

| Area | Expected behavior / reference | Web location | Status / evidence / outstanding difference |
| --- | --- | --- | --- |
| Admin UX, responsive structure | Browser-only list/detail with four sections, manual refresh, loading/empty/error/denial | `src/admin/Admin.tsx`, `admin.css` | PLATFORM-LIMITED Android comparison; Web synthetic Chromium 390/1440 smoke passed, mobile capture inspected. Physical devices and assistive technology unverified. |
| Authorization and lifecycle | Backend Admin*Controller, FirebaseTokenFilter; existing SessionController and TabGate | `src/App.tsx`, `src/admin/store.ts`, shared API/session | COMPLETE synthetic session/HTTP coverage: ready-only, backend status/TOTP/grant confirmation before diagnostics, 401/403 retirement, identity/logout/tab/Back cleanup. Live Firebase/backend/Access unverified. |
| Photos | AdminProfilePhotoModerationController + DTO: exact photoVersion, approve/reject, notes, conflicts | Admin model/store/UI | COMPLETE synthetic behavior; queue pages 20 within backend cap 100. Live signed images/moderation unverified. |
| Reports and penalties | AdminSafetyReportController, AdminSafetyReportDtos, PlainText | Admin model/store/UI | COMPLETE synthetic read/decision paths: filters, priority, detail/snapshot/text/audio control, ordinary versus abusive dismissal, temporary/permanent sanctions. Live audio/CDN and backend transactions unverified. |
| Report moderation workspace (W8) | Same contracts; readable list/detail, conversation, counters, technical metadata, per-action consequences | `src/admin/ReportList.tsx`, `ReportReview.tsx`, `reports.ts` | COMPLETE for synthetic jsdom tests (`src/admin/reports.test.tsx`); PLATFORM-LIMITED (no Android admin). Narrow layouts show only the list or the detail; the same report keeps its in-memory draft without a reload. Narrow mode simulated via `matchMedia`; real narrow/desktop layout and live evidence unverified. See [admin security](admin-security.md#safety-report-moderation-workspace-w8). |
| Evidence audio (W9) | Report detail GET reissues audio read URLs; shared participant player behaviour | `src/admin/ReportReview.tsx`, `store.ts` (`renewAudio`), `src/chat/MessageAudio.tsx` | COMPLETE for mocked-media tests (`src/admin/evidenceAudio.test.tsx`, `store.test.ts`). Leaving the narrow detail retires playback, including a pending renewal; starting a player cancels others' pending renewal (shared `MessageAudio` correction). Physical playback failure cause unverified; see [admin security](admin-security.md#evidence-audio-playback-and-renewal-w9). |
| Permanent-ban appeal review | AdminPenaltyAppealController, PenaltyAppealDtos | Admin model/store/UI | COMPLETE synthetic queue/notes/decisions behavior; public decision DTO parsed separately. Source report opens a detail-only context with no appeal rows, list filters or pagination; return reloads pending appeals and rejects late detail responses. Refresh/decision reconciliation retain context without a full reports query. No individual appeal-detail endpoint invented. Live approvals unverified. |
| Diagnostics | AdminDiagnosticsController + DTO | Admin model/store/UI | COMPLETE synthetic counters/timestamps; manual GET, no polling/graphs. |
| Gestures, navigation, keyboard | Browser native controls/modal Escape/focus and ordinary Back; no Android admin gestures found | Admin + SessionApp route | PLATFORM-LIMITED comparison; Chromium confirmation focus/Escape, route entry and responsive layouts passed. RTL pending-request Back disposes owner. No sensitive history entries. |
| Production edge/media security | Backend security remains authoritative; Google eligibility, backend TOTP and short-lived revocable admin authorization required; Cloudflare Access optional | [admin-security.md](admin-security.md) | PARTIAL overall: Web MFA/App Check integration implemented against backend fd99b5e5; synthetic HTTP/SDK coverage only. Production BLOCKED on external configuration, real Firebase/backend and applicable media verification. |

Mutation invariants, all response-installation paths, pagination limitations and deployment verification are maintained in [admin security](admin-security.md), not duplicated here. Backend reference was read-only `development` at `5ed46b3abf65950b9744505d5dc254d1eecaf574`.

Validation: `npm run test:focused -- src/admin/Admin.test.tsx src/admin/store.test.ts src/App.test.tsx src/App.ownership.test.tsx src/auth/api.test.ts` PASS 141; `npm run typecheck` PASS; `npm test` PASS 993/993 in 43 files; `npm run build` PASS (separate Admin JS 16.76 kB / gzip 5.64 kB; existing main >500 kB warning persists); `node tools/admin-smoke.mjs` PASS at 390x844 and 1440x900 (16 explicit checks plus awaited flows); `git diff --check` PASS. No real Firebase, backend, Cloudflare/CDN or physical device validation is claimed.

### Administrative MFA integration (Web-specific)

Android audit: existing `FirebaseAuthRepository.kt`, `SessionCoordinator.kt` Google flow and `LoginScreen.kt`, plus auth unit/instrumentation sources. Ordinary Android password/Google choices and busy/ownership principles remain intact. No administrative MFA, enrollment, navigation, gestures or screenshots were found; no Android files were changed. Backend is authoritative: [handoff](../../reals-backend/docs/web-admin-integration-handoff.md) at observed merge fd99b5e5a7c0536fcf7c658e31d3877fd727e8e5.

| Behavior | Audit before implementation | Current Web implementation / evidence |
| --- | --- | --- |
| Visual structure, touch/pointer, scrolling, keyboard/focus, loading/disabled/error | MISSING MFA; PLATFORM-LIMITED Android comparison | `AdminGate.tsx` reuses existing admin CSS tokens/native accessible form, text six-digit field with numeric keyboard and code clearing. Synthetic Chromium mobile/desktop captures; physical keyboard, devices and assistive technology remain unverified. |
| Entry/eligibility, Google freshness, password switch | MISSING | `auth/firebase.ts`, `admin/access.ts`; status and verified token context, synchronous reauth popup, explicit logout/Google guidance. COMPLETE for synthetic tests; live Firebase claim semantics unverified. |
| Backend interactions, TOTP, errors/recovery, lockout | MISSING | Status/verify/status before privileged UI; explicit errors and Retry-After, no retry/enrollment/local TOTP. COMPLETE for synthetic contract tests; real backend integration unverified. |
| Navigation/Back, state/lifecycle, expiry, background/resume | PARTIAL diagnostic-only gate | Memory-only grant/header, absolute expiration, revoke before logout, internal mode switches retain the session grant; explicit revoke/logout and pagehide retire it; ordinary visibility and visual remount retain the session-owned grant and original deadline, with status on resume; existing ownership/domain/mutation guards. COMPLETE for tested synthetic cases; document-close server revocation cannot be guaranteed. |
| App Check | MISSING | Real SDK Enterprise/v3 provider and transport token source. PARTIAL: supplied Enterprise configuration and official debug opt-in now set locally; debug enabled only in Vite DEV on localhost/127.0.0.1. Adapter mocks pass; real Chromium exchange for an unregistered disposable debug credential returned 403. Register the operator Chrome credential and verify JWT/backend acceptance; see [local workflow](local-development.md#local-web-app-check-debug-provider). |
| Android gestures/animations/system Back | PLATFORM-LIMITED | No Android administrative equivalent. Browser native form/navigation and existing confirmation behavior; no invented admin gestures or animations. |

Invariants, response-installation matrix, external configuration and live integration blockers: [admin security](admin-security.md#administrative-invariants-and-response-installation-review). This entry supersedes historical diagnostic-only authorization and deferred-MFA notes above without claiming real attestation or device parity.

Administrative lifecycle regression follow-up: source audit and native Chromium proved hidden visibility/visual cleanup incorrectly revoked a valid grant without a document reload. `AdminGate`, `access` and the App route listener now preserve the operational-session credential through ordinary tab switches/remounts, without persistence or lifetime extension. COMPLETE for tested synthetic cases: same backoffice DOM on real unrelated-tab activation, one-minute simulated visibility, StrictMode/key remount, expiry during late status, identity replacement/signout, explicit Back, pagehide/pageshow and actual Web Locks ownership transfer/reacquisition. Real device discard, historical user browser navigation and live backend evidence remain unverified. No Android administrative equivalent exists; no Android/backend changes. Investigation, A-E distinctions and security/mutation review are maintained in [admin security](admin-security.md#administrative-visibilityremount-regression).

### Reals / Admin mode switcher (confirmed retention policy)

Android audit: `HomeAccountSection.kt` Account/notifications/password/deletion/sign-out UI and the existing Home/profile navigation source and tests. No Android administrative mode or grant flow exists. Existing Account controls/tokens/guards remain the visual reference; the new entry is a justified Web-only adaptation.

| Relevant behavior | Before | Current implementation / evidence |
| --- | --- | --- |
| Account eligibility and login | MISSING entry; direct /admin only | COMPLETE for synthetic tests: normal login always regular; actual Google token context plus ready ACTIVE account plus HTTP-200 configured status; no grant needed; no entry for password, regular Google, restricted/failed/malformed checks. `useAdminEligibility`, SessionController, AccountSection; current-context and late-response coverage. |
| Mode navigation, Back/Forward, guarded work | MISSING switcher; route exit revoked | COMPLETE for tested paths: shared Home history/guards, same-document /admin, Account return, stale-owner rejection, active chat/search, pending profile/Account/admin operations and unsaved profile drafts. Existing profile-question history/borrador tests remain. Native Chromium roundtrip plus RTL guards; physical Back/assistive technology unverified. |
| Grant lifecycle | PARTIAL against newly confirmed policy | COMPLETE synthetic retention: unmount private stores/media and block privileged requests in normal mode; preserve only session-memory token and original expiresAt; fresh status before private reads on return; expire in normal mode; separate explicit revoke; full-page/identity/lease/logout boundaries. No persistence or lifetime extension. |
| Layout, keyboard/touch, errors | PLATFORM-LIMITED Android comparison | Reused normal Account outlined-button tokens and Admin header controls. Native Chromium mobile/desktop layout/entry checks; eligibility errors hide the entry, existing MFA feedback remains. No Android equivalent screenshots, real device or screen-reader claim. |

Source mapping, invariant/response matrix, exact validation commands, initial timeout and remaining live checks are maintained in [admin security](admin-security.md#confirmed-reals--admin-mode-policy). This confirmed mode-retention policy supersedes the earlier explicit-internal-route-exit revocation notes, without weakening actual document exit, identity, ownership, expiry or backend denial.


### Header entry, MFA modal, recovery controls and login continuity

Follow-up to reviewed Web baseline `74d93d1`. Android source audited: `ui/auth/LoginScreen.kt` busy/form behavior; `ui/root/SessionCoordinator.kt` authentication/backend phases; `ui/matchmaking/MatchmakingHomeScreen.kt` Home/Account/navigation and PullToRefreshBox; `HomeAccountSection.kt` preferences/status recovery. Existing Web hooks/tests retain domain behavior. No Android administrative MFA/entry equivalent exists; the user explicitly requested these Web presentation changes. Android and backend remain read-only.

| Behavior audited | Status for this change | Web mapping / remaining difference |
| --- | --- | --- |
| Header layout, mobile/desktop, touch/pointer | PLATFORM-LIMITED admin comparison; implemented Web adaptation | `Home.AdminEntry`, `home.css`, session header for incomplete profiles; backend-confirmed session eligibility replaces Account effect. No Android admin screenshots exist. |
| Google/OTP, loading/errors, keyboard/focus/scroll | PLATFORM-LIMITED admin comparison | Native `AdminGate` modal over Reals; six slots/one input, paste/autofill/numeric input, guarded auto-submit, explicit popup, Escape/focus restoration and viewport scrolling. Real device/assistive-technology validation remains. |
| Navigation/Back, guarded forms/chat, lifecycle | Existing Android navigation principles preserved | `ReadySession` and shared `useHomeNavigation`: verification before normal entry route change, secure direct URL/history, ordinary UI/store isolation, retained memory grant and fixed server expiry. Android has no corresponding grant flow. |
| Healthy refresh vs recovery/foreground | Intentional user-requested Web difference | Healthy buttons removed; existing lifecycle reads and contextual failed/uncertain/status/permission recovery retained. Android pull-to-refresh gestures are not added or claimed as equivalent here; Home later gained an app-owned pull gesture (see [W1](#home-refresh-and-chat-ux-refinements-w1)). No new polling or mutation retry. |
| Login visual shell/bootstrap/security | Implemented Web lifecycle adaptation | Same `LoginScreen` nodes across checking/authentication/loading; disabled form plus status, ready-only protected content. Android busy/invalid/restricted behavior remains reference; no artificial delay/animation. |

Exact invariants, response paths, validation and remaining integration/device work: [admin-security.md](admin-security.md#frontend-ux-and-lifecycle-follow-up-baseline-74d93d1). This supersedes earlier references to `useAdminEligibility`, Account entry and a standalone six-digit MFA screen, preserving historical validation records above.


Validation for this follow-up: final full Vitest PASS 1137/48 files with `--maxWorkers=2`; final focused modal/mode/remount PASS 44; typecheck/build/diff checks PASS; native Chromium synthetic desktop/mobile smoke PASS 76 assertions plus awaited scenarios, with visual inspection of login/bootstrap, Home header, modal and backoffice. This verifies the listed Web adaptations only; physical device keyboards/autofill, screen readers, real Firebase/backend and other engines remain unverified for this change. Existing >500 kB main-bundle warning persists.

### Foreground continuity, login bounds and OTP feedback (base `25950ae`)

Login follow-up at `471d396`: removed bootstrap's “Cerrar sesión” action and its empty reserved space. The login now matches Android's form-only busy state; Account/Admin and failed-session recovery retain their existing logout actions. Authentication and bootstrap ownership are unchanged.

Validation: login/App focused 76/76 PASS; full Vitest with `--maxWorkers=2` 1154/1154 PASS in 48 files; typecheck/build/diff check PASS. Synthetic desktop/mobile Chromium smoke and visual login inspection PASS. Bootstrap cancellation/late-response coverage now invokes SessionController directly instead of the removed button; no cancellation/security test was dropped. Existing bundle-size warning and real-device/Firebase validation limits remain.

Residual flicker at `64eff2e`: consistent pending login text through backend bootstrap; loaded affinity summary no longer adds a temporary row during foreground refresh; initial authorized Home has noninteractive structural loading placeholders. Android busy/loaded-model principles are retained; skeleton appearance is a Web adaptation (PARTIAL visual parity). See the [measured residual flicker review](lifecycle-ux-review.md#residual-flicker-follow-up-64eff2e) for invariants and synthetic browser evidence.

Focused follow-up at `fadc3fb`: explicit administrative closure now retires authority and returns Home without a new MFA challenge; ordinary return still retains the grant. Google confirmation appears only for stale authentication. These are authorized Web admin adaptations (PLATFORM-LIMITED Android comparison: no corresponding admin feature); see the action/response matrix in [admin security](admin-security.md#explicit-administrative-closure-fadc3fb-follow-up).

Android audited: `LoginScreen.kt`, `SessionCoordinator.kt`, `MatchmakingHomeScreen.kt` busy/IME/refresh behavior. Backend administrative grant contract remains unchanged. The [lifecycle review](lifecycle-ux-review.md) owns the invariant matrix, reproducible browser probe, evidence and limitations.

| Behavior | Status | Web adaptation / limitation |
| --- | --- | --- |
| Loaded model during foreground reads | COMPLETE for covered Web flows | `AdminStore` foreground read retains list/diagnostics and local page; Home's existing model retention remains. No new polling or automatic mutation retries. |
| Stable login authentication/bootstrap shell | COMPLETE in synthetic Chromium; PLATFORM-LIMITED IME parity | Reserved description/cancel space; same inputs through checking/auth/loading. Browser focus no longer substitutes for actual Android IME insets; scrolling is retained. Physical keyboard/device validation remains. |
| Six-digit OTP focus, pending, errors, confirmed success | PLATFORM-LIMITED Android comparison (no admin equivalent) | One accessible input, active slot/caret, request exclusion, Retry-After, backend-confirmed 400ms success and reduced-motion static feedback. Device autofill and assistive technology remain manual checks. |
| Lifecycle / expiry / identity / Back / ownership | Existing boundaries preserved | Commit/memory owner remains session-scoped; success timer has no authority. Cancel/unmount/context invalidation interrupts navigation; shared lease abort listener survives individual subscriber cleanup. |


## Navigation flicker audit (2026-11-12)

Android references inspected: `ui/root/HomeCoordinator.kt`, `ProfileEntryCoordinator.kt`, `HomeProfileRoutingRules.kt`, `NotificationPreferencesCoordinator.kt`, `AffinityQuestionnaireOperationHandler.kt`, `ProfileQuestionOperationHandler.kt`; `MatchmakingHomeScreen.kt`, `CreateProfileScreen.kt`, `AffinityQuestionnaireScreen.kt`, and existing Home/notification routing tests. Android retains identity-owned reads and saveable drafts, distinguishes initial loading from refresh, and owns system navigation through its coordinators. Backend contracts remain in `../reals-backend/docs/commons/`. This row records transition presentation only; existing feature entries remain authoritative.

| Area | Status | Web implementation / evidence / outstanding differences |
| --- | --- | --- |
| Retained normal read models / revalidation | COMPLETE for tested synthetic paths | Home/Onboarding owners retain confirmed profile/preferences/questions; Account/affinities retain existing models. Writes block during failed or pending reconciliation. Account/profile ID owns lifetime; no storage. |
| Initial-loading visual structure | PARTIAL | Static noninteractive first-load placeholders in Onboarding, Notifications, Affinities and Questions. Stable shell/header; approximate variable content geometry is a browser adaptation, not pixel-verified Android parity. |
| Activity / Search / Chat lifecycle | COMPLETE for tested paths | Existing authoritative queue/cancel/chat guards preserved. Actual-App Chromium terminal Chat return retains Home. Exhaustive gestures/audio/real-device flow not revalidated by this task. |
| Navigation / focus / scrolling | PARTIAL | Shared history and unsaved/in-flight guards retained; Notifications focus restoration; Home origin scroll retention. Heading focus remains the ordinary destination convention. Physical Back, virtual keyboard and assistive technology remain unverified. |
| Admin privacy and mode switching | PLATFORM-LIMITED | No Android equivalent. Ordinary tree stays hidden/suspended; privileged views/evidence dispose on exit; only existing valid in-memory grant survives. Chromium/RTL cover expiry/revocation/identity/pagehide and guarded Back/Forward. |
| Responsive rendering / errors / motion | PARTIAL | Desktop/mobile synthetic frame samples and inspected screenshots. Failed reads preserve content with explicit recovery; errors can add layout height. Static placeholders have no animation. Physical-device and Android screenshot equivalence remain unverified. |

See [causes, invariants, measurements, exact validation and limitations](navigation-flicker.md); no claim that compilation establishes full Android parity.

## Password dialog and login checkbox presentation (2026-11-12)

Base `a35a093`, clean `feature/admin-mfa-integration`. Read-only Android audit: `HomeAccountSection.kt` delegates to `ChangePasswordDialog` (three masked outlined fields, account/Google explanation, local/operation errors, pending controls, dismiss/success cleanup); `HomeAccountSectionChangePasswordTest.kt`, layout/accessibility tests; `LoginScreen.kt` and auth-mode tests (one full-row toggle, default off, pending exclusion). Existing palette, typography and shapes remain the reference. No backend integration change.

| Area | Before | Current implementation / evidence |
| --- | --- | --- |
| Password presentation | PARTIAL: browser-default controls inside a minimally styled dialog | `AccountSection.tsx` / `password-dialog.css`: Reals serif heading, gold divider/outline, paper surface, floating outlined masked fields, primary Save and outlined Cancel, token error panel. COMPLETE for the requested styling; exact Android font/pixel equivalence remains PLATFORM-LIMITED. |
| Checkbox presentation | PARTIAL: OS checkbox appearance varied by platform | `login.css`: 20px outlined control with CSS check mark, primary checked palette, 48px whole-row target, visible keyboard focus, hover treatment and existing disabled state. Native checkbox semantics and forced-colors fallback; no added animation. COMPLETE for tested Chromium paths. |
| Navigation, input and accessibility | Existing modal/history/busy guards and native label association | PRESERVED. Dialog heading/description explicitly associated; form reports busy state. Cancel/Save visual order matches DOM order in both responsive layouts. Chromium verifies label click/Space, modal focus, Escape busy/idle, masking and clear-on-reopen. |
| Mutation/response invariants | Existing Account `run` owner and session/Firebase credential flow | UNCHANGED: current/new/confirmation remain local; no password logging/storage; local validation prevents writes; pending duplicate/exit guards remain; wrong-current feedback, success and dismissal cleanup remain. New useId only associates presentation; no API, persistence, timers, response-installation or async ownership paths added. |
| Android differences / outstanding validation | Existing platform adaptation | Browser copy keeps “Mantener sesión iniciada” and Web/Google persistence explanation. Android clears local password-validation feedback while typing; Web's existing clear-on-submit behavior is retained in this visual-only change. Physical Android keyboard/Back, TalkBack/VoiceOver, Safari and real password changes remain unverified. |

Validation: `npm run test:focused -- src/home/AccountSection.test.tsx src/auth/LoginScreen.test.tsx` PASS 34/34; standalone `npm run typecheck` and `npm run build` PASS (existing >500 kB bundle warning). `node tools/auth-controls-smoke.mjs` PASS all six 320/390/1440px × light/dark Chromium scenarios plus forced-colors native fallback. Isolated real React components with synthetic dependencies, no Firebase/backend requests. Native pointer/Space, unchecked/checked/busy, empty/filled/error/pending password, no horizontal overflow, minimum field/action sizes, successful close and cleared reopen verified. Screenshots in ignored `artifacts/auth-controls/`; mobile light dialog, desktop dark filled/error and mobile checked login inspected. Final `npm test -- --maxWorkers=2` PASS 1156/1156 in 48 files; `git diff --check` PASS. No commit/push, environment-file or Firebase configuration changes.


## Automatic session restoration presentation (2026-11-12)

Base `d0864d4`, clean `feature/admin-mfa-integration`. Android references: `RealsApp.kt` routes Checking/LoadingSession to FullScreenMessage; `SessionCoordinator.kt` keeps manual login busy and can suppress the loading-state replacement. Web adaptation: retain the existing seal, Reals typography/divider and theme tokens with an atomic accessible loading status.

| Area | Status / implementation / evidence |
| --- | --- |
| Initial checking / restored bootstrap | COMPLETE for tested synthetic paths: `App.tsx` shows a minimal branded shell for checking or loading with null operation; no login inputs. No artificial delay. |
| No Firebase user / manual authentication | PRESERVED: login appears immediately on confirmed null identity. signIn/signUp/google operation survives manual bootstrap, retaining LoginScreen and pending feedback. No new persisted flags or state. |
| Failures / security / ownership | PRESERVED: only render selection changes. Existing recoverable/restricted/session-error branches, retry/sign-out, phase/operation transitions, response installation, identity invalidation, Firebase persistence and tab ownership remain unchanged. No mutation or resource lifecycle paths added. |
| Visual / browser limitations | PARTIAL Android pixel parity: source-based branded Web adaptation. Native Chromium with synthetic App/SessionController/HTTP confirms checking/restoring without form, Home success and immediate null-user login at 390/1440px in light/dark. Screenshots saved locally in `artifacts/auth-controls/`; physical device, real Firebase and assistive-technology testing remain unverified. |

Focused `npm run test:focused -- src/App.test.tsx`: 56 passed, including delayed successful restoration, null user, same DOM through manual email/Google bootstrap and actionable restoration failure. `npm run typecheck` and `npm run build` passed (existing bundle-size warning). `npm run test:focused -- src/App.test.tsx src/onboarding/Onboarding.test.tsx`: 162 passed. Final `npm test -- --maxWorkers=2`: 1158 passed in 48 files; `git diff --check` passed. Existing onboarding loading-copy expectations were updated after the first full run. No backend/Android/Firebase configuration/environment-file changes, commit, push or merge.


## Visual Review: partner profile increment (2026-11-12)

Reference audit: Android `development` `87e2979`, backend `development` `01cee43` (read from Git without changing sibling checkouts). Android sources under `app/src/main/java/com/reals/app/`: `ui/chat/VisualApprovalScreen.kt`, `VisualProfileCard.kt`, `VisualAffinityIndicatorsCard.kt`, `VisualApprovalLifecycle.kt`, `VisualProfilePhotoLoadingPolicy.kt`, `ui/root/VisualApprovalCoordinator.kt`, `ui/matchmaking/HomePendingScreens.kt`, and `domain/model/ProfilePhoto.kt`. Inspected related presentation, question, affinity, lifecycle and coordinator tests. Backend: `MatchController`, `ProfileDtos.VisualProfileResponse`, `ProfileQuestionDtos.PublicProfileQuestionResponse`; [API lifecycle](../../reals-backend/docs/commons/api.md#matches) and [state machine](../../reals-backend/docs/commons/state-machine.md). No reference screenshots for this flow were located; visual comparison uses source structure and existing Web tokens, not a claimed pixel comparison.

Before implementation: entry and profile presentation **MISSING**; retained Home/history **COMPLETE** as existing infrastructure; visual lifecycle/error integration **MISSING**; full Android action flow **MISSING** and outside this increment.

| Behavior | Web implementation / status | Evidence and outstanding differences |
| --- | --- | --- |
| Explicit Pending/Activity entry by matchId | `Home.tsx`, `useHomeNavigation.ts`: COMPLETE | Existing cards retained; First Chat automatic routing unchanged. No automatic Visual Review open. Home integration regression. |
| Review editorial sequence | `visual/VisualReview.tsx`: COMPLETE | Identity, first approved photo, bio, second photo, positive affinities, third photo, selected questions, remaining photos. Blank optional blocks omitted; photo order by position, moderation approval required. Parser/presentation tests. |
| Name, age, photo aspect/counters, inserted sections | COMPLETE functional; PARTIAL visual | Existing Web paper/gold tokens and 4:5 crop; Android Material components replaced by semantic HTML/CSS. Native lazy images instead of Android progressive prefetch; no new prefetch infrastructure. |
| Affinities and public questions | COMPLETE | Backend positive indicators only; unique categories, maximum three; public selected questions ordered by position. No private answers or personal message GET. |
| Authorized load, deadline, changed/expired/denied match | COMPLETE functional; PARTIAL deadline presentation | Match participation/state checked before visual-profile GET. Backend access endpoint authoritative; deadline triggers revalidation, never a local business transition. Errors clear content; terminal outcomes offer Return, transient outcomes Retry. Absolute profile deadline shown; Android relative countdown/ten-minute warning and match-only deadline fallback remain absent. |
| Refresh/background/session replacement | COMPLETE for tested paths | Refresh, 30-second foreground revalidation, online/resume and advisory deadline; background clears content and aborts reads. Session/context and request ownership reject obsolete responses. Unit coverage includes late reads, replacement, logout and navigation. |
| Browser Back/Forward, Home ownership and scroll | COMPLETE for simulated scenarios | History stores matchId only, never partner data/URLs; retained Home stays mounted. Return restores Activity and scroll, Forward reloads. Unit integration plus Chromium 390x844/1440x900. |
| Loading, failed and empty images, errors/recovery | COMPLETE for tested paths | Accessible loading/status/alert regions; empty approved-photo set; failed-image guidance and profile refresh. Unit tests plus browser failure/expiry screens. |
| Keyboard/focus, scrolling, responsive layout | PARTIAL / PLATFORM-LIMITED | Semantic buttons, heading focus, natural browser scrolling, bounded desktop width; Chromium layouts without horizontal overflow. Physical touch device, screen reader, 200% text, Safari and Android screenshot comparison unverified. |
| Approval/rejection, personal messages, blocking, scheduling, second chat | MISSING (explicitly deferred) | No controls, writes or personal-message reads added. This is a profile viewing increment, not the complete Android Visual Approval flow. |

State/response review (read-only feature; no domain mutations):

| Installation path | Invariant / protection |
| --- | --- |
| Entry / history traversal | Only selected matchId and authenticated history owner retained; foreign session history cannot restore a profile. Home retains sole overview ownership. |
| Initial / refresh / poll / deadline | Match and profile installed as one state snapshot. Device deadline only requests authoritative state. A refresh retains currently visible content while pending; failures clear it. No mutation retry or read of personal message. |
| Background / online / resume | Background aborts and clears visible partner content. Resume supersedes previous read. Owned timers/listeners removed on cleanup. |
| Failure / malformed / lifecycle / access | Invalid payloads fail closed; terminal access or lifecycle errors clear profile and stop polling. Network errors clear profile and expose explicit Retry. No raw errors/payloads logged. |
| Navigation / logout / session or profile replacement | Abort owned request and reject ticket/context mismatch, including fetch implementations ignoring abort. Render gate hides mismatched data before effects run. |
| Media / storage | Shared browser URL validator returns original signed string; unapproved/unsafe media omitted. Profile and match GET use no-store. No local/session storage or persisted partner response; browser image caching remains governed by media-server headers. |

Validation evidence: `src/visual/contracts.test.ts`, `src/visual/VisualReview.test.tsx`, `src/home/Home.test.tsx`, and existing history/First Chat regressions. Reproducible Chromium harness: `node tools/visual-review-smoke.mjs` against Vite at port 5174; synthetic session/API and intercepted synthetic media only. Checks cover editorial order, no overflow, retained Home, Activity scroll, Back/Forward, explicit Return, transient recovery, expiry removal and absence of personal-message GET. Screenshots in ignored `artifacts/visual-review/`. These are simulated browser checks, not real Firebase/backend or device validation.

Final validation for this increment: focused `npm run test:focused -- src/visual/contracts.test.ts src/visual/VisualReview.test.tsx src/auth/api.test.ts src/home/Home.test.tsx` 157/157 PASS; history-focused run 36/36 PASS. `npm test -- --maxWorkers=2` 1325/1325 PASS across 52 files; `npm run typecheck` PASS; `npm run check:architecture` PASS (63 production modules, zero runtime cycles); `npm run build` PASS with the existing >500 kB chunk advisory; `git diff --check` PASS. Chromium harness 11 assertions PASS across the two viewports. Spanish strings inspected as UTF-8; no mojibake found. No physical device, real authenticated API, reference screenshot, screen-reader or Safari validation claimed.


### Visual Review signed-image revalidation fix (2026-11-12)

Audit: Android `ProfilePhotoCacheKeys.kt` separates photo identity from signed queries; Web previously keyed images by the entire URL (**PARTIAL**). Backend `ProfilePhotoService.replacePhoto` uses a new storage object path, and `S3StorageService` uses AWS presigning. Web now retains the exact requested URL for a loaded/in-flight image across automatic signature rotation (**COMPLETE** for AWS/MinIO signing fields). Unlike Android's whole-query omission, `visual/photoIdentity.ts` preserves resource query selectors such as `versionId`; only known signing parameters are excluded from comparison. No network URL is reconstructed. Existing background concealment, session isolation and authoritative revalidation remain unchanged.

| Response / event | Invariant / image installation |
| --- | --- |
| Automatic poll, deadline or online revalidation | Stable profile/photo ID, origin, path and resource query retain the img and original src. Latest signed URL remains a prop available for recovery. |
| Replacement, reordered or revoked photos | New identity replaces the image; authoritative positions/labels are rendered; filtered or removed photos unmount. No previous profile snapshot is pinned. |
| Failed image / renewed URL | Failed request adopts the latest exact validated URL, including when failure arrives after signature rotation. No automatic same-URL retry loop. |
| Explicit refresh | Image revision advances only after successful authoritative response; newly returned URL is used even for unchanged resources. Pending refresh never forces an old expired URL request. |
| Error, background, navigation or session replacement | Existing clearing, cancellation and stale-response guards remain authoritative; there is no persistent cache. |

Regression evidence: `VisualReview.test.tsx` covers signature rotation with no DOM/src mutation, replacement by ID/path/origin/version, removal/moderation revocation, reordering, failure recovery and intentional refresh. Chromium harness additionally counts intercepted image requests during signed-URL rotation at mobile and desktop widths. Physical devices and real media-server behavior remain unverified.

Fix validation: `npm run test:focused -- src/visual/VisualReview.test.tsx src/visual/contracts.test.ts` 40/40 PASS; `npm test -- --maxWorkers=2` 1336/1336 PASS (52 files); `npm run typecheck`, `npm run build`, `npm run check:architecture` (64 production modules, no cycles), and `git diff --check` PASS. Build retains the >500 kB advisory. `node tools/visual-review-smoke.mjs`: 15 assertions PASS at 390x844 and 1440x900, including no extra image request on signature rotation.


## Complete Visual Review stage audit and implementation (2026-11-12)

This section supersedes the viewing-only increment and background-concealment entries above. Starting Web revision: `5770492` (verified equal to remote `feature/visual-review-profile`). Android source audit includes `HomeCards.kt` (`VisualApprovalItem`), `HomePendingScreens.kt`, `HomePendingPresentation.kt` (titles, grouping and priority), `VisualReviewDeadline.kt`, `VisualApprovalScreen.kt` (including PartnerMessageCard, own message and decision actions), `VisualApprovalLifecycle.kt`, `VisualProfileCard.kt`, `VisualApprovalCoordinator.kt`, `ManualBlockCoordinator.kt`, `ManualBlockOverflowMenu.kt`, `ManualBlockConfirmationDialog.kt`, `TextSafety.kt` and `ProfilePhotoCacheKeys.kt`. Related presentation/coordinator/lifecycle tests informed conditions, optional reading and concurrency. Backend owners: `MatchController`, `MatchmakingDtos`, `ProfileDtos.VisualProfileResponse`, `VisualReviewService`, `UserBlockCommandService`, [API](../../reals-backend/docs/commons/api.md#matches), [state machine](../../reals-backend/docs/commons/state-machine.md). Reference repositories were not modified.

Pre-implementation checklist/audit findings: cards **PARTIAL** (redundant CTA/text); Home deadline/progress **MISSING**; detail deadline **PARTIAL** (absolute timestamp without Android copy/warning); partner message **MISSING**; own message **MISSING**; decisions **MISSING**; block **MISSING**; permanent refresh **PARTIAL** (unnecessary control); tab lifecycle **PARTIAL** (hidden visibility destroyed images). Existing profile/editorial order, signed URL validation, session and ownership boundaries were retained as invariants.

| Checklist / correction | Final status | Conditions, actions, API, implementation and evidence |
| --- | --- | --- |
| 1. Activity card | COMPLETE | Single disabled-while-Home-busy accessible button, `Descubrí el perfil de [name]` / `Descubrí el perfil`, contextual deadline, trailing decorative chevron. Other card types/grouping preserved. `Home.tsx`; Home regressions and Chromium. |
| 2. Home deadline and progress | COMPLETE for supported timestamp contracts | `deadline.tsx`: today, tomorrow, ceil minutes under an hour, later date with year when needed, expired. Fraction clamped from valid increasing start/end only; no fabricated missing percentage. Thresholds .40/.10, color plus accessible percentage. One shared subscribed clock with timer/listener cleanup. `deadline.test.tsx`; mobile/desktop smoke. |
| 3. Detail deadline, warning and expiry | COMPLETE functional | Natural Spanish weekday/date/time, past `Venció`, optional year, ten-minute warning; no profile progress bar or technical server explanations. Match deadline fallback. Local expiry disables mutations; endpoint reads remain authority, including clock skew/races. Timer revalidates at expiry and foreground polling continues. |
| 4. Partner personal message | COMPLETE | Strict four-flag profile parser. No message submitted = neutral empty state; unread = highlighted `Mensaje nuevo` plus explicit `Leer mensaje`. GET `/matches/{id}/personal-messages/partner` only on explicit unread action; already-read message loads once per screen lifetime, not each poll. Success marks local read only after valid response. Loading, explicit retry, null and plain React text; failure does not require reading before deciding. |
| 5. Own personal message | COMPLETE | Optional multiline input, UTF-16 length/counter/280 limit, Android-style whitespace/control/bidi normalization and markup rejection. PUT `/matches/{id}/personal-messages/me` body `{message}`; 204 confirms saved, immutable note and success feedback. Synchronous operation gate blocks duplicate or conflicting actions. Uncertain/conflicting results consult authoritative profile rather than replaying PUT or asserting saved. |
| 6. Visual decision | COMPLETE for tested lifecycle | Explanation, primary Aprobar / secondary Rechazar, 48px targets, wrapping layout and 200% text stacking. POST `/matches/{id}/visual-decision` with APPROVED/REJECTED; pending labels and synchronous gate, no confirmation or required message. Success suppresses current actionable card, returns to retained Activity and refreshes backend Home; Forward cannot reopen an acted-on match. No partner decision exposed or scheduling auto-navigation. Uncertainty consults Home before explicit retry; no automatic replay. |
| 7. Manual block | COMPLETE functional; PARTIAL visual/assistive validation | `Más acciones` three-dot menu uses existing chat menu styling, initial item focus, ArrowDown, Escape/outside blur. Native modal dialog states permanence, interaction closure, no future matching, and no report; Cancel restores trigger focus. POST `/matches/{id}/block`; explicit pending/error/retry. Confirmed or reconciled terminal outcome returns Home/Activity; network ambiguity consults match/profile/Home before any explicit retry. Backend block replay is idempotent. Native screen-reader behavior unverified. |
| 8. Refresh controls | COMPLETE | No permanent Actualizar perfil. Poll, deadline, online and foreground revalidation; loaded refresh has no repeated loading banner. Explicit Reintentar on recoverable failure and Reintentar lectura for message errors. Failed-image renewed URLs still adopted. |
| 9a. Unrelated browser tab visibility | COMPLETE in simulated Chromium | Conceals using a hidden container, retains profile/img DOM, aborts superseded reads, revalidates before revealing on foreground, and never changes a loaded src merely for a signature. Actual second unrelated browser tab tested with image request counts at 390x844 and 1440x900. |
| 9b. Reals ownership transfer | COMPLETE in simulated Chromium | Existing TabGate/Web Locks/BroadcastChannel enforcement unchanged. Ownership revocation unmounts private subtree and aborts work, rather than retaining it like an ordinary visibility change. Real Chromium second-page manager transfer/regain checks old DOM destroyed; unit regression with fake lock/channel dependencies exercises VisualReview under TabGate. Regain mounts/revalidates fresh state. |
| Profile presentation, media and navigation | COMPLETE for existing tested behavior | Review editorial ordering and approved-only media unchanged. Resource identity preserves non-signing selectors; request URL bytes untouched. Session/profile/match context in keys; no durable partner data or URL storage. Retained Home scroll, Back/Forward, existing DRAFT/ACTIVE and First Chat regressions retained. |
| Real-device / pixel / assistive parity | PARTIAL | Browser system font, native modal, focus and lazy-image behavior differ from Compose. No Android screenshot pixel comparison, physical device, TalkBack/VoiceOver or Safari validation. Simulated tests cannot establish live legal/account/authorization integration or signed-media server behavior. |

### Mutation and response installation review

| Path | Invariant and treatment |
| --- | --- |
| Initial, poll, deadline, online, foreground | `VisualSession` serializes reads; validates participant, match ID/state and strict profile flags before one snapshot installation. Foreground resumes from a concealed retained DOM; failed access/malformed payloads clear sensitive content. No business transitions from timers. |
| Read message | One operation at a time; unread GET requires action, already-read automatic fetch attempted once; successful valid response updates content and read flags atomically. Polls do not replay read side effects. |
| Save, approve, reject, block | Synchronous gate shared across actions/read/refresh. No mutation retry loop. Local expiry, missing profile, concealment and pending/reconciling state disable writes. Server validates legal/account/state restrictions. Definitive access errors withdraw profile/message. |
| Uncertain or conflicting write | Reconcile own submitted flag, authoritative match and Home actionable state. Successful decision may leave VISUAL_PHASE while removing own action. No inference of partner decision. A still-pending action allows explicit user retry only after a valid snapshot; invalid/offline reconciliation keeps writes blocked. |
| Match terminal / confirmed action | Clear profile/message, return to retained source surface; session-only acted match IDs suppress stale actionable cards and prevent Forward reentry. Home re-fetches its authoritative projection. |
| Navigation, session, ownership, StrictMode | Dispose aborts owned reads/writes, invalidates tickets and lifetime identity; old completions cannot reset a newer operation or install another account's content. Draft/menu/dialog reset on context change. Operation navigation guard prevents leaving a pending mutation. Ownership boundaries remain owned by TabGate and SessionController. |
| Storage and logging | No new persistence/dependencies/service worker. Message/profile GET no-store; text rendered as React text. No private payload, URLs or message logging. Existing backend media-cache headers still govern browser HTTP cache. |

Source/test locations: `visual/VisualSession.ts`, `VisualReview.tsx`, `contracts.ts`, `deadline.tsx`, `visual.css`; `home/Home.tsx`; `auth/api.ts`; `VisualReview.test.tsx`, `contracts.test.ts`, `deadline.test.tsx`, `Home.test.tsx`, `tabs/TabOwnershipManager.test.tsx`; extended `tools/visual-review-smoke.mjs`. Browser images and messages are synthetic; screenshots are ignored in `artifacts/visual-review/`.

Final validation: `npm run test:focused -- src/visual/VisualReview.test.tsx src/visual/contracts.test.ts src/visual/deadline.test.tsx src/home/Home.test.tsx src/tabs/TabOwnershipManager.test.tsx` **154/154 PASS**. `npm test -- --maxWorkers=2` **1361/1361 PASS**, 53 files. `npm run typecheck`, `npm run check:architecture` (66 production modules, zero cycles), `npm run build`, `git diff --check` **PASS**. Full suite was rerun after image-retry and hidden-expiry regression fixes. Build retains its >500 kB chunk advisory. `node tools/visual-review-smoke.mjs`: **32 named assertions PASS**, plus awaited complete read/save/action flows, at 390x844 and 1440x900, with 200% text layout checks and real two-page ownership transfer using synthetic session/domain responses. Screenshots inspected; UTF-8/mojibake scan PASS. Per-image `Reintentar foto` performs authoritative refresh and only retries failed images; loaded siblings retain their DOM/src. No live backend/Firebase, Android screenshot, physical-device or assistive-technology validation is claimed. No commit, push, PR or deploy performed.


### Visual Review reading-position and layout correction (2026-11-12)

Audit: Android VisualApprovalScreen and ManualBlockOverflowMenu still expose only manual blocking in this stage (no report menu action); First Chat reporting is a separate flow. Web correction: Return to Activity moves to the leading top toolbar, title gains 24px separation, and the partner-message card reserves badge/body/action slots with a short reduced-motion-aware reveal. These are deliberate browser UX adaptations (PARTIAL visual parity rather than pixel matching Compose).

Visibility correction supersedes the `hidden` container approach above: HTML `hidden` collapsed the full profile height, causing browser scroll clamping/anchoring and a visible jump despite keeping image nodes. Temporary invisibility now uses `visibility:hidden`, inert and aria-hidden: layout remains reserved while sensitive content is concealed during foreground authorization. Backend errors still remove content; ownership loss still destroys private DOM. No signed URL, request identity, session or mutation policy changed. Android menu parity remains COMPLETE (block only).

Response review: hide/resume retains nodes and geometry; authorized resume reveals the same nodes, rejected resume withdraws them; session/ownership replacement retains no private DOM. Message success changes only reserved card content, with profile scroll anchoring disabled; unread GET remains explicit. Focus/navigation and Back/Forward retain existing ownership.

Evidence: focused `npm run test:focused -- src/visual/VisualReview.test.tsx src/home/Home.test.tsx src/tabs/TabOwnershipManager.test.tsx` 132/132 PASS. Chromium harness 34 assertions PASS at mobile/desktop, now including identical document height and scroll at 800px across a real unrelated-tab switch, retained img/src and unchanged image-request count. Real two-page ownership revoke/regain remains covered. Native device and live Firebase/backend checks remain unverified. `npm run build` (including typecheck), `npm run check:architecture` (66 modules, zero cycles), `git diff --check` PASS; existing >500 kB advisory remains.

Foreground refinement: an unexpired previously authorized same-session snapshot is revealed immediately during the quiet authoritative foreground check (as with polling), avoiding a blank wait. Local expiry continues to conceal until revalidation; denied/changed state removes the DOM, and session/ownership guards remain unchanged. Slow-foreground regression verifies immediate visibility and subsequent withdrawal on EXPIRED.

## Scheduling coordination — audit and implementation checklist (2026-11-13)

Base: Web `f7a3c90` (`origin/main`, includes Visual Review corrections). Android local `87e2979`; backend contracts read from fetched `origin/development` (working checkout remains untouched). This checklist predates implementation. All entries initially MISSING unless stated otherwise; validation evidence must be added before claiming COMPLETE.

Android references: `ui/scheduling/{SchedulingScreen,SchedulingRoundState,SchedulingSlotOptions,SchedulingLifecycle}.kt`, `ui/root/{SchedulingCoordinator,RealsRootViewModel,PartnerProfileCoordinator}.kt`, `ui/matchmaking/{HomeCards,HomePendingPresentation,HomePendingScreens}.kt`, `ui/chat/PartnerProfileScreen.kt`, `ui/common/ManualBlock{OverflowMenu,ConfirmationDialog}.kt`, DTO/repository/mapper/domain Scheduling files. Tests inspected for round derivation, slot validation, coordinator actions, lifecycle, picker layout and responsive constraints. Backend: ConnectionController, SchedulingAvailabilityController/DTOs, SchedulingService, SchedulingConflictService and commons API/state machine; scheduling concurrency/conflict/service/controller and Home integration scenarios.

| Capability / checklist | Before implementation | Expected behavior / validation target |
| --- | --- | --- |
| Home card and classification | PARTIAL | Action required → Requiere tu acción; otherwise Otros. Name/fallback; Elegir horarios/Ver coordinación; Ver perfil; contextual deadline; thin 40%/10% progress; preserve first chat/visual review; no auto-open after approval |
| Seven stages | MISSING | Loading, WaitingForMyProposals, WaitingForPartnerProposals, ReviewPartnerProposals, Scheduled, Failed, Unknown; current-round only; received pending first; own identity; ordered lists; accepted/rejected excluded from pending |
| Authorized snapshot | MISSING | GET connection validates identity/match/participant/domain; GET negotiation + proposals + availability; compare negotiation before/after reads; fail closed on inconsistent/malformed data; activation pending distinct |
| Picker | MISSING | Today + six calendar days; hour and 00/30 minutes; 48px targets; keyboard/native selects; distinguish blocked options; no invalid DST normalization; 20-minute inclusive boundary |
| Ordered draft | MISSING | 1–3; insertion ranking; duplicate instants across offsets; individual removal; preserve invalid choices with reason; preserve polling/background/profile return; reset connection/round |
| Availability | MISSING | serverTime; API conflict window; inclusive starts/ends by instant; no private partner availability; day/hour/minute disabling and overlap notice; refresh before submit/accept; failure locks writes |
| Review | MISSING | Ordered partner pending and own pending lists; expired visible/disabled; individual accept; own acceptance prohibited; reject all even when unavailable; rejection before own submission; no local round increment |
| Mutations and authority | MISSING | POST ordered proposals + expectedRoundNumber; acceptance without body; rejections + expectedRoundNumber; parse actual DTOs; refresh all and Home; automatic agreement/round advancement/final FAILED only from backend; no second chat start |
| Errors | MISSING | Not available, expired, invalid proposals, already submitted, changed round, partner list unavailable, proposal unavailable, own proposal, slot conflict; account/legal/auth; selector/review/screen context; actionable retry |
| Serialization | MISSING | Synchronous single gate across reads, submit, accept, reject, block; no double click; no stale replay; uncertain POST requires successful snapshot + Home reconciliation; lock if uncertain |
| Lifecycle | MISSING | ~7s pending poll; no overlaps; visible/online refresh; stop terminal; local warning within hour; expiry disables writes and triggers authoritative refresh; server clock offset; cleanup and auth replacement/tab loss discard |
| Browse profile | MISSING | Authorized visual-profile endpoint post approval; Browse photos/bio/affinities/questions/personal message; no decisions; preserve scheduling draft/round/origin; retry failures |
| Manual blocking | MISSING | Más acciones; permanent confirmation; block by matchId; shared operation gate; ambiguous result reconciliation; no safety report |
| Navigation / accessibility | PARTIAL | Existing Home owner/history; Back/Forward; scroll retention; navigation locks while mutation; session isolation; focus restoration/dialog/menu; mobile/desktop/font scaling and no overflow |
| Browser verification | MISSING | Synthetic authenticated Chromium mobile/desktop paths; not real integration or physical-device verification |

### Invariants and mutation/response installation review (before implementation)

| Path | Invariant / installation policy |
| --- | --- |
| Read/poll/resume | One gate; snapshot installed atomically after stable negotiation token; failures invalidate write eligibility; no mixed rounds |
| Submit/accept/reject | Capture round, refresh inside gate, reject changed round rather than replay; revalidate availability/time; parse response then reconcile all resources and Home |
| Unknown mutation result | Never replay; retain guard until successful authoritative reconciliation; preserve draft until round changes |
| Block | Same gate and Home reconciliation; terminal connection or disappeared Home entry resolves outcome |
| Session/navigation/ownership | Abort owned lifetime; ignore results after context replacement/unmount; no cleanup domain transitions |
| Draft/time | Connection/round scope only; timer never deletes choices or declares backend failure; server remains authority |

Known Android/browser distinctions to preserve/document: Android picker uses wheels (Web native selects permitted); Android helper normalizes DST gaps through ZonedDateTime (Web task explicitly requires rejecting invalid wall times). Backend requires future half-hour slots, while Android adds 20-minute UX margin and seven-day picker. Backend permits submitting with partner pending proposals, while Android intentionally prioritizes review. Availability concerns only requesting user; backend confirms both users under locks. Android may retain stale availability on failures; Web must explicitly lock mutations until fresh availability succeeds.


### Recovery audit and delivery evidence (2026-11-13)

Recovered on `feature/scheduling-coordination` with HEAD/base `f7a3c90`; fetched `origin/main` remains the same revision. No upstream to a protected branch, no commits/pushes. `push.autoSetupRemote=true` is already local configuration. Reference fetches confirmed Android `87e2979`; backend `origin/development` is `42dd4d3`. The backend working checkout was not switched: scheduling controller/service/conflict sources have no diff between its HEAD and fetched development. Sibling source trees remain read-only.

The pre-implementation checklist above remains the audit baseline. This table records the delivered implementation rather than overwriting its before-status. COMPLETE means implemented with the stated synthetic evidence; it does not certify real-device or production integration parity.

| Audited capability | Delivery status | Implementation / evidence / differences |
| --- | --- | --- |
| Activity classification and entry | COMPLETE | `home/presentation.ts`, `Home.tsx`: actionable scheduling in Requiere tu acción, passive in Otros; name/fallback, Elegir horarios / Ver coordinación, separate Ver perfil, contextual deadline and 4px progress at 40%/10%. Existing First Chat/Visual Review remain. Presentation tests and Chromium Home entry. No auto-open after approval. |
| Loading, activation, unknown and terminal states | COMPLETE | `scheduling/policy.ts`, `Scheduling.tsx`: all seven stages; SCHEDULING_PENDING has its own preparation state. Confirmed timestamp and FAILED are backend-owned. Unknown offers retry. Policy/session/component tests. No Second Chat join/create call. |
| Round and proposal derivation | COMPLETE | Current-round filtering, backend user identity, pending-only lists, preference sorting, partner review priority, submitted-but-rejected own list waits for partner. Policy tests and session rejection scenarios; no local round increment. |
| Connection/API authorization | COMPLETE | `contracts.ts`, `SchedulingSession.ts`: connection ID, match ID, participants and domain state checked before writes. GET connection/negotiation/proposals/availability, then negotiation and connection stability checks. Invalid or changing snapshot locks writes and retries through a fresh read. Timestamp offsets retained; malformed calendar dates rejected. |
| Native picker | PLATFORM-LIMITED | `Scheduling.tsx`: accessible native day/hour/minute selects replace Compose wheels and previous/next arrows. Seven calendar dates, 00/30, 48px controls, disabled choices and conflicting labels; browser controls their popup appearance. Responsive stacking, 200% text and no overflow tested at 390/1440px. Native wheel scrolling/Compose animation is not reproduced. |
| Ordered drafts | COMPLETE | 1-3 insertion-ranked slots, absolute-instant duplicate detection, individual removal, invalid selections retained with reasons. Session owns connection/round scope; polling and profile return preserve draft, round change resets. Focused policy/session/UI tests. |
| Time-zone validation | COMPLETE | Inclusive exact 20-minute lead boundary; future and half-hour checks; local calendar window; invalid wall times rejected. Chromium Europe/Berlin verifies spring DST gap rejection and autumn overlap offset preservation. This intentionally differs from Android's ZonedDateTime gap normalization. |
| Availability/conflicts | COMPLETE | API conflictWindowMinutes and serverTime; inclusive unavailable-window endpoints by instant. No partner availability fetched. Options/selected drafts/review explain conflicts; fresh availability checked within operation gate. Failed/malformed availability invalidates write eligibility. API still arbitrates both users; local validation is not a confirmation guarantee. |
| Received proposal review | COMPLETE | Ordered received/own pending lists; expired rows retained and acceptance disabled, own acceptance refused, reject available even with no acceptable received times. Rejection before own submission, same-round resolution, authoritative next round/final failure covered by session tests and Chromium. Availability failure intentionally guards all writes. |
| Submit/automatic agreement/accept/reject | COMPLETE | Ordered proposals + expectedRoundNumber; acceptance with no body; rejections + expectedRoundNumber. Actual array/negotiation responses parsed before complete refresh and Home reconciliation. Automatic agreement tested with synthetic confirmed response; ranking/tie-breaking remains backend-owned. |
| Error placement/recovery | COMPLETE | All nine requested scheduling codes have localized feedback; selector/review/screen placement follows action context. Explicit retry; authorization reads fail closed. Legal/account failures also pass through existing SessionController handling. Error table tests; Chromium failed read locks writes and retry recovers. |
| Serialization/uncertain writes | COMPLETE | One synchronous gate for all reads and mutations. Navigation lock published before first await. No automatic POST replay. Uncertain POST remains guarded until scheduling + Home reads succeed. Tests cover double-click, overlapping actions, mixed rounds, changed-round refusal, ignored aborts and restarted effect generation ownership. |
| Lifecycle/deadline | COMPLETE | Local screen clock plus server offset; 7s gated pending refresh, hidden polling skipped, online/visible refresh, terminal polling stopped. One-hour warning and expiry-triggered authoritative refresh; expiry never declares failure. Draft retained; timers/listeners/requests cleaned by owner. Focused lifecycle test. |
| Pull-to-refresh | PLATFORM-LIMITED | Compose pull-to-refresh is replaced by browser page refresh, foreground/online refresh and contextual Retry. Browser page reload recreates the session and does not promise an in-memory draft survives. No permanent Actualizar button; the touch document allows native vertical overscroll so the browser can offer its reload gesture. Installed-device behavior needs physical verification. |
| Browse partner profile | COMPLETE | `PartnerProfile.tsx`: authorized post-approval visual-profile endpoint, compact selectable photos, bio, affinities, profile questions and optional partner message with independent failure feedback/retry. No decision controls or approval writes. Scheduling stays mounted for round/draft retention. Direct Activity profile return has no phantom Scheduling history entry. UI/history tests and Chromium Back. |
| Manual blocking | COMPLETE | Keyboard-accessible overflow/menu, Escape/focus restoration, modal permanent confirmation, matchId POST, shared gate, ambiguity/Home reconciliation. Distinct from safety reporting. UI double-click test and Chromium permanent confirmation/single POST. |
| Navigation/session/tab ownership | COMPLETE | Existing Home/history owner retained; Home scroll restoration unchanged. Profile Back/Forward and direct Activity origin covered by navigation tests; synchronous pending lock, context generation and abort reject obsolete state. Existing App ownership/session regression suite applies; no new router/storage/global state. Browser tab closing/external-document navigation cannot be blocked as Android system Back can. |
| Visual/device certification | PARTIAL | Source-based Android comparison and synthetic Chromium selector/review/confirmed/failed screenshots inspected; no reference Android screenshots located. Physical touch, TalkBack/VoiceOver, Safari/iOS, real backend scheduling and real-account integration remain unverified. No pixel-perfect or real-device parity claim. |

Mutation review after recovery: atomic installation still couples connection, negotiation, proposal history, availability and server offset. Draft reset follows only authoritative connection/round scope. Gate cleanup now checks generation before releasing ownership, so an obsolete effect cannot unlock a replacement operation. A synchronous pending callback protects history before React effects run. Profile fetches have independent abort/context ownership and never install into a replacement account. Block disappearance is reconciled through Home and never inferred from a timer. Failed availability is cleared rather than advertised as current. Selected valid rows no longer render empty error containers.

Contracts: all seven connection/scheduling endpoints from the original checklist, `GET /matches/{matchId}/visual-profile`, optional `GET /matches/{matchId}/personal-messages/partner`, `POST /matches/{matchId}/block`, and `GET /me/home`. Existing API client supplies `/api` and handles authenticated requests. No backend/Android/Firebase/deployment changes, dependencies or bundle optimization.

Chromium: `node tools/scheduling-smoke.mjs`, synthetic authenticated SessionController responses, real React/CSS and browser history; 390x844 and 1440x900. Assertions cover seven-day picker, no horizontal overflow, 200% font, draft submission, Browse without decisions, Back draft retention, uncertain POST exactly once, received review, explicit confirmation, terminal selector removal; additional DST gap/overlap, expired acceptance, same-round rejection, failed availability/retry, final FAILED and block confirmation. Generated local evidence: `artifacts/scheduling/{selector,review,confirmed}-{390,1440}.png`, `failed-1440.png` (ignored artifacts, no private account data). These tests do not exercise server locks, transaction ranking or physical devices.

Final validation:

- `npm run test:focused -- src/home/Home.test.tsx src/home/presentation.test.ts src/home/useHomeNavigation.test.tsx src/scheduling/policy.test.ts src/scheduling/SchedulingSession.test.ts src/scheduling/Scheduling.test.tsx`: 147 passed in 6 files before the final closure regression; subsequent `npm run test:focused -- src/scheduling/SchedulingSession.test.ts`: 31 passed including closure.
- `npm test -- --maxWorkers=2`: 1,429 passed in 56 files, final run 139.34s. Initial full run passed 1,428; repeated after final behavior refinements.
- `npm run typecheck`: PASS. `npm run check:architecture`: PASS, 71 production modules, zero runtime cycles.
- `npm run build`: PASS after final code review; existing >500kB chunk warning remains, optimization excluded by scope.
- `node tools/scheduling-smoke.mjs`: PASS, both viewports and extended edge paths above; screenshots inspected for selector and review. No Android instrumentation/backend integration suites executed.
- `git diff --check`: PASS; explicit UTF-8/mojibake scan PASS. Existing LF-to-CRLF Git notices remain without unrelated conversion.

Diff inventory: 19 files. Added `src/scheduling/{contracts,policy,SchedulingSession,fixtures}.ts`, `Scheduling.tsx`, `PartnerProfile.tsx`, `scheduling.css` and three scheduling test files; added `tools/scheduling-smoke.mjs`. Modified Home, Home presentation/test, Home navigation/test, exported the existing ProfileImage for reuse, allowed an authoritative clock in VisualDeadline, and updated this matrix. Review evidence and the invariant table above describe mutation ownership. No commit, push, PR or deployment performed.


### Scheduling polling priority audit (2026-11-13, base `738db71`)

Scope: responsiveness during periodic/foreground reads, preserving all backend checks. Android `SchedulingScreen` keeps selector actions independent of refreshing but guards profile/menu with interactionBusy; `SchedulingCoordinator.refresh` distinguishes initial loading and silent refresh. Web currently disables all actions for every six-GET poll: PARTIAL. Existing Web round checks, mutation serialization, draft scope, deadlines and history ownership must remain COMPLETE. This task intentionally allows profile/menu during healthy background reads too. Backend [scheduling contract](../../reals-backend/docs/commons/api.md#connections-and-scheduling) still owns rounds, expiry and availability. No endpoint/contract changes.

Pre-edit mutation/installation review:

| Path | Invariant / proposed ownership |
| --- | --- |
| Initial / explicit retry | Blocking loading/refreshing, one gate; six-GET stable snapshot atomically installed. |
| Background poll / online / foreground | Separate polling state, retain verified snapshot and draft while read runs; no loading-label flicker. Failed snapshot invalidates availability/write eligibility; authorization remains terminal. |
| User mutation during poll | Synchronously acquire mutation/navigation ownership; abort and obsolete only the owned background read. Fresh complete snapshot before POST; captured round must still match. |
| Obsolete poll completion / failure / finally | Signal plus generation reject state, feedback and gate changes, even if transport ignores abort. Never unlock a pending mutation. |
| Submit / accept / reject / block | Single POST gate; fresh reads and expected round unchanged; uncertain writes still require snapshot + Home reconciliation, never replayed. |
| Draft / deadline / session / tab / history | Draft editable during poll; same round retains latest edits. Server clock/expiry applied atomically. Disposal aborts owned reads and identity checks remain. Existing Back/Forward lock only while mutation is pending. |


Polling priority implementation status: **COMPLETE for the scoped behavior**, with synthetic validation below. `SchedulingSession.activity` separates loading, idle, polling, explicit refreshing, mutating and reconciling. `busy` remains false during healthy polling, and `verified` retains the last atomically installed snapshot. `Scheduling.tsx` uses `poll()` for interval/online/foreground; explicit initial, retry and deadline reads retain blocking behavior. No new spinner/label on background start. View Profile, overflow/block confirmation and draft editing remain usable. A completed poll still applies fresh domain restrictions; failures clear availability and invalidate writes. This is not permission to POST using cached availability.

A user action preempts only the owned healthy poll, aborts its signal and advances the operation generation before starting a fresh six-GET snapshot. The old generation cannot install a result/error or run gate cleanup. Every read checks its captured signal before/after awaiting, so a fetcher ignoring abort cannot continue the obsolete GET chain. Mutations remain synchronously serialized and navigation-locked through POST plus reconciliation. Uncertain-write recovery cannot be preempted. Draft edits during polling are retained on same-round install; authoritative round changes reset scope. Poll lifecycle/session/hidden/terminal rules are unchanged.

Request budget (Scheduling resources only, excluding independent Home status/profile traffic):

| Operation | Before | After | Interaction / tradeoff |
| --- | --- | --- | --- |
| Healthy complete initial/poll snapshot | 6 sequential GETs | 6 sequential GETs | No checks removed. Poll no longer disables controls; initial load still blocks. |
| Successful submit/accept/reject | 6 preflight + 1 POST + 6 reconciliation GETs + 1 Home GET | Same | Fresh identity/domain, round, proposal and availability checks before POST, stable end guards and Home reconciliation after. |
| Mutation arriving during slow poll | Ignored while gate held; user must act again | Poll aborted; fresh mutation preflight begins immediately | Can add one already-issued GET at cancellation; obsolete chain stops. No reuse of a partial snapshot or replay of the user mutation. |
| Seven-second idle polling cadence | Up to ~51 Scheduling GETs/minute | Same | Slower cycles still skip overlapping ticks. No claimed steady-state request-count reduction. |

The closing negotiation and connection reads remain: separate unversioned endpoints do not supply a proven cheaper atomic snapshot. This optimization removes interaction stalls and unfinished obsolete read chains, not authoritative checks. Abort is best effort on the wire; a server may finish an already-received GET. No POST is canceled just to prioritize another action.

Deterministic focused tests cover slow-poll draft editing and exact six-read count; submit/accept/reject/block priority, duplicate writes, stale read success/failure before and after mutation, navigation lock retention, changed round with zero POST, expired server clock, 401/403 revocation, torn snapshots and non-preemptible uncertain reconciliation. Component tests verify enabled draft/submit/profile/block controls and absent updating label during a held background request. Existing session/round/expiry/navigation tests remain enabled.

Chromium `node tools/scheduling-smoke.mjs`: PASS at 390x844 and 1440x900, with a held GET that deliberately ignores abort. Both viewports verify enabled controls without flicker, View Profile/Back draft retention during the held poll, immediate mutation priority, aborted poll signal, exactly one proposal POST from double activation, rejected Back during held mutation and no unlock from the obsolete poll completion. Existing confirmation, uncertainty, failed availability, rejection, expiry and block smoke paths also pass. These are synthetic browser tests; no real backend/mobile-device or Android instrumentation verification is claimed. Android's polling cadence is retained; profile/menu availability during a healthy poll intentionally improves on Android interactionBusy gating as explicitly requested.


Polling validation: `npm run test:focused -- src/scheduling/SchedulingSession.test.ts src/scheduling/Scheduling.test.tsx` PASS (51 tests, 2 files); `npm test -- --maxWorkers=2` PASS (1,442 tests, 56 files, 102.03s); `npm run typecheck` PASS; `npm run check:architecture` PASS (71 production modules, zero runtime cycles); `npm run build` PASS (existing chunk-size advisory only); `git diff --check` PASS; explicit UTF-8 scan PASS. `node tools/scheduling-smoke.mjs` PASS for both viewports after correcting the harness's repeated top-level variable declaration. Six files changed: Scheduling session/component and their tests, browser smoke, this parity matrix. No dependencies, backend/Android changes, environment reads, commit, push or deployment. Real-network latency/cancellation and physical-device behavior remain unverified.

## Second Chat — audit before implementation (2026-11-13)

Base: `a6eaa0a` includes `1cd3f2cb`; clean initial tree. Work branch `feature/second-chat`, no upstream. Android `development` at `87e2979`; backend development `01cee43` (checkout `21a1a32` differs only in password-reset files, unrelated to this flow). Siblings are read-only.

Source roots: [Android UI](../../reals-app/app/src/main/java/com/reals/app/ui/), [Android DTO](../../reals-app/app/src/main/java/com/reals/app/data/dto/ChatDto.kt), [backend API](../../reals-backend/docs/commons/api.md), [backend services](../../reals-backend/src/main/kotlin/com/reals/backend/service/). References below are relative to these roots. Initial statuses describe Web BEFORE implementation; evidence must be added separately, without treating source inspection as testing.

| Capability / states / visibility | Android owner | Backend authority / boundary | Initial Web |
| --- | --- | --- | --- |
| Scheduled/waiting, opening soon (15 min), available, already active | matchmaking/HomeSecondChatAvailability, HomeCards, HomePendingPresentation | Home secondChat availableAt, expiresAt, entryClosesAt, durationMinutes, attendance, chatId/status | PARTIAL: informational cards only |
| Read-only vs retention-ended; expired/non-actionable; dismissal; profile restrictions | same | FINISHED/ABANDONED/EXPIRED retained until readOnlyUntil; dismissal POST idempotent, conflict while actionable | MISSING |
| Explicit entry; early, on-time, late, closed, already joined, no-show, resolved | root/SecondChatCoordinator, SecondChatTimingPresentation | GET status; POST join only after user entry and canJoin. scheduledAt <= now < onTimeUntil ON_TIME; onTimeUntil <= now < entryClosesAt LATE; equality cutoff closed | MISSING |
| Joined waiting; messaging does not imply attendance; partner arrival | chat/SecondChatPanels | joined ON_TIME/LATE; partner PENDING/NO_SHOW; no local attendance mutation | MISSING |
| No-show request; requester countdown; partner cancels by entry; hard cutoff; automatic resolution | same, root/SecondChatCoordinator | canClaimPartnerNoShow; onTimeUntil <= now < entryClosesAt; 60 s capped at cutoff | MISSING |
| Read authorized chat, bounded history, incremental pages, chronology, metadata reconciliation | root/ChatMessageCollection, ChatMessageActionHandler, SecondChatCoordinator | GET chats/{id}; messages limit/after, hasMore; no implicit join via connection/chat | PARTIAL: reusable First Chat infrastructure |
| Text <=1000, stable UUID, pending, failed/uncertain retry, shallow partner replies, hearts | chat/ChatScreen, ChatChrome; root/ChatMessageActionHandler | ChatMessageService, idempotent clientMessageId; last eligible partner run; reactions are not activity | PARTIAL: First Chat only |
| Audio permission/record/preview/cancel/MP4 AAC/upload/replay/conflict/playback URL recovery | chat/ChatAudioComposer, ChatAudioSession; repository/ChatRepository | ChatAudioPolicyService, enabled/max duration/file size/remaining; waiting partner does not independently disable audio | PARTIAL: shared browser pipeline |
| Completion eligibility, overflow, confirmation, one-time false-to-true coachmark | chat/SecondChatPanels, ChatChrome | canRequestMutualCompletion; both joined, >=10 min, both messaged, no conflict/cooldown | MISSING |
| Completion requester/responder, explicit ACCEPTED/REJECTED, timeout, new-message cancellation, cooldown | root/SecondChatTimingPresentation, SecondChatCoordinator | completion-requests; decision scoped requestId; 60 s capped absolute expiry; 60 s requester cooldown | MISSING |
| Inactivity eligibility, confirmation, requester/responder countdown, message cancellation | same | canClaimPartnerInactivity, last-message author; [5,10) min response clock; 60 s capped inactivity/absolute deadlines | MISSING |
| Initial silence / automatic inactivity | same | SecondChatConversationLifecycleService; server resolves; client never attributes penalties | MISSING |
| Safety report reason/details/optional block; separate manual block; pending safeguards | chat/ChatSafetyDialogs, ChatSafetyReportFormState; root/RealsRootViewModel | safety-cancellations; matches/{id}/block; reporting is not sanctioning | PARTIAL: First Chat only |
| Absolute 10 min warning; local write fence; authoritative refresh; ended reasons | root/SecondChatTimingPresentation; chat/ChatChrome | serverTime + elapsed from receipt; ACTIVE/AVAILABLE/FINISHED/ABANDONED/EXPIRED/CANCELLED/CLOSED | MISSING |
| Read-only composer/reaction withdrawal and retention access cutoff | chat/ChatScreen, ChatChrome | readOnlyUntil; no locally invented terminal state | MISSING |
| Back/Home restrictions, partner cutoff exception, unavailable/terminal return | root/RealsRootUiState.canReturnHomeNow, RealsApp, RealsRootViewModel | joined genuinely ACTIVE restricts return; partner unjoined after entry cutoff permits it | MISSING |
| Nonoverlapping polling, resume, obsolete responses, pending write ownership | root/RealsRootViewModel, SecondChatCoordinator | status reads side-effect-free; ~2 s writable Android polling; writes reconcile before unlock | PARTIAL: First Chat/Scheduling infrastructure |
| Browser reload/close/external navigation, permissions/codec differences | platform adaptation | cannot prevent browser close; beforeunload advisory; in-memory blobs only | PLATFORM-LIMITED |

### Contracts and failure inventory

Status response: connectionId, chatId?, scheduledAt, onTimeUntil, entryClosesAt, absoluteExpiresAt, serverTime, myAttendanceStatus/myJoinedAt, partnerAttendanceStatus/partnerJoinedAt, canJoin, canClaimPartnerNoShow, activeNoShowClaim?, activeResolutionRequest?, chatStatus?, conversationStartedAt?, endedReason?/endedAt?, readOnlyUntil?, mutualCompletionEligibleAt?, canRequestMutualCompletion, mutualCompletionCooldownUntil?, inactivityClaimableAt?, inactivityClosesAt?, canClaimPartnerInactivity, mustRespondToPartner, lastMessageAt?/lastMessageSenderId?, audioPolicy?. Resolution: id/type/requesterUserId/responderUserId/referenceMessageId?/status/createdAt/expiresAt. Types PARTNER_NO_SHOW, MUTUAL_COMPLETION, PARTNER_INACTIVITY; only pending responder completion accepts explicit decisions. Audio policy: enabled, unavailableReason?, enabledAt?, maxDurationMillis, maxFileSizeBytes, remainingMessages?.

Failures: malformed/foreign identity responses fail closed; network/5xx/invalid mutation bodies are potentially committed and require GET reconciliation, never automatic resolution replay. Auth/session/ownership errors remain SessionController-owned. SECOND_CHAT_NOT_AVAILABLE_YET, SECOND_CHAT_ENTRY_CLOSED, SECOND_CHAT_ALREADY_RESOLVED, SECOND_CHAT_NOT_AVAILABLE, SECOND_CHAT_NO_SHOW_CLAIM_ALREADY_PENDING, SECOND_CHAT_NO_SHOW_CLAIM_NOT_AVAILABLE, SECOND_CHAT_CONVERSATION_ALREADY_RESOLVED, SECOND_CHAT_COMPLETION_NOT_AVAILABLE, SECOND_CHAT_COMPLETION_REQUEST_NOT_ACTIONABLE, SECOND_CHAT_INACTIVITY_CLAIM_NOT_AVAILABLE require authoritative refresh. Audio payload/idempotency conflicts require retaining same UUID/file/target or explicit discard, not silently creating a new mutation. Non-success HTTP must surface actionable Spanish errors without private payloads.

### Transition and mutation review (implementation invariants)

| Path | Preconditions / atomic installation / concurrency fence |
| --- | --- |
| Home preview/poll | GET only; never joins, never auto-enters after Scheduling |
| Entry | user action + fresh status eligibility; join locks synchronously, reconciles ambiguous response |
| Status/history read | per-lifetime generation; obsolete/aborted reads cannot install or release a write lock; status receipt time installed with snapshot |
| Text/audio/retry | stable UUID + immutable payload/target; confirm only own server message; reconcile before retry; no duplicate outgoing |
| Reaction | backend eligible partner message; reconcile metadata; never conversation activity |
| Completion/inactivity/no-show/decision | authoritative capability + local deadline; serialize against send; reconcile before another mutation; no blind retry |
| Safety/block | stop owned recording before mutation; report/block remain distinct; pending lock persists through reconciliation |
| Local deadlines | immediately fence prohibited actions; refresh server; no synthesized closure/penalty |
| Dispose/sign-out/ownership replacement | abort owned requests/timers/listeners, interrupt playback/recording, discard private memory; no stale UI reopening |

Android tests to preserve as behavioral references: SecondChatCoordinatorTest, SecondChatTimingPresentationTest, SecondChatCompletionOverflowPresentationTest, HomeSecondChatAvailabilityTest, HomeCardsTest, HomePendingPresentationTest, ChatMessageCollectionTest, ChatMessageActionHandlerTest, ChatRepositoryTest and audio/scroll/reaction/safety tests. Backend ConnectionControllerIntegrationTest exercises sequential/concurrent joins, claim cancellation, hard-cutoff commits and completion/inactivity races; ChatControllerIntegrationTest includes bounded retained history. These tests were inspected as source; they were not executed against Web or a live backend.

### Second Chat implementation and evidence (same branch)

The lifecycle is implemented across all functional sections; **overall Android parity remains PARTIAL**, because exhaustive scenario coverage and screenshot comparison are not established. COMPLETE below means the named bounded policy was implemented and exercised, not that the entire product flow was verified on Android or a real backend.

| Audited capability | Current status | Web location / evidence / outstanding difference |
| --- | --- | --- |
| Scheduled/waiting and opening-soon Home presentation | COMPLETE | Home presentation audit: backend entry cutoff + attendance fence, Android 15-minute priority and direct/Activity destinations. `HomeSecondPresentation.test.tsx` and new Home Chromium cases cover exact boundaries and stale scheduled snapshots; no local lifecycle mutations. |
| Available/active entry destination | COMPLETE | `Home.tsx` opens SecondChat by connectionId even without chatId; polling never joins. Session tests verify GET-only previews. |
| Read-only / read-only-ended / expired cards | COMPLETE | `secondHomePresentation.test.ts` checks exact retention/cutoff, profile restrictions, CTA and dismissal capability. |
| Contextual time/duration/expiration copy | COMPLETE | Home presentation audit: contextual backend start, configured maximum duration, separate entryClosesAt/expiresAt copy, authoritative ON_TIME/LATE feedback, read-only retention text. Unit and Chromium 390/1280 px tests; exact glyph/device parity not claimed. |
| Partner profile access | PARTIAL | Uses existing Scheduling partner-profile surface only for permitted active/waiting cards; no new dedicated end-to-end profile scenario. |
| Home dismissal | COMPLETE | `useHome.ts` owns mutation/read fence and authoritative Home reload; `useHome.secondChat.test.tsx` covers success, uncertain result and duplicate exclusion. |
| No automatic entry after Scheduling | COMPLETE | Scheduling unchanged; explicit Home priority/Activity entry verifies status and joins when eligible. Passive reads/restoration never join. The manual attendance button remains for recovery; see direct-entry follow-up below. |
| Validated lifecycle contract | COMPLETE | `chat/secondContracts.ts`; mandatory booleans, timestamps, identity, attendance, request roles and known statuses validated; malformed response tests. |
| Early/on-time/late/cutoff admission | COMPLETE | `secondContracts.test.ts` covers before/at/after boundaries; joined attendance is server-provided; `SecondChatSession.test.ts` covers uncertain late admission reconciliation. |
| Waiting and messaging without implied attendance | COMPLETE | `SecondChat.tsx`; policy/component tests and Chromium two-participant waiting scenario. No additional both-joined audio condition. |
| No-show creation/countdown/cancellation/hard-cutoff | COMPLETE | Review Chromium `no-show-concurrent-join` and `no-show-countdown-hard-cutoff`, two participants at 390/1280 px: delayed claim vs join, server countdown capped at hard cutoff, authoritative retained result. Synthetic scheduler only; no real backend transaction proof. |
| Authorized chat details | COMPLETE | `SecondChatSession.ts` verifies chatId/matchId/connectionId/type/partner; never uses connection/chat to join. |
| Bounded/paginated/incremental messages | PARTIAL | limit=500, after/hasMore, cursor progress guard, maximum 20 response pages; merge/reaction cursor reused. Nonprogressing page test; large multi-page browser history remains unverified. |
| Chronology and metadata merge | COMPLETE | Existing `mergeMessages`, `reactionCursor` and contract regressions reused; heart response reconciliation tested. |
| Reading position/new-message indicator | PARTIAL | Timeline follows bottom intent and exposes explicit new-message control; no forced scroll for a reader above bottom. Resize/keyboard/image/audio-layout shifts need dedicated browser scenarios. |
| Text, optimistic pending, stable UUID | COMPLETE | Shared `messageRequest.ts`; class tests plus two-participant Chromium exchange. No first-chat approval/guidance UI. |
| Uncertain delivery/idempotent retry | COMPLETE | Reconcile full history before retry; preserve UUID/content/file/reply. Tests cover committed-but-lost response and uncommitted retry. |
| Replies | COMPLETE | Existing ReplySwipe/ReplyQuote; controller rejects own-message and guidance targets. Partner-only shallow replies tested. |
| Heart reactions | COMPLETE | Existing ReactionLane and eligibility; backend response reconciled, no locally invented conversational activity. Dedicated session and existing shared tests. |
| Recording/preview/cancel/upload | PARTIAL | Existing AudioComposer/MP4 validation reused; second-chat tests cover policy gating and same-file/target multipart retry. No actual microphone/device Second Chat recording was exercised. |
| Playback/signed-URL recovery | COMPLETE | Review Chromium `audio-policy-url-upload-and-identity` exercises an actual failing media URL and renewal. Full refresh queues behind incremental reads; shared MessageAudio regression handles Chrome pause-before-error. Media is unmounted on owner/access loss. Synthetic URLs only. |
| Audio idempotency conflict | PARTIAL | Conflict prevents retry. A first-attempt conflict can be discarded explicitly; after an earlier unknown outcome it stays unconfirmed (no discard) until history resolves it, because the Backend also returns the code for an unresolved race. Same-target retries tested. Full replay/conflict UI matrix remains unverified. |
| Completion menu/dialog/coachmark | COMPLETE (focused tests) | Exact action/confirmation copy, false-to-true coachmark logic; menu/dialog Chromium tested. Acknowledgement persists per account and chat (`completionCoachmark.ts`); `SecondChat.refinements.test.tsx` covers transition, acknowledgement, remount and unacknowledged remount; `completionCoachmark.test.ts` covers account/chat isolation, bounds, malformed and unavailable storage. |
| Completion requester/responder/accept/reject | COMPLETE | Backend capability and role/deadline guards; class/component tests; two distinct Chromium participants reject then accept. |
| Completion timeout/cooldown/message cancellation | COMPLETE | Review Chromium `completion-timeout-cooldown-message`: timeout, requester cooldown, cooldown release, partner-message cancellation and confirmed completion. Server projections drive every transition; synthetic time, not a real scheduler. |
| Inactivity confirmation/active requester/responder | COMPLETE | Review Chromium `inactivity-response-timeout`: requester dialog, responder guidance, response cancellation and retained timeout result. Two participants/mobile and desktop; no real backend race claim. |
| Initial silence / automatic inactivity | PARTIAL | Status-driven closure and ended-reason rendering; no browser-activity inference. Actual scheduler/domain transitions not exercised. |
| Safety report / optional block / manual block | PARTIAL | Review tests validate acknowledged report/block Home return independently of subsequent GET access, ambiguous reconciliation, and failed/uncertain outgoing recovery with original UUID. Chromium report after uncertain text and block after failed audio upload return Home. Optional report-and-block uses existing shared dialog; combined permanent-block outcome not separately browser-tested. |
| Absolute warning/local write fencing | COMPLETE | Ten-minute warning; rules use serverTime + elapsed since receipt; local deadline triggers GET revalidation and never invents terminal state. Boundary tests. |
| Terminal status/read-only retention | COMPLETE | ACTIVE/AVAILABLE/FINISHED/ABANDONED/EXPIRED/CANCELLED/CLOSED recognized; composition/hearts withdrawn; Chromium confirms retained text then access removal. |
| Back/Home active restriction and cutoff exception | COMPLETE | One useHomeNavigation listener/owned entry; no SecondChat popstate listener. Review Chromium uses real Home for blocked active Back, allowed partner-cutoff Back, retained Back, terminal exit and stale Forward. Hook tests cover blocked root guard and foreign/stale entries. Browser close remains advisory. |
| Browser close/reload/external navigation | PLATFORM-LIMITED | Advisory beforeunload only; cannot prevent browser closure. Private drafts remain memory-only and cleanup is lifetime-owned. |
| Nonoverlapping status/message polling and resume | COMPLETE | 2.5 s foreground interval with one read owner, abort-on-resume, lifetime generation guards and write serialization. Tests confirm background reads/resume cannot unlock a mutation. |
| Audio URL refresh lane | COMPLETE | Full audio renewal waits for an owned incremental read and then loads a fresh full snapshot; it never accepts that incremental result as renewal. Writes can block renewal; player returns actionable failure rather than replaying mutations. Regression plus real Chromium expired media URL. |
| Mobile/desktop/large fonts | PARTIAL | Chromium 390/1280 px, 200% root font, no horizontal overflow; exact Android visual comparison and physical touch/accessibility testing remain pending. |

Additional backend error inventory from lifecycle services: `SECOND_CHAT_COMPLETION_REQUEST_ALREADY_PENDING`, `SECOND_CHAT_COMPLETION_REQUEST_COOLDOWN`, `SECOND_CHAT_COMPLETION_REQUEST_NOT_FOUND`, `SECOND_CHAT_INACTIVITY_CLAIM_ALREADY_PENDING`, `SECOND_CHAT_EXPIRED`. All use explicit failure feedback and GET reconciliation; no blind resolution POST retry.

Shared versus new: extracted existing overflow/safety dialogs into `ChatControls.tsx` and text/audio request construction into `messageRequest.ts`, used by both sessions. Existing AudioComposer, MessageAudio, ReplySwipe, ReplyQuote, ReactionLane, browser recording/validation and message merge/eligibility helpers remain shared. New SecondChatSession owns connection lifecycle independently of ChatSession; no new routing library, runtime dependency, global store or backend/Android change.

Diff summary: modified `ChatSession.ts`, `FirstChat.tsx` only for those narrow extractions; Home integration, typed Home metadata, presentation grouping and Home dismissal lane; added Second Chat contracts/controller/screen, card/presentation, deterministic tests and a standalone synthetic Chromium harness. The authoritative mutation review above applies to every new response-installation path. Home dismissal additionally owns `useHome`'s mutation flag through its final reload, so background Home reads cannot release its lock. No secrets/environment values were read or copied.

Validation commands/results:

- `npm run test:focused -- src/chat/secondContracts.test.ts src/chat/SecondChatSession.test.ts src/chat/SecondChatSession.media.test.ts src/chat/SecondChat.test.tsx src/home/secondHomePresentation.test.ts`: 60/60 PASS.
- `npm run test:focused -- src/home/useHome.secondChat.test.tsx`: 2/2 PASS (added after the full-suite invocation began).
- First Chat/Home focused regression run: `npm run test:focused -- src/chat/SecondChatSession.media.test.ts src/home/Home.test.tsx src/chat/FirstChat.test.tsx`: 143/143 PASS.
- `npm test -- --maxWorkers=2`: 1502/1502 PASS, 61 files, 108.62 s. Includes all production changes; the two additional dismissal tests passed separately.
- `npm run typecheck`: PASS. `npm run check:architecture`: PASS, 78 production modules, zero runtime cycles.
- `npm run build`: PASS; existing large-chunk warning remains outside this scope.
- Start `npm run dev -- --host 127.0.0.1 --port 5175`, then `node tools/second-chat-browser.mjs`: PASS, 17 assertions, two participants, two messages, eight mutations; entry/waiting/exchange/completion reject+accept/retention withdrawal/390 and 1280 px/200% font. Harness explicitly brings the participant tab foreground to exercise resume rather than assuming hidden tabs poll. Synthetic server validates UI integration only; it does not reproduce production transaction locking.
- `git diff --check`: PASS; UTF-8 mojibake scan of changed chat/Home/doc paths found no matches. Git's CRLF normalization advisory is not a whitespace failure.

Remaining delivery limits: overall parity is PARTIAL for the rows above. No Android screenshots/device comparison, live backend/Firebase accounts, production concurrency, microphone recording or physical mobile testing is claimed. Prioritize the listed resolution/no-show/audio/navigation browser scenarios and screenshot review before declaring full parity. No commit, push, PR, merge or deployment was performed.

Final review correction: entry now acquires its pending/navigation fence synchronously before status preflight, supersedes any older background read and retains ownership through join reconciliation. Added regression `locks entry navigation synchronously through the status preflight`. Because this materially changed concurrency after the first full run, validation was repeated once: `npm test -- --maxWorkers=2` **1505/1505 PASS in 62 files (107.82 s)**, including the dismissal tests and new entry regression. Final `npm run build`, `npm run check:architecture`, `git diff --check` and the 17-assertion two-participant Chromium scenario also PASS. Final diff: 24 files (7 modified, 17 added), including documentation/test fixtures. Both sibling worktrees remain unchanged. Work branch has no upstream and HEAD remains the original base; all work is uncommitted.

### Review corrections against remote `2c79872` (pre-edit audit)

| Finding | Android/backend policy and mutation invariant | Planned correction/validation |
| --- | --- | --- |
| Premature terminal copy | Only FINISHED/ABANDONED/EXPIRED/CANCELLED/CLOSED are terminal; absence of joined ACTIVE is not termination | Explicit presentation discriminator; scheduled/AVAILABLE/entry/waiting/retained tables and Chromium |
| Safety/block/expiry exit | SecondChatCoordinator.safetyCancel and ManualBlockCoordinator return Home on successful mutation, not on a subsequent GET; RealsRootViewModel.handleSecondChatLocalAbsoluteExpiry returns Home once for joined ACTIVE snapshot past absolute deadline | Explicit session return intent; uncertain writes reconcile without POST replay; accepted block cannot be stranded by inaccessible reads; ordinary retained chats stay open |
| Failed outgoing vs safety | A settled message transaction retains UUID/payload; safety is separate explicit intent, never implicit message retry | Reconciliation-only preparation with synchronous lock; allow safety with retained failed/uncertain outgoing after settlement; block all concurrent writes |
| History ownership | Home already owns authenticated history and rejects foreign entries | Route Second Chat history through useHomeNavigation; eliminate component popstate listener; retire Forward entries; test real browser history |
| Identity/resources | SessionController generations own authenticated requests; chat lifetime must reject obsolete installation even for ignored AbortSignals | Observe account/controller/phase replacement (ordinary same-account token refresh is preserved), scrub private state and unmount media/drafts; stale response and ownership tests |

Android references rechecked: SecondChatCoordinator.safetyCancel, RealsRootViewModel.closeSecondChat/handleSecondChatLocalAbsoluteExpiry/handleSecondChatUnavailable, RealsRootUiState.canReturnHomeNow, ManualBlockCoordinator. Backend read-only references: ConnectionController/ChatController/MatchController and commons API. Siblings remain read-only. Base and remote match; worktree initially clean. This review supersedes previous COMPLETE claims where the findings demonstrate missing behavior.

### Review correction results (2026-11-13)

All six source-audit findings are addressed in the uncommitted diff based on remote `2c79872`.

| Finding | Current result and evidence |
| --- | --- |
| Terminal presentation | COMPLETE: `secondPresentation` discriminates loading, pre-entry, waiting, active, terminal-readable, terminal-unavailable and nonterminal-unavailable from status + attendance. Scheduled/null/AVAILABLE/unjoined ACTIVE never render ended copy. Table/component regressions and `available-and-scheduled` Chromium case. |
| Terminal exit parity | COMPLETE: validated successful report/block responses retire the session and return Home without a post-write GET dependency. Ambiguous actions use GET reconciliation; 403/404 access withdrawal permits safe Home return without claiming block/report confirmation. Local absolute expiry records a one-time return intent; an in-flight write settles/reconciles first, even if that installs retained terminal state. Ordinary retained chats stay open; CLOSED/CANCELLED or exhausted retention return Home per Android unavailable handling. Tests cover each terminal status and delayed local expiry. |
| Outgoing failures vs safety | COMPLETE: `prepareSafety` takes a synchronous pending fence and performs reads only. Failed/uncertain outgoing payload, file, reply and UUID remain unchanged until explicit safety succeeds or user discards; no automatic message retry. Safety actions require settled/reconciled work but do not require sending again. Class/component tests and Chromium uncertain-text/report and failed-audio/block cases. |
| Browser ownership | COMPLETE for tested same-document behavior: Home registers the chat leave policy with the existing history owner, which owns blocked Back restoration, allowed Home return and stale Forward retirement. Root guards remain intact for other screens. No independent popstate handler or new routing library. Beforeunload remains advisory. Actual Chromium history.go calls, not synthetic popstate alone, cover active, partner cutoff, retained/closed and replaced-account entries. |
| Identity/cleanup/copy | COMPLETE for tested lifetime behavior: phase/account/controller replacement unmounts media/drafts; disposal clears status, partner, messages and outgoing references; generation + authenticated owner rejects ignored-abort responses. Normal same-account token notifications preserve the chat (authContextVersion is not an identity). Chromium exercises live recording track cleanup, playback removal, sign-out and account replacement. `Descartar envío fallido` fixed; changed-file UTF-8 scan is part of final validation. |
| Expanded coverage | COMPLETE for requested synthetic categories: real Home/SecondChat/navigation, two participants, 13 scenarios repeated with requester width 390 and 1280 px, counterpart at opposite width; retained layout also checked at 200% font. See harness cases below; simulation does not establish real backend concurrency or Android screenshot equivalence. |

Review mutation/response-installation matrix:

| Path | Preserved invariant / added correction |
| --- | --- |
| Entry and text/audio/reaction/resolution writes | Existing serial ownership, immutable clientMessageId and post-write reconciliation retained. No First Chat lifecycle rules added to Second Chat. |
| Safety preparation | Owns pending/navigation fence synchronously; cancels older reads and performs full GET reconciliation only. Failed outgoing remains recoverable with the same UUID. No message POST is issued by safety preparation. |
| Acknowledged report/block | Validate outcome (cancelled chat identity or manual block response), clear private message/audio references, retire the session, return Home once. Never gate successful block exit on a now-forbidden chat GET. |
| Uncertain safety | One POST, then authoritative GET while lock is held. Cancelled/closed status or access withdrawal provides a safe return; transient read failure leaves actionable recovery, never synthesizes a sanction or silently replays the POST. |
| Local absolute expiry | Fence prohibited writes immediately, record expiry intent while a write is pending, return after settlement; do not mutate backend status or redirect an ordinarily retained conversation merely because its old absolute deadline has passed. |
| Audio renewal | Incremental read cannot satisfy full URL renewal; queue full refresh after it, reject obsolete/owner-lost results, and never release a mutation fence. Native loading pause is not interpreted as user cancellation; explicit pause/background/navigation still cancel owned media. |
| Browser Back/Forward | Only the Home history owner consumes popstate. Current chat policy overrides its root chat lock solely for a permitted return. Stale entries cannot reopen chat or bypass another screen's guard; no extra history entries are pushed while restoring blocked Back. |
| Replacement/sign-out/dispose | Clear private state, abort owned requests, unmount composer/player and release tracks/object URLs. Ignore out-of-order/abort-ignoring responses. Same-account token refresh is not replacement. |

Changed files: `SecondChat.tsx`, `SecondChatSession.ts`, `secondContracts.ts`; `Home.tsx`, `useHomeNavigation.ts`; shared `MessageAudio.tsx` (one browser-event ordering correction only); associated chat/media/navigation fixtures and regression tests; `tools/second-chat-browser.mjs`, `tools/second-chat-fixture.tsx`, new `tools/second-chat-synthetic.mjs`; this matrix. Text/audio upload construction, MP4/AAC validation, replies, reactions and First Chat lifecycle/composer remain reused.

Chromium evidence: `npm run dev -- --host 127.0.0.1 --port 5175`, then `node tools/second-chat-browser.mjs`. Cases are `available-and-scheduled`, `no-show-concurrent-join`, `no-show-countdown-hard-cutoff`, `inactivity-response-timeout`, `completion-timeout-cooldown-message`, `safety-after-uncertain-message`, `block-home-with-inaccessible-chat`, `active-back-cutoff-forward`, `absolute-expiry-home`, `audio-policy-url-upload-and-identity`, `recording-ownership-replacement`, `terminal-and-retention-withdrawal`, `large-font-retained`. Last completed run before final validation: PASS, 26 scenario/viewport combinations and 408 synchronization/assertion checks. Recorder uses deterministic MP4 fixture bytes; the production binary validator, upload composer and browser media playback are real. No permission prompt/real microphone, Firebase accounts, backend transactions or production signed URLs were used.

Focused commands: `npm run test:focused -- src/chat/SecondChat.review.test.tsx src/home/useHomeNavigation.test.tsx src/App.test.tsx src/App.ownership.test.tsx` PASS 93/93; `npm run test:focused -- src/chat/MessageAudio.test.tsx src/chat/FirstChat.test.tsx` PASS 74/74; `npm run test:focused -- src/chat/SecondChatSession.media.test.ts src/chat/SecondChatSession.test.ts src/chat/SecondChat.test.tsx` PASS 23/23. Full-suite final evidence follows after completion. Build/typecheck and architecture PASS (78 modules, zero runtime cycles); existing chunk-size advisory unchanged in scope.

Remaining parity limits: exact Android visual/font/gesture comparison, real-device microphone/permissions, optional report-and-block combined browser outcome, initial-silence scheduler execution, large-history scroll/layout edge cases and actual backend transaction concurrency are still unverified. These limits do not negate the synthetic review regressions above. No Android/backend changes, credentials/environment copies, commits, pushes, PRs, merges or deployments.

Final contract detail: `UserBlockResponse.source` reflects the stored block, not necessarily the current command. Successful idempotent manual block acknowledgements therefore accept all backend-defined sources (`MANUAL`, `SAFETY_REPORT`, `ADMIN`), with response ID/date validation. Added three source-table regressions; `npm run test:focused -- src/chat/SecondChat.review.test.tsx` now passes 23/23. The full suite was rerun after the token-refresh/navigation corrections and again after this response-validation change; repeats were driven by material fixes, not flaky-result retries. Same-account token notification and stale-chat-Forward versus another screen's root guard now have explicit regressions.

Final review validation (current uncommitted source):

- `npm test -- --maxWorkers=2`: **1533/1533 PASS**, 63 files, 146.99 s.
- `npm run typecheck`: PASS; also executed by final `npm run build`, PASS. Existing large-chunk warning remains; no bundle/hosting changes.
- `npm run check:architecture`: PASS, 78 production modules, zero runtime cycles.
- `node tools/second-chat-browser.mjs` with Vite on port 5175: **PASS, 26 scenario/viewport combinations, 408 checks**, real Home/history and shared media pipeline; synthetic scheduler/HTTP/recording as described above. Mobile requester width 390 and desktop requester width 1280, opposite participant width, plus retained views at 200% root font.
- `git diff --check`: PASS. Separate UTF-8/copy/trailing-whitespace scan included **all 16 modified/new files**, including untracked regression/synthetic-server files: PASS. Git CRLF advisories are normalization warnings, not test failures.
- HEAD and remote base remain `2c79872250f7eadd3c898fbb65de2d29e73c16f1`; no commit/push performed. Android and backend worktrees are unchanged. Diff summary: 14 existing files modified, two files added (review regressions and synthetic server). No environment/credential file was modified.

### Home / Activity Scheduling and Second Chat audit (base `eb6b52c`, before edits)

Clean `feature/second-chat` equals remote `eb6b52ca`; Android development source `87e2979`, backend development `01cee43` (read via development revision; sibling checkout password-reset work is unrelated). No sibling changes authorized or made.

| Capability | Audit status | Owner/reference and required correction |
| --- | --- | --- |
| Unjoined entry vs absolute expiry | PARTIAL | Web secondHomePresentation uses expiresAt only. Backend development MeHomeService.isSecondChatEntryExpiredForCurrentUser + commons/api.md 318-349 require PENDING/NO_SHOW to stop entry at entryClosesAt; ON_TIME/LATE retain ongoing access. Android HomeSecondChatAvailability also uses absolute expiry only: backend-authoritative correction intentionally differs from that Android helper. |
| Priority action visibility and destination | MISSING | Android HomePendingScreens.HomePriorityBlock/HomePriorityRow: open second chat => Entrar al chat; starts within (0,15 min] => Ver en Actividad; expired/nonactionable omitted; at most two, overflow links Activity. Web renders text-only priorities. |
| Priority ordering | PARTIAL | Android HomePendingPresentation orders candidates by event (start for upcoming, expiry for open), source index, then type; First Chat is separate, not a priority row. Existing Web forces First Chat ahead and sorts second chats by availableAt. Preserve existing Web section order, correct priority selection/ordering only. |
| Card time/copy | PARTIAL | Android HomeCards.homeNextStepBody and common/DateTimeFormatters use contextual time and configured maximum duration. Web generic Hasta can confuse absolute timeout with entry cutoff; attendance feedback should use backend attendance enum, never a guessed punctuality threshold. |
| Scheduling labels | PARTIAL / CONTRACT-LIMITED | Android HomeCards uses requiresAction ? Elegir horarios : Ver coordinación. Backend MeHomeService computes requiresAction from existence of own proposals only; partner-review state cannot be recovered from Home. Preserve those labels; document missing intent separately. |
| Poll/resume/navigation | Existing infrastructure | Reuse useHome polling and useHomeNavigation/SecondChatSession; priority/card timers update presentation only, never JOIN, attendance, expiry status or a penalty. Direct priority click opens the same controlled screen; joining remains explicit and fresh-status-gated. |

Mutation/response review: presentation derivation is pure and never mutates Home DTOs; deadline crossing only withdraws local CTA and existing polling reconciles authoritative state. Every click rechecks current time/disabled state; navigation must synchronously reject repeated clicks while a chat/history transition owns entry. Home read generation/mutation fences, dismissal authority and single-active-tab ownership remain unchanged. Timers and foreground listeners must clean up with their owner and recalculate immediately on resume.

#### Scheduling contract proposal (report only; not implemented in backend)

| Actual current-round state | Current requiresAction | Android/Web Home label | What the full Scheduling screen knows |
| --- | --- | --- | --- |
| Own missing, partner PENDING proposals | true | Elegir horarios | Review partner proposals takes priority; may accept/reject or propose own alternatives. Home cannot distinguish this from no received proposals. |
| Own submitted, partner PENDING proposals | false | Ver coordinación | Review still needed despite false; Home cannot infer WAITING from this boolean. |
| Own missing, partner not submitted / no pending received list | true | Elegir horarios | Propose own slots. |
| Own submitted, waiting for partner submission or decision | false | Ver coordinación | Wait; rejected/decided partner proposals are distinct from pending received proposals. |
| Confirmed | Not an actionable SCHEDULING item | Backend projects SECOND_CHAT_SCHEDULED/AVAILABLE | CONFIRMED + confirmedDateTime is authoritative; never auto-enter chat from Scheduling confirmation. |
| Failed | Not an actionable SCHEDULING item once containment/projection reconciles | Reload authoritative Home | FAILED/closed is known by Scheduling endpoints; Home cannot infer it from requiresAction. |
| Expired snapshot / timeout not yet reconciled | Boolean may be stale | Existing deadline + Ver coordinación / Elegir horarios | Local deadline is advisory; revalidate negotiation/server state; do not synthesize FAILED/CONFIRMED or partner intent. |

Minimal proposed additive backend field on SCHEDULING next steps: `schedulingAction: PROPOSE_SLOTS | REVIEW_PARTNER_PROPOSALS | WAITING`, computed by the backend for the current round and current user. For live PENDING negotiation: pending received partner proposals => REVIEW_PARTNER_PROPOSALS; otherwise no own submission => PROPOSE_SLOTS; otherwise WAITING. Keep requiresAction for compatibility; do not reinterpret historical values on Web. Only emit this field for live Scheduling; confirmed/failed/expired use existing authoritative lifecycle projections (or an explicitly versioned terminal state contract), never WAITING as a terminal substitute. Backend would own Home invalidation/nextRefreshAt at proposal, decision, round and timeout changes. Web can then map labels explicitly (e.g. Revisar horarios recibidos), and group actionable REVIEW as requiring attention. This proposal is not consumed speculatively and no backend/Android files are modified.

### Home presentation implementation and evidence

| Audited behavior | Status | Web evidence / remaining difference |
| --- | --- | --- |
| PENDING / NO_SHOW entry cutoff | COMPLETE | `secondHomePresentation.ts` fences entry at exact `entryClosesAt`, independently of absolute expiry; stale SCHEDULED/AVAILABLE DTOs remain unchanged and ordinary Home polling reconciles. Unit table covers both attendance values, millisecond-before and exact boundaries. Chromium freezes client time while preserving stale metadata and verifies no entry/priority after cutoff. |
| ON_TIME / LATE ongoing access | COMPLETE | Joined ACTIVE + chatId remains open after initial entry closes until `expiresAt`; no unjoined cutoff is applied to that participant. Unknown/terminal backend statuses never become live entry. Tests cover both attendance classifications and before/at absolute expiration. |
| Read-only and retention ended | COMPLETE | Existing authoritative read-only type/status/reference policy preserved, independent of entry or absolute cutoff; at readOnlyUntil only reading is withdrawn, DTO/backend status is not locally changed. Unit and Chromium before/at retention cutoff. |
| Priority within 15 minutes | COMPLETE | `HomePriorities.tsx` reproduces Android title/body/action visibility: (0,15 min] upcoming => Ver en Actividad; opened/rejoinable => Entrar al chat; expired/unavailable/read-only omitted. Two rows maximum and overflow link. Sorting uses Android event/source/type order; First Chat remains in existing Web grouping/flow rather than priority rows. |
| Direct priority action | COMPLETE | Calls existing Home onOpenChat -> useHomeNavigation.openSecondChat -> existing SecondChatSession. Passive rendering/polling never calls JOIN. Existing screen keeps its explicit fresh-status attendance action; this Home-only change does not redesign that already-documented entry flow. Unit integration verifies one history push and one status load for repeated synchronous clicks, without JOIN. |
| Pending/ownership/history protection | COMPLETE for existing protections and tested cases | Priority/overflow controls honor Home busy/blocked; click handlers recheck current deadlines. Navigation rejects repeated second-chat entry synchronously before React commits. Existing single-active-tab request ownership and Back/Forward controller retained; full suite covers auth/ownership regressions. Chromium covers priority entry/Back/stale Forward and foreground resume. |
| Card copy and contextual date | COMPLETE functionally; visual comparison PARTIAL | `secondHomeCopy` and `contextualTime` follow Android Today/Tomorrow/contextual date and maximum duration. Unjoined card labels entry deadline separately from absolute end; joined cards show backend ON_TIME/LATE feedback and omit an irrelevant entry deadline. Expired and retention-ended copy are distinct. No punctuality minutes are hardcoded: Home DTO has no onTimeUntil; admission classification remains status/join-authoritative. |
| Scheduling action labels | CONTRACT-LIMITED | Keep Android labels Elegir horarios / Ver coordinación according to the existing boolean; do not turn false into WAITING or fetch/predict partner proposals from Home. Four component scenarios with known own/partner combinations demonstrate identical Home metadata/labels where the contract cannot distinguish them. Full Scheduling policy already gives received pending proposals review precedence. Minimal backend proposal is reported in its separate subsection above, not implemented. |

Additional Scheduling uncertainty: absent current negotiation also produces requiresAction=false in MeHomeService; this is not proof that WAITING is the domain state. A stale SCHEDULING card at schedulingExpiresAt must still navigate to authoritative negotiation/status reconciliation; neither an old boolean nor a crossed local deadline can fabricate FAILED or CONFIRMED. No speculative `schedulingAction` parser or sibling contract change was added.

Implementation/mutation review: new `useHomeTime` is an advisory, foreground presentation clock, reused by Home priorities and Second Chat cards; it recalculates on visibility/pageshow resume and cancels timers/listeners. It never fetches, joins or installs lifecycle transitions. Existing useHome read/mutation generations and dismissal reconciliation are untouched. Pure presentation helpers do not mutate backend DTOs. Known terminal statuses suppress live actions, and unknown statuses fail closed. Card/priority click guards re-evaluate the deadline even before the next one-second render. Only the existing navigation controller owns history writes. Existing local-clock advice (as in Android Home) does not supersede the server-time status/join checks inside Second Chat.

Changed files: Home/SecondChatCard/presentation/secondHomePresentation, new HomePriorities/useHomeTime; scoped priority CSS; useHomeNavigation repeated-entry guard; Home/presentation/navigation tests and new Home fixtures; synthetic Home browser cases and existing fixture/runner integration. No scheduling negotiation rules, chat messaging/audio/replies/reactions, authentication/ownership implementation, backend/Android source or deployment resources changed. History tests were synchronized on both installed history and React destination; a push-count assertion handles legitimate Forward-stack truncation instead of assuming total history.length always grows by one.

Focused evidence: `npm run test:focused -- src/home/HomeSecondPresentation.test.tsx src/home/secondHomePresentation.test.ts src/home/presentation.test.ts` PASS 31/31 before the final unknown-status case; final `npm run test:focused -- src/home/HomeSecondPresentation.test.tsx` PASS 24/24. `npm run test:focused -- src/home/Home.test.tsx src/home/HomeSecondPresentation.test.tsx src/home/useHomeNavigation.test.tsx src/home/presentation.test.ts src/home/secondHomePresentation.test.ts src/scheduling/policy.test.ts` PASS 147/147 before that final case. `npm run typecheck` PASS; `npm run check:architecture` PASS, 80 production modules, zero cycles.

Home Chromium command: start Vite on 5175, run `node tools/second-chat-browser.mjs --home-only`: PASS, 14 scenario/viewport combinations, 132 checks. Cases: starting-soon/stale-scheduled promotion, unjoined exact cutoff with background resume, ON_TIME and LATE after cutoff/before-at absolute expiry, retention cutoff/copy, Scheduling metadata labels, priority at 200% font; requester widths 390 and 1280, counterpart at opposite width. Tests exercise actual Home/CSS/navigation and synthetic HTTP metadata. These are not real backend concurrency, physical device or Android screenshot comparisons. Full suite/build/all Chromium evidence follows after final completion.

Final Home browser result: `node tools/second-chat-browser.mjs` PASS, **40 scenario/viewport combinations, 540 checks**, including the 14 new Home combinations and all 26 existing Second Chat regression combinations. Production build/typecheck PASS; architecture PASS (80 modules, zero runtime cycles). UTF-8/copy/trailing-whitespace scan covered all changed and new files and found no issues.

The first full-suite invocation found one historical assertion in `hiddenFirstChats.test.ts` that expected First Chat to occupy a priority slot. Android priority candidates exclude First Chat; its existing Web automatic entry and En curso visibility remain unchanged. The test now explicitly verifies that the active first chat remains visible in En curso, the closed match remains absent, and priority is empty for those noncandidate fixtures. Focused `npm run test:focused -- src/home/hiddenFirstChats.test.ts src/home/presentation.test.ts`: PASS 6/6. The complete suite was repeated to validate this corrected expectation; no production implementation changed after the browser/build pass.

Final copy review: joined cards use **Disponible desde** for `availableAt`; they do not call it conversation start because Home does not expose conversationStartedAt. The title still distinguishes an ongoing chat and attendance feedback uses only the server enum. Focused copy/boundary suite revalidated (24/24), build/typecheck and architecture revalidated (80 modules, no cycles); full/browser validation repeated after this final user-facing copy correction.

Final validation for this Home presentation task (current source):

- `npm test -- --maxWorkers=2`: **1563/1563 PASS in 64 files**, final run 128.89 s.
- `npm run typecheck`: PASS; also passed in final `npm run build`. Build PASS, existing large-chunk advisory only; no bundle/hosting changes.
- `npm run check:architecture`: PASS, **80 production modules, zero runtime cycles**.
- `node tools/second-chat-browser.mjs`: PASS, **40 scenario/viewport combinations and 540 checks**, including Home and existing Second Chat mobile/desktop regressions. Font scaling checked at 200%. Synthetic responses/clock/recording do not establish real backend concurrency or Android pixel/device parity.
- `git diff --check`: PASS; separate UTF-8/copy/trailing-whitespace scan includes all **18 changed/new files** and found no issues. CRLF normalization advisories are not whitespace failures.
- HEAD remains remote base `eb6b52ca2e8125512f41c695fc2eba93f5c87dca`; changes are uncommitted, no push/PR/merge/deploy. Android/backend worktrees are unchanged. `.env.local` was not modified or copied.

Diff summary: Home/Activity presentation and scoped priority styles; small synchronous repeated-history-entry guard; 30 additional boundary/component/navigation test cases; reusable advisory presentation clock and Home fixtures; seven new browser cases repeated across two viewport assignments; matrix/source audit and the separately proposed Scheduling contract field. No new dependencies or changes to backend contracts, chat mutations, schedulers or persistence.

Outstanding limits remain explicit: exact Android screenshot/device comparison is unverified; Home lacks onTimeUntil and received-proposal action metadata, so those states are not guessed. Scheduling remains contract-limited until the owning backend exposes the proposed action enum. Existing status/join checks remain authoritative under clock skew or stale Home projections.

### Visual Review navigation/privacy/return audit (base aef0b63, before edits)

Branch and remote HEAD match `aef0b638`; initial tree clean. Scope is Web only. User-requested Decidir más tarde placement/unsaved-draft guard intentionally adapts Android VisualApprovalScreen navigation; backend commons API visual-profile/visual-decision/personal-message contracts remain authoritative. Optional personal-message read is not a decision prerequisite; no eligibility or business rule changes are authorized.

Real Chromium baseline (`node tools/visual-navigation-browser.mjs --audit`, synthetic identities/profiles, real SessionController + TabGate/Web Locks): three actual background/foreground switches produced 3 conceal:true transitions and 3 hidden-content observations, one session, stable profile/image and scroll 500; no foreground blank frame was measured in that run. A same-account auth notification advanced authContextVersion 0->1, created a second VisualSession lifetime, disposed the first, remounted the profile, loaded 4 images again (4->8), recorded 25 blank foreground frames, and reset scroll 500->0. The harness observes unique constructed session instances on start, disposal, conceal/resume, account/context version, DOM mutations, image load events, rAF blank samples and scroll; no production payload logging is introduced.

| Concern | Initial status / source | Invariant and correction |
| --- | --- | --- |
| Toolbar return and loading failure | PARTIAL, VisualReview.tsx | Move normal return below decisions with deadline explanation; initial/no-profile failure keeps an obvious accessible exit, independent of reading/scroll/decision. |
| Unsaved draft | MISSING | Owned navigation asks only for nonempty unsaved draft, never submits it; pending writes synchronously block leaving. Expiry, denied access, sign-out, identity/ownership loss and security completion bypass draft prompts. Existing history owner only. |
| Ordinary visibility | PARTIAL, VisualSession.conceal/resume + visual.css | Preserve mounted unexpired same-owner cached content; abort obsolete reads. Retain verified data on transient failures but fence writes until verification. Conceal/fence expired content and clear denied/replaced data immediately. |
| Credential vs identity | INCORRECT, sessionContext includes authContextVersion | Same-user notification is credential refresh (auth/session.ts); account/profile/phase/controller replacement is the privacy boundary. Requests still use SessionController generations and ownership lease. No auth or TabGate policy change. |
| Photo/scroll | Existing photoIdentity/ProfileImage are correct | Preserve identity and pinned signed URL behavior; no delays/opacity/loading animation workaround. Deadline clock continues; revoked/expired images cannot remain interactable. |
| Return after confirmed outcome | PARTIAL, Home.tsx chooses from history only | Reconcile using the existing mounted useHome owner, suppress completed visual entries, project through visibleHome/activityPresentation. Decide Activity vs Home before revealing either view. Fetch failure is not emptiness; retain a safe return/retry surface. |
| Lifecycle races | Existing serial/read/write fences | Background reads cannot release mutation locks. Deferred navigation must not survive owner/match disposal. Terminal/private state must be cleared before navigation; post-result Home reads reject obsolete/aborted responses. |

Privacy tradeoff: ordinary tab hiding alone is not an ownership transfer. Keeping a still-authorized, unexpired cached profile mounted avoids blank cached compositor frames and credential-refresh remounts. A real lease revocation unmounts the whole TabGate child synchronously; sign-out/replacement/non-ready phase invalidates context; access denial clears data; local deadline conceals/inerts it pending authority. Transient offline revalidation keeps that verified snapshot visible, with mutations disabled until a successful check. No claim of access beyond the known deadline or revoked authorization is made.

### Visual Review correction — implementation and evidence

References: Android `ui/chat/VisualApprovalScreen.kt` (title/overflow, initial-failure exit, optional personal message, decisions and full-width return below decisions), `VisualApprovalLifecycle.kt` and its tests (deadline/warning/write fence), `ui/root/VisualApprovalCoordinator.kt` and tests (previous verified profile retained on refresh failure, unavailable content routes Home), `RealsRootViewModel.kt` (return surface), `ui/matchmaking/HomePendingPresentation.kt` and tests (visible engagement). Backend [commons API](../../reals-backend/docs/commons/api.md), visual-profile/visual-decision/personal-message sections, and `MeHomeService` pending-action count projection remain unchanged. The explicit user request changes the return label to **Decidir más tarde**, adds a browser-owned unsaved-draft confirmation, and chooses the reconciled Activity/Home destination; Android's current label is Volver a Inicio. No decision-read prerequisite was added.

| Capability | Final status | Implementation / evidence |
| --- | --- | --- |
| Title and safety overflow; defer after decisions; resumability explanation | COMPLETE | `VisualReview.tsx`, `visual.css`; component order/copy test and Chromium mobile/desktop screenshots. Initial load failure exposes the same exit near the error, without unavailable-profile scrolling. |
| Draft protection on defer/application Back | COMPLETE | Scoped `registerVisualReview` policy in the existing `useHomeNavigation` owner, native accessible dialog, explicit edit/discard, focus restoration. Empty/whitespace/saved drafts do not warn. No implicit save; no second popstate listener. Component/App and Chromium history tests. |
| Pending-write exclusion and forced exits | COMPLETE | Session pending flag is checked synchronously; root write/return locks are separate from child cleanup. Sign-out, actual account replacement, lease revocation, unavailable/expired content and confirmed block/outcome bypass draft prompts and clear private profile/message state. Obsolete requests cannot install or navigate. |
| Ordinary tab switching and same-account Firebase notification | COMPLETE | Session context now follows phase/account/profile/controller, independently revalidating on credential-version notification. Conceal aborts background reads without hiding a valid cached profile. Three real switches plus credential notification: **1 session, 0 disposals, 1 profile mount, 0 removals, 4 image loads total, 0 observed blank foreground frames; same image/profile elements, scroll 500→500**. The reproduced same-account remount was the confirmed visible flicker cause; ordinary concealment was observed but did not produce a measured foreground blank in the baseline. |
| Revalidation failure/privacy and signed photos | COMPLETE | Transient network failure retains verified content while disabling writes; malformed ownership/profile data clears content; access denial removes it. Known local deadline conceals and inerts cached content pending authority. Existing photoIdentity/ProfileImage signed-URL pinning/recovery remains intact. Slow checks, expired content, image failures/rotation and obsolete requests covered. |
| Confirmed outcome → Activity or Home | COMPLETE | `useHome.reconcileHome` uses the mounted read owner and aborts superseded reads; `visualReturn.ts` reuses visibleHome/activityPresentation. Suppress completed visual entries and only their advertised summary count. Other visual items, Scheduling, Second Chat, notices, preparation and meaningful summary counts retain Activity; none goes directly Home. No stale requiresAction inference. |
| Return failure and history retirement | COMPLETE | A real reconciliation surface precedes destination rendering. Fetch failure offers retry or explicit safe Home with refresh/error notice; never interpreted as empty. Owned history replaces the completed view, redirects stale visual Forward entries without mounting them, and retires old empty Activity entries until explicit reopening. No added history entries during confirmation/completion. |
| Large text, themes and browser boundaries | PLATFORM-LIMITED | Chromium 390/1280 widths, light/dark, 200% font; discovered/fixed long-title overflow. Width assertions compare against configured device width, avoiding mobile auto-expanded viewport false positives. External close/reload/cross-document navigation is outside the owned Back draft guard; drafts are intentionally in memory. Physical Android/iOS, screen-reader and pixel-level Android comparisons remain unverified. |

Mutation/installation review: background read serials and abort signals remain separate from writes; visibility never releases a write lock. Same-account credentials trigger revalidation without dropping the current session or photo keys. Actual identity/controller/lease replacement invalidates requests and component ownership. Draft continuations are dropped on disposal/forced exit; browser Back restoration finishes before a confirmed traversal is replayed. Successful save clears draft only after the authoritative submission flag. Terminal data clears before return reconciliation. Home return has its own epoch/account/lifetime check; failure does not install an empty model. Completed-entry suppression changes presentation only, never backend lifecycle. No First Chat, Scheduling or Second Chat business rules changed.

Changed files: `src/visual/{VisualReview.tsx,VisualSession.ts,visual.css,VisualReview.test.tsx}`, `src/home/{Home.tsx,Home.test.tsx,useHome.ts,useHomeNavigation.ts,visualReturn.ts}`, `tools/visual-navigation-{fixture.html,fixture.tsx,browser.mjs}`, existing `tools/visual-review-smoke.mjs` expectations, and this matrix. Existing deadline clock, auth/session, TabGate, TabOwnershipManager, photoIdentity and media infrastructure are reused without modifications. New fixture logging observes synthetic data only; it is excluded from the production entry graph.

Validation:

- `npm run test:focused -- src/visual/VisualReview.test.tsx src/home/Home.test.tsx src/home/useHomeNavigation.test.tsx src/home/useHome.secondChat.test.tsx`: **154/154 PASS**, including 18 additional cases. `npm test -- --maxWorkers=2`: **1581/1581 PASS, 64 files**, 178.04 s. The later title-only CSS fix is validated by the stricter Chromium width check and final build.
- `node tools/visual-navigation-browser.mjs` with Vite on 5176: **148 checks PASS**. Real Chromium tab activation, Web Locks/transfer, Firebase-style same-account observer callbacks through the real SessionController, profile/image DOM/load/frame/scroll instrumentation, Back/Forward, drafts/pending save, failure/expiry, six remaining-engagement cases, logout/replacement and access denial. Four theme/width screenshots at 200% text under ignored `artifacts/visual-navigation/`; inspected mobile and desktop captures. API responses/auth identities are synthetic.
- Existing `node tools/visual-review-smoke.mjs` with Vite on 5174: PASS at 390/1440; optional explicit message read/save, decision/block, photo signature/no-download and retry behavior, scrolling/history and real lease transfer regressions.
- `node tools/second-chat-browser.mjs` with Vite on 5175: **40 scenario/viewport combinations, 540 checks PASS**, preserving Home and Second Chat history/ownership/message/audio regressions.
- Typecheck, architecture and production build PASS (81 production modules, zero runtime cycles; existing large-bundle advisory). Final diff/UTF-8 scan and build repeated after the scoped title/copy review. No Android/backend changes, credentials copied, commits, pushes, PRs, merges or deployment actions.

Remaining limitations: synthetic browser evidence does not establish real backend/Firebase concurrency, physical-device/OS compositor behavior or exact Android visual parity. The visibility policy deliberately retains authorized cached content in ordinary background tabs; browser/OS tab previews may therefore show it until a genuine ownership/auth/deadline withdrawal. Transient offline content stays readable only within that same verified ownership/deadline, with all visual mutations fenced. This is the documented privacy-versus-flicker tradeoff, not a promise that unknown remote revocations can be detected offline.

### Visual/Scheduling/Home polish — audit before implementation (97d992b)

Clean `feature/second-chat` matches remote `97d992b`. Android/backend remain read-only. References inspected: Android VisualApprovalScreen and its initial-loading/personal-message presentation, VisualProfileCard Browse/PartnerProfileScreen and presentation tests, SchedulingScreen LoadingCard/proposal rows, HomeCards NextStepItem/homeNextStepRowBody and tests; backend commons Home/visual/scheduling contracts and MeHomeService projection. Original preparation copy entered Web in `c331ea4` with Home/Activity migration. Backend documents SCHEDULING_PREPARING as nonactionable internal activation after mutual visual approval, with no exact count; activeConnectionCount excludes this internal pending state. The user now explicitly requests hiding this disclosure and excluding it from visible pending engagement; this supersedes earlier parity entries that retained Activity for preparation alone. Raw API metadata remains unchanged. Removing Web copy cannot conceal the field from API clients; backend privacy review is a separate follow-up.

| Concern | Before | Scoped correction / invariant |
| --- | --- | --- |
| Unsent partner message | PARTIAL: empty message card rendered in visual review | Omit the entire card unless submitted; optional-read/decision eligibility unchanged. |
| Preparation notice/activity | Requested product/privacy override | Filter SCHEDULING_PREPARING and its summary boolean only from visible Home/Activity; retain other notices/items and authoritative reads. Preparation alone must return Home after a visual outcome. |
| Initial visual/scheduling load | PARTIAL: short loading text expands into full content | Add noninteractive, accessible structural placeholders only on first load; retain exit/error controls; no delayed spinner, fake data or cross-owner profile cache. |
| Scheduling background refresh | PARTIAL investigation: six sequential GETs; healthy polling already silent | Reproduce real tab/auth cycles before claiming a remount. Retain atomic verified snapshot, draft/photo keys/scroll; shorten only independent read phases while keeping start/end authority checks, mutation gate and stale-response fences. |
| Browse profile order | PARTIAL | Bio, answers, affinities before photos; preserve approved-photo identity and message access. |
| Proposal actions | PARTIAL: inline buttons shift with text length | Separate text/action columns with shared spacing/alignment, responsive stacking where needed; no eligibility change. |
| Scheduled Second Chat card | PARTIAL: extra entry/end/attendance paragraphs and unstyled profile button | Android row body is start + maximum duration and CTA. Retain authoritative cutoff rules but reduce card copy, style and space secondary actions. |

Mutation review: UI notice filtering never changes raw Home/lifecycle/capacity. Profile placeholders do not fetch or join. Scheduling snapshot may overlap independent GETs only; both final negotiation/connection checks must follow proposals/availability, failed/obsolete reads cannot install or release newer gates. All mutations continue full preflight and post-write reconciliation. No private state survives actual account/profile/controller/lease replacement; ordinary visibility and same-account credentials preserve verified content and draft.

Implementation results for this polish scope:

| Capability | Result | Evidence / remaining difference |
| --- | --- | --- |
| Unsent partner message | COMPLETE | Whole Visual Review section omitted until authoritative partnerPersonalMessageSubmitted; no automatic unread GET and no new decision prerequisite. Regression includes false→true flag change. |
| Internal preparation/privacy | COMPLETE for Web presentation; backend disclosure remains | activityPresentation filters only SCHEDULING_PREPARING and ignores hasPendingSchedulingConnection for visible engagement. Home/Activity omit the notice, and post-decision return goes Home when only preparation remains. Other notices, summaries and actionable items retain Activity. Raw metadata/capacity/activation is unchanged; a separate backend privacy improvement would omit these two preparation fields/notices until Scheduling is intentionally visible. No sibling change made. |
| Initial loading | COMPLETE for scoped browser presentation | New ProfilePlaceholder reused by Visual Review and browse; Scheduling has a structural control placeholder. Live status label and aria-hidden noninteractive shapes, immediate success/error replacement, no shimmer/minimum delay, no profile prefetch/cache across identities. Existing exits and pending-write fences retained. Android currently uses initial loading cards rather than these structural browser placeholders. |
| Scheduling tab resume and latency | COMPLETE within synthetic evidence | Baseline current branch did **not** reproduce a session/picker reload: 3 real background cycles plus same-account notification retained 1 session, 0 disposals, same select/draft and scroll 302→302. Six sequential 100 ms synthetic reads took ~690 ms. Independent proposals/availability and final checks now overlap: still six GETs, four sequential phases, ~470–513 ms isolated (~506–572 ms under simultaneous browser/full-suite load). Full authoritative checks remain. Healthy reads abort on hide and resume silently; mutations/uncertain recovery are never interrupted by this policy. No production latency or device compositor claim. |
| Browse order | COMPLETE, explicit user override | Bio → public answers → affinity matches → submitted personal message → photos/thumbnails. Android Browse currently puts compact photos first; this order intentionally follows the new user request. Main image uses existing photoIdentity to preserve signed-URL behavior. Mobile 200% layout now constrains grid/profile/thumbnails to viewport width; thumbnails alone scroll horizontally. |
| Proposal action layout | COMPLETE | Dedicated text/action grid, 24 px column gap and one 11 rem action column; full-width stacked actions on narrow viewports. Same action x/width and text separation measured for three Accept and three Remove rows, mobile/desktop/light/dark/200%. Expired/conflicting/locked eligibility unchanged. |
| Second Chat card density/actions | COMPLETE for scoped Android copy | Start and maximum duration from existing contextual copy; redundant entry/end/attendance paragraphs removed from Home card. Eligibility still checks attendance, entry cutoff, absolute expiry and retention; detailed lifecycle remains inside chat. Profile/dismiss actions use existing secondary button style; 12 px action gap. No passive JOIN. |

Changed implementation files: VisualReview/visual.css plus new `visual/ProfilePlaceholder.tsx`; scheduling Scheduling/SchedulingSession/PartnerProfile/scheduling.css; Home/presentation/SecondChatCard/home.css. Changed tests: VisualReview, Scheduling, SchedulingSession, Home, presentation, HomeSecondPresentation. Browser fixture/runner expanded with real SessionController/SchedulingSession instrumentation and synthetic Scheduling responses; Home browser expectations updated for concise cards. Auth, navigation owner, backend/Android source and deployment configuration unchanged.

Validation evidence: focused command `npm run test:focused -- src/visual/VisualReview.test.tsx src/scheduling/Scheduling.test.tsx src/scheduling/SchedulingSession.test.ts src/home/presentation.test.ts src/home/Home.test.tsx src/home/HomeSecondPresentation.test.tsx` **224/224 PASS**. `node tools/visual-navigation-browser.mjs`: **247 checks PASS**, 390/1280, light/dark, 200% text, actual visibility/Back/Forward/Web Locks; initial skeleton, absent unsent message, preparation-only return, scheduling draft and browse image/scroll stability, aligned Accept/Remove rows, compact card spacing. Screenshots under ignored artifacts/visual-navigation; mobile browse/card and desktop option captures visually inspected. `node tools/scheduling-smoke.mjs` and `node tools/visual-review-smoke.mjs` PASS at 390/1440, including uncertain mutation/read preemption and photo/signature/history regressions. Typecheck/build PASS; architecture **82 production modules, zero runtime cycles**. Existing bundle-size advisory only. Full-suite, Second Chat browser and final diff/encoding results recorded below after completion.

Limitations: synthetic APIs/identities/timing do not establish real backend concurrency, Firebase service behavior, physical Android/iOS behavior or pixel parity. The reported Scheduling reload was not reproducible on the audited starting branch; evidence supports preserved DOM and a shorter, cancelable read path, rather than claiming an unobserved remount was repaired. Hiding preparation in Web does not remove API-level disclosure; that requires an independently authorized backend contract/privacy change.

Final validation for this polish: `npm test -- --maxWorkers=2` **1588/1588 PASS in 64 files**, 184.86 s; focused **224/224 PASS**; `npm run typecheck`, `npm run check:architecture`, `npm run build`, `git diff --check` and UTF-8/copy/whitespace scan PASS. `node tools/second-chat-browser.mjs` **40 scenario/viewport combinations, 540 checks PASS**. Its first run stalled during native Page.close cleanup; the harness now accepts the target WebSocket close event as completion too, matching the Visual runner, and the complete regression run passed. This changes test cleanup only. No other chat/audio business implementation changed. Audited Android development `87e2979`; backend checkout `21a1a32` (the relevant commons API/MeHomeService have no difference from origin/development). Sibling worktrees remain unchanged. Branch HEAD is still `97d992b`; all changes are uncommitted, with no push, PR, merge or deploy.

### Partner message card spacing (78dbb45)

Pre-edit audit: PARTIAL. Web visual-message-body reserves 6em even for the short unread introduction; Home paragraph margins add to grid gaps, and empty badge/action wrappers reserve height after reading. Android VisualApprovalScreen PartnerPersonalMessageCard uses natural-height text and conditional badge/action with ordinary Column spacing. Scope: CSS sizing/empty-wrapper visibility only; no changes to reads, pending locks, polling, message contents or decision policy. Remove artificial message-height reservation, normalize this paragraph's margin and omit empty visual tracks; long messages must still wrap naturally. Browser verification measures actual text→button and read-message→card-bottom gaps, preserving a 48 px touch target.

Result: COMPLETE for scoped spacing. Changed visual.css and the existing visual-review-smoke runner; synthetic fixture now explicitly imports production button CSS. Chromium PASS at 390/1440: natural text height, 8–16 px text→button gap, touch target ≥48 px, empty badge/action absent after read, and only normal card padding below the message. Unread/read screenshots inspected under ignored artifacts/visual-review. `npm run test:focused -- src/visual/VisualReview.test.tsx` 52/52 PASS; full `npm test -- --maxWorkers=2` 1588/1588 PASS in 64 files; architecture 82 modules/zero cycles, build/typecheck, diff check and UTF-8 scan PASS. Synthetic browser evidence does not establish physical Android pixel parity. No commit or push for this correction.

### Selected scheduling options spacing (78dbb45, follow-up)

Pre-edit: PARTIAL. Android SchedulingScreen separates picker children through Column spacing. Web Home h4 resets the top margin to zero while the preceding fieldset also has no margin, leaving Opciones elegidas attached to Agregar opción. Scoped correction: restore 1.5rem between that fieldset and its immediate heading; preserve proposal rows, selection, validation and mutation/navigation locks. This is a presentation-only adaptation requested by the user; prior uncommitted message-card spacing remains intact.

Additional spacing audit from user feedback: PARTIAL. Scheduling currently renders partner, round and deadline as separate outer-grid items; 1rem row gaps accumulate with Home paragraph margins. Its outer surface also lacks Visual Review's top separation from the shared brand header. Group metadata into one compact block with 4 px internal gaps/zero paragraph margins; add 24 px above the scheduling surface while avoiding doubled top spacing in browse mode. Preserve title/back/overflow semantics, deadline/progress, all backend values and pending locks. Android SchedulingScreen likewise groups partner/round/deadline below its title; browser shared branding needs this explicit surface margin.

Result: COMPLETE for these three spacing corrections. Scheduling.tsx groups metadata; scheduling.css restores the selected-heading margin and surface separation, with no changes to domain/session/controller code. Existing scheduling-smoke now uses production button/brand CSS and a representative brand header, measures ≥24 px before selected options (≥48 px at 200% text), 3–5 px between metadata lines and ≥24 px between brand header and scheduling surface. PASS at 390/1440; heading/selector screenshots inspected under ignored artifacts/scheduling. `npm run test:focused -- src/scheduling/Scheduling.test.tsx` 10/10 PASS; `npm test -- --maxWorkers=2` 1588/1588 PASS in 64 files (139.25 s); build/typecheck, architecture (82 modules, zero runtime cycles), diff check and UTF-8 scan PASS. Synthetic fixtures do not establish Android-device pixel parity. Earlier uncommitted visual-message correction is preserved; no commit or push.

### Visual Review availability polling investigation

COMPLETE for the scoped synthetic availability flow: Android HomeCoordinator status-first polling and HomePendingScreens summary/detail presentation match Web discovery at serverTime >= nextRefreshAt. Thirteen controlled-clock scenarios and native Chromium five-second polling verify Home/Activity discovery, hidden/resume, stale responses, concurrent reads and recovery. No production behavior changed. Live production reproduction and physical-device parity remain unverified. See [investigation and diagnostic checklist](home-availability-investigation.md).

Delivery review integrates `origin/main` `8d8cde6` by fast-forward, preserves its browser-runner correction, fixes fixture summary/catalog consistency and makes native tab cleanup tolerate socket closure before command acknowledgment. Final full suite **1601/1601 PASS in 65 files**; focused Home/polling **103/103 PASS**; native availability browser PASS; complete Second Chat regression **540 checks / 40 combinations PASS**. Typecheck, build, architecture (82 modules, zero cycles), diff and UTF-8 checks PASS. No application production logic or backend/Android source changed; the original onboarding timeout did not recur and no timeout was altered. Exact evidence and the original investigation result remain linked above.


### Direct Second Chat entry follow-up (2026-11-16)

Scope/base: clean `feature/second-chat`, HEAD and `origin/feature/second-chat` both `835114d`. No local/remote `development` reference is available in Web. Android/backend remain read-only; no contract changes. Android references: `RealsRootViewModel.openSecondChat` (public explicit tap passes `joinIfAllowed = true`, restored entry passes false), `SecondChatCoordinator.load/openFromStatus/refresh` (status before JOIN, refresh passes false), `SecondChatTimingPresentationTest` (status receipt, JOIN success/failure and stale Home cutoff), `SecondChatCoordinatorTest`. Backend: [authoritative Second Chat endpoints](../../reals-backend/docs/commons/api.md), status and JOIN; the earlier full Second Chat audit above remains applicable.

| Relevant behavior | Before | Result / implementation and evidence |
| --- | --- | --- |
| Available Home priority and Activity tap | PARTIAL: extra confirmation | COMPLETE: `Home.tsx` creates a memory-only `SecondChatEntryIntent` only after accepted explicit navigation. `SecondChat.tsx` passes it to `SecondChatSession.openFromUserAction`; fresh status gates the existing JOIN/write/reconciliation lane. Integration tests cover both CTA paths and synchronous repeated clicks. |
| Starting soon / existing attendance | COMPLETE | Preserved: soon opens Activity, existing attendance opens conversation without POST. Status attendance must be PENDING as well as authoritative canJoin and timing eligibility. Tests cover stale cutoff and already joined. |
| Passive navigation, polling, reload, resume, auth notification | COMPLETE | Intent never enters URL/history/storage. Passive paths only refresh. Consumed intent cannot replay. An auth-context change during preflight cancels JOIN; later reads remain usable. Tests cover reload-style remount, polling/resume and auth notification. |
| Errors and retry | COMPLETE | Failed verification consumes intent; no automatic JOIN loop. Accessible existing manual entry and connection retry remain. Uncertain JOIN goes through post-write reconciliation before a manual retry can POST. |
| State/lifecycle/navigation | COMPLETE for direct-entry scope | Existing attendance, expiry, no-show, read-only and tab/history guards retained. StrictMode defers work until effect setup survives cleanup. Disposal, identity replacement and sign-out reject obsolete responses. |
| Visual structure, gestures, keyboard/focus, mobile/desktop | COMPLETE for unchanged entry surface | No styling, gestures or layouts changed. Existing focus and semantic buttons retained. Synthetic Chromium covers 390/1280 px, history and 200% text. Whole-screen pixel identity and physical-device parity remain subject to the earlier audit limitations. |

Mutation/response review (all new paths):

| Path | Invariant / ownership / response installation |
| --- | --- |
| Accepted explicit tap | One capability per accepted navigation, controller, account/auth context, connection and match. Repeated navigation rejected synchronously by existing router. No capability for automatic navigation. |
| Initial entry and manual JOIN | Both reserve `entering`/busy before status verification. Only the explicit capability can bypass initial blocked state, and only to read status. Resume cannot interrupt preflight. Polling cannot release mutation ownership. Fresh verified PENDING + canJoin + window required before existing serialized write. |
| POST and reconciliation | Existing write generation, abort signal, busy/blocked fields and authoritative reload unchanged. Ambiguous result reconciles without automatic replay; manual retry re-verifies. Failed reconciliation blocks writes until a successful read. |
| Cancellation / cleanup | Intent consumed once even on failure. Effect cleanup cancels deferred setup and disposes session; lifetime/generation/identity reject obsolete reads and writes. Auth-context change during verification cancels pending JOIN without disabling future same-account reads. No local lifecycle transition invented. |

Diff: Home intent plumbing; SecondChat deferred entry setup; session one-shot capability and shared verified entry lane; focused session/component/Home regressions; synthetic Chromium entry, auth/reload and navigation scenarios. No backend/Android/environment edits or new dependencies.

Validation (final):

- `npm run test:focused -- src/chat/SecondChatSession.test.ts src/chat/SecondChat.test.tsx src/home/Home.test.tsx src/home/HomeSecondPresentation.test.tsx src/home/useHomeNavigation.test.tsx`: PASS, 153 tests / 5 files. After correcting the new test's ellipsis literal, `npm run test:focused -- src/chat/SecondChat.test.tsx`: PASS, 5 tests.
- `npm test`: final PASS, 1612 tests / 65 files. An earlier concurrent validation run timed out in the unchanged onboarding test `edits and resaves outdated answers...` (5000 ms); repeating the full suite without concurrent Chromium passed. No timeout/config changes made.
- `npm run typecheck`: PASS; `npm run check:architecture`: PASS, 82 production modules / zero runtime cycles; `npm run build`: PASS (also runs typecheck), existing bundle-size warning above 500 kB.
- `npm run dev -- --host 127.0.0.1 --port 5175`, `node tools/second-chat-browser.mjs`: PASS, 42 scenario/viewport combinations, 542 checks. After adding explicit auth notification/reload assertions, `node tools/second-chat-browser.mjs --home-only`: PASS, 16 combinations, 148 checks. Widths 390/1280 px. Auth notification remounts synthetic authenticated Home; actual browser reload returns to login because fixture authentication is not persisted. Authenticated remount without an intent is separately tested in jsdom.
- `git diff --check`: PASS. Changed text scanned for replacement characters/mojibake; UTF-8 and existing Spanish retained.

Browser coverage uses synthetic HTTP and auth; no real backend/Firebase, physical device, production transaction, Android screenshot comparison or microphone result is claimed. No visual redesign was made. Broader parity gaps from the earlier audit remain outside this entry fix. No credentials or `.env.local` values were read. No commit, push or deployment.


### Second Chat backend DTO correction (2026-11-16)

Audit base: clean Web `feature/second-chat` at `a1f84af` (same remote HEAD). Read-only backend checkout `42dd4d3`, Android `87e2979`. The earlier synthetic browser evidence did **not** establish real ChatResponse compatibility: those fixtures incorrectly added FirstChatResponse.partner. This correction supersedes that assumption.

Actual source comparison: [ChatController](../../reals-backend/src/main/kotlin/com/reals/backend/controller/ChatController.kt), [ConnectionController](../../reals-backend/src/main/kotlin/com/reals/backend/controller/ConnectionController.kt), [ChatConnectionDtos](../../reals-backend/src/main/kotlin/com/reals/backend/controller/dto/ChatConnectionDtos.kt), [MatchController](../../reals-backend/src/main/kotlin/com/reals/backend/controller/MatchController.kt), [MatchmakingDtos](../../reals-backend/src/main/kotlin/com/reals/backend/controller/dto/MatchmakingDtos.kt), [UserBlockResponse](../../reals-backend/src/main/kotlin/com/reals/backend/controller/dto/UserBlockResponse.kt), and [API contract](../../reals-backend/docs/commons/api.md). Android `RealsRootViewModel.openSecondChat`, `SecondChatCoordinator.load/openFromStatus/loadChatAndMessages` retain the supplied Home partnerName, install the JOIN status snapshot, then load chat/messages; inspected associated coordinator/timing tests from the preceding entry audit. Existing mobile/desktop layout, gestures, focus, Back, expiry, no-show, read-only and ownership flows are unchanged except the safe diagnostic reference added to errors.

| Request / DTO | Parser and audit result |
| --- | --- |
| GET /matches/{id} / MatchResponse | Identity/match validated, counterpart derived from userAId/userBId; rejects self counterpart. No name in this DTO. |
| GET /connections/{id}/second-chat/status / SecondChatAttendanceResponse | `parseSecondStatus` matches authoritative dates, nullable fields, attendance, resolution objects, capabilities, last-message metadata and audio policy. Unknown unused DTO fields (e.g. policy enabledAt) need not be installed. Optional `chatMetadata` (backend PR #244) is strictly parsed: absent/null keeps the detail GET; malformed or foreign-chat metadata rejects the status. Mutation responses, including Join, omit it. |
| POST second-chat JOIN, no-show, completion, decision, inactivity / SecondChatAttendanceResponse | Same parser now validates/installs each successful lifecycle response before existing read reconciliation. Corrected fixtures return this DTO rather than {}. Decisions still send {decision}; other lifecycle requests have no body. |
| GET /chats/{id} / ChatResponse | **Before MISSING real-contract compatibility; now COMPLETE for consumed fields.** No partner property. Keep chat id, match id, connection id and SECOND_CHAT checks. Lifecycle remains governed by status, not duplicated chat metadata. Skipped when the same status sample carries valid `chatMetadata`, which receives the same identity and lifecycle checks ([read sequence](frontend-architecture.md#second-chat-status-metadata)). Validation: `SecondChatSession.statusMetadata.test.ts` (simulated, request counts); not device-tested. |
| GET /chats/{id}/messages?limit=500[&after=...] | ChatController returns ChatMessageResponse[] without cursor; ChatMessagesResponse {messages,hasMore,serverTime} with cursor. Existing parser supports both; corrected fixtures exercise both shapes. Existing participant, chat, cursor, pagination and URL checks retained. |
| POST text, multipart audio; PUT reaction / ChatMessageResponse | `parseMessage` matches nullable content/audio/reply/reaction and response IDs. Text body {content,clientMessageId,replyTo?}; multipart file/clientMessageId/replyToType/replyToTargetId and reaction {type:HEART} agree with actual controller. Existing UUID retention and reconciliation untouched. |
| POST safety / ChatExitOutcomeResponse; POST match block / UserBlockResponse | Existing consumed-field validation and safe return remain; complete successful safety fixtures now use chat/exitRequest/penaltyApplied/penalizedUserId and resolvedAt. The read diagnostic wrapper preserves HTTP 403/404 access-withdrawal handling. |

| Invariant / mutation or response path | Review / result |
| --- | --- |
| Home metadata to session | COMPLETE: `Home.tsx` passes partnerName to SecondChat/session. Name never establishes identity, is React text, and survives StrictMode cleanup/setup; absent/blank falls back to existing neutral copy. No extra profile request. |
| Lifecycle write response installation | COMPLETE: under existing generation, authenticated identity, abort signal and exclusive write ownership, install status + receipt timestamp atomically. Confirmed JOIN attendance survives later status/chat/message failures. Fresh status is still required before manual entry; no automatic JOIN retry. |
| Read failure / retry / diagnostics | COMPLETE: block on read/validation failure; successful connection retry clears error/reference. Store only local stage + ApiError kind + HTTP number. No exception text, backend code/detail, IDs, URLs, names, tokens or private content in diagnostic or logs. Existing manual retry remains accessible. |
| Cancellation, navigation and message writes | Existing lifetime/generation/identity guards, router locks, advisory timers, authoritative deadlines, attendance policies and stable outgoing UUID unchanged. Existing regressions retained; malformed lifecycle response reconciles before another attempt. |

Evidence: new `src/chat/SecondChat.contract.test.tsx` exercises two participants from pre-entry through JOIN, active ChatResponse without partner, message loading and both joined; wrong chat/match/connection/type; post-JOIN status/chat/message failures without duplicate JOIN; malformed JOIN reconciliation; Home name/fallback/StrictMode; private-data-free diagnostic. Home integration now reaches enabled composer from both priority and Activity with backend-shaped chat JSON. Synthetic Chromium fixture mirrors these DTO shapes (abbreviated test IDs, simulated scheduler/auth, no production transactions). Broader Android pixel parity and physical-device/backend integration remain unverified; no redesign or backend/Android edits.

Final validation:

- `npm run test:focused -- src/chat/SecondChat.contract.test.tsx src/chat/SecondChatSession.test.ts src/chat/SecondChat.test.tsx src/chat/SecondChat.review.test.tsx src/chat/SecondChatSession.media.test.ts src/chat/secondContracts.test.ts src/home/Home.test.tsx`: PASS, 194 tests / 7 files. After completing the safety fixture, `npm run test:focused -- src/chat/SecondChat.review.test.tsx src/chat/SecondChat.contract.test.tsx`: PASS, 36 tests / 2 files.
- `npm test`: PASS, 1625 tests / 66 files.
- `npm run typecheck`: PASS; `npm run check:architecture`: PASS, 82 production modules / zero runtime cycles; `npm run build`: PASS, existing >500 kB bundle advisory only.
- `node tools/second-chat-browser.mjs` against the already-running Vite server on 127.0.0.1:5175: PASS, 44 scenario/viewport combinations, 586 checks (390/1280 px). Includes both-participant entry/message exchange and a confirmed JOIN followed by chat GET failure, safe diagnostic and explicit read recovery with exactly one JOIN per participant. Synthetic fixtures now omit partner in ChatResponse, return complete lifecycle responses, initial message arrays and cursor envelopes. No live backend/Firebase/device, production transaction or new Android screenshot validation claimed.
- `git diff --check`: PASS; changed UTF-8 strings inspected/scanned for mojibake and existing line endings retained. `.env.local` was not read or changed.

Diff summary: `src/chat/SecondChatSession.ts` (contract, lifecycle installation, safe diagnostic); `src/chat/SecondChat.tsx` and `src/home/Home.tsx` (trusted name and diagnostic UI); `src/chat/secondFixtures.ts`, `src/chat/SecondChat.contract.test.tsx`, `src/chat/SecondChat.test.tsx`, `src/chat/SecondChat.review.test.tsx`, `src/home/Home.test.tsx` (backend-shaped fixtures and regressions); `tools/second-chat-synthetic.mjs`, `tools/second-chat-browser.mjs` (DTO-compatible browser smoke); this parity matrix. No changes to backend, Android, deployment resources or dependencies. No commit/push/merge/deploy.


### Active Second Chat reload restoration and terminal audio (2026-11-16)

Base/remote audit: `git fetch origin` before edits; Web HEAD and latest `origin/feature/second-chat` both `339318b`, clean initial tree. `git ls-remote` confirmed Android development `87e2979` and backend development `42dd4d3`, matching inspected sibling checkouts. Web has no development ref. Siblings and deployment resources remain read-only.

Android source audit: `matchmaking/HomeRouter.activeSecondChatRoute` and `HomeRouterTest`; `root/HomeCoordinator` Home-route installation; `RealsRootViewModel` passive open with joinIfAllowed=false; `RealsRootUiState.SecondChat.canReturnHomeNow` and `SecondChatTimingPresentation` genuinelyActive/partner-cutoff; `SecondChatCoordinator.sendAudioMessage`, `isSecondChatAudioLifecycleConflict`, `withTerminalAudioDraftDiscardedIfNeeded`, plus coordinator lifecycle/audio tests. Backend audit: [Second Chat contract](../../reals-backend/docs/commons/api.md), `SecondChatConversationLifecycleService.finishInitialSilence`, `ChatAudioService`/`ChatAudioPolicyService`, `ChatMessageService`, actual controller DTOs from the preceding correction. The server's ten-minute initial-silence rule, absolute duration, attendance, audio policy and scheduler are unchanged.

| Behavior | Audit / implementation / scoped parity |
| --- | --- |
| Authenticated reload into joined ACTIVE Second Chat | Before MISSING. Now COMPLETE: `useSecondChatRestoration.ts` consumes the already-loaded authoritative Home projection, checks joined/ACTIVE candidates through `SecondChatSession.refresh`, then transfers the verified session into `SecondChat.tsx`. Never creates or consumes an entry intent. Home/status/messages snapshots are reused on handoff, including StrictMode. |
| Both present; joined alone before cutoff | COMPLETE: both restore automatically and block in-app Home navigation. No browser flag or History entry is domain truth. |
| Alone after cutoff; terminal/read-only; absolute expiry; expired retention; stale Home says joined but status says pending | COMPLETE: authoritative status/policy allows Home. One restoration decision per authenticated Home mount prevents re-entry loops after an allowed return. Malformed joined ACTIVE status without chatId stays in recovery. Authoritative 403/404 access withdrawal permits safe Home. |
| Loading/read failures and Home flash | Before PARTIAL: initial null status allowed exit. Now COMPLETE: session.canReturnHome denies unverified exit; Home retains its existing noninteractive skeleton during initial projection, then gates interactive controls while verifying a candidate. Transient failures expose a retryable recovery screen using the same Home response; status retry does not refetch fresh Home. Known ACTIVE read errors keep exit locked until policy allows it. |
| Navigation, account and tab ownership | COMPLETE in simulated-session tests: restoration uses replaceState with a fresh owner, not push or persisted routing data. Existing Back/Forward guard remains. Actual reload after explicit entry tests same-document Back/Forward without duplicate History or JOIN; a fresh bootstrap with no prior same-document Home uses a synthetic popstate to exercise the in-app guard rather than leaving the test for about:blank. Real Web Locks/BroadcastChannel transfers unmount the old owner and restore the new owner passively. |
| 409 audio, status still ACTIVE | COMPLETE: safe allowlisted lifecycle/audio-policy error codes classify the conflict; HTTP 409 alone does not mean terminal. Keep UUID/Blob and explicit reconciliation/retry for recoverable or uncertain failures. |
| Terminal audio rejection or in-flight transition | Before PARTIAL: obsolete failed outgoing bubble remained. Now COMPLETE for fully reconciled history: status is installed first, messages reconciled by clientMessageId before removing an uncommitted payload. A committed audio remains in read-only messages. Clear outgoing/confirmed Blob references, unmount/revoke composer preview and stop tracks; no permanently disabled retry bubble. Contextual terminal notice replaces generic action failure only after authoritative reconciliation. |
| Full first message page | COMPLETE for tested 501-message case: terminal audio reconciliation follows the backend's initial 500-row list with cursor/envelope reads before concluding absence. Nonprogressing/failed/truncated history remains guarded; unconfirmed internal payload is retained if reconciliation cannot complete, hidden from terminal retry UI and released on disposal. No claim of infinite-history reconciliation. |
| Visual/keyboard/scroll adaptations | Existing Home/chat styling, focus, controls, read-only messages and responsive layout retained. Added a noninteractive verification stage and contextual status notice. Chromium covers 390/1280 px and existing 200% text cases. Pixel identity against Android and physical-device behavior remain unverified. |

Mutation / response-installation review:

| Path | Invariants / cancellation / ownership |
| --- | --- |
| Authoritative Home to restore decision | No additional Home hook/request. Verified Home without candidates keeps its existing header/control identity and skips the asynchronous gate. Candidate metadata is an index only; match identity and Second Chat status are verified in the existing session. Effect cancellation, controller identity/account and session lifetime reject obsolete work. An abandoned verification session is disposed; a successfully handed-off session belongs to the chat. |
| Restored chat setup/teardown | Initial verified snapshot reused without another status/message request; effect replay defers final disposal by one microtask while stopping timers/listeners immediately. A real unmount disposes the session; identity and ownership guards reject obsolete responses. No persisted JOIN capability or personal conversation data. |
| Router restoration / allowed exit | Authoritative bootstrap replaces current History under the new owner; returning through an allowed path clears the session ref and does not rerun the completed bootstrap decision. Initial/read-failure exit policy shares session.canReturnHome across button, unload and router guard. A JOIN whose response and reconciliation both fail cannot use old PENDING attendance as permission to leave: a private uncertainty flag is cleared only by verified status/JOIN acknowledgment. Tests cover both committed and uncommitted outcomes without repeating POST. |
| Audio POST / uncertainty | Existing single writer, immutable clientMessageId, full post-write reconciliation, stale generation, abort signal, idempotency conflict and retry protections remain. Safe code classification stores only a boolean, never raw details or private payloads. |
| Terminal reconciliation / resource release | Only server terminal status plus successful message reconciliation resolves an outgoing audio; confirmed messages merge before payload removal. Active network/5xx/409 failures retain payload. Status/message failure never silently discards uncertainty. Terminal inaccessible/expired-retention navigation disposes the owning session rather than inventing a business transition. |

Browser harness now persists only test authentication coordinates (synthetic user/backend fixture URL) in sessionStorage; a document-start harness redirect reloads the simulated authenticated application despite the production router's normalized slash URL. This is test-only, not production persistence. The ownership scenario uses the real TabGate and request abort signals. Recorder bytes remain deterministic MP4/AAC; preview Blob URLs and track cleanup are measured in the real browser. A closing native page may lose its CDP close acknowledgment; that specific cleanup error is tolerated without weakening scenario assertions.

Validation evidence:

- `npm run test:focused -- src/home/Home.test.tsx src/home/Home.secondRestoration.test.tsx src/home/useHomeNavigation.test.tsx src/chat/SecondChat.test.tsx src/chat/SecondChat.contract.test.tsx src/chat/SecondChat.review.test.tsx src/chat/SecondChatSession.test.ts src/chat/SecondChatSession.media.test.ts src/chat/SecondChatSession.terminalAudio.test.ts`: PASS, 190 tests / 9 files at that iteration. Final guard/pagination checks: `npm run test:focused -- src/chat/SecondChatSession.terminalAudio.test.ts src/chat/SecondChatSession.test.ts src/chat/SecondChat.contract.test.tsx src/home/Home.secondRestoration.test.tsx`: PASS, 57 tests / 4 files.
- Full regression exposed an Admin header remount when no candidate existed and an onboarding assertion that used the loading heading as readiness. The no-candidate gate was corrected to preserve control identity; onboarding now awaits the actual Home search control. `npm run test:focused -- src/admin/modes.test.tsx src/onboarding/Onboarding.test.tsx src/home/Home.secondRestoration.test.tsx`: PASS, 159 tests / 3 files. No existing regression or timeout was removed/relaxed.
- `npm run typecheck`: PASS; `npm run check:architecture`: PASS, 83 production modules / zero runtime cycles; `npm run build`: PASS, existing >500 kB bundle advisory.
- Against the existing Vite server at 127.0.0.1:5175, `node tools/second-chat-browser.mjs`: PASS, 70 scenario/viewport combinations / 686 checks. After the final uncertain-JOIN guard addition, `node tools/second-chat-browser.mjs --case=reload-uncertain`: PASS, 2 combinations / 20 checks. Both 390/1280 px; repeated real Page.reload, persistent simulated authentication, History, no Home interactive flash, zero passive JOIN, retry, separate account and actual tab transfer; audio success/terminal/recoverable/ambiguous-committed, Blob URL/track release and retained playback controls.
- `npm test -- --reporter=json --outputFile=artifacts/second-chat-final-tests.json`: final PASS, 1649 tests / 68 files / zero failures. Report is in ignored artifacts. `git diff --check` and UTF-8/mojibake inspection: PASS.

Diff summary: new `src/home/useSecondChatRestoration.ts`; Home/session handoff in `Home.tsx`, replace-only restoration in `useHomeNavigation.ts`; verified/uncertain exit policy and terminal audio reconciliation in `SecondChatSession.ts`/`SecondChat.tsx`; backend-compatible audio fixture; new `Home.secondRestoration.test.tsx` and `SecondChatSession.terminalAudio.test.ts`; one onboarding readiness assertion; persistent-auth/ownership fixture and reload/audio browser cases in `tools/second-chat-fixture.tsx`, `second-chat-synthetic.mjs`, `second-chat-browser.mjs`, new `second-chat-reload-browser-cases.mjs`, adjusted existing Home browser scenarios; this matrix. `useHome.ts`, App auth ownership, shared AudioComposer and backend contracts stay unchanged. No backend/Android/deployment edits, credentials read, personal data persistence, commit/push/merge/deploy.

Limitations: simulated authentication/HTTP/scheduler and recorder, not live Firebase/backend transactions, a real microphone, physical Android/iOS or Android pixel comparisons. Interrupted/incomplete history reconciliation stays conservative as described above.


### Browser identity assets and manifest (2026-11-16)

Audit base: latest fetched Web HEAD and origin/feature/second-chat `339318b`. Existing uncommitted restoration/audio changes from the preceding task were present and preserved; this task changes no product flow. Android notification/seal, launcher/round launcher/adaptive foreground, adaptive icon background XML and Web theme tokens inspected read-only. Source hashes, transformations, stable URLs and reproduction commands: [browser identity](browser-identity.md).

| Item | Scoped parity / evidence |
| --- | --- |
| Branding source | COMPLETE: existing Reals seal (byte-identical to Android large notification) and native xxxhdpi launcher. No new mark or monochrome status-icon substitution. Side-by-side 16/32 px review selected a tighter seal crop for tab legibility. |
| Browser favicon | COMPLETE assets/declarations: optimized 16/32 PNG plus ICO with both frames. Chrome decoded assets; reviewed actual-size samples on light/dark backgrounds. PARTIAL native browser-chrome verification: Computer Use stopped because it could not determine the Windows browser URL confidently; no native-tab screenshot result claimed for normal/high DPI. |
| Apple Touch and general app icons | COMPLETE assets/metadata: opaque 180, native launcher 192 with its original alpha corners, opaque 512 seal; typed manifest declarations. PLATFORM-LIMITED validation: no physical iOS/Android or OS install performed. |
| Maskable icon | COMPLETE for generated asset: separate opaque 512 image; important ink/gold radius 184.2 px is inside the 204.8 px safe circle. Circle/rounded-square/square previews visually inspected. |
| Manifest/theme/title | COMPLETE metadata: Reals names/title/product description; root id/start_url/scope; standalone; existing Ivory light and dark Ink HTML theme colors, static light manifest fallback. Dev/production HTTP status/MIME/path/dimension checks and Chrome manifest parsing pass. |
| Offline/push/install interaction | OUTSIDE SCOPE: no Service Worker, caching, messaging, permissions, prompts or runtime dependencies added. Chrome reported no installability errors for this metadata; actual installation and platform-specific appearance are unverified. |

This is a metadata/static-asset change: no stateful mutation paths, ownership/lifecycle changes, timers or API integrations. Prior Second Chat and authentication safeguards remain untouched. Full commands/results and remaining native-tab verification are recorded in the linked document.


## UX/runtime quality audit - 2026-11-16

Base Web `1f0cbbd`, Android `87e2979` (read-only). See [audit findings, reproduction, invariants and measurements](ux-runtime-audit.md) for exact commands and remaining validation; earlier feature rows remain authoritative.

| Area / Android reference | Expected behavior and Web locations | Status / evidence / outstanding differences |
| --- | --- | --- |
| Creation defaults and validation: `ui/profile/CreateProfileScreen.kt`, gender selector, domain validation | `onboarding/ProfileForm.tsx`: explicit sensitive choices for new profiles, existing choices retained; one validator, alert associations and first-error focus | COMPLETE for focused tested Web behavior; deliberate Android default difference (MALE/FEMALE/DATE -> explicit choice), no eligibility contract change. RTL + synthetic Chromium Enter. Hardware accessibility remains PARTIAL. |
| Primary action placement: Create screen; `ProfileStatusScreen.kt` and `root/ProfileOperationHandler.kt` | Create/Save at form start; Activate before explanatory body; natural scroll and one reset on new profile ID in `Onboarding.tsx` | PARTIAL visual parity: intentional browser adaptation, no sticky overlay or rigid wizard. Before/after at 390/1280 widths and 200% text evidence in audit. Browser toolbar/IME, full zoom and Android screenshot comparison remain unverified. |
| Photos/legal/activation lifecycle: photo/crop sections, `LegalRequirementsScreen.kt`, profile/legal coordinators | Existing verification, legal actions, moderation gates, mutation ownership and authoritative refresh unchanged | COMPLETE for retained unit regressions + synthetic legal/crop/upload flow; live moderation/storage/consent documents remain PARTIAL. |
| Home/Activity: `MatchmakingHomeScreen.kt`, Home coordinator | `home/Home.tsx`: FIRST_CHAT action disabled during blocked reconciliation; supported Web actions no longer universally direct users to Android | COMPLETE for tested retry/disabled/copy paths. Unknown activity types keep platform fallback. No navigation-policy change. |
| Visual/Scheduling/both chats: visual lifecycle/profile card, scheduling lifecycle/coordinator, chat panels/coordinators | Retain gestures, safety confirmations, Back/history, attendance, expiry, pending and obsolete-response guards | PARTIAL audit coverage; existing mobile/desktop smoke scenarios plus full unit suite, no broad UX redesign. See audit for second-chat harness synchronization and timeouts. Real audio/device and exhaustive screenshot equivalence not verified. |
| Authentication/account: Login/session, HomeAccount/delete/notification screens | Explicit consent/destruction, pending/recovery feedback, accurate notification-platform copy | PARTIAL cross-platform verification: synthetic login/logout and full regressions; live OAuth, reauthentication, mail, browser push and native assistive technology unverified. Browser push/audio differences remain PLATFORM-LIMITED. |
| Browser identity | `public/favicon-{16,32}.png`, `favicon.ico`; no PWA changes | COMPLETE for decoded assets/ICO/metadata/production checks; tighter centered circular crop and transparent corners inspected on light/dark canvas backgrounds. Native tab chrome remains unverified. |

Mutation review: local field/error state updates do not POST invalid data; busy submissions return. Existing profile/filters remain independent editable sections. No automatic legal acceptance, activation, retry or JOIN was added. Onboarding scroll reset depends only on empty-to-created identity and never installs backend state; existing owner abort/sign-out/uncertain-write paths remain unchanged. Diagnostics record categories/counts only.


Independent-review follow-up to the UX/runtime audit (`e92ceeb`): intention and interested-gender validation in `ProfileForm`/`contracts` now mark and focus only the independently invalid field, including filter editing (COMPLETE for focused Web regressions; existing Android defaults/platform classifications unchanged). The Chromium scaling loop now checks the measured activation object; 390/1280 widths at 100%/200% text passed with exit 0. See [corrected audit evidence and mutation review](ux-runtime-audit.md#independent-review-corrections-to-e92ceeb). No Android/backend or other feature behavior changed.

Historical tab-icon polish (superseded by circle restoration below): the favicon used a larger transparent source monogram with a fine ivory keyline instead of the full circular seal. PWA images remain byte-identical; metadata is unchanged. COMPLETE for decoded assets/ICO, centering/transparency, development and production checks and inspected actual-size light/dark canvas samples; native browser-tab chrome remains unverified. See [current browser identity evidence](browser-identity.md#verification-and-limits).


### Tab favicon circle restoration (2026-11-16)

| Android source / expectation | Web implementation | Parity / evidence |
| --- | --- | --- |
| Manifest launcher/adaptive icon references and `drawable-nodpi/ic_notification_large.png`: R inside the full ink/gold ring | `tools/generate-browser-icons.mjs`, `public/favicon-{16,32}.png`, `public/favicon.ico`: circular crop preserves R, ring, diamonds and ivory interior | COMPLETE for generated artwork: source equality, eight-sector ring regression, centering/alpha/ICO/metadata assertions passed in Chromium development and production at 1x/2x; actual-size light/dark canvas samples inspected. PARTIAL for native-tab/physical-device appearance, unverified. |

Scope audit: static branding only; interactions, navigation, async state, timers,
keyboard, accessibility, layouts and backend behavior are unchanged. No mutation
paths or lifecycle invariants added. Installation images remain unchanged.
Commands and limits: [browser identity](browser-identity.md#current-circle-restoration-2026-11-16).


### Profile editing and questions review (2026-11-16)

Base HEAD `e92ceeb`; branch `fix/profile-editing-experience` from current HEAD
(no development ref available). Existing favicon/onboarding edits preserved.
Android read-only references: `ui/profile/ProfileDetailsSection.kt`,
`CreateProfileScreen.kt`, `ProfilePhotosSection.kt`, `ProfileStatusScreen.kt`,
`ProfileQuestionScreen.kt`, `ProfileQuestionPresentation.kt`,
`ui/root/ProfileQuestionOperationHandler.kt` and presentation tests.
Backend contracts: `docs/commons/api.md` profile answers/selections.

| Area | Before / expected within this task |
| --- | --- |
| Details form | PARTIAL: Save precedes fields; restore below existing-profile fields. User requests country before city and Bio (opcional), deliberate copy/order differences from Android. |
| Foreground refresh | PARTIAL: profile GET looks like saving, questions disables editor. Retain drafts, focus and scroll; quietly reconcile authoritative data; never POST/PUT/PATCH because of visibility. |
| Photos disclosure | PARTIAL: native instant details. Add reversible expansion/collapse animation and reduced-motion handling, retain photo/crop/reorder behavior. |
| Question overview | PARTIAL per user request: Android overview has two navigation buttons. Show public selection and answered cards directly; separate unanswered list, retain edit/delete, stale answers, maximum three, ordering and clear. |
| Answer feedback | PARTIAL: empty editor immediately shows validation error. Suppress pristine error and remove generic helper, retain actual validation and safe React text. |
| Navigation/accessibility/errors | Existing Back/History, identity-owned drafts, semantic versions, explicit uncertain-write recovery retained; validate changed routes and keyboard on mobile/desktop Chromium. Physical devices remain unverified. |

Pre-edit mutation/invariant matrix:

| Path | Ownership / installation rule |
| --- | --- |
| Initial/explicit reads | Keep loading and uncertain recovery; atomically install complete parsed snapshots. |
| Visibility reads | Quiet only with confirmed data; preserve drafts/focus/feedback. One read per owner, aborted/obsolete results rejected. Failures remain explicit and block unsafe writes. |
| Profile/photo/legal writes | Exclusive mutation; supersede quiet read before writing, reconcile afterwards. No automatic mutation retries or domain transitions. |
| Answer upsert/delete/selection | Exclusive writes and authoritative response arrays; cancel quiet read before mutation. Preserve newer drafts and reject stale serial/account/profile results. |
| Unmount/sign-out/background | Lifetime abort, listener cleanup, generation/account checks; visibility never mutates. |


Implementation and final scoped parity:

| Area / Web files | Result / evidence / differences |
| --- | --- |
| `onboarding/ProfileForm.tsx` | COMPLETE for requested Web behavior: exactly one Save after existing-profile fields (details and filters); country before city; Bio (opcional). New-profile creation placement retained. Copy/order explicitly diverge from Android at user request. RTL order and payload regressions, Chromium profile screenshot. |
| `onboarding/Onboarding.tsx`, `profile/questions/useProfileQuestions.ts` | COMPLETE for simulated resume: confirmed question reads and retained-profile refreshes do not advertise saving or disable/focus-reset editors. Background reads abort before writes; stale responses cannot install. Question read errors mark uncertain and require recovery. Successful profile reconciliation installs the complete validated model/profile after all reads. Quiet ownership is excluded from setup navigation locks, including Account callbacks. |
| `onboarding/onboarding.css`, PhotoSection | COMPLETE for Web expand/collapse: 240 ms grid/opacity transition, reversible and no timer, controls inert while collapsed, retained photo DOM, reduced-motion disables animation. Native Android expansion/layout behavior is adapted to browser controls. PhotoGrid highlights the destination slot during reordering. Keyboard destination changes are announced to screen readers. Keyboard instructions are available through the reorder handle's accessible description. PhotoGrid.test.tsx covers silent cancellation and keyboard access. |
| `profile/questions/ProfileQuestions.tsx`, CSS | COMPLETE for requested Web flow: main overview has answered cards, current public selection first with positions and accent, up to three, add/remove/reorder/clear/save, stale answers can be updated. Extra list contains unanswered questions only; editors return to their actual parent using Back and History. Existing legacy selection destination remains renderable. This intentionally differs from Android's two-action overview. |
| Entry, editor and feedback | Profile question entry uses gold border/background and primary action. Editor removes generic helper and pristine validation error; actual invalid edits still show associated errors and disable saving. Existing semantic-version, immutable identity-owned drafts and explicit ambiguous-write recovery retained. |
| Browser/platform limits | COMPLETE for assertions in synthetic Chromium at 390x844 and 1440x900 for ACTIVE and DRAFT; screenshots of profile, overview, selection and boundary answers inspected. PARTIAL for physical-device/browser-window behavior: visibility events are simulated, not native window switching or live Firebase/backend. Native Android pixel equivalence is not claimed for the authorized redesign. |

Validation:

- `npm run test:focused -- src/onboarding/ProfileForm.test.tsx src/onboarding/Onboarding.test.tsx src/profile/questions/useProfileQuestions.test.tsx --maxWorkers=1`:
  incremental run exposed test readiness/selector adjustments for changed routes and
  disclosure. Focused failures corrected without relaxing timeouts or assertions.
  Hook/field tests passed (40 tests); onboarding passed 108/109 before the final
  disclosure test's document-shadowing correction. `npm run test:focused -- src/onboarding/Onboarding.test.tsx -t 'keeps photo disclosure' --maxWorkers=1`:
  PASS, 1 test. Final full suite below covers every file and the added setup-navigation regression.
- `node tools/profile-questions-smoke.mjs`: exit 0, four viewport/status
  combinations. Exercises draft/focus retention after delayed visibility reads,
  one Save below fields, inert disclosure/reduced motion, answered overview,
  invalid pasted text and 160/161 boundaries, save/delete, public maximum/order,
  clear, unanswered-only extra screen, pristine errors, keyboard Tab, Back/Forward,
  late mutation completion, parent DOM/draft preservation, reopening and no overflow.
  Results/screenshots in ignored `artifacts/profile-questions/`.
- `npm run build`: exit 0 including typecheck; existing >500 kB chunk advisory.
  `npm run check:architecture`: exit 0, 83 modules / zero runtime cycles.
- Initial full validation `npm test -- --maxWorkers=2 --reporter=json --outputFile=artifacts/profile-questions/full-tests.json`:
  PASS, 1664 tests. Chromium then revealed the setup navigation lock on quiet
  refresh; fixed it and added its regression, requiring the final suite below.

Diff summary for this task: details form/copy/order; onboarding quiet read ownership
and photos disclosure; profile question layout/routing/validation/quiet read
ownership; focused regressions and updated existing Chromium smoke; this matrix.
Earlier favicon, onboarding validation and UX-audit edits remain preserved.
No Android/backend/environment/deployment changes, commit, push or mutation retry.

Final validation: `npm test -- --maxWorkers=2 --reporter=json --outputFile=artifacts/profile-questions/full-tests-final.json`: exit 0, 1665 tests passed / zero failures (complete suite after the final ownership fix). `git diff --check`: PASS. Changed text decoded as UTF-8 and scanned for mojibake; Spanish copy inspected. Remaining validation is physical-device/native-window switching and live backend, as noted above.

### Explicit onboarding retry during background reconciliation (independent audit)

Base: clean `fix/profile-editing-experience` at `c59135a`, verified against the
remote branch HEAD. Scoped defect: enabled Consultar estado ignores a click
while a quiet read owns the operation. Existing Android references above still
define loading/retry presentation; browser operation priority is a Web adaptation.
PARTIAL before fix: retry is visible/enabled but performs no read. No changes to
layout, contracts, navigation, timers or Android/backend sources are needed.

Pre-edit invariant / mutation review:

| Incoming call / current owner | Required behavior |
| --- | --- |
| Repeated visibility / any locked operation | Ignore; do not restart reads or interrupt mutations. |
| Explicit retry or mutation / background read | Abort background operation, acquire new foreground operation, retain existing loading/error and navigation-lock behavior. |
| Explicit retry or mutation / foreground operation | Ignore; never interrupt foreground work. |
| Aborted background result / new foreground owner | Existing combined abort signal and operation-identity cleanup reject installation and cannot unlock newer work. |
| Foreground success/failure | Preserve drafts and DOM; install only authoritative data, retain actionable error/retry feedback on failure. Existing disposal/sign-out ownership unchanged. |

Reproduction: focused enabled-retry tests (success and failure outcomes) both
failed at the assertion that the pending background signal was aborted by the
click, before any production edit.

### Inline profile answers (additional user request)

Android `ProfileQuestionScreen.kt` uses list -> Editor and selection -> overview,
as audited above. User explicitly requests a Web difference: unanswered cards
have their own textarea/Save in Responder preguntas; saved cards edit in place
and offer Delete alongside selection/order in Preguntas del perfil. Before this
change that flow is MISSING. Backend answer and selection contracts are unchanged.

| Mutation / response path | Invariant |
| --- | --- |
| Inline save/delete | Keep existing hook exclusivity, uncertainty, abort and identity checks. One explicit mutation for the addressed question; backend array remains authoritative. |
| Multiple local drafts | Key by question and authenticated identity. Saving one never clears another or a newer value; navigation keeps existing drafts private and in memory. |
| Quiet catalog/answer refresh | Preserve draft and mounted field focus; unavailable questions disappear, stale versions remain updateable. Never save from a visibility event. |
| Save/delete changes list membership | Only confirmed response changes card membership. Keep feedback visible on the originating screen; no late completion navigation. |
| Selection and inline edits | Maintain maximum three, ordering, explicit selection Save and stale-item recovery; deletion uses authoritative compacted public positions. |

No onboarding refactor or changes to session/backend/Android policy are authorized.


Scoped results for the retry audit and subsequent inline-answer request:

| Area | Final implementation / evidence |
| --- | --- |
| Explicit retry priority | COMPLETE for Web: one-line `run` guard now rejects incoming background calls or an existing foreground owner. Explicit read and mutation both supersede a background operation. Existing abort/operation identity installation and cleanup are unchanged. |
| Inline unanswered cards | COMPLETE for requested Web flow: each unanswered question has its own labelled form, textarea, counter/validation and Save; no Abrir or Delete in that list. Successful save removes only the confirmed answered card, leaves other drafts intact and focuses the list heading. |
| Inline saved cards | COMPLETE for requested Web flow: Edit expands the form inside the same card, autofocuses its field, and saves without navigation. Delete lives on saved cards alongside public selection/order actions. One keyed answered-card list preserves the field DOM and focus across semantic-version changes. Delete retires the old editing state. |
| Feedback and lifecycle | Mutation feedback is scoped to the question and originating route; removed cards have page feedback. Late responses update authoritative answers without unrelated navigation/feedback. No automatic writes, retry or domain transition added. Existing hook uncertainty/exclusivity/account/lifetime checks retained. |
| Android / platform differences | Inline forms intentionally differ from Android's separate editor at user request. No other parity changes. Chromium uses synthetic HTTP/auth and visibility events; physical-device and live-backend behavior remain unverified. |

Validation commands/results:

- Before the guard fix: `npm run test:focused -- src/onboarding/Onboarding.test.tsx -t 'enabled retry button' --maxWorkers=1`: exit 1, both new success/failure cases fail because the enabled click does not abort the pending background read.
- After the guard fix: `npm run test:focused -- src/onboarding/Onboarding.test.tsx --maxWorkers=1`: PASS, 113 tests. Includes no interruption of foreground mutation, repeated background-event suppression, obsolete result rejection, retained drafts/focus and success/failure retry feedback. Existing genuine-mutation supersession regression retained.
- Interim full run `npm test -- --maxWorkers=2 --reporter=json --outputFile=artifacts/onboarding-retry/full-tests.json`: 1667 passed, one 5000 ms timeout in the existing uncertain-answer/selection test. The user added the inline UI scope during this execution; final full validation below covers the complete final tree. No timeout was relaxed or regression removed.
- After inline changes: `npm run test:focused -- src/onboarding/Onboarding.test.tsx src/profile/questions/useProfileQuestions.test.tsx --maxWorkers=1`: PASS, 132 tests / two files. New cases save one of multiple drafts, retain others through History/resume, edit without changing route and reject late-completion navigation. The first new navigation assertion was corrected to await actual History traversal.
- Final keyed-card focus check: `npm run test:focused -- src/onboarding/Onboarding.test.tsx -t 'active question disappears' --maxWorkers=1`: PASS. Semantic refresh retains the exact textarea DOM node, focus and text; removal remains authoritative.
- `node artifacts/onboarding-retry/browser.mjs`: exit 0, Chromium at 390/1440 px reproduces enabled retry supersession, stale background result rejection, zero writes, retained draft DOM and navigation locks; no captured browser diagnostics. Script/screenshots are ignored artifacts.
- `node tools/profile-questions-smoke.mjs --url=http://127.0.0.1:5190`: exit 0, ACTIVE/DRAFT at 390/1440 px. Inline new-answer/edit/delete, three-public limit/order/clear, 160/161 boundary and unsafe input, keyboard, quiet resume, Back/Forward drafts, delayed completion and no overflow all pass. The script now waits for save completion as well as a disabled unchanged-save button. Existing scenarios retained with their new routes.
- Screenshots of inline new answers and saved editing/selection visually inspected in `artifacts/profile-questions/`; no Android pixel-equivalence claim for this explicitly requested Web interaction change.
- `npm run typecheck`, `npm run check:architecture`, `npm run build`: exit 0 on the final production code. Architecture remains 83 production modules / zero runtime cycles; existing >500 kB chunk advisory.

Diff summary: `Onboarding.tsx` operation-priority guard only; `ProfileQuestions.tsx`
inline forms, keyed cards and question-scoped feedback; onboarding regressions;
existing questions Chromium smoke; this matrix. No other tracked files changed.
No commit, push, merge, PR or deployment; HEAD remains `c59135a`.

Final full validation: `npm test -- --maxWorkers=1 --reporter=json --outputFile=artifacts/profile-questions/inline-full-tests.json`: exit 0, 1670 tests passed / zero failures. This runs the entire suite on the final production/test tree, including the earlier timed-out regression and all added inline/retry cases. `git diff --check`: PASS; changed text decoded as UTF-8 and scanned for mojibake. Branch/HEAD remain unchanged; all five tracked-file changes are uncommitted.


### Answered-card editing actions (2026-11-17)

Base: clean `origin/main` / `f619180`; branch `fix/profile-question-edit-actions`
created with `--no-track` after fetching origin. Android/backend remain read-only.

Audit: Android `ui/profile/ProfileQuestionScreen.kt` (overview/list/editor/selection),
`ProfileQuestionPresentation.kt`, `ui/root/ProfileQuestionOperationHandler.kt` and
its presentation/operation tests retain separate editor navigation, authoritative
answer installation, mutation exclusion and scoped feedback. Backend contract:
[profile-question endpoints](../../reals-backend/docs/commons/api.md).
The existing Web inline flow is an explicitly requested platform adaptation.

| Area / before | Required result / implementation |
| --- | --- |
| Answered-card actions: PARTIAL | COMPLETE: `ProfileQuestions.tsx` retains all viewing actions; editing renders only the inline form, Guardar and Cancelar edición. Public position stays visible. Includes stale-version Actualizar cards. |
| Cancel: MISSING | COMPLETE: discard only the addressed identity-owned text entry, show latest saved answer, restore Edit focus, issue no request. Other answer drafts and public selection stay intact. |
| Confirmed Save: PARTIAL | COMPLETE: authoritative hook result retires submitted draft and closes the current-visit editor, restoring Edit focus; no route change. |
| Failed / uncertain Save: COMPLETE | Preserved: editor/draft stay open; rejected writes retain existing error handling; uncertain writes require explicit query recovery. |
| Navigation, resume, ownership: COMPLETE in existing Web tests | Preserved guards, route visits, keyed fields, foreground exclusion and owner/serial/abort checks. No new timers, effects listening for background events, or API contracts. |
| Keyboard / responsive rendering: PLATFORM-LIMITED | Browser textarea autofocus and Edit focus restoration replace native navigation semantics. Chromium at 390/1440 px checks keyboard and overflow. Physical device and native visual equivalence remain unverified. |
| Unanswered forms / other UI: COMPLETE in existing scope | No production behavior change; existing independent drafts, History, quiet refresh and late-write scenarios retained. |

Pre-edit invariant / mutation-response review:

| Path | Invariant / protection |
| --- | --- |
| Local typing / cancel | Identity-owned text map; cancel removes one key atomically, preserves selection and every other key. Busy guard and disabled Cancel prevent in-flight cancellation. |
| Save success | Hook installs validated complete server array first. Existing draft retirement checks submitted value/identity. Close/focus only on same route visit and matching editor. |
| Save rejection / network / malformed response | Null mutation result never closes or clears editor; existing explicit error/query recovery remains authoritative; no automatic mutation retry. |
| Selection / delete / quiet refresh | Existing model exclusivity, atomic answer installation and server positions unchanged; local selection survives answer edits. |
| Navigation / newer visit / sign-out | Existing visit check suppresses late close/focus/feedback. Hook owner, abort and serial validation reject obsolete responses. Identity change clears local editing/drafts. Focus refs own only mounted Edit buttons. |

Diff: answered-card presentation/focus/cancel only; onboarding regression updates;
existing Chromium runner extended; this matrix. Validation results recorded below.

Validation to date:

- `npm run test:focused -- src/onboarding/Onboarding.test.tsx src/profile/questions/useProfileQuestions.test.tsx --maxWorkers=1`: 135 passed, one existing unrelated Tu perfil revisit failure (Inicio heading unavailable). All four new regressions pass. Earlier iteration failures: UTF-8 pipe corruption corrected; overlong cancel integration reduced to its scoped behavior without increasing timeouts. Existing independent unanswered-draft/navigation tests remain enabled.
- `npm run typecheck`: PASS after correcting exact optional prop typing.
- `npm run check:architecture`: PASS, 83 modules / zero runtime cycles.
- `npm run build`: PASS including typecheck; existing >500 kB chunk advisory.
- `node tools/profile-questions-smoke.mjs --url=http://127.0.0.1:5190`: PASS, ACTIVE/DRAFT at 390/1440 px, including action visibility, cancel without writes, focus, in-flight lock, 400/500 recovery, authoritative save close, public order/delete, drafts/History/resume and overflow. Repeated only to add scrolled editor screenshots; final run PASS. Screenshots `artifacts/profile-questions/editing-actions-*.png` inspected at mobile and desktop sizes. Synthetic HTTP/auth, no live backend or physical-device claim.
- `git diff --check`: PASS. Changed text decoded as UTF-8, Spanish accents inspected; original CRLF working-copy line endings preserved.

Final complete-suite result: `npm test -- --maxWorkers=1 --reporter=json --outputFile=artifacts/profile-questions/edit-actions-full-tests.json`: **1668 passed / 6 failed / 1674 total**, 79 files. Five existing onboarding cases timed out (retry success/failure, initial public answers, independent inline drafts, late inline save); existing admin MFA `real pagehide ... persisted=false` could not find the profile name. All new cancel/write regressions passed. Chromium overlapped the early part of this run, so resource contention is a possible cause, not an established diagnosis. No timeout increases or unrelated production fixes were made.

Focused failure investigation without Chromium: `npm run test:focused -- src/onboarding/Onboarding.test.tsx src/admin/mfa.test.tsx -t 'enabled retry button|shows public answers|answers directly|keeps late inline|cancels only|blocks cancellation|real pagehide|retains the confirmed Tu perfil' --maxWorkers=1 --reporter=json --outputFile=artifacts/profile-questions/edit-actions-focused-final.json`: PASS, 12 selected tests / zero failures. Covers all six full-suite failures, the earlier revisit failure, and all new cancel/write cases. Full-suite result remains recorded as failed; no broad rerun was used to replace it. Remaining risk: full-suite timing stability on this machine needs confirmation in CI or an otherwise idle environment.

Final diff reviewed: four files, no backend/Android/contracts/unanswered-form changes. No commit, push, merge or deployment. HEAD remains `f619180` with no upstream on the work branch. Physical-device, live-server and Android pixel-equivalence validation remain outside these synthetic browser results.


## My Profile Preview (2026-11-17)

M8 — Horizontal overflow: **PARTIAL — targeted Web layout correction.** Android `83e4ef7`, `OwnerProfilePreviewDialog.kt` and `VisualProfileCard.kt`, constrains the profile card to the available width and scrolls thumbnails independently. Web constrains the owner management grid and preview width, permits wrapping long profile content, and bounds thumbnail intrinsic sizing while preserving horizontal gallery scrolling and browser zoom. No navigation, profile projection, photo authorization or API changes. Local validation: 204 focused tests passed; typecheck and diff check passed. The focused `node tools/my-profile-preview-smoke.mjs --overflow` application regression was blocked by the unavailable local Vite server. Geometry and physical-device validation remain pending; developer opted for direct DEV verification.

Preparation: clean `main`/HEAD `7345455`, fetched `origin/main` at the same revision; work branch `feature/my-profile-preview` created with `--no-track`. No existing changes displaced. Backend contracts: [owner reads and public questions](../../reals-backend/docs/commons/api.md), [external photo visibility](../../reals-backend/docs/commons/domain.md). Sibling repositories remained read-only.

Audit before implementation: owner preview MISSING on both platforms; Web already has counterpart presentation and owner reads. Reused Android references: `ui/chat/PartnerProfileScreen.kt`, `VisualProfileCard.kt`, `VisualProfilePhotoLoadingPolicy.kt`, `ui/root/PartnerProfileCoordinator.kt`, `ui/profile/ProfileQuestionScreen.kt`, `ProfileQuestionPresentation.kt`, question repository/DTO/model/use cases, plus `PartnerProfileScreenPresentationTest`, `VisualProfileCardPresentationTest`, `VisualProfileQuestionsTest`, `ProfileQuestionPresentationTest` and coordinator tests in the Android checkout. Android counterpart interactions/messages remain outside owner preview scope.

| Area | Status / implementation / evidence |
| --- | --- |
| Public presentation | COMPLETE for existing Web presentation reuse: `src/profile/PublicProfileView.tsx` extracted from `PartnerProfile.tsx`; caller retains counterpart loading, message handling, navigation and photo selection. Owner uses the same bio/question/photo markup, tokens, thumbnails and image retry. No separate visual design. Android exact visual equivalence remains PARTIAL (existing Web presentation; no Android owner screen or matching screenshot). |
| Public projection | COMPLETE: `MyProfilePreview.tsx` uses confirmed owner profile, approved photos in position order and up to three selected, nonblank current answers whose semantic version matches the active catalog, in saved selection order. Birthday age uses local calendar date. No affinity read/indicators, personal messages, fabricated match ID or mutations. ACTIVE and DRAFT supported; discreet DRAFT notice. |
| Navigation and drafts | COMPLETE in automated Web scenarios: entry under Tu perfil / draft setup; owned History Back/Forward, heading focus and entry focus/scroll restoration; parent forms remain mounted and keep unsaved drafts. Read-only preview never activates a draft. |
| Async state / loading / recovery | COMPLETE at client batch boundary: placeholder until all four parsed reads succeed; whole-batch failure/retry; reopen/resume reads authoritative state. Abort on cleanup, identity change, retry/resume; account/profile/phase checks reject obsolete results. No old/new partial result installation. SessionController retains terminal-session/ownership policy. No polling, mutations or business timers. |
| Keyboard / touch / desktop | PLATFORM-LIMITED: semantic buttons, existing photo navigation and browser focus/History; Chrome emulation at 390x844 and 1440x900 verifies no horizontal overflow, drafts, focus, Back/Forward and read-only behavior. Physical Android, TalkBack, virtual keyboard and exact Android visual comparison unverified. |

Invariants and response-installation review:

| Path | Invariant / handling |
| --- | --- |
| Open / retry / image retry | Start a new four-read batch; clear displayed snapshot; install public fields together only after all parsers and owner checks pass. Retry performs reads only. |
| Partial/malformed/network failure | Display actionable error, abort remaining reads, install no partial content; explicit retry. Terminal auth/account policy remains in SessionController. |
| Resume / overlapping responses | Visibility resume aborts prior batch before starting replacement. Each effect owns its AbortController; ignored aborts still cannot install results. No automatic mutation retries or idempotency concerns. |
| Account/profile replacement / sign-out / unmount | Subscription immediately gates rendered snapshot by identity; cleanup aborts owned reads; check live phase, account and profile before installation. |
| Back/Forward / parent draft | Preview unmounts on exit; parent stays mounted. Focus/scroll restored to entry. Forward/reopen fetches a fresh batch. No parent form fields are populated from preview. |

Deferred backend debt: a dedicated owner public-profile preview read could centralize projection, server-calendar age and provide one transaction/revision across profile, photos, catalog and answers. Current endpoints provide no shared revision token: the client installs only complete batches and checks catalog semantic compatibility, but cannot prove server-side transactional consistency if another device edits during the four reads. This endpoint is deferred, not required by this task; no backend endpoints changed.

Deferred Android follow-up: add My Profile Preview using the shared Android public presentation and migrate the reorganized Web profile-question UX (inline answer/edit, optional public selection and separate unanswered list). This is follow-up work, not a change to Android in this branch.

Validation: focused projection/lifecycle tests and onboarding integration cover filtering, age, ordering, moderation, empty state, recovery, account replacement, late responses, abort, drafts and navigation. `node tools/my-profile-preview-smoke.mjs` passed 28 assertions across ACTIVE/DRAFT and mobile/desktop Chromium with synthetic HTTP and real React/SessionController; screenshots/results in ignored `artifacts/profile-questions/`. Mobile DRAFT and desktop ACTIVE screenshots inspected. This does not validate live backend, signed photo delivery, real devices or Android pixel parity. Final commands/results recorded below after validation.


Final validation for My Profile Preview:

- `npm run test:focused -- src/onboarding/Onboarding.test.tsx src/profile/MyProfilePreview.test.tsx`: PASS, 127 tests (includes 8 new cases).
- `npm run typecheck`: PASS. `npm run check:architecture`: PASS, 85 production modules / zero runtime cycles.
- `npm run build`: PASS, existing Vite chunk-size advisory remains.
- `node tools/my-profile-preview-smoke.mjs`: PASS, 28 assertions in four Chromium scenarios; Vite at 127.0.0.1:5174. Tests use synthetic data, no credentials.
- `npm test -- --maxWorkers=2 --reporter=json --outputFile=artifacts/my-profile-preview-tests.json`: 1685 PASS / 1 FAIL / 1686 total. Failure: untouched `src/admin/modes.test.tsx`, `full-page exit from ordinary mode still revokes the retained grant`, timed out waiting for `Dato privado admin` in the verify helper. Full-suite result is **not green**.
- Investigation: `npm run test:focused -- src/admin/modes.test.tsx`: PASS, all 42 tests. An isolated pass does not establish the full-suite failure's cause; possible load-sensitive timing remains unresolved. No unrelated admin changes and no repeated full-suite runs to mask the failure.
- `git diff --check`: PASS; changed strings reviewed for encoding corruption.

Diff summary: shared presentation extracted; owner preview/projection added; Home/History and Onboarding entry wired with retained drafts; focused/integration tests and Chromium fixture added; this matrix updated. No CSS redesign, dependency, backend, Android or deployment changes. No commits or remote writes.

Placement refinement: at the developer's request, the owner preview entry is last in the profile content, after questions, photos and forms (ACTIVE management and DRAFT setup). This is a Web product placement choice; Android owner preview remains deferred. Only JSX ordering changed; existing visibility, request ownership, draft retention and navigation policies are unchanged.
Placement validation: `npm run test:focused -- src/onboarding/Onboarding.test.tsx -t "opens confirmed preview"` PASS (2 cases); `npm run typecheck`, `npm run build`, `npm run check:architecture`, `git diff --check` PASS. `node tools/my-profile-preview-smoke.mjs` PASS (28 assertions, four Chromium scenarios). `npm test -- --maxWorkers=2 --reporter=json --outputFile=artifacts/my-profile-preview-placement-tests.json`: 1685 PASS / 1 FAIL. The untouched admin mode-switch test (`switches modes, removes private data and revalidates before reusing the original grant without new TOTP`) timed out in the same `verify` helper awaiting admin content. Full regression remains not green; no admin changes or repeated suite runs.


## Cross-screen tab-return glitch

See [the general resume-glitch review](resume-glitch.md) for the screen inventory, read/write invariants and prevention guidance. My Profile Preview now preserves the complete same-owner card, selected photo and focus during revalidation; Affinities now uses silent healthy resume with mutation priority. Initial loading, terminal/session protection, explicit image retries and authoritative lifecycle transitions remain separate. Android owner preview is still MISSING; `PartnerProfileCoordinator.kt` retains its published profile during refresh, a consistency reference rather than authority for browser visibility. Exact Android visual parity and physical-device resume remain unverified.


## Public profile declared location (2026-11-17)

Base: latest fetched `origin/main` at `131add3`, after My Profile Preview merge #31; clean initial tree. Work branch: `feature/public-profile-location`, no protected upstream. Android/backend remain read-only.

References inspected: Android `ui/profile/OwnerProfilePreview.kt`, `OwnerProfilePreviewDialog.kt`, `ui/root/OwnerProfilePreviewHandler.kt` and its tests; `ui/chat/VisualProfileCard.kt`, `PublicProfileLocation.kt` and its tests, `PartnerProfileScreen.kt`, `VisualApprovalScreen.kt`, `ui/root/PartnerProfileCoordinator.kt`, visual DTO/domain mapping and presentation tests. Backend: [commons domain](../../reals-backend/docs/commons/domain.md), [API](../../reals-backend/docs/commons/api.md) and `VisualProfileResponse` in [OpenAPI](../../reals-backend/docs/commons/openapi.yaml). No relevant Android screenshots were found; comparison uses current source and Web Chromium captures.

| Behavior audited | Before | Result / implementation |
| --- | --- | --- |
| Declared city and country under name/age: owner preview | MISSING | COMPLETE: confirmed FullProfile projection includes both fields; shared PublicProfileView line. Local form drafts excluded. |
| Partner browse identity/location | MISSING | COMPLETE: existing guarded visual-profile response, shared location presentation under heading; PublicProfileView retains all browse content without duplicating the line. |
| Initial visual review identity/location | MISSING | COMPLETE: shared line inside existing protected header before photos/decision controls, from visual-profile response. |
| Country names / legacy and invalid data | MISSING | COMPLETE: ISO alpha-2 allowlist matches Android country scope; Intl.DisplayNames in Spanish. Unknown codes omitted, city-only/country-only allowed, empty line omitted. Malformed additive fields become null without rejecting otherwise usable profile. Browser without DisplayNames falls back to a valid ISO code. Browser ICU country wording can differ from Android Java locale data. |
| Photos, questions, message and affinity presentation; gestures/selection | COMPLETE (existing scope) | Preserved existing components, order and callbacks; focused tests and synthetic Chromium browse/review scenarios. No new interaction, animation or keyboard target. |
| Navigation/Back, loading, errors, disabled controls, scrolling and drafts | COMPLETE (existing scope) | Preserved existing policies; focused tests and Chromium history/draft/recovery/200% text scenarios. Location is wrapping React text with existing muted color token. |
| Async identity, timers/polling and background/resume | COMPLETE (existing scope) | No ownership/timer/request changes; location travels in existing atomic snapshots. Existing delayed/failing resume, identity, cancellation and stale-response tests retained. Chromium checks real tab return for preview and existing review revalidation/media retention. |
| First-chat privacy and backend visibility | COMPLETE | No first-chat location component or visual-profile request; regression injects extra city/country in chat payload and verifies no exposure. Existing backend guards remain authoritative; no coordinates/distances used. |
| Mobile/desktop and native layout | PLATFORM-LIMITED | Chromium emulation at 390x844 and desktop 1440x900; source comparison and screenshots, not physical Android/iOS or pixel-exact native certification. Existing browser history/full-screen preview adaptation retained. |

Invariant / response-installation review (presentation-only addition):

| Path | Invariant |
| --- | --- |
| Owner initial/retry/resume | Existing four-read batch installs confirmed identity-owned profile, photos and selected public answers atomically; location copied from that same profile. No new read or local draft source. |
| Guarded partner/review load and refresh | Parse location only from authorized visual-profile response; existing generation/context/abort fences own installation. Optional malformed fields cannot weaken validation of flags/access/deadlines. |
| Pending decision/message, retry and overlapping requests | No new mutations, retries or captured async values. Existing models and request ordering unchanged. |
| Background failure/resume | Existing same-owner usable content/selected media retained; no location-driven key, effect, image retry or navigation change. |
| Identity replacement/sign-out/access denial/expiry | Location lives inside existing gated profile render; no separate cache or fallback to another identity. Existing fail-closed paths still remove/conceal the whole profile. |

Validation:

- `npm run test:focused -- src/profile/publicProfileLocation.test.tsx src/profile/MyProfilePreview.test.tsx src/visual/contracts.test.ts src/visual/VisualReview.test.tsx src/scheduling/Scheduling.test.tsx src/chat/FirstChat.test.tsx --maxWorkers=1`: 182/182 PASS in six files. An earlier two-worker run had one existing Scheduling test timeout under concurrent build/browser load; single-worker run passed without changing timeout thresholds. Initial implementation failures (Windows module-name resolution and new test strings) were corrected before this run.
- After the final partner header adjustment, `npm run test:focused -- src/scheduling/Scheduling.test.tsx src/profile/MyProfilePreview.test.tsx --maxWorkers=1`: 22/22 PASS.
- `git diff --check` and UTF-8/mojibake scan of all 18 changed/new text files: PASS.
- `npm run typecheck`, `npm run check:architecture` (87 production modules, zero runtime cycles), `npm run build`: PASS. Existing bundle-size advisory remains.
- `node tools/my-profile-preview-smoke.mjs`: all 48 functional assertions PASS at both sizes and ACTIVE/DRAFT, including declared location, real tab activation with delayed reads, same DOM/focus/scroll and local draft retention. Process exit 1 occurred only during Chrome temporary-profile cleanup (`EBUSY` on a spellcheck dictionary); functional results are recorded in `artifacts/profile-questions/preview-results.json`. Temporary directory may remain under system temp. This is not a clean process-exit claim.
- `node tools/visual-review-smoke.mjs`: PASS, both sizes; initial location before any decision, media/order/message/expiry/ownership regressions. New assertion initially detected fixture writes retained from the prior viewport; fixture now resets writes per viewport, with no production behavior change.
- `node tools/scheduling-smoke.mjs`: PASS, both sizes, including final identity/location placement, browse Back/draft retention, polling/write ownership and error recovery. Repeated only after the partner identity layout adjustment.
- Screenshots inspected: preview ACTIVE desktop, partner mobile, initial review mobile; generated captures also include both viewport sizes. No horizontal overflow in automated checks. Captures are synthetic browser evidence, not native screenshot matching or real-account/backend validation.

Diff scope: public location formatter/presentation, visual types/parser, owner projection, shared profile/partner/review placement, focused tests (including first-chat privacy), three existing smoke fixtures and this matrix. No async model, endpoint, mutation, dependency or sibling repository changes. No commit/push/PR/merge/deployment. Real backend accounts, physical devices, assistive technology and exact cross-runtime country spelling remain unverified.


### Follow-up: entry flicker and partner Back alignment (2026-11-17)

Base: clean `feature/public-profile-location` at `89a3dca` (user's location commit). References rechecked: Android `AffinityQuestionnaireScreen.kt` (loading only without catalog) and `PartnerProfileScreen.kt` (top-aligned identity/actions, compact initial loading). Existing [resume review](resume-glitch.md) applies; no backend contract change.

| Area | Before / cause | Result |
| --- | --- | --- |
| Open loaded affinities | PARTIAL: Home forced foreground refresh; busy/status and disabled retry briefly appeared around usable content | COMPLETE: `Home.tsx` requests existing background refresh mode. `AffinityQuestionnaire.tsx` reserves loading for absent data and does not expose recovery during healthy initial loading. Existing drafts/navigation/keyboard behavior preserved. |
| Partner header from Scheduling card | PARTIAL: generic title replaced by identity/location; three independent flex children displaced Back/menu | COMPLETE: known card name during loading, reserved identity area and top-aligned grouped actions (`PartnerProfile.tsx`, `Scheduling.tsx`, `visual.css`). No age/location inferred before authorized response. |
| Initial partner loading | PARTIAL: large photo skeleton replaced by compact browse content, causing a pronounced flash | COMPLETE: compact loading card, matching Android source; initial HTTP read still required. Heading focus does not scroll the document. |

Async review: opening affinities with a compatible catalog uses the existing read owner, atomic catalog/answer batch and background mutation-priority fences. Without catalog or after uncertainty it remains blocking. Failed revalidation retains content with actionable retry; no new retry/mutation/cache. Profile still installs only its existing guarded response and cancels its owned request; no prefetch or retention across unmount. Identity/access and Scheduling lifecycle policies unchanged.

Validation: `npm run test:focused -- src/home/Home.test.tsx src/profile/affinities/useAffinityQuestionnaire.test.tsx src/scheduling/Scheduling.test.tsx --maxWorkers=1`: Home and affinity files passed (110 tests); Scheduling initially exposed an overly broad new test assertion that also matched photo-loading status. Corrected the assertion to the profile loading element. `npm run test:focused -- src/scheduling/Scheduling.test.tsx --maxWorkers=1`: 13/13 PASS. Total 123 focused tests pass across these runs. New cases cover delayed failed affinity entry with retained content and delayed partner entry with identical heading/Back DOM nodes.

`npm run typecheck` and `git diff --check`: PASS. `node tools/scheduling-smoke.mjs`: PASS at 390x844 and 1440x900, with explicit Back alignment, location, navigation, preserved Scheduling draft and existing ownership/recovery scenarios. Synthetic Chromium evidence; no physical device or real-account check. Broader regressions/build not repeated for this scoped follow-up. No sibling repository edits, commit, push or deployment.


### Device testing follow-up

Base `3cf670e`, branch `fix/web-ux-followup`. Read-only references were Android `97827fb` and backend `dfbef8d`. The Android comparison includes `ProfileStatusScreen`, `ProfileOperationHandler`, `ProfileManagementParityTest`, `ProfilePhotoGridAccessibilityTest`, `CreateProfileScreen`, `HomeAccountSection`, `NotificationPreferencesCoordinator`, `LoginScreen`, and `ChatReplyPresentation`. The [Android source map](android-reference.md) and [backend API](../../reals-backend/docs/commons/api.md) remain the references for shared behavior.

| Flow | Before → after | Web behavior and differences |
| --- | --- | --- |
| Active profile / filters loading | PARTIAL → COMPLETE in focused tests | Retain confirmed forms and images through warm entry, visibility, and between management surfaces. Cold details wait for their catalog, photo metadata, and pending photos in the initial viewport. Offscreen photos load lazily, and a failed visible photo resolves into a local retry control. Initial and recovery reads can be abandoned unless they protect an uncertain write. Skeleton and mouse/keyboard focus behavior are Web adaptations. |
| Notification groups | PARTIAL → COMPLETE in focused tests | Android account group semantics and full authoritative PUT result. Web keeps the last confirmed values displayed while Android uses an optimistic switch state. Pending and uncertain are distinct. A confirmed rejection retains switch values, and unknown writes require reconciliation. Browser push is PLATFORM-LIMITED and deferred. |
| Creation and birth date | PARTIAL → COMPLETE in focused tests | Date selects start blank. The year list includes the current year through 120 years ago so invalid ages can receive explicit feedback. Month and year determine days, and an invalidated day is cleared. The payload is ISO date only. The submit summary receives focus without scrolling, with field-specific descriptions and error token highlights. Android's text field and default birth date are intentionally different. |
| Cafecito | PARTIAL → COMPLETE by source review | Editorial heading, section dividers, and an outlined accent action. Voluntary contribution copy and platform-specific visibility gates remain in place. |
| Login mode and busy state | PARTIAL → COMPLETE in focused tests | Compact radio selector, no redundant introduction, and one branded progress view through provisioning. Both modes preserve drafts and autocomplete semantics. Password reset stays inline. Android keeps its form visible during manual auth. Native keyboard and accessibility behavior remain PLATFORM-LIMITED for Web comparison. |
| Public photo gallery | PARTIAL → COMPLETE by source review | Clickable selectors have pointer, hover and focus feedback. Static photos and reordering keep their prior interactions. |
| Guided question replies | MISSING desktop shortcut → COMPLETE in focused tests | Native double-click on an eligible guided question reuses its instance ID. Touch swipe, keyboard, mouse drag, Shift selection, and explicit send are retained. Ordinary message selection stays native. |
| Active search preferences after save | MISSING Web return → COMPLETE in focused tests | Android shows its save message and may collapse the filter section. Web returns via history after same-owner authoritative reconciliation and announces “Preferencias guardadas” in Inicio. Draft setup keeps its existing behavior. |
| Crop confirmation | PARTIAL → COMPLETE in focused tests | Both upload paths share the same definitive-framing note. Rerendering a server-stored crop from its original image remains unavailable. |

| Read or mutation path | Ownership and installation invariant |
| --- | --- |
| Initial read, internal navigation, tab resume, image retry | Only the current operation can install a same-owner snapshot. Internal departure retires reads. Healthy resume retains DOM, drafts, focus, and selection. A denied read conceals profile content, and server queue and legal state still gate editing. |
| Profile writes, photo mutations, activation and account actions | Foreground writes supersede quiet reads and run once. Keep navigation guards through write reconciliation and explicit uncertainty recovery. Account, crop, PIN and tab-ownership guards retain their existing owners. Background reads cannot release an uncertain write. |
| Notification PUT and recovery GET | Only one request owns account feedback. Pending renders stable values and a status; successful responses install all three values together. Uncertain outcomes keep the last values and require an authoritative read. Session disposal aborts pending requests. |
| Authentication and guided replies | Auth operation ownership remains in SessionController. The form is hidden for authentication/bootstrap, with mode/drafts restored on Firebase failure. The guidance gesture observes current eligibility and selects a quote only; sending remains a separate action. |

Focused jsdom tests verify interaction semantics and request ownership. Windows Chromium with synthetic fixtures verifies initial Google action visibility at 360×640 and 390×664 in light and dark, scroll retention after creation errors, leap-day invalidation, native mouse double-click, and carousel pointer and selection feedback. Android parity comparison is based on source and bundled brand assets. Physical Android Chrome and iPhone Safari checks remain open, including the previously deferred chat keyboard check.


### Active profile loading and Home re-entry

Base `bfddcaa`. Read-only Android comparison: `ProfileStatusScreen`, `RealsApp` management navigation, `MatchmakingHomeScreen`, and the profile management and photo grid tests. Android exposes a separate photo-loading state, includes it in the editor busy gate, and reloads Home through its close coordinator. For this requested Web difference, the confirmed profile, legal and queue reads release the management shell; the country catalog gates edits and photo metadata gates the photo controls independently. The skeleton and browser history are Web adaptations. Home re-entry was PARTIAL because a blocking refresh disabled the retained card. The Web regression reproduces the disabled card before the fix and verifies one-click re-entry with a delayed read after the fix.

| Path | Invariant and focused coverage |
| --- | --- |
| Details and photo reads | Confirmed metadata owns the photo grid. Unavailable metadata shows a section skeleton or retry, and a download failure stays inside its tile. Tests cover slow catalog and metadata, lazy and failed images, and preserving cached image nodes across signed URL renewal. |
| Departure, mutation, and recovery | Navigation retires both read paths. Writes supersede photo reads and retain authoritative reconciliation and navigation locks until settled. Late metadata cannot overwrite the write result or a new visit. |
| Home re-entry | Only an eligible retained ACTIVE snapshot revalidates silently. Search, interaction actions, and automatic chat entry still require reconciliation. A repeated exit aborts the obsolete return read. The existing history guard and queue admission check remain in use. |

These paths are COMPLETE in focused simulated tests. Hosted Dev latency and physical browser Back/Forward remain to be checked.

Read-only admission is **COMPLETE** in focused jsdom coverage for both Tu perfil and Preferencias. [Onboarding](../src/onboarding/Onboarding.tsx) overlaps profile, queue, legal status and current legal documents on open, re-entry, resume and retry. A confirmed queue entry cancels sibling reads and returns to Home. The editor requires a validated legal pair and eligible queue state before installing an admission result. [Deferred-response tests](../src/onboarding/Onboarding.test.tsx) cover queue exit, required legal action, failed resume with a retained draft, navigation and account replacement. Save verification still reads profile, then queue, then the legal pair and retains its navigation lock. Android opens management from its session snapshot and prefetches photos. Web verifies admission and uses independently loaded photo metadata and browser-lazy images. This request-order change does not establish new visual or physical-device parity.
### Google Calendar for a confirmed second chat

Audited Android `SchedulingScreen` / `ScheduledCard`, `SchedulingCoordinator`, `RealsRootViewModel`, `HomeCards`, `HomeRouter`, `HomeSecondChatAvailability` and the scheduling coordinator, availability and responsive layout tests (Android `97827fb`). Android offers confirmation, Activity navigation and a time-gated primary chat action. It has no equivalent Calendar action. The [backend Home contract](../../reals-backend/docs/commons/api.md) supplies the confirmed timestamp, entry cutoff, absolute expiry and duration.

| Behavior | Parity and validation |
| --- | --- |
| Confirmation card, waiting card and primary controls | COMPLETE for the scoped flow. `Scheduling.tsx` and `SecondChatCard.tsx` keep the existing confirmation, profile, Back and entry controls. The Web-only outlined Calendar link supports keyboard and pointer activation. Synthetic Chromium inspected 390px and 1440px layouts in light and dark themes. |
| Participant roles and lifecycle | COMPLETE for the requested Web extension. The accepting participant reconciles through the existing post-write read. The proposer sees the same action after polling, resume or a verified Scheduling entry. Activity uses its authoritative scheduled Waiting item. Focused tests cover uncertain writes, delayed/failed resume, stale metadata, start and terminal states. |
| Calendar handoff | PLATFORM-LIMITED. The explicit native link requests a separate browsing context and prefills a template. Google controls sign-in, rendering and saving. Chromium verified the link, decoded URL and original page preservation with external navigation intercepted. |

| Response or transition | Calendar invariant |
| --- | --- |
| Initial read, poll, foreground, retry | A scheduled connection and confirmed negotiation must agree with one identified scheduled `/me/home` item. Match both IDs and the start instant. Install metadata with the Scheduling snapshot under its existing abort and generation checks. |
| Accept, automatic agreement, uncertain recovery | Reuse the required Home reconciliation. A POST response alone cannot publish the link, and an unresolved write keeps it hidden. No Calendar mutation or saved-event state. |
| Healthy resume, failed reads, replacement | Keep the same-owner card and link during a healthy background read. Failed verification removes the link and preserves the existing recovery path. Aborted reads, superseded generations and replaced sessions cannot publish metadata. |
| Start boundary, available/active, terminal | Both surfaces use their existing clocks for presentation and recheck the start on activation. Lifecycle projection and closed/read-only state remain server-owned. |
| Continuously visible confirmed Scheduling | Previously PARTIAL. Android `SchedulingScreen` stops its periodic refresh after the pending stage. Web extends the existing seven-second timer for its Calendar action with one authenticated connection GET on an unchanged scheduled record. A changed scheduled record or recovery after failed verification uses the full reconciliation. Closure, access denial, and transition to available/active withdraw the link. The read shares the existing preemption, abort, and generation guards, and the start boundary aborts any in-flight Calendar check. Focused tests cover continuous visibility, stable DOM and focus, terminal denial, start, transient failure, and disposal. |
| Opened Calendar template | COMPLETE for the Web extension. Both surfaces use `GoogleCalendarAction` to read and write a versioned local marker scoped to the account, connection and start instant. Explicit activation updates the existing link in place, with a neutral status and a quieter retry. The marker affects presentation only. Eligibility still comes from the underlying Scheduling or Activity state. |

Validation on `feature/google-calendar-second-chat` at `58d848b`. Full Vitest passed 1,944 tests across 73 files. Final focused Vitest passed 123 tests, including the additional omitted-duration regression. Typecheck, architecture, synthetic Dev and Prod builds, and diff and UTF-8 checks passed. Synthetic Chromium passed 28 checks across four viewport/theme scenarios, including actual Scheduling polling and the Activity handoff. Screenshots are under ignored `artifacts/google-calendar/`. Physical devices, live accounts and the Google form remain unverified.

Corrective validation at `2cb2643`. Focused Vitest passed 228 tests across six files, including both directions of surface synchronization, account and schedule isolation, blocked storage, pruning, and removal at start or authoritative closure. Synthetic Chromium verified the transition at 390px dark and 1440px light, keyboard focus, the same URL on retry, synchronization between two real browser tabs, and persistence across full document reload. The browser fixture intercepted the Google navigation.

### Web activity notifications

Web base `origin/development` at `b228266`. Android reference `97827fb`.
The audit followed Android's [FCM dispatch and invalidation](../../reals-app/app/src/main/java/com/reals/app/notifications/RealsFirebaseMessagingService.kt), [foreground presentation policy](../../reals-app/app/src/main/java/com/reals/app/notifications/NotificationPresentationPolicy.kt), [root notification navigation](../../reals-app/app/src/main/java/com/reals/app/ui/root/RealsRootViewModel.kt), [Home polling](../../reals-app/app/src/main/java/com/reals/app/ui/root/HomeCoordinator.kt), [Home and pending surfaces](../../reals-app/app/src/main/java/com/reals/app/ui/matchmaking/HomePendingScreens.kt), and [account settings](../../reals-app/app/src/main/java/com/reals/app/ui/account/NotificationSettingsScreen.kt). Related Android policy, invalidation, coordinator and settings UI tests were inspected. No matching notification screenshots were found in the reference checkout. Backend implementation at local `dfbef8d` and tracked `origin/development` at `18906a6` was checked against the [Home API](../../reals-backend/docs/commons/api.md) and [lifecycle contract](../../reals-backend/docs/commons/domain.md).

| Behavior | Web implementation and parity status |
| --- | --- |
| Match found and invalidation | COMPLETE for the Web activity model. `FIRST_CHAT` uses match/chat identity. Authoritative absence or replacement removes it silently. Actual chat presentation reads it. Foreground automatic opening stays with operational Home. |
| Visual discovery and negotiation available | COMPLETE for the Web activity model. `VISUAL_REVIEW` and `SCHEDULING` map to their existing cards and loaded destinations. Card order and urgency priorities follow the existing Activity policy. |
| Confirmed scheduling | PARTIAL by design. Android push chooses recipients from its push event. Web uses an unconsulted authoritative appointment and can acknowledge the visible Activity card or Scheduling confirmation. Home supplies the appointment instant and no push-recipient metadata. |
| Second-chat availability | PARTIAL for exact eligibility. The lightweight Home stage and pending attendance cover ordinary entry before a chat row exists. Home lacks unresolved no-show claim details, so it cannot expose a claim that has just expired before lifecycle reconciliation. The existing second-chat status and entry path continue to enforce actual eligibility. |
| Visual structure, focus, Back, and read state | COMPLETE for scoped simulated behavior. The Web title, favicon, unread count and card text share one model. Existing card controls, navigation, and retry paths stay with their surfaces. The appointment card requires viewport visibility. Native Chromium verified viewport behavior and horizontal fit at mobile and desktop widths with synthetic data. Native tab chrome, physical devices, and assistive technology remain unverified. |
| Android and Web preference controls | COMPLETE for scoped Web behavior. Existing Android switches, load/error/recovery and GET/PUT stay in the Android segment. The Web switch uses account/browser storage independently. |
| Push delivery while hidden or closed | PLATFORM-LIMITED. Android uses system notifications and external-open routing. Web observes current activity while its owning document can run, with best-effort hidden polling. No external-open route, notification history, wake-up delivery, or install badge is provided. |
| Push-only events | MISSING by scope. Proposal receipt, matchmaking availability, visual/second-chat reminders, messages, audio, reactions, and private chat actions are excluded. Proposal submission and non-terminal rounds do not reliably invalidate Home. |

See [coordinator architecture, request budget and invariants](frontend-architecture.md#web-activity-notifications).

#### Validation

The following focused command passed 403 tests across 14 files.

```text
npm run test:focused -- src/notifications/activityPolicy.test.ts src/notifications/useActivityNotifications.test.tsx src/notifications/presentation.test.tsx src/App.ownership.test.tsx src/home/Home.test.tsx src/home/useHome.polling.test.tsx src/home/Home.secondRestoration.test.tsx src/home/HomeSecondPresentation.test.tsx src/home/AccountSection.test.tsx src/scheduling/Scheduling.test.tsx src/scheduling/SchedulingSession.test.ts src/chat/FirstChat.test.tsx src/chat/SecondChat.test.tsx src/visual/VisualReview.test.tsx --maxWorkers=2
```

- `npm run build` passed with `VITE_REALS_ENVIRONMENT=dev` and `prod` using the synthetic CI variables. Both builds ran `npm run typecheck` and reported the existing chunk-size advisory.
- `npm run check:architecture` passed with 99 production modules and zero runtime cycles. `git diff --check` and the UTF-8 scan passed.
- `npm run dev -- --host 127.0.0.1 --port 5274` and an inline `node --input-type=module` check using the existing Chrome DevTools helper passed at 390px dark and 1440px light. Checks covered count and badges, scrolling the appointment into view, toggling Web settings, restoration of the three original favicon links, and horizontal fit. The fixture used local synthetic API data. Real tab chrome, background throttling on physical devices, deployed CSP, and live backend behavior remain open.
- The full regression suite and broad browser smoke scenarios were outside this validation.

Temporal follow-up on base `e6e6e8e`. Foreground Home retains previously advertised wake-up times across shared marker replacement, and its successful full read consumes due markers once. An authoritative eligible `SECOND_CHAT_AVAILABLE` projection can update the indicator even when the preceding status was captured before the start. The focused Home and notification suites passed 140 tests across six files, including both races and the entry cutoff.

### Mobile chat viewport and density

Pre-change audit against Android `97827fb` and Web `89e9a59`. Both native chats route from `RealsApp.kt` into `ChatScreen.kt`. See the [Android source map](android-reference.md) and [resume review](resume-glitch.md).

| Behavior | Android source and pre-change Web status |
| --- | --- |
| Header, guidance and message list | `ChatScreen.kt`, `ChatChrome.kt` and `FirstChatPanels.kt` place header/guidance outside the weighted message list. **PARTIAL** in `FirstChat.tsx` and `chat.css`: the keyboard compact rules independently scroll chrome and can hide guidance and status panels. The desktop layout already keeps them separate. |
| Composer, scrolling and grouped messages | `ChatAudioComposer.kt` limits text to four lines and aligns composer controls. `ChatChrome.kt` uses 6 dp message spacing and preserves following on composer resize. **PARTIAL** in both Web chats: extra row spacing, large draft area on tall mobile and compact composer/chrome caps. System IME insets and launcher shell are **PLATFORM-LIMITED** in browsers. |
| Interaction, Back and accessibility | `ChatChrome.kt`, `FirstChatPanels.kt` and `FirstChatInteractionPolicy.kt` own reply and action availability. **PARTIAL** in Web: gestures, pointer and accessible keyboard actions exist, but compact clipping blocks access. Native guidance dismissal and native scroll animation are outside this correction. Browser history handles Back. |
| Loading, pending, errors, resume and lifecycle | `ChatScreen.kt`, `FirstChatCoordinator.kt`, `SecondChatCoordinator.kt` and `SecondChatPanels.kt` consume server-owned state and render the lifecycle panels. **PARTIAL** for compact layout of these panels. Existing Web refresh, mutation, confirmation and access policies own their state independently of the viewport. |

| Web path | Invariant |
| --- | --- |
| Layout/visual resize, visual pan, draft growth | Keep the same timeline, composer and question nodes. A single frame consumes the latest geometry. Follow only when already following, preserve scrolled-up reading position. Visual panning updates the fixed frame independently of sizing. |
| Draft, reply, send, confirmation and retry | React and the chat sessions own drafts and confirmed payloads. Geometry reads and styles never write draft text or trigger actions. |
| Poll / resume / overlapping reads or writes | Existing session ownership and reconciled snapshots still control message, question and lifecycle installation. Slow/failed resume retains usable same-owner content with its existing error path. |
| Terminal/access, identity replacement and unmount | The authorized view owns only its viewport listeners, observer and pending animation frame. Cleanup releases those resources. Session and root identity gates continue to own data retirement and sign-out. |

**COMPLETE for the scoped layout behavior in Chromium.** `FirstChat.tsx`,
`SecondChat.tsx` and `chat.css` keep the question, progress control and composer
outside the scrollable timeline. Compact mode places approval in the header.
The shared composer shows up to three mobile lines or two in short viewports,
with a one-line field and compact quote preview when a reply is selected.
Message rows use a smaller gap for consecutive messages from the same sender,
with room for timestamps and reactions. The timeline keeps a minimum usable
height, and the chat frame can scroll when unusually short or stacked with
exceptional state panels. The Web keeps its existing own-send following policy;
the native list's extra auto-follow and guidance dismissal are outside this
layout change.

`node tools/mobile-chat-browser.mjs` exercised both loaded chats with 48
synthetic messages and a 934-character draft in Chromium at 360, 430 and
1280px across light and dark themes. At simulated 320/290px visual heights,
the header and question stayed visible, the timeline alone scrolled, and
following/reading position survived resize. Tests also exercised first-chat
touch swipe to quote, new-message navigation during a refresh, and access
to the composer by scrolling the chat frame at 185px. Before/after screenshots
are in `artifacts/mobile-chat/`. Viewport unit tests cover visual panning, zoom,
layout resize, frame coalescing and cleanup. Focused chat tests cover guidance,
replies, lifecycle, sign-out and in-flight refreshes, including an obsolete and
failed second-chat foreground read with a retained draft.

**PLATFORM-LIMITED:** Chromium metrics simulate a reduced viewport. Native
Android and iOS keyboards, browser-specific focus panning, installed-app
insets, and physical orientation changes still need device verification.

### PWA launcher and installation

| Android / browser reference | Web mapping and validation |
| --- | --- |
| Android manifest `ic_launcher` / `ic_launcher_round`, v26 adaptive XML and 432px launcher foreground (`97827fb`) | **COMPLETE** for the source artwork and browser assets. `tools/generate-browser-icons.mjs` uses the actual adaptive crop for full-color 192px, 512px and Apple Touch PNGs, with separate safe-area and tab crops. The previous notification-seal variants used lighter colors and an indexed palette. |
| Launcher masks and installed app icon updates | **PLATFORM-LIMITED.** The same-size Chromium comparison sheet shows the cream, navy, gold and ring alignment against the source. The maskable art is within the 40% safe circle. Chrome parsed the manifest without errors in development and production preview. Launcher effects, install/update behavior and actual icon appearance still need Android and iPhone verification. |
| iPhone Safari installation | **COMPLETE** for documentation. The [installation guide](browser-identity.md#instalar-reals-web) describes the manual Share flow and the optional Open as Web App setting. The app uses browser installation controls on both platforms. |

### Independent Web activity preferences

Pre-change audit at Web `1909ae3`. Android's `NotificationSettingsScreen.kt`,
`MatchmakingHomeScreen.kt`, `NotificationPreferencesCoordinator.kt`, and their
presentation, coordinator and instrumentation tests define the native rows,
navigation, loading, retry, and single-flight push preference updates. The
[backend contract](../../reals-backend/docs/commons/api.md) owns those groups.

| Behavior | Pre-change Web parity and scope |
| --- | --- |
| Settings structure, accessibility and Back | **PARTIAL**. Web uses the Android-style editorial rows and named switches with browser Back/focus restoration, but opens a platform selector and reads Android settings by default. Keep the layout, guards and navigation for Web-only settings. |
| State, pending, errors and recovery | **PARTIAL**. The single Web switch stores account-local state. Android-style backend loading and retry belong to the native settings. Web storage failure uses an in-memory session copy. |
| Badges, timing and background/resume | **PARTIAL**. Web has five projected event IDs with one shared switch. Android system delivery is **PLATFORM-LIMITED** and handled by the native app. Web uses its existing foreground and background cadence. |

| Mutation or response path | Invariant |
| --- | --- |
| Load or migrate account settings | Each explicit flag belongs to one account and browser. Existing v1 opt-out maps to five disabled flags. Valid v1 unread history and presentation receipts survive opt-in migration. |
| Toggle while a projection or presentation is in flight | Update only the selected flag and its records/receipts. A disabled category has no unread count or acknowledgement. Re-enabled categories wait for a fresh baseline without altering other categories. |
| Home, scheduling, background and resume responses | Reconcile against current preferences. Failed, retired and pre-enable reads do not consume the pending baseline. Existing Home and chat ownership and timing rules remain authoritative. |
| All categories off, admin, sign-out or account replacement | Preserve existing notification polling gates and tab cleanup. Only the current authenticated owner can save. No Android preference requests originate from Web settings. |

**COMPLETE for Web settings and local indicators.** `AccountSection.tsx` shows
five switches with the existing row design, keyboard focus and Back behavior.
The notification coordinator filters unread IDs and acknowledgements by the
same flags used by settings. Current operational Activity cards and deadlines
still come from Home. Native Android's three push preferences retain their
existing flow and API. See [storage and polling behavior](frontend-architecture.md#web-activity-notifications).

Chromium `node tools/notification-settings-smoke.mjs` passed at 320, 390 and
1440px in light and dark mode with synthetic data and the actual Account
navigation. It covered the accessibility tree, keyboard switching, title and
favicon counts, Back/Forward focus, full reload persistence and zero Android
preference requests. Screenshots are in `artifacts/notification-settings/`.
Physical devices and native screen readers were outside this check.

Focused validation passed 202 tests in seven files. The additional malformed-v2
migration check passed in the 11-test storage and policy run.

```text
npm run test:focused -- src/notifications/activityPolicy.test.ts src/notifications/useActivityNotifications.test.tsx src/notifications/presentation.test.tsx src/home/AccountSection.test.tsx src/home/Home.test.tsx src/scheduling/Scheduling.test.tsx src/admin/modes.test.tsx --maxWorkers=2
npm run test:focused -- src/notifications/activityPolicy.test.ts
npm run typecheck
npm run check:architecture
npm run build
git diff --check
```

The production build used isolated synthetic settings and reported the existing
bundle-size advisory.

`npm test -- --maxWorkers=2` passed all 1,994 tests across 78 files on the final
isolated run. An earlier concurrent run hit an onboarding timeout and loaded
the pre-correction storage code alongside the malformed-v2 regression.

### Chat menu alignment and send focus

Audit at `aa31385`. Android's `ChatScreen.kt` and `ChatChrome.kt` keep the
header's trailing controls next to an independently sized partner name.
`ChatAudioComposer.kt` keeps the text field editable during an ordinary send
while its send action is gated. Reviewed `MessageComposerUiStateTest.kt` and
the existing Web keyboard, menu and send-reconciliation tests. The
[backend chat contract](../../reals-backend/docs/commons/user-flow.md) owns
message confirmation, lifecycle and idempotent retry.

| Behavior | Pre-change parity |
| --- | --- |
| Header layout and menu | **PARTIAL**. The menu remains a distinct accessible control, but compact flex puts approval after the menu and shifts the trigger left. Long names need an independently sized column. |
| Send focus, keyboard and accessibility | **PARTIAL**. In Chromium touch emulation, pressing send in either chat blurs the existing textarea before confirmation. The Web field stays mounted and editable while pending. The physical IME is **PLATFORM-LIMITED**. |
| Navigation, pending, empty, errors, audio, polling and lifecycle | **COMPLETE** for the existing scoped Web flows' ownership. Back, dialogs, blocked or dismissed focus, read-only/terminal transitions, draft comparison and retry semantics continue through their existing paths. |

| Path | Invariant |
| --- | --- |
| Compact resize and partner-name update | The existing menu node and its focus boundary remain at the trailing edge. Header controls never become a separate scroll region. |
| Primary pointer send from a focused textarea | Cancel the button's default pointer focus transfer. Native click still submits through the existing form exactly once. Keyboard and assistive activation keep their native behavior. |
| Pending, confirmed, failed and uncertain | An accepted text submission clears the composer immediately. A failed or uncertain send restores its text only if the user has not edited the next draft. The session retains the original payload for retry. Focus never changes in response to a send result. IME composition is not submitted mid-edit. |
| Blur, dialog, background reads, navigation and access/lifecycle changes | The original field owns focus until the user or existing access/layout policy moves it. No focus recovery effect, timer or listener. |

**COMPLETE in the Chromium fixture.** The first-chat header grid keeps the
menu at the trailing edge and puts approval before it in the compact row.
The compact name display wraps and shows up to two lines. The full name remains
available to assistive technology. The menu keeps its existing focus boundary,
and its popup height uses the tracked chat viewport.

At 360px, the pre-change menu right edge moved from 348px to about 241px when
the fixture resized from 780px high to 320px. After the change it stayed at
348px. `node tools/mobile-chat-browser.mjs` covered 360, 430 and 1280px, and a
320px long-name case with the root font set to 200%. It exercised the dropdown
with touch, End and Escape. For each mobile size and chat, native Chromium
touch input completed three consecutive sends without blurring or replacing
the textarea. An explicit blur during a fourth held send survived confirmation.
Desktop activation of the send button via Space remained native in both chats.
The fixture recorded active element, node identity, focus events, viewport
height, POST count and the confirmed message.

```text
npm run test:focused -- src/chat/textSend.test.tsx src/chat/FirstChat.test.tsx src/chat/SecondChat.test.tsx src/chat/SecondChat.review.test.tsx src/chat/useChatViewport.test.tsx --maxWorkers=2
npm run typecheck
npm run check:architecture
npm run build
git diff --check
```

The focused run passed 110 tests across five files, including IME, send deduplication,
draft retention on failure and uncertainty, and terminal, navigation and
authorization transitions. The production build used isolated synthetic
settings and reported the existing bundle-size advisory. Physical Android Chrome
and iPhone Safari remain **PLATFORM-LIMITED** checks for IME and real keyboard
behavior.

`npm test -- --maxWorkers=2` passed all 2,005 tests across 79 files.

### Inline audio notice focus

Reviewed Android's [composer supporting rows](../../reals-app/app/src/main/java/com/reals/app/ui/chat/ChatAudioComposer.kt), [audio state tests](../../reals-app/app/src/test/java/com/reals/app/ui/chat/ChatAudioComposerUiStateTest.kt) and [audio session](../../reals-app/app/src/main/java/com/reals/app/ui/chat/ChatAudioSession.kt). Android uses a dismissible inline row and tracks notice visibility separately from recording eligibility.

| Path | Web status and invariant |
| --- | --- |
| Dismiss while writing | **COMPLETE** in Chromium for DOM focus. [AudioComposer](../src/chat/AudioComposer.tsx) uses the same primary `mousedown` guard as text send when the owning textarea is active. Native click dismisses only the supporting row. The textarea node, draft and disabled microphone survive. |
| Dismiss after blur or via keyboard | **COMPLETE** in Chromium. Blur is respected and Space activates the native button. Permission and recording cancellation manage audio resources, and clearing a reply changes the pending message target. They retain their existing focus paths. |
| Confirmed text, policy refresh and lifecycle | Existing confirmation and policy paths retain authority over quota and recording. Dismissal has no request or lifecycle transition. Read-only and navigation paths continue to own composer availability. |
| Physical keyboard and assistive technology | **PLATFORM-LIMITED**. Chromium touch emulation verifies DOM focus and blur events. Physical Android Chrome still needs a tap with the keyboard open and after Android Back hides it. TalkBack, iPhone Safari and VoiceOver remain unverified. |

`textSend.test.tsx` reproduces the old blur in both chats and covers focused/blurred tap, draft and quota retention. Chromium fixture checks passed for First and Second Chat at 390×844 and 1440×900 in light and dark, including desktop Space activation.

### Home search copy and affinity selection

Reviewed Android's [Home search card and location permission entry](../../reals-app/app/src/main/java/com/reals/app/ui/matchmaking/MatchmakingHomeScreen.kt), [affinity screen](../../reals-app/app/src/main/java/com/reals/app/ui/profile/AffinityQuestionnaireScreen.kt), [presentation rules](../../reals-app/app/src/main/java/com/reals/app/ui/profile/AffinityQuestionnairePresentation.kt) and [operation handler](../../reals-app/app/src/main/java/com/reals/app/ui/root/AffinityQuestionnaireOperationHandler.kt). Android shows conditional location copy and separates draft selection, skip, save and explicit deletion. The two local affinity reset actions are a Web UX addition. No matching native screenshots were available for comparison.

| Path | Web status and invariant |
| --- | --- |
| Home search | **COMPLETE** for the requested copy change in [Home](../src/home/Home.tsx). The introductory text and conditional blocked reasons remain. Browser location permission, validation, error and enqueue behavior follow their existing path. |
| Clear new selection or discard an edit | **COMPLETE** for the requested Web interaction in [AffinityQuestionnaire](../src/profile/affinities/AffinityQuestionnaire.tsx). The explicit button resets the local selection to the valid confirmed answer, or restores the unanswered state and Omitir. Progress and History entries are unaffected. Keyboard focus returns to the question when the activated button disappears. |
| Save, delete and navigation | Existing [questionnaire model](../src/profile/affinities/useAffinityQuestionnaire.ts) owns PATCH, DELETE and atomic answer installation. Continue, Category and Review keep their source-specific destinations. The active visit gates completion-driven navigation. Back and Omitir send no deletion. |
| Resume, failure and identity | Healthy resume retains compatible drafts. Semantic version, option and profile guards govern draft visibility. The model still gates uncertain writes until reconciliation and rejects obsolete account responses. Tests cover delayed/background reads, known and uncertain failures, stale questions and account replacement. |
| Visual and accessibility | **PLATFORM-LIMITED** for native equivalence. Web uses existing button styles and native radios. Chromium at 390×844 and 1440×900 in light and dark covered Home copy, simulated location denial and affinity clear/omit/save/discard/delete. Physical device permission prompts and screen-reader checks remain open. |

## Session legal requirements

Android reference revision `97827fbb`. The screen presents a scrollable list, links, explicit actions, retry, defer, sign-out and confirmed deletion. The coordinator joins status to the current catalog. Root routing distinguishes session entry, reactivation and interruption of an existing workflow. The routing regressions include deferred first chat and questionnaire recovery. [Screen](../../reals-app/app/src/main/java/com/reals/app/ui/legal/LegalRequirementsScreen.kt) · [Coordinator](../../reals-app/app/src/main/java/com/reals/app/ui/root/LegalCoordinator.kt) · [Root routing regressions](../../reals-app/app/src/test/java/com/reals/app/ui/root/RealsRootViewModelLegalRoutingTest.kt)

| Area | Previous Web | Current implementation and validation |
| --- | --- | --- |
| Entry, empty catalog, partial completion | PARTIAL, limited to setup and profile management | COMPLETE for covered cases. An account-owned LegalSession precedes ReadySession for all profile states. Setup and ACTIVE home resume after satisfaction or explicit deferral. Returning to an editor still checks its admission reads. |
| Protected operations and ongoing chat | MISSING at root | SessionController propagates owned HTTP 409 LEGAL_ACTION_REQUIRED to LegalSession. Existing screens stay mounted under the modal. An ordinary return to a chat does not open a legal screen. The server continues to gate participation. No rejected write is queued for replay. |
| Document presentation and actions | PARTIAL, raw action enum and limited navigation | Spanish names, version, pending/completed indications, explicit Aceptar or Confirmar lectura, unknown-action guidance, safe external links and voluntary completion from Cuenta. Completed documents remain available in the reader and through their public links. The existing account controls own sign-out and deletion confirmation. |
| Retry, stale versions and identity | PARTIAL | Join exact type/version/action pairs, reject duplicates and contradictory satisfaction, retry a malformed join once, and reread after each POST. The session and local abort signals fence late results. Deferral applies to the current session and catalog snapshot only. |
| Resume, Back, focus and drafts | PARTIAL | The Cuenta document view and reactive prompt preserve the caller, focus target and scroll. A submission from Cuenta reloads authoritative status in place, including after the last pending action. Back dismisses the retained prompt. Visible legal cards revalidate silently after tab return. A failed background read keeps the links visible and blocks submission until refresh. Focused RTL cases cover deferral, submitted-action account switch, overlapping reads, version conflict and retention of drafts. |
| Visual and platform parity | PLATFORM-LIMITED | Existing Reals card, typography and theme tokens with browser-native links, dialogs, scrolling and keyboard support. Headless Chrome exercises a 390px dark mobile viewport and 1280px light desktop viewport. Physical device, screen reader, pixel comparison and hosted end-to-end checks remain open. |

### Document reader and search admission

| Area | Status | Web behavior and evidence |
| --- | --- | --- |
| Deferred search and reactive rejection | COMPLETE for synthetic Home scenarios | `useHome` consults the account-owned snapshot before starting geolocation. A 409 during admission still opens LegalSession and triggers authoritative Home reconciliation. No new polling or automatic admission follows completion. |
| Presentation and explicit choice | COMPLETE for the requested Web flow | Android opens a public URI from its card. Web uses one Leer documento button, a native modal with a scrollable body, secondary public link, version and explicit action. Completed and unknown actions allow reading. `DocumentReader.test.tsx` exercises pending, retry and passive rendering. |
| Initial load, return and ownership | COMPLETE for covered transitions | Cold entry shows one loading status and permits sign-out. Known cards survive an explicit reload or failed refresh. Writes lock while revalidating. The account owns the modal and each type/version/URL/action owns its content load. Replacement and closure abort obsolete reads. Submission reloads the status/catalog pair. See the Home and Onboarding regressions. |
| Back, keyboard and viewport | PLATFORM-LIMITED | `tools/legal-browser.mjs` checks native Back and Escape, focus restoration, constrained-height scrolling and footer visibility at mobile and desktop widths in both themes and in a standalone Chromium app window. The v2 fixture regression holds the document response and compares modal and footer geometry before and after presentation. The reader reserves a viewport-bounded height during loading and scrolls the text internally. Native Android gestures, physical installed PWA and assistive-technology testing remain open. |
| Mobile reader action placement | PLATFORM-LIMITED | Android uses its document card and a public URI. The [Web reader](../src/legal/DocumentReader.tsx) places Cerrar and the external link in the header. The [responsive layout](../src/legal/legal.css) uses a full-height dialog with safe-area padding on narrow viewports and short touch viewports. The pending action stays below the scrolling body and spans the mobile footer. Completed documents have no action footer. Desktop keeps the centered dialog. Focused RTL covers placement in the document structure, closing without a write, and disabled or absent confirmation during verification. Updated mobile and desktop geometry and physical iOS and Android safe areas remain unverified. |

The [release rehearsal](deployment.md#development-legal-validation) uses fictional documents. The backend determines satisfaction, protects participation and owns action idempotency. Browser state only controls what is presented. On submit, the exclusive request owns the reload. On defer there is no write. On replacement or sign-out, the account owner and all pending legal requests retire together.

The Cuenta follow-up ran `npm run test:focused -- tools/dev-legal-publication.test.mjs src/onboarding/Onboarding.test.tsx --maxWorkers=2` with 192 passing tests. The account regressions cover both explicit actions after deferral, completed links, Back, and restoration of a rejected profile draft with exactly one creation attempt. The publication regressions build and serve two versions of the same category, check their bytes, and verify production exclusion.

### Validation on the feature branches

Web ran 514 focused tests in the session, account, admin, Home, onboarding and contracts files, plus 17 profile-question hook tests. The first-chat regression rejected one approval, restored the same message draft on deferral and kept unilateral exit and safety reporting enabled. The frontend architecture check found zero runtime cycles. Typecheck and both builds passed with the existing Vite chunk-size advisory.

```sh
npm run test:focused -- src/App.test.tsx src/admin/Admin.test.tsx src/admin/mfa.test.tsx src/admin/modes.test.tsx src/auth/AccountSuspension.test.tsx src/auth/AccountDeletionRecovery.test.tsx src/home/Home.test.tsx src/onboarding/Onboarding.test.tsx src/onboarding/contracts.test.ts --maxWorkers=2
npm run test:focused -- src/profile/questions/useProfileQuestions.test.tsx
npm run check:architecture
npm run typecheck
VITE_REALS_ENVIRONMENT=dev npm run build -- --outDir dist-dev-legal
VITE_REALS_ENVIRONMENT=prod npm run build
node tools/verify-dev-legal.mjs --canonical ../reals-backend-legal/legal-documents
node tools/verify-dev-legal.mjs --origin http://127.0.0.1:5186
node tools/legal-browser.mjs
node tools/ux-runtime-browser.mjs
```

Builds used the synthetic CI configuration. The digest check used a local preview of the dev output. A pre-publication GET on each of the three Pages URLs returned the SPA root bytes. Hosted hash verification is a release step. The backend ran 27 passing tests with JDK 21 and `mvnw.cmd -B "-Dtest=DevLegalCatalogTest,LegalDocumentIntegrityVerifierTest,LegalDocumentControllerIntegrationTest,LegalComplianceServiceIntegrationTest,LegalComplianceEmptyCatalogIntegrationTest,LegalComplianceGateControllerIntegrationTest,LegalDocumentConcurrencyIntegrationTest" test`.

### Visual access denial increment — 2026-11-25

PARTIAL: reviewed Android `PartnerProfileCoordinator` loading/message paths and
Web visual/scheduling access retirement. Web now recognizes owned block denials
without changing navigation, layout, timers or ordinary image renewal. Focused
regressions pass; complete Android flow/visual parity and hosted browser access
validation are not established by this security increment. See
[security evidence and remaining work](security-technical-debt.md#visual-block-denial-hardening-2026-11-25).

## Consolidated scheduling snapshot

Android references are `SchedulingCoordinator.refresh`, `SchedulingScreen`, `SchedulingLifecycle` and `SchedulingRoundState`. Web retains its seven-second visible-tab polling and operation ownership in `SchedulingSession`. The full read now uses the backend's read-only REPEATABLE READ snapshot.

| Path | Invariant and validation | Parity |
| --- | --- | --- |
| Initial read, poll, resume | Validate connection, negotiation, proposals, availability and server clock together before installation. Synthetic Chromium observed one scheduling GET per ordinary refresh at 390px and 1440px. The tab-return audit retained picker identity, draft and scroll. | COMPLETE within synthetic coverage |
| Submit, accept, reject, block | Preflight preempts the background read. Generation, identity and abort checks protect the result. Reconcile after a write, including an uncertain outcome, without replay. Session and component tests cover obsolete reads, retirement and gallery withdrawal. | COMPLETE within focused tests |
| Confirmed Calendar and activity | An unchanged confirmed connection costs one connection GET. Full reconciliation uses the snapshot and the authoritative Home read when required. | COMPLETE within focused tests |
| Deployment and performance | Deploy backend first. The endpoint has no legacy fallback. The backend PostgreSQL integration fixture previously measured 22 SQL statements across six authenticated requests and six statements for one consolidated request. Visible-tab polling, mutation reconciliation and Home reads still incur work. Hosted deployment, latency and database load await verification. | PARTIAL operational evidence |

### Home affinity visibility and Scheduling Back

| Android reference and expected behavior | Web evidence | Status |
| --- | --- | --- |
| `RealsApp` and `AffinityQuestionnaireOperationHandler` display an affinity summary on Home and own edits in the questionnaire. | `Home` identifies the displayed summary or questionnaire. Focused tests count the two affinity GETs on entry and resume and zero on unrelated surfaces. | COMPLETE in simulated navigation |
| `RealsRootViewModel.openScheduling`, `closeScheduling` and system Back open coordination from its connection and return to its caller. | A delayed Home projection permits re-entry into the same verified, ongoing coordination. Scheduling verifies authority again. Focused tests cover delayed, failed, denied and obsolete responses. | COMPLETE in simulated navigation |
## Scheduling exits and Second Chat presentation

Reviewed Android `83e4ef7` through `SchedulingScreen`, the scheduling round and lifecycle helpers, `SchedulingCoordinator`, `HomeRouter`, `HomeSecondChatAvailability`, `RealsRootViewModel` navigation and chat actions, `SecondChatCoordinator`, `ChatScreen`, `ChatChrome`, `SecondChatPanels`, and the shared audio composer/session. Reference tests include the scheduling coordinator and responsive layout, Second Chat coordinator, timing and overflow presentation, and shared audio composer state. Consulted the [backend lifecycle and participant contracts](../../reals-backend/docs/commons/api.md) at `f3d15a9`.

| Area | Web parity for this scope |
| --- | --- |
| Scheduling navigation and overflow | **COMPLETE** for the requested Web interaction. Android uses its native overflow and routes its two exits through the same callback. Web uses a 24px icon within a 48px control and separate confirmed destinations through guarded History. Before confirmation the single return follows the caller trail. Profile browsing, focus and pending Back behavior were exercised. |
| Active, waiting and retained loading | **COMPLETE** for the inspected UI paths. Android coordinates loading, attendance and history in the root flow. Web separates immediate lifecycle enforcement from the first validated history presentation. Explicit entry, already joined and retained loads use the same restrained loading state (header plus one status), including the Home restoration gate; after presentation, Join and reconciliation keep the chat chrome. Restoration keeps the same chat shell and performs reads only. Empty history is a completed load. Failed initial reads expose retry. |
| Conversation controls and dialogs | **COMPLETE** for the requested Web interaction. The shared send and reply icons, sizing and desktop Enter policy match First Chat. Waiting text keeps late arrival, messaging and eligibility details. Safety and resolution keep native modal focus and place their pending and error feedback with the action. Web uses browser input-capability detection, native modal behavior and VisualViewport resizing. Android uses Compose, native keyboard handling and system Back. |
| Absolute-expiry warning (M6) | **PARTIAL — intentional Web presentation extension.** Android `83e4ef7`: `ChatScreen`, `SecondChatTimingPresentation` and `SecondChatPanels` show a generic warning in the final ten minutes. [Web SecondChat](../src/chat/SecondChat.tsx) retains its synchronized clock, ten-minute warning and existing expiry lifecycle, displays rounded-up minutes above 60 seconds and seconds with correct singular/plural thereafter. The active timer is not a repetitive live announcement. Boundary and expiry presentation regressions are included in `SecondChat.refinements.test.tsx`; local, CI and physical-device validation pending. |
| Retained history | **COMPLETE** in focused tests and synthetic Chromium. A themed frame keeps the history, end reason and reading deadline visible. Retained chat exposes no new reply, reaction or composition controls. Expiry and authoritative denial withdraw history; a pair restriction withdraws counterpart audio. |
| Audio delivery and playback | **COMPLETE** in focused tests and native Chromium playback. The two Web timelines own delivery status and explicit retry. The shared composer keeps preparation and recording feedback and retains the preview while delivery is unresolved. Ended playback survives resource release, resets on replay and never starts automatically on return. **PLATFORM-LIMITED** for native permission, codec, gesture and audio session behavior. |

See the [runtime review](ux-runtime-audit.md#scheduling-and-second-chat-refinements) for mutation ownership, confirmed causes, commands and browser evidence. Android comparison used source and existing test code. No current Android screenshots or device captures were available for the scoped states. Physical iPhone Safari, WebKit and Android device rendering remain unverified.

## Cold startup and Home return

Reference `83e4ef7f`: [Android root](../../reals-app/app/src/main/java/com/reals/app/ui/root/RealsApp.kt),
[session coordinator](../../reals-app/app/src/main/java/com/reals/app/ui/root/SessionCoordinator.kt),
[Home coordinator](../../reals-app/app/src/main/java/com/reals/app/ui/root/HomeCoordinator.kt),
[Home router tests](../../reals-app/app/src/test/java/com/reals/app/ui/matchmaking/HomeRouterTest.kt)
and [profile-status tests](../../reals-app/app/src/test/java/com/reals/app/ui/root/HomeCoordinatorProfileStatusTest.kt).
See the [Web decision, invariant and timing review](navigation-flicker.md#startup-and-home-return).

| Behavior | Baseline → updated status | Evidence and difference |
| --- | --- | --- |
| Session preparation and destination handoff | PARTIAL → COMPLETE for the tested Web flow | Android has a Compose full-screen session message and separate Ready/Home-loading state. Web uses a shared branded presentation across initial ownership, session, legal and Home/chat resolution. Focused tests cover Login, setup, restriction, recovery, legal failure/retry and replacement. Chromium at 390/1440 px observed one fixed loading presentation and no Login or ordinary Home flash during ACTIVE Home startup. |
| Queue, automatic First Chat and passive Second Chat | PARTIAL → COMPLETE for the covered paths | Android resolves routes from Home projections. Web keeps queue and restoration authority and waits for usable content. Focused tests cover queued startup, delayed First Chat, delayed passive history and no duplicate JOIN. Chromium verified Second Chat reload when alone or with a partner. |
| Profile Back and eligibility | PARTIAL → COMPLETE for the scoped return | Android `closeProfileManagementWithHomeReload` reloads Home and preserves an error retry. Web returns to mounted Home with current profile and status verification. The full projection still runs when required. No new gesture or history behavior. Chromium checks profile Back with and without a save. Unit coverage includes preferences, version, due boundary, failure, stale replies and queue recovery. |
| Tab ownership, Admin, viewport and input | PLATFORM-LIMITED | Browser-only ownership and MFA follow Web Locks/BFCache and independent authorization. Responsive light/dark screenshots and keyboard semantics are Web evidence. Current native screenshots were unavailable for these scoped states. Physical Android/iOS, WebKit and live backend performance remain unverified. |

The [retained Admin grant correction](navigation-flicker.md#retained-admin-grant-and-home-return)
keeps Android's queue and conversation priority during the Web-only Admin
navigation flow. Focused tests cover both completion orders and Chromium
verifies clean entry and retirement on queue discovery.


### Shared contacts (deliberate Web-first feature)

| Area | Android reference and comparison | Web evidence | Status |
|---|---|---|---|
| Account and Home | MatchmakingHomeScreen delegates AccountSection. Android has no shared-contact consent, import, replacement, invite or withdrawal flow to migrate. | AccountSection, Home, useHomeNavigation and src/contacts. Synthetic consent, replacement, cancellation, selection, stale revision, withdrawal and Back/Forward tests. | COMPLETE for Web-first management in synthetic browsers |
| First Chat | ChatScreen places ChatHeader before FirstChatGuidancePanel. The bucket is a Web-first addition to this hierarchy. | ChatSession and SharedContactIndicator. Chat metadata drives a compact range 6 px below the partner name, transient information popup and account/chat-scoped dismissal. Existing decision, message, audio and question surfaces keep their roles. | COMPLETE in synthetic browser scenarios |
| Entry loading | Web-first Account destination. | ContactLoading mirrors the import and participation cards. Once owner status arrives, device discovery can use just the action placeholders. Focused tests cover delayed discovery and post-delete reconciliation. | COMPLETE in simulated component tests. Device layout unverified. |
| Synchronized phone count | Web-first owner status. Android AccountSection has no corresponding import-management card. | Contacts displays the current total alongside the sync time. Focused component tests cover foreground reads, remount and legacy responses. | COMPLETE in simulated component tests. Physical layout unverified. |
| Local vCard | Web-first source. Android AccountSection has no corresponding file import. | Contacts and vcard feed the existing Selection review and revision-bound ADD/REPLACE. | PLATFORM-LIMITED for system file dialogs. Physical Safari and installed PWA cancellation, same-file reselection, focus and layouts await validation. |
| Adding to a synchronized selection | Web-first extension. Android AccountSection has no address-book import or equivalent review. | Contacts, Selection and contracts implement mode choice, additive review, confirmed counts and explicit full resynchronization. Chromium and WebKit exercise both layouts and themes with the synthetic owner. | COMPLETE for synthetic flows. PLATFORM-LIMITED for device picker and PWA return. |
| Browser and PWA | Web capability discovery, direct picker activation and Google popup ownership differ from native permissions and system Back. | Desktop dark and mobile light Chromium and WebKit engine smoke. Real Google grants, physical device selection, installed-PWA return, keyboard and screen-reader checks pending. | PLATFORM-LIMITED |

[Validation and screenshots](testing.md#synthetic-shared-contact-validation)

The native device picker controls its own labels and selection. Reals review starts after it returns and selects all eligible unique phones for either source. Web does not generate “(y 1 más)” or rewrite provider names. Physical Android testing confirmed that “(y 1 más)” appeared inside the native picker and that Reals consent worked. The tested Xiaomi showed this native label more frequently than the tested Motorola. Two Reals test accounts also observed shared-contact disclosure in First Chat. Repeated denial and recovery are exercised with a mocked native selector. Recovery after changing system permissions still needs a physical-device check. The synthetic browser fixture exercises Argentine national/international duplicates and light/mobile and dark/desktop review states. The country dialog registers its Back action with useHomeNavigation only while mounted. Back from the dialog preserves the Contacts entry and the current review for both the Home invitation and Account routes. Chromium and WebKit exercise Forward after Escape, revision invalidation and session replacement with `node tools/shared-contacts-smoke.mjs --region-history`. The native master checkbox counts canonical groups. Browser checks cover popup withdrawal, draft and timeline stability, and narrow dark headers. Physical keyboard, screen-reader and OEM rendering of the revised UI remain unverified.

The native picker keeps the existing management controls and notice in place until settlement. Volver a Cuenta retires the local intent. Chromium and WebKit measure control positions across delayed selection, empty results and ordinary cancellation with `node tools/shared-contacts-smoke.mjs --picker-transitions`. Successful selection replaces the management card with review. The Android system window transition still needs a physical-device check.

Google Contacts prepares its SDK in the background after valid Reals consent. The provider button stays mounted during preparation and offers explicit recovery on failure. OAuth account selection and contact retrieval require a direct user action. Real Android and iOS browser validation remains required.

Account privacy actions use an in-app confirmation dialog. Cancelling keeps the current selection. Confirmed selection deletion stays in Contacts, while successful consent withdrawal returns to Account.

## Chat confirmation, manual login and automatic entry (2026-11-27)

Compared with Android `83e4ef7` and backend commons at `74fc488`. Status describes the listed behavior in synthetic Web runs.

| Flow and Android reference | Web behavior and parity |
| --- | --- |
| Outgoing messages and sender groups, `ChatChrome.kt` | COMPLETE for measured text states. Both chats use the confirmed row geometry for pending text, quotes and delivery metadata. The shared pending audio placeholder reserves the player footprint. Failure and uncertainty keep their distinct recovery actions. |
| `ChatMessageActionHandler.kt`, `HeartReactionChip`, `PassiveReceivedHeartBadge` | COMPLETE for tested geometry and optimistic feedback. Both SVG paths come from the drawables. Incoming chips reserve 48 px, with a 20 px icon inset toward the bubble. The passive received badge uses the filled drawable. One pending target fits Web's existing serialized writes. |
| First Chat decision and shared-contact strip | COMPLETE for the tested transition, privacy range, keyboard dismissal and persistence. An empty terminal message still navigates and suppresses reopening. Ordinary tab switches retain the confirmed range and open popup during the foreground read. One rounded surface groups the range, information trigger and dismissal. The information icon uses a thin circular SVG with a rounded stroke for consistent rendering across system fonts. The close SVG occupies 14 px within a minimum 28 px target. |
| `LoginScreen.kt`, `RealsApp.kt` | PLATFORM-LIMITED. Firebase popup and tab ownership are browser-specific. The requested Web startup presentation covers the complete manual attempt and releases for decisions or recovery. Slow-start sign-out becomes available after Firebase authentication settles. Searching reports its own busy state through conversation preparation and clears it for recovery. |
| `MatchmakingHomeScreen.kt`, `RealsRootViewModel.openFirstChat`, `FirstChatCoordinator.load` | Android installs a loading First Chat with a history owner. Web deliberately keeps Searching visible while its own validated chat snapshot loads. Cancellation remains tied to queue state. Browser Back keeps its existing navigation guard. |

Physical keyboards on mobile, device screen readers and visual comparison on a physical Android device remain unverified. See [measurements and fixture instructions](testing.md#chat-transition-browser-evidence).

### Confirmed queue leave latency

| Reference and scope | Web behavior and evidence | Status |
|---|---|---|
| Android HomeCoordinator.cancelMatchmakingSearch / leaveMatchmakingQueue, MatchmakingRepository.leaveQueue | Confirmed leave waits for a fresh Home. Web useHome retains Searching, Back handling, and the accessible pending control. Home tests cover re-entry, admission cancellation and the matched First Chat preparation transition. | COMPLETE for exercised confirmed-leave behavior |
| Browser network and physical presentation | Chrome loopback exercised the existing mobile viewport and operational Home. The request schedule is browser-specific. Physical-device timing and visual comparison remain open. [Measurements](testing.md#synthetic-confirmed-cancellation) | PLATFORM-LIMITED |

### Consecutive text sends

| Android reference | Web behavior and evidence | Status |
| --- | --- | --- |
| FirstChatCoordinator.sendMessage, FirstChatSendTiming, FirstChatCoordinatorTest | Capture the cursor before POST and show the acknowledged bubble before reconciliation completes. Web additionally reads match and exit requests on every send. Browser stage timings use performance.now(). | COMPLETE for exercised acknowledgement and concurrent reads |
| SecondChatCoordinator.sendMessage, RealsRootViewModel | Refresh attendance, inactivity and completion status. Reuse the initialized chat identity for a successful same-chat text write. | COMPLETE for exercised lifecycle and history paths |
| ChatMessageActionHandler, First/Second Chat composers | Each submission owns its text, reply and UUID. Web can accept one subsequent text once lifecycle and access headers arrive, while the older history body is outstanding. The interrupted window must then complete. | COMPLETE for tested text interactions |
| Compose IME, focus, scrolling, Back and bubble layout | RTL covers composition, repeated submit, blur and terminal navigation. Synthetic Chromium measures pending and confirmed geometry. Physical keyboards, mobile IMEs and device scrolling under hosted latency remain unmeasured. | PLATFORM-LIMITED |

### First Chat exit validation

| Surface | Evidence and parity |
|---|---|
| Exit panel, focus and navigation | COMPLETE for the synthetic requester/responder, history, safety, menu and terminal transitions tested. See [browser captures](evidence/first-chat-exit) and the [lifecycle review](first-chat-review.md#mutual-exit-and-terminal-return). |
| Native audio, assistive technology and Back | PLATFORM-LIMITED. Web uses browser recording, media controls and document navigation. Physical mobile microphone, screen reader and keyboard behavior remain unverified. |

### First and Second Chat playback recovery and literal text

| Behavior | Android reference | Web implementation and evidence |
| --- | --- | --- |
| One recovery attempt for a failed remote audio | ChatAudioSession.kt, ChatAudioPlaybackController.kt, RealsRootViewModel.refreshFirstChatAudioUrl / refreshSecondChatAudioUrl | COMPLETE in simulated playback and session tests. MessageAudio initiates recovery. ParticipantHistory renews the individual URL using the backend endpoint. Both sessions discard obsolete results and honor counterpart withdrawal. See MessageAudio.test.tsx and postBlockMedia.security.test.ts. Physical-device playback remains unverified. |
| Literal message text | ChatScreen.kt and ChatChrome.kt composer, quote and message rows | COMPLETE for the tested Web text paths. Both composers and sessions use chatMessageText. FirstChat.test.tsx, SecondChat.test.tsx, ReplyQuote.test.tsx and contracts.test.ts cover literal text, quotes, focus and validation. |


### P2 localized updates, entry and lifecycle

| Flow and Android reference | Web ownership and reconciliation | Parity and focused evidence |
|---|---|---|
| Discovery · VisualApprovalCoordinator | VisualSession applies the write-once acknowledgement and read flags to the current profile. A lost save response takes the existing reconciliation path. Foreground access checks can withdraw the profile while a message request is pending. VisualReview keeps the draft, photo elements and editorial sections under their profile owner. | COMPLETE for simulated acknowledgement, conflict, block, identity and image cases in VisualReview.test.tsx. |
| Home and Activity · HomeCoordinator, MatchmakingHomeScreen | useHome keeps a same-owner projection through explicit refresh and status polling. A changed version or elapsed boundary gates actions until the projection arrives. Interrupted cancellation recovery retains uncertainty. Activity keys follow the interaction and the contact invitation retains its mount during refresh. | COMPLETE for focused state and navigation cases in useHome.polling.test.tsx and Home.test.tsx. PLATFORM-LIMITED for a browser pull gesture that reloads the document and destroys its DOM. |
| Second Chat entry · SecondChatCoordinator.openFromStatus | Fresh match and connection status reads start together. The validated explicit join response supplies attendance and lifecycle for the chat identity and protected history reads. A lost or invalid join response still requires status reconciliation. Passive restoration transfers its session into the screen. | COMPLETE for simulated entry and restoration in SecondChatSession.test.ts, SecondChat.contract.test.tsx, Home.test.tsx and Home.secondRestoration.test.tsx. |
| Foreground and terminal chats · FirstChatCoordinator, FirstChatRules, SecondChatTimingPresentation | Both views update their deadline clock on foreground return. First Chat checks the absolute deadline at the shared mutation boundary and can act on a terminal chat response before exit history finishes. Second Chat preserves unresolved text ownership and displays terminal delivery uncertainty. Acknowledged text and pending audio retain separate reconciliation paths. | COMPLETE for the focused terminal and read-only cases in ChatSession.test.ts, SecondChat.review.test.tsx and SecondChatSession.terminalAudio.test.ts. First Chat releases private session data on terminal navigation. A lost acknowledgement at that boundary can leave delivery unknown. |

Measured session requests with one history page, before and after. Fresh explicit entry went from 6 to 5 (match, status, join, chat and history). Confirmed re-entry, passive active-session loading and opening retained read-only history each used 4 (match, status, chat and history) in both versions. Counts exclude Home discovery, transport retries and token acquisition. No deployed latency or device scroll measurements were taken.

Validation on the review branch passed 643 tests in 16 files, TypeScript checks and the architecture check (115 production modules, zero runtime cycles).

```sh
npm run test:focused -- src/visual/VisualReview.test.tsx src/home/Home.test.tsx src/home/useHome.polling.test.tsx src/home/Home.secondRestoration.test.tsx src/chat/ChatSession.test.ts src/chat/FirstChat.test.tsx src/chat/SecondChatSession.test.ts src/chat/SecondChat.contract.test.tsx src/chat/SecondChat.test.tsx src/chat/SecondChat.review.test.tsx src/chat/SecondChatSession.terminalAudio.test.ts src/chat/SecondChatSession.media.test.ts src/chat/postBlockMedia.security.test.ts src/chat/textSend.test.tsx src/chat/AudioComposer.test.tsx src/chat/MessageAudio.test.tsx
npm run typecheck
npm run check:architecture
git diff --check
```

Second Chat entry follow-up. Web now timestamps status on receipt, as Android does in SecondChatCoordinator.receivedNow. Match verification still precedes publication. Chat detail that contradicts status triggers one fresh status read. Access to retained history requires compatible participant, chat and lifecycle evidence. Forced access withdrawal carries unresolved delivery feedback to Home. Focused regressions advance the clock ten minutes while match verification is pending, cover closure after JOIN and check the five-request normal path.

```sh
npm run test:focused -- src/chat/SecondChatSession.test.ts src/chat/SecondChat.contract.test.tsx src/chat/SecondChatSession.terminalAudio.test.ts src/chat/SecondChatSession.media.test.ts
npm run test:focused -- src/home/Home.test.tsx -t 'joins Second Chat directly'
npm run typecheck
git diff --check
```

The four Second Chat suites passed 82 tests. Both selected Home entry tests passed. Typecheck and diff checks passed.


## Chat interaction responsiveness (P2)

| Item and Android reference | Web implementation and focused evidence | Remaining parity |
| --- | --- | --- |
| #07 — Preview and direct stop dispositions in `ChatAudioSession.kt` | `AudioComposer.tsx` retains validated bytes and presents direct preparation/submission in the recording area. Both chats pass authoritative outgoing phase. `AudioComposer.test.tsx` delays submission and byte preparation across disconnect/reconnect. | PLATFORM-LIMITED. Check frame transitions, encoder and keyboard geometry on physical devices. |
| #08 — Target-scoped HEART in `ChatChrome.kt`, `ChatMessageActionHandler.kt` | Both sessions separate local reply eligibility from serialized send ownership. The reaction lane preserves pointer focus and reports confirmation only after the response. Both session suites exercise duplicate/write exclusion. | PARTIAL. Local selection and editing remain available. Web serializes network writes. |
| #09 — Report and block forms in `ChatSafetyDialogs.kt` | `SecondChat.tsx` opens an editable dialog immediately. Each opening owns a read-only verification. Cancellation retires the read and a failed verification has a separate retry. `SecondChat.test.tsx` delays obsolete reads and exercises retry and submission. | PARTIAL. Browser modal focus, Back and screen-reader announcements need device checks. |
| #11 — Inline citations and lazy-list navigation in `ChatChrome.kt`, `ChatReplyPresentation.kt` | `ReplyQuote.tsx` resolves mounted message rows or the visible First Chat question by typed ID. Both chats and the outgoing row use the same action. First Chat integration and quote tests exercise focus, selection and missing targets. | PARTIAL. The participant API supplies bounded history and incremental cursors, without a lookup by target ID. Older unloaded messages, hidden guidance and withdrawn media stay unavailable. Physical touch/selection checks remain. |
| #12 — Saveable scoped dismissal in `FirstChatPanels.kt` | `FirstChat.tsx` stores recent dismissed chat IDs under the authenticated account and checks server completion each render. `FirstChat.test.tsx` covers polling and remount. | COMPLETE for tested presentation restoration with available storage. Storage denial limits persistence to the mounted view. |

### Session bootstrap and Home snapshot transport

The Android `SessionCoordinator.kt` remains the reference for provisioning, restrictions, recovery and routing. Web consolidates the read transport while retaining the existing destinations. **PARTIAL** validation covers two Chromium viewports, one loading boundary and zero intermediate Home frames. Device and deployed DEV timing remain outstanding. See [startup measurements and reconciliation](runtime-refinements.md#consolidated-startup-reads).

## Home refresh and chat UX refinements (W1)

Android references (read-only): `ui/matchmaking/MatchmakingHomeScreen.kt` (`PullToRefreshBox`, `onRefreshHome`), `ui/chat/SecondChatPanels.kt` (completion cooldown and coachmark), `ui/chat/ChatChrome.kt` and `ChatAudioComposer.kt` (Retry labels, audio). Web policy: [frontend architecture](frontend-architecture.md#home-pull-to-refresh).

| Item | Status | Web implementation and evidence | Differences / limits |
| --- | --- | --- | --- |
| Home pull-to-refresh | MISSING → COMPLETE (simulated) | `home/PullToRefresh.tsx`, `useHome.pullRefresh`. `PullToRefresh.test.tsx` covers threshold, horizontal/upward/multitouch/cancel, top-of-scroll, editable and nested scroll, coalescing, failure, and the enabled lifetime. `useHome.polling.test.tsx` covers request counts, joining an in-flight poll, failure recovery, inactive/unmount/account replacement, and in-place DOM/focus. | jsdom touch events only. Chrome Android, installed PWA and iOS Safari are UNVERIFIED on devices. |
| Second Chat loading and header | COMPLETE (focused tests) | `SecondChatLoading.tsx`; `SecondChat.tsx` shows the loader only before first presentation, with an inline history-pending state. The header uses First Chat `chat-identity` and phase-label conventions. Covered by `SecondChat.refinements.test.tsx` (single status, failure, Join kept mounted) and the existing contract/restoration tests. | No photos or new requests. Smoke tool selectors updated; smoke tools not run. |
| Connection recovery feedback | COMPLETE (focused tests) | `ChatControls.RecoveryButton`; `explicitAttempt` in both sessions. `chatRecovery.test.tsx` covers both chats: offline attempt, coalesced clicks, failed attempt kept, success cleared. | Labels "Reintentar" / "Reconectando…". |
| Uncertain-message retry | COMPLETE (focused tests) | `ChatControls.DeliveryRetryButton`, `OutgoingMessage verifying`. `textSend.test.tsx` covers both chats: late commit reconciled without resend, uncommitted message resent once with the same clientMessageId, immediate feedback, repeated clicks. | None. |
| Completion notices | COMPLETE (focused tests) | Cooldown notice removed; cooldown still hides the proposal. Coachmark acknowledgement persisted (see the coachmark row above). | Intentional Web difference: Android shows the cooldown message (`SecondChatPanels.kt`). |
| Composer during temporary restrictions | COMPLETE (focused tests) | `SecondChat.tsx` keeps the form mounted (`aria-busy`) and disables send paths; recording uses `writeUnverified`. `SecondChat.refinements.test.tsx` covers elapsed completion, no-show and inactivity, polling, network failure and server resolution. | None. |
| Audio durations | COMPLETE (focused tests) | `audioDuration.ts`; the preview uses `MessageAudio`. `audioDuration.test.ts` and `AudioComposer.test.tsx` cover preview/message/quote consistency and preview failure. | Native player chrome removed from the preview. |

Validation and residual risk are listed in the delivery report. Physical-device validation was not performed.

## Terminal navigation, component independence and UI stability (W2)

Runtime policy is described in [frontend-architecture.md](frontend-architecture.md): Component independence, Second Chat terminal return and Home transitions, and Second Chat partner profile. The validation evidence is simulated in jsdom (Vitest + React Testing Library). No hosted or physical-device validation was performed.

| Item (backlog) | Android reference | Web implementation | Status |
| --- | --- | --- | --- |
| Automatic Home return after confirmed mutual completion (A01, B07, B08) | `SecondChatCoordinator.kt` shows the terminal result in place (`secondChatResultCopy`) | `SecondChatSession.completedLive/finishCompleted`, `SecondChat` evidence hand-off, `Home.closeSecondChat` | PLATFORM-LIMITED: a product-requested Web deviation (automatic return plus Home notice). Other terminal reasons keep the parity presentation. |
| Stale Second Chat card on Home transitions (A06) | Home presentation by advisory time (`HomeSecondChatAvailability.kt`) | `useHomeTime` render-phase correction, `home/secondTerminal.ts`, `Home.terminalReturn.test.tsx` (Profiler first-frame probe) | COMPLETE (simulated) |
| Partner profile from the Second Chat header (A04) | Partner profile only from Home cards (`HomeCards.kt`, `PartnerProfileScreen.kt`) | `SecondChat.tsx` in-place `PartnerProfile`, `useHomeNavigation` `back` hook | COMPLETE for Web. This is a Web extension. Backend authorization was verified in `VisualResourceAccessPolicy` and its integration tests. |
| Visual Review component independence (C02, C03) | `VisualReview` composables, with independent section state | `VisualReview.tsx` section-owned controls (`aria-disabled` waiting), section errors, stable acknowledgement footprint | COMPLETE (simulated). Serialization is retained internally. |
| Application-wide audit (C04) | n/a | Management cards no longer disabled by Home's `blocked` | PARTIAL: further findings are listed below. |
| Draft-state UI (B03) | Android setup/Home ownership | The nested setup Home no longer duplicates the non-active banner or the unusable search card | PARTIAL: the original report was not reproduced exactly. Remaining inline nested-surface findings are listed below. |

Corrective review pass (W2 follow-up):

- **Concealed chat surface.** `.first-chat { display:flex }` overrode `[hidden]`, so the chat stayed rendered while the partner profile was shown. This is fixed with `.first-chat[hidden] { display:none; }` and `inert`.
  - Real-browser evidence: a temporary, uncommitted harness on the existing Second Chat CDP fixture (headless Chrome, Vite on 5175, synthetic backend) at 390 and 1280 px. Without the rule the "hidden" chat kept `display:flex` at 900 px tall. With it, the chat is `display:none` (0 px) and its textarea cannot take focus.
  - Same harness, other observations: the profile scrolls with the document. Closing returns page scroll to 0 and the chat to top 0. The same textarea keeps its draft, and the composer is within the viewport.
  - The profile endpoint was not served by that fixture; profile content and a physical device were not exercised.
- **Viewport while concealed.** `useChatViewport` is suspended while hidden. Hidden-timeline scroll events cannot flip history reading to at-bottom.
- **Terminal evidence.** It is no longer derived from a terminal sample whose consolidated metadata contradicts it.
- **Visual Review save.** The saved-text acknowledgement is recorded only when `VisualSession` actually starts the save. Its measured footprint is dropped on a width or orientation change.


Outstanding, prioritized for later batches. These references come from a source-only audit, not from reproduction:

- Nested setup Home (DRAFT/INACTIVE):
  - First Chat, Activity, Visual Review and Scheduling render inline inside `.profile-setup`, without the chat layout (`Onboarding.tsx` nested `<Home>`, `App.tsx` chat-layout gating).
  - A failed background `/me/home` read on resume unmounts the nested Home. This behaviour is currently asserted by `Onboarding.test.tsx`, so it needs a product decision.
- The contact invitation remounts and re-fetches on each Home return, and appears after scroll restoration (`ContactInvitation.tsx`, `Home.tsx` `showsSummary`).
- Contacts replaces the section with a skeleton after a delete or a failed write (`Contacts.tsx` `install(null)`).
- A profile text save performs a serial reconcile, including a photo re-read (`Onboarding.tsx` reconcile with `verifyWrite`).
- Focus is lost when "Guardar cambios" becomes disabled (`ProfileForm.tsx`), and when the audio composer switches modes (`AudioComposer.tsx`).

## Chat delivery queue, dialog transitions and scoped stability (W3, W2 13–16, W4)

Web base `5690187`. Android `83e4ef7` and Backend `3586336` (deployed `8658ade`) are read-only references. Policy: [frontend-architecture](frontend-architecture.md#chat-delivery-queue). Evidence: [runtime-refinements](runtime-refinements.md#chat-delivery-queue-and-w2w4-refinements-w3). All validation is JSDOM plus synthetic builds; nothing here was verified on a physical device.

| Feature (Android reference) | Expected behavior | Web implementation | Status | Validation |
| --- | --- | --- | --- | --- |
| Message sending (`ChatAudioComposer.kt` `sendingMessage`, `ChatAudioSession.kt`, `ChatRepository.kt` `clientMessageId`) | Stable UUID per message; replay-safe; no duplicate bubble | `deliveryQueue.ts`, `ChatSession.ts`, `SecondChatSession.ts`, `OutgoingMessage.tsx` | COMPLETE for UUID, replay and confirmation. Intentional difference: Android blocks the composer while sending; Web queues (bounded FIFO, serialized POSTs) as W3 requires. | `ChatSession.delivery.test.ts`, `SecondChatSession.delivery.test.ts`, `deliveryQueue.test.ts`, existing session suites |
| Audio direct send / preview (`ChatAudioRecorderController.kt`) | Recording bytes immutable; ordered after earlier sends | `AudioComposer.tsx` reservation (`reserveAudio`), `audioReservation.ts` explicit outcomes and 15 s preparation bound, backpressure copy | COMPLETE (simulated); local capacity limits and the preparation bound are Web-specific | `AudioComposer.test.tsx`, both delivery suites |
| Failure and retry rows | Retry same UUID after reconciliation; no silent loss | Per-row Reintentar, Editar borrador (own reply only), Descartar/Cancelar envío; sticky uncertainty across attempts | COMPLETE (simulated). Web-specific: failed text is no longer restored into the composer automatically; an ambiguous intent is never edited or discarded | `FirstChat.test.tsx`, `textSend.test.tsx`, `SecondChat.review.test.tsx`, both delivery suites |
| Pair block during delivery (`USER_PAIR_BLOCKED`) | No further ordinary sends after revocation; safety stays available | `revoked` fence and `retireRevoked()` in both sessions | COMPLETE (simulated). Web-specific: queued intents are retired with a counted notice (Android has no queue) | both delivery suites |
| Audio quota (`audioPolicy.remainingMessages`) | No audio beyond quota | `AudioConsumption`, `session.audioPolicy` | COMPLETE (simulated); server remains authoritative | both delivery suites, `deliveryQueue.test.ts` |
| HEART (`ChatMessageActionHandler.kt`) | Irreversible; one per target | Per-target lane, limit 4, no reconciliation read, per-target retry heart | COMPLETE (simulated) | `ChatSession.test.ts`, `ChatSession.delivery.test.ts`, `SecondChatSession.test.ts` |
| Completion request dialog (`SecondChatPanels.kt`) | No duplicated intermediate frame; failures in dialog | Dialog visibility derived from authoritative state | COMPLETE (simulated; paint timing not physically verified) | `SecondChat.transitions.test.tsx` |
| Safety dialog close | No flash; late verification ignored | Layout-effect Home return; dialog-scoped error dismissal | PARTIAL: frame-level absence is unverified without a browser | `SecondChat.transitions.test.tsx`, `SecondChat.test.tsx` |
| Leave warnings after auto Home return | No warning on authoritative transitions; drafts and pending delivery protected | Terminal-aware `confirmLeave` / `beforeunload` | COMPLETE (simulated); the original Chrome report was not reproduced | `SecondChat.transitions.test.tsx`, `SecondChat.contract.test.tsx` |
| Expired mutual completion | Non-blocking; Backend times out on the next message | `secondContracts.ts` `expiredCompletion`; responder actions withdrawn | COMPLETE for deployed and upcoming Backend | `secondContracts.test.ts`, `SecondChat.refinements.test.tsx`, `SecondChatSession.test.ts` |
| Contact invitation / Contacts | Confirmed content kept during revalidation; dismissal is final | `invitationVisibility.ts` (dismissal precedence), `Contacts.tsx` reconciliation | COMPLETE for invitation remount, dismissal and failed writes. PARTIAL: a successful delete still shows the skeleton (content obsolete). | `invitation.test.tsx`, `contacts.test.tsx` |
| Affinities return | No redundant read | `useAffinityQuestionnaire.ts` return reuse | COMPLETE (3 → 2 reads per path) | `Home.test.tsx` |
| Profile save focus | Focus kept after save | `ProfileForm.tsx` | COMPLETE (simulated) | `ProfileForm.test.tsx` |

Outstanding: nested DRAFT Home chat layout, serial post-save verification, profile-creation remount and Contacts `pagehide` reset (see runtime-refinements). These supersede the corresponding W2 outstanding entries for the invitation, the Contacts write-error skeleton and the "Guardar cambios" focus loss. The audio composer mode-switch focus entry remains open.

## Chat composer focus during ordinary interactions (M9 — BUG-06)

Web base `e3da10a`; Android `83e4ef7` is read-only. Audited [ChatScreen](../../reals-app/app/src/main/java/com/reals/app/ui/chat/ChatScreen.kt) (IME padding only), [ChatChrome](../../reals-app/app/src/main/java/com/reals/app/ui/chat/ChatChrome.kt) (`MessageList` tap only resets text selection, reply drag via `detectHorizontalDragGestures`), `ChatAudioComposer.kt`/`ChatAudioSession.kt` (playback controls) and [SecondChatPanels](../../reals-app/app/src/main/java/com/reals/app/ui/chat/SecondChatPanels.kt) (`SecondChatResolutionPanel` decisions; `SecondChatDialogs` `AlertDialog` dismissed before the request is sent). The chat UI has no `clearFocus`, `FocusRequester` or keyboard-controller call, so message gestures, playback and decisions leave the text field and IME alone. The reviewed `SecondChatCompletionOverflowPresentationTest.kt`, `MutualCompletionCoachmarkStateTest.kt` and `ChatAudioPlaybackControllerTest.kt` assert no focus/IME behavior. Android informs the expected outcome; it does not prove what a browser modal can do.

Root cause (INFERRED from source and the browser focus model; not reproduced on a physical device): a touch tap dispatches a compatibility `mousedown` whose default action moves focus to a tapped button or clears it on non-focusable content. That blurs the draft and Android Chrome retracts the keyboard. Message bodies, the request panel, MessageAudio's play control and the Second Chat decision buttons lacked the existing `preserveTextDraftFocus` protection. No source path lets an incoming request or status update move focus by itself (CONFIRMED by test).

| Behavior | Web focus policy and implementation | Status | Validation |
| --- | --- | --- | --- |
| Ordinary message taps, both chats | `useTapDraftFocus(draft)` ([ChatControls](../src/chat/ChatControls.tsx)) on each `.chat-timeline`. It cancels only the compatibility `mousedown` of a primary *touch* tap, and only while that chat's own textarea is focused. It never focuses. Mouse, pen, secondary buttons, native fields (the seek range) and a tap that would clear a visible selection inside the timeline stay native. No `pointerdown`/`touchstart` cancellation and no document listener. | MISSING → COMPLETE (simulated) | `composerFocus.test.tsx`, `FirstChat.test.tsx` |
| Swipe, scroll, selection, hearts, citations, keyboard | ReplySwipe capture and arbitration, `pan-y`, pinch, Shift-drag, double-click quote and long-press selection are unchanged; heart and citation clicks still fire; keyboard activation dispatches no `mousedown`. | COMPLETE (simulated) | `composerFocus.test.tsx`, `ReplySwipe.test.tsx`, `ReplyQuote.test.tsx` |
| Audio playback | Both timelines pass their draft ref to [MessageAudio](../src/chat/MessageAudio.tsx). Play, pause, cancel loading, replay and retry keep that draft's focus for touch and mouse. The recording preview passes none. Media ownership, renewal, retry and the native seek range are unchanged. | MISSING → COMPLETE (simulated); seek **PLATFORM-LIMITED** | `MessageAudio.test.tsx`, `FirstChat.test.tsx` |
| Second Chat incoming request and decisions | The same textarea, draft and focus are kept. Panel taps (`useTapDraftFocus`) and “Finalizar el chat”/“Seguir conversando” (`preserveTextDraftFocus`) keep a focused draft and never focus an unfocused one. | PARTIAL → COMPLETE (simulated) | `composerFocus.test.tsx` |
| Second Chat completion dialog | Native `showModal()` containment is unchanged, and the keyboard may retract while it is open. Focus returns once to the draft, and only in two cases: the user's own Cancelar/Escape, or the authoritative acknowledgement of this user's own submitted request with no failure recorded. All of these must also hold: the draft owned focus when the dialog opened; the document is visible; it is the same connected, enabled textarea of the same chat; the chat is still active, writable and visible (no profile, no Home return); and focus sits on `body`. An unsolicited withdrawal (polling, a partner request, a cooldown or deadline), a failed, ambiguous or obsolete action, a terminal transition, unmount and identity replacement never restore. The policy covers completion only: the inactivity claim entry does not keep composer focus, so its dialog keeps native focus behavior. This restores the native dialog's return focus, which is lost because React detaches the element before the effect calls `close()`. Android closes before sending; Web keeps the existing pending dialog. | PARTIAL → COMPLETE (simulated) | `composerFocus.test.tsx`, `SecondChat.transitions.test.tsx` |
| First Chat pause | Unchanged. An exit request hides ordinary composition and focuses “Conversación pausada”; the hidden draft is never refocused. | COMPLETE (unchanged) | `FirstChat.test.tsx` |

Validation: `npm run test:focused -- src/chat/composerFocus.test.tsx src/chat/MessageAudio.test.tsx src/chat/ReplySwipe.test.tsx src/chat/ReplyQuote.test.tsx src/chat/FirstChat.test.tsx src/chat/SecondChat.refinements.test.tsx src/chat/SecondChat.test.tsx src/chat/SecondChat.review.test.tsx src/chat/SecondChat.transitions.test.tsx src/chat/AudioComposer.test.tsx`: **255/255** in 10 files. `npm run typecheck` and `npm run check:architecture` (124 modules, 0 runtime cycles) passed. With the production changes disabled, 5 of the new focus tests fail. Review follow-up: `npm run test:focused -- src/chat/composerFocus.test.tsx src/chat/SecondChat.transitions.test.tsx` passed **28/28**. Unsolicited withdrawal, another-outcome, ambiguous-failure and hidden-document regressions fail without the intent and visibility gates. JSDOM proves cancelled defaults and DOM focus, not native IME behavior.

Limitations and pending QA:

- **Seek range.** Touching it still transfers focus natively and may close the keyboard. It is not intercepted, to keep Blink's slider touch, drag and keyboard behavior.
- **Not covered.** Pen taps; desktop mouse clicks, which still blur so text selection keeps working (no virtual keyboard); and controls outside the timeline and request panel, such as “Ver mensajes nuevos”.
- **Optional browser check.** `node tools/mobile-chat-browser.mjs --url=<local Vite> --focus-taps` uses CDP touch in Chromium emulation. It was not executed.
- **Physical QA.** Android Chrome and iOS Safari remain pending, keyboard open and closed: bubble taps, audio play/pause/replay/retry, request panel and both decisions, completion dialog cancel/submit/failure, long-press selection, swipe-to-reply and scrolling.

M10 overlap (UNVERIFIED hypothesis; not implemented): Android Back can hide the keyboard while the textarea keeps DOM focus, and DOM focus cannot observe IME visibility. This change, like ChatMenu's separate `activeDraft` handling, keys off DOM focus. Preservation never calls `focus()`. Two places may still show the keyboard in that state: a tap that keeps an editable element focused (if Chromium reshows the IME after such a tap) and the one dialog return-focus call. The landscape menu-opening report may share that root. ChatMenu is unchanged here.

## Chat overflow menu in landscape (M10 — BUG-05)

Web base `8752984`; Android `83e4ef7` is read-only. Audited [ChatChrome](../../reals-app/app/src/main/java/com/reals/app/ui/chat/ChatChrome.kt) `ChatOverflowMenu`: an `IconButton` opens a Material3 `DropdownMenu`. Because that popup is focusable by default, opening the menu takes window focus from the text field, and the IME is expected to hide while the menu is open (INFERRED from Material3 defaults; not observed on a device). The manifest uses `adjustResize` and the activity does not lock orientation. Android has no orientation-specific menu behavior.

Reported defect: in landscape on physical Android Chrome, tapping the overflow menu opens the virtual keyboard. Established: ChatMenu decides from DOM focus alone, and when the composer is focused it cancels the trigger's `pointerdown`/`mousedown` focus transfer, so the composer keeps DOM focus while the menu is open. ChatMenu never calls `focus()` on the composer. Hypothesis (UNVERIFIED): Android can hide the IME while the textarea keeps DOM focus, and Chrome reshows it during the landscape interaction because the editable element is still focused. The exact event sequence has not been reproduced.

| Behavior | Web policy and implementation | Status | Validation |
| --- | --- | --- | --- |
| Portrait touch, both chats | Unchanged M9 policy: an already focused composer keeps focus and an unfocused composer is never focused. | COMPLETE (unchanged, simulated) | `chatMenuFocus.test.tsx`, `composerFocus.test.tsx` |
| Landscape touch, both chats (shared [ChatMenu](../src/chat/ChatControls.tsx)) | A primary *touch* press with `screen.orientation.type` = `landscape-*` and a coarse primary pointer does not cancel the trigger's focus transfer. On open, the first enabled item, or the trigger if every item is disabled, takes focus with one explicit call. Escape, closing and choosing an action return focus to the trigger, never to the composer. The textarea, draft, reply selection, history and session are kept, and the user resumes by tapping the textarea. If the keyboard was open, dismissing it is an intended landscape trade-off that matches Android's focusable popup. | MISSING → COMPLETE (simulated) | `chatMenuFocus.test.tsx`, `FirstChat.test.tsx` |
| Orientation and input detection | Uses the Screen Orientation API, read only at press time. It does not use viewport size, the CSS `orientation` query, `data-compact-viewport`, the user agent, timers, or rotation listeners, so rotating never blurs the composer. Without the API, without `matchMedia`, or with a fine primary pointer (a touch-capable desktop), the menu keeps the portrait policy. Mouse, pen, keyboard and a cancelled touch are unchanged. | COMPLETE (simulated) | `chatMenuFocus.test.tsx` |
| M9 completion dialog | No M9 change. In landscape the composer no longer owns focus when the dialog opens, so M9's existing ownership guard never records it. Cancelar, Escape and the reconciled own request do not refocus the composer. Portrait M9 tests are unchanged. | COMPLETE (simulated) | `chatMenuFocus.test.tsx`, `composerFocus.test.tsx` |
| Menu geometry | `.chat-menu` is already capped at 60% of `--chat-viewport` and scrolls inside the menu. No clipping defect was established, so CSS is unchanged. | Unchanged; physical check pending | Source review only |

Validation: `npm run test:focused -- src/chat/chatMenuFocus.test.tsx src/chat/composerFocus.test.tsx src/chat/FirstChat.test.tsx src/chat/SecondChat.test.tsx src/chat/SecondChat.profile.test.tsx src/chat/SecondChat.profileSurface.test.tsx src/chat/SecondChat.refinements.test.tsx src/chat/SecondChat.transitions.test.tsx --maxWorkers=2` passed **168/168** in 8 files. `npm run typecheck` passed. With the original ChatMenu restored, 7 of the 14 new menu tests fail: all landscape paths. The portrait, fallback and desktop tests pass either way. JSDOM covers cancelled defaults and DOM focus only. Native button focus is applied by hand in the tests, and IME visibility cannot be observed.

Limitations and pending QA:

- **Browsers without the Screen Orientation API** keep the portrait policy, so the defect could persist there. iOS Safari before 16.4 is the main case.
- **Not executed.** No Chromium CDP landscape scenario was added or run. `tools/mobile-chat-browser.mjs` classifies a mobile layout by viewport width, so a landscape run needs explicit mobile emulation and a `screenOrientation` override.
- **Physical QA (Android Chrome, deployed DEV).** Run each step in both chats.
  1. Landscape with the keyboard hidden by Back while the composer stays focused: tap ⋮; the keyboard must stay closed. Then close by tapping ⋮ again, by Escape (with a hardware keyboard) and by tapping outside; no path may reopen it.
  2. Landscape with the keyboard open: tap ⋮; the keyboard is expected to close. Choose each action (Ver perfil, Finalizar de común acuerdo with Cancelar and with Enviar, Reportar por seguridad, Bloquear) and confirm the keyboard does not return. Confirm the draft and reply survive, and that tapping the textarea resumes typing.
  3. Portrait regression: with the keyboard open, ⋮ keeps it open and M9 completion Cancelar returns focus. With the keyboard closed, ⋮ never opens it.
  4. Rotate while typing without touching the menu; the composer stays focused.
  5. Landscape menu geometry: with every action visible, all are reachable.
