# Frontend dependency guard

Run `npm run check:architecture` locally. CI runs it after `npm ci`, before
typecheck, the full Vitest suite (`--maxWorkers=2`) and build. There are no added
packages: the script uses Vite 8's public `parseSync` API on Node 24.

`tools/check-cycles.mjs` follows production modules from `src/main.tsx`, including
literal dynamic imports, relative imports, directory indexes and re-exports.
Tests and fixtures outside that graph are excluded. All runtime cycles, including
self-imports and cycles through lazy chunks, are prohibited; there is no allowlist.
Diagnostics print the source paths in each detected cycle and exit nonzero.

Explicit `import type`, `export type` and type queries create no runtime edge.
Mixed imports remain edges. With this project's `verbatimModuleSyntax`, even
`import { type T } from './module'` retains module side effects as `import {}`;
use `import type { T }` to erase the dependency entirely. Comments and strings
are parsed as syntax, never searched with an import regex.

The resolver reflects today's relative-import architecture, not a general-purpose
TypeScript resolver. Packages and non-code assets are outside the graph. Unresolved
relative code imports, parse failures, known source-alias prefixes and nonliteral
dynamic imports fail closed. If adding aliases, glob imports, workers, additional
entry points or new source extensions, extend the checker and its fixture tests
alongside that change. No feature-boundary framework is imposed.

## Home / Onboarding composition

Previously `Home -> Onboarding -> Home` was the only detected production runtime
cycle. `App` and `Home` now pass the existing stable `Home` function to Onboarding
as a required component prop. Onboarding's reverse import is type-only. This
preserves the same JSX positions, keys, hidden retained subtrees and callbacks,
without wrapping components, asynchronous loading or new state owners. Do not
pass an inline component function: changing its identity would remount nested Home.

The remaining feature edges connect actual UI composition (Home to chat/account,
chat to audio, Onboarding to profile fields/questions). No other runtime cycles or
concrete misplaced responsibilities warranted changes. Admin lazy imports and
authentication initialization remain intact. Additional screen splitting was not
needed for this refactor.

| Lifecycle / mutation path reviewed | Preserved invariant |
| --- | --- |
| App selects Home or setup; Admin covers regular UI | Same ownership, visibility and session controller; no new mount boundary or auth timing change. |
| Home opens/closes profile or preferences | The same retained Onboarding instance owns forms, crops, dirty reporting and navigation locks. |
| Setup embeds Home for existing interactions or activated profile | The supplied component is the original Home function; same history delegation, active-chat state and suppression/reconciliation. |
| Profile/photo/legal writes, retries and response installation | Existing serialized `run`, abort ownership, authoritative reconciliation and uncertain-write blocking are unchanged. No mutation path added. |
| Background/resume, stale responses, sign-out | Existing effect cleanup and controller/resource ownership are unchanged; no new asynchronous callback or response installer. |
| Browser Back/Forward, focus, account navigation | Existing navigation object, callbacks, guards and DOM structure remain unchanged. |

Validation and the limited Android comparison are recorded in the existing
[parity matrix](android-parity-matrix.md). Existing broader parity gaps remain
outside this maintenance task.

## Web activity notifications

`ReadySession` owns one coordinator under the authenticated account/profile key
and the existing tab gate. `useHome` forwards successful validated Home
installations and Scheduling forwards its existing validated reconciliation
after rendering. The coordinator owns the unread projection, the tab title and
favicon, and two read-only endpoints through `SessionController`. Its responses
have no path to operational Home, matchmaking, restoration, navigation, or
screen errors. The existing five-second foreground Home status poll remains in
place. It remembers previously advertised boundaries even if another device
clears or advances the shared marker. A successful full Home read retires
boundaries through the triggering status's server time. The full read reuses
that status sample, so a marker-triggered reconciliation adds no status GET.

| Context | Additional polling |
| --- | --- |
| Visible Home, Activity, or searching | Zero. Use the operational Home projection. |
| Hidden queue | One status GET per 10 seconds. |
| Hidden ordinary activity or management/interaction surfaces outside Home | One status GET per 30 seconds. |
| Otherwise eligible within five minutes of a known second chat or during its entry window | One status GET per 10 seconds. |
| Active chat, Administration, all Web categories disabled, restricted/signed-out session, non-owning tab, or setup with no Home | Zero. |

### Home pull-to-refresh

`home/PullToRefresh.tsx` is an application-owned gesture for the Home overview and Activity surfaces. `Home.tsx` enables it only while Home is the settled foreground surface: no open chat, startup, restoration, busy/blocked mutation, ordinary-return read, queue/search phase or First Chat preparation. While enabled it adds `home-pull-refresh` (`overscroll-behavior-y: contain`) to the document root and registers document touch listeners. `touchmove` is non-passive and calls `preventDefault` only after a single-finger downward pull starts at the document top, outside editable fields, dialogs and scrolled nested content. Horizontal, upward, multitouch and cancelled gestures are ignored. Disable or unmount removes the class, the listeners and the indicator, and ignores any late completion.

Release past the threshold calls `useHome().pullRefresh()`. It runs the ordinary polling read: a status GET, plus the conditional snapshot only when status changed or a boundary is due. A pull during an in-flight poll awaits that read and adds no request. A second gesture while refreshing is coalesced. Mutation ownership, a hidden or inactive Home, and account replacement refuse the pull or discard its result. The five-second cadence is unchanged. Failures use the existing Home error and Retry; the indicator always clears. The gesture never reloads the page or restarts authentication, and Home keeps the same DOM, focus and scroll.

Browser limits (UNVERIFIED on physical devices): Chrome Android honors `overscroll-behavior` and cancelable `touchmove`, so its native reload should be suppressed during a committed pull. Installed PWAs have no native reload gesture, so the app gesture is the only refresh. iOS Safari has no native pull-to-reload in ordinary tabs and may rubber-band before the document reports top scroll. The gesture still works at top scroll, but the bounce may be visible. Mouse and keyboard users keep the existing Retry and foreground refresh.

### Chat feedback and composer stability

| Concern | Policy |
| --- | --- |
| Connection recovery | `RecoveryButton` reads "Reintentar", then "Reconectando…" (`aria-busy`, disabled) while the session's single recovery read runs. An explicit attempt probes the network even when the browser reports offline; if the browser is still offline, the offline copy returns. Overlapping clicks are ignored. A failed attempt keeps the error and success clears it. Automatic polling and online/foreground recovery are unchanged; there is no new retry scheduler. |
| Uncertain delivery | `DeliveryRetryButton` ("Reintentar", accessible name "Reintentar envío") acts on the failed or uncertain head of the [delivery queue](#chat-delivery-queue). It first aborts any stale read and performs a fresh reconciliation read. While that read runs the row shows "Verificando el envío…" and the button "Reintentando…". If the read finds the committed message, it is installed without a resend. Otherwise the same intent (same clientMessageId, content and reply) is requeued once, and only while eligibility still allows it. Both chats share this behavior. |
| Second Chat loading | `SecondChatLoading` (header plus one status) covers explicit entry, restoration and initial preparation only. After the view has presented, polls, recovery, Join and lifecycle reconciliation keep the chat chrome. Readable but unverified history shows an inline "Cargando la conversación…". Initial failures replace the loader with an error and Retry. |
| Temporary write gates | An elapsed partner-inactivity claim, no-show claim or inactivity window keeps the Second Chat composer, draft, reply and focus mounted. Every send path is disabled: Enter, submit, the send button, a new recording and retry. A recording in progress is retained as unverified. A concise status appears unless the request panel already explains the wait. Terminal state, expiry, withdrawal and retention still retire content. A persisted PENDING `MUTUAL_COMPLETION` past `expiresAt` is not a gate: deployed and upcoming Backend accept the next message and time the request out, so writing stays enabled, the accept/reject actions are withdrawn and the panel reads "La solicitud venció. Pueden seguir conversando." No outcome is synthesized. |
| Completion coachmark | Acknowledgement is stored per account under `reals.second-chat.completion-coachmark.v1.<account>` as at most 32 chat IDs, with no content. Unavailable storage falls back to page-lifetime memory, bounded the same way (at most 32 chat IDs per account, at most 8 accounts, least recent dropped). Like the First Chat guidance preference, it is not cleared on sign-out, and other accounts never read it. The cooldown restriction still hides the proposal; the cooldown notice is not shown. |
| Audio durations | `audioDuration.ts` formats encoded-media seconds rounded up (1 ms tolerance), with 0:00 for missing or invalid metadata. Sent messages, reply quotes and the draft preview use it; the preview uses the shared `MessageAudio` player with no renewal instead of native controls. Loaded metadata can correct the label. The recording timer remains elapsed time. |

| Audio playback retirement | `stopAudioWithin(container)` stops every `MessageAudio` inside a container and cancels its pending play intent, including one waiting for a load or a signed-URL renewal. Recording start, draft-preview retirement and opening the Second Chat partner profile use it. A plain DOM `pause` while loading is not a cancellation, because Chrome pauses loading media before reporting an expired URL. |
| Delivery retry after a failed poll | An explicit full read (delivery retry, audio renewal) that waits for an older in-flight poll still performs exactly one fresh reconciliation read when that poll fails. The same UUID is resent only if the fresh read leaves it unconfirmed and writable. |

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

## Second Chat terminal return and Home transitions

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

## Second Chat partner profile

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

## Initial presentation

`OperationalApp` scopes `StartupBoundary` to a single operational mount. The
boundary owns visibility only. Firebase and the session controller select the
session state, the legal gate authorizes entry, and Home, Onboarding and the chat
sessions report when their destination or actionable error can be shown. The
boundary releases before paint for the current authentication attempt. Explicit authentication and replacement identities advance its generation. A completion from an older generation cannot reveal a newer destination. After 30 seconds, authenticated bootstrap and destination loading can offer sign-out. Pending Firebase operations cannot be cancelled by this control. Ordinary startup presents the brand and progress indicator.
Account and actionable recovery screens own sign-out. Tab ownership uses the same presentation for acquisition before the
operational tree exists, with explicit contention and failure feedback.

See [startup and Home return](navigation-flicker.md#startup-and-home-return)
for the backend read ordering, mutation review and measurements. Automatic First Chat entry mounts one session while the search presentation is visible. The chat renders its timeline only after metadata, messages and exit requests are installed together. A failed read returns retry controls to the search surface. The queue cancellation handler is retired when the authoritative queue ends.

On eligible ticks, pending costs at most one additional GET when a version
changes, an advertised or known activity boundary is crossed, recovery is due,
or the last projection is about two minutes old. Pending has an independent
parser and does not clear the shared dirty flag. The coordinator remembers a
future refresh marker across status reads so another device consuming it does
not erase the local wake-up. Mode transitions reuse the recent check time,
operational reads and scheduling writes preempt complementary reads, and
eligible resume checks status promptly. Transient failures preserve the usable
projection and respect Retry-After when supplied.

| Installation or mutation path | Invariant |
| --- | --- |
| Initial/reloaded projection | A new account/browser establishes a seen baseline. Each re-enabled category independently treats its first fresh projection as seen, including an empty baseline. A reload retains an outstanding baseline and any still-relevant unread IDs from other categories. |
| Operational and complementary success | Validated records and projection are reconciled together. Complementary reads install only into the notification model. A scheduling projection without a Home version preserves the last observed version and yields to a newer projection. |
| Activity replacement, expiry or invalidation | At most one supported stage per match. Authoritative absence or replacement removes old records. A projected second-chat availability stage with eligible attendance can show immediately even if the preceding status predates the start. Known deadlines may hide indicators and prompt reads. They cannot authorize entry or change the business lifecycle. |
| Presentation | Each loaded destination acknowledges its own enabled ID while the document and surface are visible. Appointment cards acknowledge when their appointment text intersects the viewport. A successful local confirmation acknowledges before its Home reconciliation feeds notifications. |
| Hidden/foreground transitions, failed or obsolete reads | Resume preserves mounted DOM, selection, focus, scroll and drafts. One complementary read is owned at a time. Aborted, late, malformed and failed replies cannot clear good state. Automatic first-chat opening still uses operational Home and requires a visible document. |
| Disable, sign-out, restricted session, identity or ownership replacement | Disabling removes only that category's unread records and presentation receipts. Disabling the last category retires supplemental polling. Session teardown aborts owned work and restores the original title and icon attributes. SessionController retains App Check, authentication and tab ownership checks. |

Storage uses `reals:web-notifications:v2:<accountId>` per browser origin. It
holds the five Web switches, categories awaiting baseline, up to 100 current
IDs with seen bits, and up to 100 short-lived presentation receipts. The v1
master switch migrates to the same value for all five categories, preserving
valid enabled history. v2 is written on the next change or reconciliation and
takes precedence thereafter. A storage failure keeps the owning session's
in-memory data and the settings page explains that changes are session-only.
The settings page has only Web switches. The native Android client continues
to own the existing server-backed push preferences.

The timer targets are best effort. Hidden documents can be throttled, frozen or
discarded, and a closed PWA cannot run this coordinator. Favicon updates use the
existing 32px PNG and Canvas. Image decoding or deployment CSP can prevent
the dynamic icon while the title still updates. The installed PWA icon uses
the existing manifest. See the [Android comparison and test limits](android-parity-matrix.md#web-activity-notifications).


## Shared contacts

Ordinary Account navigation owns Contactos. Only an active profile gets the entry. The optional Home invitation mounts after the ordinary summary is ready, with no active interaction, and only reads owner status when a provider is configured and usable. An account-scoped dismissal suppresses the invitation. Contact participation has no effect on onboarding or queue admission.

The management screen loads telephone metadata on demand. Reals initially selects every eligible unique E.164 number returned by either provider. The active owner's profile country supplies the initial national dialing region. International numbers retain their country. Users can adjust the region, select or deselect all, and review excluded entries. Duplicate aliases share one checkbox with the first nonempty name in provider order. Separate numbers remain individually selectable even when names match. Confirmation requires at least one telephone. Erasure has its own confirmed action. Backend normalization and the confirmed distinct count remain authoritative.

Owner requests use SessionController, App Check and the existing private transport. Consent, full selection and selection additions are the exact PUT routes that accept the revision header. A synchronized owner can add or replace. Initial import and required resynchronization use full selection. The review contains only the current provider batch. The additions endpoint atomically merges that batch and reports how many phones were added and the resulting total. The UI shows those counts in the confirmed result. Owner status supplies the synchronization timestamp and the current distinct phone count. Contacts displays the count for synchronized selections, including an explicitly empty set. During rollout, a response omitting the count leaves it undisplayed. Both import responses must agree with their nested status count when supplied. The import body contains unique selected E.164 strings. Contact identities, tokens and numbers live only in the active operation. Review [ownership](runtime-refinements.md#contact-operation-ownership), [release configuration](deployment.md#shared-contact-providers) and the [owner contract](../../reals-backend/docs/commons/api.md).

### Confirmed chat text sends

The message transaction can replay a committed clientMessageId before checking mutable eligibility. The POST alone cannot authorize another send. Both sessions capture the history cursor before the write, install the validated acknowledgement, then read authoritative participant state. The composer uses the session's current text eligibility for click, touch and Enter. Each draft edit advances a revision, and each selected reply is an object owned by its submission.

| Session path | Requests and installation |
| --- | --- |
| First Chat, initialized text | POST, then match, First Chat snapshot, exit requests and participant history concurrently. Validate the original account, match, chat and counterpart. Install the current lifecycle, exits and server clock together. Shared contacts require current foreground and media checks. |
| Second Chat, initialized text | POST, then attendance/lifecycle status, then history. Reuse the validated chat-to-connection/match binding only for the same readable chat. Replacement and terminal chats take the general metadata path. |
| Composer during delivery | Superseded by the [delivery queue](#chat-delivery-queue): the composer never waits for a send. Reconciliation runs once after the queue drains. Lifecycle actions keep the general busy guard. |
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

Deferred technical debt: a bounded in-memory FIFO for text could accept a limited number of drafts, each with its own immutable reply and clientMessageId, while issuing one HTTP write at a time. It needs explicit handling for ambiguous delivery, user-visible recovery and retirement on terminal lifecycle or owner change. The current implementation retains only the submitted mutation.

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
| Platform difference | Android gates the composer with a single `sendingMessage` flag (`ChatAudioComposer.kt`, `ChatAudioSession.kt`). Web deliberately queues, as the W3 requirement asks. Visible states and copy follow Android wherever an equivalent exists. |
