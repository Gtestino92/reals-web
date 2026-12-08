# Home and matchmaking

Current read policy, queue/location mutation invariants, presentation rules and open checks for ACTIVE Home (Inicio, Search, Actividad). Management surfaces are in [Home management](home-management.md); hidden-tab notification polling and pull-to-refresh are in [frontend architecture](frontend-architecture.md); tab-return behavior is in the [resume review](resume-glitch.md). Contracts: [backend API](../../reals-backend/docs/commons/api.md) and [state machine](../../reals-backend/docs/commons/state-machine.md). Android references: `ui/matchmaking/{MatchmakingHomeScreen,HomeScreenModel,HomeUiMapper,HomePendingPresentation,HomePendingScreens,HomeLoadingScreens,HomeCards,HomeRules,HomeLocation}.kt`, `ui/root/{HomeCoordinator,HomeRouter}.kt`.

## Surfaces

All three surfaces render from one mounted `useHome` owner scoped to the authenticated account/profile mount. Navigation is session-local, focuses the screen heading and adds no fetch loops.

- **Inicio:** greeting, at most two priority summaries, search hero, conditional Actividad entry and backend notices; empty counts/lists are omitted. Priorities (`presentation.ts`): Visual Review only in the last 10% of its window, an open Second Chat, or a Second Chat available within 15 minutes; ordered by advisory deadline. Dates never change backend types or remove interactions.
- **Search:** location → admission → reconciliation → confirmed queue → cancellation share one unchanged «Buscando chat» screen and body, with no phase-specific live-region labels; errors keep their retry/refresh content. Branding is centered, other page controls are hidden while waiting, dots stop with `prefers-reduced-motion`. Backend queue membership overrides local navigation; restored membership shows this screen.
- **Actividad:** groups (action required, in progress, upcoming, recent, unknown) from backend types/status without local expiry. Unknown types keep their identifiers with a generic summary; malformed projections fail closed. A summary-only interaction stays represented.

An actionable `FIRST_CHAT` opens automatically from a foreground-verified projection (Android `HomeRouter.resolve` parity); see the [First Chat reference](first-chat-review.md). Backend text renders as React text; blocked codes map to Spanish copy.

## Read policy

- **Startup:** `/me/bootstrap` (account, owner profile, legal requirements in one generation) then `/me/home/snapshot`. The snapshot carries its pre-projection status sample; if it was not reconciled or a known boundary was crossed in flight, one more snapshot is read before installation. Requires backend `903c90b` or later.
- **Polling:** a five-second timer reads `/me/home/status` only while Home is active and the document visible. A version change, dirty status, reconciliation uncertainty or `serverTime >= nextRefreshAt` (equality included) triggers the full projection. The decision uses server time, never local wall-clock advance. Hidden tabs abort Home reads; visible resume checks status immediately. Advertised boundaries are remembered even if another device consumes the shared marker.
- **Full projection paths** (queue mutation reconciliation, returns needing it): status baseline first, then profile, optional queue and `/me/home` in parallel; install only when all succeed and profile status, queue and Home agree. Not a transactional snapshot: concurrent matching can cause disagreement, which blocks and requires an authoritative refresh. A baseline sampled before projection deliberately permits an extra refresh after concurrent invalidation rather than hiding it.
- **Return from profile, preferences or affinities:** start status and profile in parallel. Reuse the retained same-owner projection only if the version is unchanged, status is clean and before every known refresh marker, the fresh profile status agrees, and the projection has no pending actions or next steps (partner names are unversioned). Install the new display name with it. Otherwise read the full projection, sharing the in-flight profile read. An uncertain editor write or observed queue admission invalidates the retained model; departure aborts the return read.
- **Backend version bumps relied on:** `MatchmakingService` (queue changes), `ProfileService` (activation), `ProfilePhotoService` (status demotion), Visual Review initialization (both participants). `ProfileService.updateProfile` and `updateDynamicMatchFilters` do not bump Home; filters do not affect admission availability. If this changes in the backend, revisit the reuse rule.
- Search stays disabled through return verification. Once eligible, a Search click runs through the queue/location lane even during an unrelated healthy poll, retiring that read. Known mandatory reconciliation, errors, navigation guards and chat priority keep their locks.

## Queue admission and location

| Path | Invariant | Cancellation / failure |
| --- | --- | --- |
| Location | Only an explicit Search obtains location: low-power/browser cache first (3 s, cache up to 15 min), then one high-accuracy attempt (8 s) after timeout/unavailable/inaccurate; an inaccurate result requests a fresh fix | Abort prevents fallback and POST. No location on Home load, no app storage, no concurrent sensor requests, no permission retry |
| Validation | Finite coordinates, accuracy ≤ 5000 m, age ≤ 15 min, no future timestamp, secure context; only latitude, longitude and integer `accuracyMeters` are sent | Typed safe failures (denied, unavailable, timeout, invalid, inaccurate, stale, insecure, unsupported); no coordinates, errors or payloads logged |
| Retry before POST | **Reintentar ubicación** in Search starts a new owned location request; quality/staleness retries request a fresh fix | Permission denial never retries automatically. After POST is attempted, direct location retry is unavailable |
| Admission | One serialized mutation lane; POST then authoritative reconciliation; UI never claims membership before it | No mutation retry; uncertain writes require explicit refresh before another search, even after a successful reconciliation |
| Cancel during location | Abort only the location owner, then read-reconcile | Late callbacks cannot install a position into another attempt |
| Cancel during admission | Record intent synchronously, wait for the owned POST to settle, then DELETE | Repeated clicks never create a second writer; a successful DELETE does not erase uncertainty from a lost POST response |
| Unmount / tab close / sign-out | Abort owned reads and location | Never dequeue as cleanup |

Deliberate Web exception: accuracy up to 5000 m (Android prefers 1 km), within the backend's 0–100000 m contract, at the user's request; this trades proximity precision for availability. The queue API has no cancellation fence or mutation-status endpoint, so a lost POST response cannot be proven settled by a later read.

## Confirmed queue cancellation

A confirmed queued entry starts DELETE and a status read together, then reads Home and profile together; both first-stage operations settle before proceeding.

| Condition | Installation |
| --- | --- |
| Expected account and explicit `false` | Install compatible fresh Home and profile. If Home reports re-entry, read the queue independently and require agreement. |
| Uncertain DELETE, malformed acknowledgement, wrong user or `true` | Read new status, profile, queue and Home; keep the uncertainty gate for explicit recovery. |
| Cancellation during location, POST or admission reconciliation | The admission lane owns intent and any ordered DELETE and full read. |
| Failed mandatory read, hidden page, account replacement | Failure blocks actions; visibility at installation gates automatic chat entry; owner lifetime and serial reject obsolete reads. |

The client records the actual pre-projection status version; the backend conditionally reconciles its marker only if its own version still matches. Changes after sampling remain detectable by version, dirty state or due boundary; only boundaries due at the sampled server time are consumed.

## Availability discovery (Visual Review)

Normal behavior: `VisualReviewService.initializeForMatch()` persists availability, schedules the earliest Home wake-up for both participants and bumps both Home versions; `/me/home/status` exposes the marker and the status-first poll discovers it at `serverTime >= nextRefreshAt` (`src/home/useHome.polling.test.tsx`, `tools/home-availability-browser.mjs`). A direct database edit without a version bump or due marker is not discoverable by status-only polling; a manual full refresh discovers it. A Home priority card is not an availability indicator (it appears only in the last 10% of the window).

A reported production case where a review did not appear was **not reproduced**. If it recurs, collect a sanitized timeline (no HAR, auth headers, tokens, profile bodies, names, media URLs or message content):

1. Web and backend build SHAs; relative start/end times, HTTP status and cancellation of `/me/home/status` and `/me/home*` requests.
2. Each status sample's `version`, `dirty`, `nextRefreshAt`, `serverTime` and whether due; the last installed Home version.
3. Home route, active flag, `document.visibilityState`, tab ownership, read/mutation lane occupancy, serial generation and resume/online/ownership events.
4. Pending-action type counts and whether the target action exists, using an ephemeral local label instead of IDs.
5. Backend-only: target `available_at`, `expires_at`, match phase, pending decision, Home wake-up/version before and after initialization, and whether availability was edited with SQL.

Interpretation: no status requests → visibility/ownership/read lane; clean status without a due marker → missing invalidation or direct edit; due status without full read → frontend ownership/cancellation or obsolete build; full read without the action → backend eligibility; action in the response but absent in Actividad → installation, suppression or presentation.

## Known limits and open checks

- Queue GET and Home are separate snapshots; a match created between reads can require another refresh. No local match/interaction is fabricated.
- Admission latency: synthetic measurements located the bottleneck before POST (location). Real admission time can also include permission prompts, token refresh, network, legal checks, active-user row locks and capacity queries; correlate server transaction/SQL timings separately if a live trace shows a slow POST.
- Startup: measure cold and warm DEV navigation through Home response completion, recording time before the first API request separately (previous deployed baseline ≈ 4.5 s including 1.6 s before the first request). Not yet measured after the consolidated reads.
- Native geolocation success on the affected Windows Chrome setup is unverified: synthetic smoke success is not proof of OS-provider recovery. For live diagnosis record only the browser error category and pre/post-admission stage.

Integration smoke checks (not yet executed against a live backend):

1. On HTTPS, cancel while permission is pending; grant afterwards; verify no enqueue.
2. Throttle admission, cancel once: POST settles before DELETE and final queue/Home agree. Disconnect during POST/DELETE: explicit recovery, never an apparent successful cancellation.
3. Reload while queued and restore a background tab: waiting surface returns; closing the tab does not dequeue.
4. With two eligible accounts, create a match server-side: automatic First Chat entry and Actividad state.
5. Change profile status or account during requests: no old profile/activity appears. Check keyboard and reduced motion on a mobile viewport.

History: pre-cleanup [Home D1 review](https://github.com/Gtestino92/reals-web/blob/32b0a39cd28434c01844ac6e2ceab77ec1231ba0/docs/home-review.md) (earlier 1 km / 20 s location iterations, probes), [availability investigation](https://github.com/Gtestino92/reals-web/blob/32b0a39cd28434c01844ac6e2ceab77ec1231ba0/docs/home-availability-investigation.md), [runtime refinements](https://github.com/Gtestino92/reals-web/blob/32b0a39cd28434c01844ac6e2ceab77ec1231ba0/docs/runtime-refinements.md) (queue latency measurements, consolidated startup reads) and [startup and Home return measurements](https://github.com/Gtestino92/reals-web/blob/32b0a39cd28434c01844ac6e2ceab77ec1231ba0/docs/navigation-flicker.md#startup-and-home-return).
