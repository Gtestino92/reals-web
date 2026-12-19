# First Chat runtime reference

Current ownership, invariants, deliberate limits and the outstanding two-user protocol for First Chat. Android parity status per behavior lives in the [parity matrix](android-parity-matrix.md); the message delivery queue, confirmed-send request graph and chat feedback policy live in [frontend architecture](frontend-architecture.md#chat-delivery-queue). Backend contracts: [API](../../reals-backend/docs/commons/api.md) and [ChatStatus lifecycle and terminal precedence](../../reals-backend/docs/commons/state-machine.md#chatstatus).

## Ownership

- `Home.tsx` opens authoritative `pendingActions/FIRST_CHAT` items using their match and chat IDs and owns automatic entry, manual-return suppression and stale-projection suppression. Opening unmounts `HomeOverview/useHome`; Activity can explicitly reopen a conversation. Reload rediscovers pending chat through authenticated Home bootstrap; messages, drafts, routes and media URLs are never stored.
- `ChatSession.ts` owns each chat's requests and immutable snapshots: participant-validated match, First Chat, messages and exit requests. All writes use the authenticated `SessionController.request`.
- `FirstChat.tsx` owns display, composer and polling lifetime. `AudioComposer` owns microphone resources; `MessageAudio` owns playback.
- `SessionApp` selects a dedicated chat shell while Home reports an active conversation; terminal closure restores the normal authenticated shell. The chat uses the viewport height, an independently scrolling timeline, a 1280px maximum application width and a 560px bubble reading limit.

## Invariants and mutation review

| Path | Invariant / response installation | Failure, race and cleanup |
| --- | --- | --- |
| Home → chat / reload / Activity | IDs originate from Home; match membership, partner, match/chat ownership and FIRST_CHAT type are checked before installation | Home poller unmounts; manual return suppresses only automatic reopening of that chat for the account/profile mount; auth/profile changes unmount the owner |
| Initial load / poll / resume | Match, chat, messages, exits and measured server offset install together; order uses server `(sentAt,id)` | Single read lane, abort on mutation/disposal, generation checks reject obsolete results. A 30-second initial-read deadline retires the read generation and allows retry without ending the conversation |
| Text / reply / audio delivery | One logical UUID and immutable payload (1000 UTF-16 units, backend plain-text rules); audio Blob bytes retained for same-ID retry | Owned by the [delivery queue](frontend-architecture.md#chat-delivery-queue): no automatic resend, explicit retry only after a fresh reconciliation read |
| HEART | Incoming latest block only; no remove/toggle | Only a validated HEART on the requested participant message enters history; merge preserves an irreversible HEART when stale metadata omits it. Reactions never extend deadlines |
| Guidance | Only authoritative `canRequestNext`, requested/completed flags and immutable instance ID | No locally computed participation score; legacy null guidance allowed. A validated POST response installs before reconciliation |
| Decisions | Active match/chat, own decision pending, no mutual exit, advisory deadline not elapsed | Backend validates early approval and participation. Partner approval switches to decision-only; own submitted decision returns Home silently, as Android does |
| Rejection / report / block | Ordinary rejection uses chat-decision (backend resolves it as unilateral cancellation or mismatch). Report/block stay available in decision-only | Failed report keeps dialog details; success returns Home with explicit feedback; no invented moderation outcome |
| Expiry / inactivity | Local countdown locks stale ordinary controls but never creates a terminal status | Validated absolute expiry returns Home with provisional suppression. An elapsed inactivity estimate requires a fresh server read because the counterpart can extend it. Decision-only ignores inactivity |
| Accepted write / failed follow-up read | A canonical success cannot become an uncertain send | Explicit "action confirmed, update failed" error; refresh reads, never repeats the mutation |
| Back / draft / navigation | Back keeps the mounted chat, never calls cancellation or adds history entries | `beforeunload` protection for active drafts and pending delivery; a retired or ended session is never questioned. Terminal navigation retires the draft and session immediately |
| Background / identity | No signed URLs or sensitive payloads in storage or logs | Recording stops on background/unmount/policy lock; late permission tracks stop; timers, listeners and object URLs released |
| Favorite-song disclosure (CHAT-MUSIC-01B) | Only the chat GET grants `favoriteSong`; a guidance POST acknowledgement or local progression never does. Shown only while the latest snapshot is ordinary (no pending exit, decision-only or expiry), readable and owned by the current account | A current chat GET that omits or replaces the song withdraws it immediately, before the message and exit reads; a new or replacement song appears only with the completed foreground snapshot. Pagehide, session disposal and confirmed restriction drop the retained metadata. A background, restricted or pre-pagehide read may keep the same song but never grants, replaces or restores one; obsolete reads are rejected by serial. Removal, replacement, access loss or a failed read unmounts it, and it returns collapsed. Only the dismissal marker is stored |
| Menu / dialogs | Local open state only | Arrow/Home/End navigation, Escape restores focus, Tab/outside dismissal; confirmations use a modal dialog |

Polling runs every five seconds while visible, plus resume/online reconciliation. It alternates the newest-message cursor with Android's two-sender-run reaction cursor; incremental wrappers drain `hasMore`, reject non-advancing cursors and merge by canonical ID. There is no full-history reload per poll. Explicit audio URL renewal reloads the authorized message page; URLs are never rewritten or persisted.

## Mutual exit and terminal return

A role-specific pause panel appears as soon as ChatSession validates a creation acknowledgement or reads the pending request. History and authorized playback stay mounted; the hidden composer retains its draft and cancels active recording.

| Event | Invariant |
| --- | --- |
| Create or recover a request | Verify UUID, chat, initiator, counterpart, pending mutual type and timestamp. The validated creation DTO installs the paused state immediately. Malformed acknowledgements, uncertain delivery and a racing counterpart request are reconciled. |
| Countdown reaches zero | The original `createdAt` plus server offset drives the 20-second window. Accept/Reject are withdrawn; either participant can ask the server to resolve. The backend returns the same unavailable error for early and obsolete requests. |
| Timeout failure | Read match, chat, exits and history. A transient or possibly early failure permits one reconciled retry after a two-second delay once the same request is confirmed pending; then explicit connection recovery. Successful explicit recovery of the same request rearms the budget. |
| Global deadline | The paused card hides the ordinary timer; backend absolute and inactivity deadlines keep running. Absolute expiry aborts the owner even during a pending POST or history body. The visible poll can verify inactivity meanwhile and, for a POST pending over five seconds, read exit requests guarded by the original outgoing identity. Neither path replays the message. |
| Terminal outcome | The owner stops reads and retires the presentation before navigating. An unacknowledged POST gets no delivery verdict. |

Deliberate Web difference: Android's pending composer policy permits an audio-busy exception and does not consistently hide guidance or the ordinary deadline; Web hides all ordinary composition and guidance during a mutual exit. Browser captures: [exit evidence](evidence/first-chat-exit).

## Stale projection after terminal closure

`ChatSession` distinguishes conclusively closed chat/match results from returning after one's own decision; only the former marks the match closed. Network, 5xx, session/authentication errors and unknown or malformed states never mark a chat closed; local advisory expiry alone never does either.

`Home` owns account/profile mount-local sets: manual auto-navigation suppression, currently stale hidden match IDs (`src/home/hiddenFirstChats.ts`) and known-terminal match identities (`knownClosed`). Nothing is persisted; session/identity replacement clears them.

| Path | Invariant |
| --- | --- |
| `CHAT_ABANDONED` / `CHAT_EXPIRED` / terminal snapshot | Conclusive backend result: install the closed identity, show one notification, hide that match's FIRST_CHAT on every surface |
| Absolute local expiry | Temporary projection suppression while Home still advertises the match; only confirmed closure enters `knownClosed` |
| Poll / refresh | Raw Home stays intact; one `visibleHome` projection filters pending actions, priority, Activity groups, counts and automatic navigation atomically |
| Home acknowledgement | An authoritative Home without the stale action retires the temporary entry. A known-terminal identity stays as a memory-only opening guard; a later snapshot that reintroduces it is filtered again |
| Navigation boundary | Opening a known-terminal match is rejected independently of rendering; the chat-ID guard also prevents automatic re-entry |
| Other activity | Only FIRST_CHAT of the affected match is filtered; Visual Review and other matches remain |
| Draft present on terminal discovery | Return immediately with the terminal cause; obsolete delivery callbacks cannot reinstall a message |

## Optional shared-contact strip

An initially collapsed strip beneath the header expands the private-identity explanation or dismisses it for this account and chat. Unsupported metadata, zero/unavailable overlap and terminal contexts leave the space empty; only the three approved buckets are mapped. A metadata removal takes effect before delayed or failed history. There is no counterpart participation status, exact count or negative trust signal. Ownership rules: [shared contacts](frontend-architecture.md#shared-contacts).

## Partner favorite-song disclosure

`FavoriteSongDisclosure.tsx` is a compact row directly below the guidance card, outside its `ReplySwipe` and the composer. It reads “Descubrí su canción favorita” and renders only when the latest chat GET carries a valid `favoriteSong` (Backend CHAT-MUSIC-01A, final reviewed `300f10e`; a partner profile moved back to `DRAFT` does not withhold it in an open, otherwise authorized chat). Explicit activation expands the shared `SongIdentity` (original thumbnail, title, channel) and `YouTubeLink`; the thumbnail element exists only while expanded. Collapsing keeps it available. The X stores only the chat ID under `reals.chat.song.dismissed.<account>` (32 most recent), independent of guidance and its dismissal, so reload, resume and song replacement do not re-offer it. The component is keyed by account, chat and video and starts collapsed on every mount, so it never reopens itself after removal, replacement, access loss or a failed read. An ordinary tab switch keeps the same-identity node and its expanded state; pagehide clears it, and the next foreground snapshot shows it collapsed. Taps preserve a focused draft; with no focused draft, dismissal moves focus to the chat heading. There is no iframe, autoplay, background playback, notification, scoring, write or link tracking, and no extra polling. Malformed song data is dropped without affecting the chat.

## Audio admission policy

Recording capability (`recording.ts`) requires a secure context, a constructible `MediaRecorder` and `navigator.mediaDevices.getUserMedia`; it never inspects the user agent. Missing capability disables the microphone with a visible, dismissible explanation, not only a tooltip. `MediaRecorder.isTypeSupported` is a negotiation hint, not a prerequisite. One explicit tap requests `{ audio: true, video: false }` once, rechecks ownership and eligibility, then tries a bounded list on that stream: advertised MP4 types (`audio/mp4;codecs=mp4a.40.2`, then `audio/mp4`), MP4 types whose probe is missing or throws, each with 64 kbit/s and then without a bitrate, and finally the browser's native defaults. Types the browser explicitly refuses are skipped. Only constructor or synchronous `start()` failures named `NotSupportedError`/`TypeError` move to the next candidate. Failed candidates are detached and stopped without releasing the shared stream. If one cannot be shown to be inactive, negotiation stops and every track is released. An established recording is never restarted.

The recorded bytes decide admission, never the recorder or Blob MIME label. Admission checks size before reading the Blob, then walks top-level box headers (never payload bytes) to `ftyp`, which only `free`/`skip` boxes may precede. `mp4Recording.ts` then flattens a single-track fragmented AAC recording into classic sample tables, copying encoded samples and codec configuration byte-for-byte and keeping every sample's decode time (see [fragment timing and edit lists](#fragment-timing-and-edit-lists-web-audio-03)). `audio.ts` inspects the result: one audio track, AAC sample entry, version-0 or version-1 `mdhd` encoded duration, populated sample tables with an `stco` or `co64` table whose declared entries all fit inside the box, payload and size. The MIME is normalized to `audio/mp4` only after this succeeds. WebM/Opus, Ogg, encrypted, multitrack, overlapping or widely discontinuous, unsupported edit-listed, malformed or video output is never uploaded. Each failure has its own typed message (`audioFailure.ts`) and applies only to that attempt: the microphone stays available for another explicit try. The backend remains the final validator.

### Fragment timing and edit lists (WEB-AUDIO-03)

Physical QA rejected Android Chrome recordings longer than about 21 s and iPhone Safari MP4 recordings as incompatible. Two original MediaRecorder files (not committed; personal audio) established the causes; `src/chat/mp4Fragments.test-support.ts` rebuilds their exact structure and timing with filler payloads.

- **Chrome (Android and desktop):** fragments of 1000 AAC frames whose declared durations (1023/1024 ticks, a final 1008) sum to 1023318, while the next `tfdt` is 1023999: positive gaps of 681 and 682 ticks (~14.2 ms) at about 21.3 s and 42.7 s. The strict continuity check rejected them. Desktop Chromium produces the same layout (`tools/audio-duration-browser.mjs`).
- **Safari:** one fragment with 26 `trun` boxes, first `tfdt` 64, and an edit list `elst` version 0, one entry, segment duration 0, media time 2112, rate 1.0: AAC encoder priming in a fragmented file (ffprobe: first DTS −2048, −1024, 0). Every track with `edts` was rejected.

Rules (every other layout fails closed):
- Every sample keeps its source decode time relative to the first fragment's `tfdt`. A positive boundary gap is added to the previous fragment's final `stts` delta (1008 → 1689/1690), so no later decode time moves and `mdhd` duration is the source timeline (fixture A: 2148271 ticks, 44 756 ms instead of 44 728 ms from declared durations alone).
- Per boundary, 0 < gap ≤ one AAC-LC frame (1024 PCM samples), compared exactly as `gap × rate ≤ 1024 × timescale` with the rate from the AudioSpecificConfig and the timescale from `mdhd`, so a 1000 Hz or 44.1 kHz timescale gets its own bound. Cumulatively, a timeline with gaps may not exceed the frames' nominal duration (`samples × 1024` PCM samples), so no silence or time is invented. Overlapping, repeated or backwards fragments, gaps for configurations other than AAC-LC (object type 2, 1024-sample frames, tabulated frequency) and out-of-range decode times are rejected, never clamped. Exactly continuous fragments are unchanged for every codec configuration.
- Edit list: exactly one `edts` holding exactly one `elst` (version 0 or 1, flags 0) with one entry, segment duration 0 (the whole fragmented media), media time ≥ the first `tfdt` and normal rate 1.0. The priming skip (media time − first `tfdt`; 2048 for Safari) must be at most three AAC-LC frames and shorter than the media. The finalized file carries an explicit edit (segment duration = presentation, media time = skip) between `tkhd` and `mdia`; `mvhd` adopts the media timescale so the edit is exact, and `mvhd`/`tkhd` durations equal the presented duration (fixture B: 1201152 of 1203200 ticks). An identity edit is dropped. Rates other than 1.0, empty edits, explicit segment durations, several entries or boxes, truncated or flagged boxes, skips before the first sample or beyond priming size are rejected.
- `mdhd` keeps the full media duration including priming, which is what the Web inspector and the backend (`ChatAudioValidationService`, `mdhd` duration/timescale; it ignores `edts`) admit: the admitted duration is never shorter than what plays, so no recording bypasses the limit through an edit (fixture B: 25 067 ms admitted, 25 024 ms presented). The composer still stops at the limit minus 500 ms, which covers priming.
- Strict ISO semantics place Safari's presentation 2048 ticks after its first sample; Chromium's gapless heuristic skips 2112 on the fragmented original (1.33 ms less audio). The finalized file follows the ISO semantics and Chromium then decodes exactly 1201152 frames.

Diagnostics: each admission failure carries a structural code (`container`, `structure`, `track`, `codec`, `edit-list`, `fragment-timing`, `sample-table`, `duration`, `size`, `empty`). Beside the Spanish message the composer shows one line, «Detalle técnico: admisión <código> · pedido <MIME solicitado o predeterminado> · grabador <MIME del grabador> · contenedor <mp4/webm/ogg/adts/desconocido> · <n> bytes». Only fixed labels, short ASCII MIME labels and the byte count appear: never audio bytes, timestamps, device identifiers or exception text. Nothing is sent anywhere.

Recorder negotiation is unchanged: the MP4/AAC types come first and the native default only after them; a Safari that advertises MP4 never falls through to its default. A WebM/Opus recording (Safari can produce one) stays rejected as `container`: Opus is not in the canonical MP4/AAC contract. IOS-01B stays open until an actual Safari recording succeeds in Reals.

Rejected alternatives (still the rationale): a client AAC encoder plus classic muxer, or a WASM transcoder, would add an unvalidated codec/muxer surface, bundle and mobile CPU/battery cost and update maintenance. No such dependency is used.

## Known limits

- The backend exposes only the most recent bounded initial page (500) and forward cursors; a fresh browser cannot retrieve older messages. A visible notice explains this; no backwards-pagination endpoint is invented.
- Drafts are memory-only; refresh warns and nothing is restored or replayed after reload. Manual-return suppression is mount-local.
- The timeline is not virtualized; very long open sessions may need profiling.
- Guidance shows server readiness, not per-user participation totals absent from the snapshot.
- The 15 s audio-preparation bound and stale-quota hold are verified only in jsdom; a recording is recoverable only while its composer is mounted.

## Two-user integration protocol (not yet executed)

No real authenticated two-user mutation sequence, private audio URL expiry, physical microphone, physical mobile keyboard or Safari run has been recorded. Use two isolated browser profiles with two authenticated test users on the same backend environment. Record pass/fail and browser/OS versions without tokens, personal messages, email addresses or private media URLs.

1. Both users enter matchmaking with location permission. In `local-firebase`, trigger the authorized matchmaking processing workflow if local schedulers are disabled; do not infer queue success from the UI alone.
2. Confirm both browsers enter the same chat automatically. Reload both; check restoration. Return to Home explicitly, refresh repeatedly (no loop), reopen from Activity.
3. Exchange text both ways, including accents/newlines and maximum length. Reply to incoming messages and the guidance snapshot. Disconnect after one submit, reconnect, verify one canonical message per UUID.
4. React to several messages in the latest incoming block, send a later outgoing message, create a newer incoming block; check eligibility and irreversible HEART on both clients; deadlines must not extend from reactions.
5. Advance guidance with both users; verify waiting, completion and the server audio gate/quota. Deny microphone once and recover. Send and play audio both ways, seek/pause, retry with identical bytes/UUID, and renew expired signed URLs through authorized reload.
6. Attempt approval too early; meet requirements; approve from A (A returns Home, B sees decision-only with safety available); approve from B; both Activities reflect the Visual phase.
7. Repeat with ordinary rejection and approval/rejection mismatch. On separate chats, test mutual cancellation acceptance, rejection and timeout; simulate simultaneous sends/exits.
8. Test all safety reasons, invalid/valid details, report+block and manual block, including decision-only.
9. Let inactivity and absolute deadlines resolve on separate chats ([backend manual plan](../../reals-backend/docs/lifecycle-job-manual-test-plan.md#first-chat-inactivity-abandonment)); suspend/background one browser; the local countdown must not synthesize closure and Home must not reoffer the closed chat. Sign out during a read, permission prompt and upload; no old-identity response or media may appear after another user signs in.
10. On physical Android Chrome and iOS Safari, test virtual keyboard, composer visibility, safe areas, scroll position, new-message indicator, long conversations, focus order, playback and screen-reader labels.

History: pre-cleanup [First Chat review](https://github.com/Gtestino92/reals-web/blob/32b0a39cd28434c01844ac6e2ceab77ec1231ba0/docs/first-chat-review.md), [First Chat UI review](https://github.com/Gtestino92/reals-web/blob/32b0a39cd28434c01844ac6e2ceab77ec1231ba0/docs/first-chat-ui-review.md), [stale First Chat review](https://github.com/Gtestino92/reals-web/blob/32b0a39cd28434c01844ac6e2ceab77ec1231ba0/docs/stale-first-chat-review.md) and [runtime refinements (exit recovery, send timings)](https://github.com/Gtestino92/reals-web/blob/32b0a39cd28434c01844ac6e2ceab77ec1231ba0/docs/runtime-refinements.md#first-chat-exit-recovery).
