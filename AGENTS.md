# Reals Web agent instructions

This file is the authoritative entry point for coding agents in this repository. `CLAUDE.md` only imports it.

## Shared Reals workflow

This repository's AGENTS.md is the entry point for local rules and shared workflow. The canonical shared policy is maintained separately in the private Reals Ops repository.

- Before implementing, reviewing or publishing changes, resolve the shared policy revision supplied by the coordinator. Read `../reals-ops/workflow/policy.md` and, for implementation (including manual changes), `../reals-ops/workflow/implementation.md`, relative to this repository's root. Use the exact authorized revision, not an assumed current local checkout. If no revision was supplied, obtain the canonical revision from the coordinator.
- An authorized remote coordinator may resolve those files through the GitHub connector at the same revision. If the sibling checkout is missing or stale, ask the owner to update it using the authorized personal Windows tooling, or obtain a bounded task-specific extract of the applicable rules at the expected revision from the coordinator. Do not fetch private context with native WSL work credentials or switch credentials to obtain access.
- If required shared instructions or authorization cannot be established, stop before editing, committing, pushing or taking operational actions; report the blocker. Read-only analysis may continue where safe. Do not bypass the shared policy or infer missing rules from memory.
- The shared policy applies together with the repository-specific rules below and any more specific applicable local instructions. Surface conflicts rather than silently overriding either. Keep shared workflow in Ops and repository-specific contracts, architecture, validation and QA here. Do not copy private Ops content into tracked public files.
- No direct writes to protected base branches, automatic merge, deployment or infrastructure/credential changes. Use authorized work branches only; never publish Reals with native WSL Git/GitHub CLI. Resolve the full identity and authorization policy before any publication.

## Reals Web rules

### Architecture and rendering

- Use React function components, strict TypeScript and plain CSS tokens. Keep rendering presentational; introduce hooks or API modules only when behavior needs them. Avoid `any`, unchecked casts, unnecessary dependencies and global state infrastructure.
- Keep changes scoped; avoid unrelated refactoring, visual redesigns, contract changes and speculative abstractions. Keep runtime imports acyclic (`npm run check:architecture` checks cycles only) and follow the module ownership conventions in [frontend architecture](docs/frontend-architecture.md).
- Render user and backend text as React text. Do not introduce raw HTML rendering without an explicit security design. All `VITE_*` values are public client data. Never commit service-account files, and never log passwords or sensitive payloads.

### Backend contracts and asynchronous ownership

- Backend contracts and lifecycle state are authoritative. Consult `../reals-backend/docs/commons/` before integration. Timers are advisory; do not infer expiry, penalties, moderation or eligibility as domain truth. Refresh authoritative state after meaningful actions.
- Before stateful or async changes, identify invariants and all mutation and response-installation paths in a compact review matrix. Update coupled fields atomically. Review stale closures, overlapping requests, out-of-order responses, retries and idempotency, missing or malformed fields, background/resume and sign-out races. Cancel effects, listeners and timers and reject obsolete responses; cleanup must respect resource ownership, not invent business transitions.
- Handle failures explicitly, including non-success HTTP responses. Provide safe actionable errors; distinguish terminal session invalidity from transient failures. Do not silently swallow failures or blindly retry mutations.

### Screen-level initial loading

Every screen coordinates its own initial loading presentation. Inspect its loading owner and lifecycle before adding dependencies. Start independent initial reads concurrently behind the existing screen boundary. Release it when each dependency settles into usable data, confirmed absence or actionable failure. Optional-feature failures must leave other content usable. Avoid nested initial indicators, artificial delays and application-wide loading management. Retain confirmed same-identity content through refresh, return and visibility revalidation. Keep mutation feedback local and never replay the screen skeleton for a mutation or background refresh. Justify localized progress for user-initiated operations, media, pagination, lazy expansion or independent secondary content by its lifecycle and UX.

### Browser lifecycle

- Treat ordinary browser-tab return/focus and healthy background revalidation as a separate path from initial loading and explicit navigation. Preserve the same-identity DOM, selected media, scroll, focus and unsaved drafts; do not clear snapshots, remount screens or restart image loading just because visibility changed.
- Revalidate silently, install compatible fields atomically, and keep actionable stale-data errors without erasing usable content. Security/access revocation, identity replacement, server-owned terminal state and expired protected content must still fail closed.
- Audit against the [resume-glitch review](docs/resume-glitch.md) and add delayed/failing resume, overlapping-request and identity regression coverage.

### Testing

- Use Vitest and React Testing Library for focused behavior tests and regressions. Cover materially distinct mutation paths when changing state; prefer accessible role queries and fake dependencies.
- Local validation: `npm run test:focused -- <test paths>` with compact output, `npm run typecheck` after meaningful TypeScript changes, and `npm run check:architecture` when imports change. Run `npm run build` only when the change requires it or it is requested. CI keeps the complete regression suite and synthetic dev/prod builds. See [testing](docs/testing.md) and [tools](tools/README.md).
- When `node_modules` was installed by Windows Node, run npm scripts from WSL through Windows, for example `cmd.exe /c "npm run test:focused -- <paths>"`.

### Documentation

- Keep workflow rules here, frontend documentation in `docs/`, and backend contracts in their owning repository. Link references rather than duplicating large documents or deferred Android backlogs.
- Track open Web work in the [pending-work register](docs/pending-work.md) and Android parity in the single [parity matrix](docs/android-parity-matrix.md).
- Before delivery, include the invariants/mutation review for stateful changes and a diff summary.

## Android-first feature migration and parity requirements

Reals Web must be a near-exact functional and visual clone of Reals Android, adapted only where browser/platform differences justify it. These requirements apply before implementing or modifying any user-facing feature.

- **Inspect the complete Android flow first.** Android in `../reals-app` is the canonical product reference. Trace the relevant Composables, ViewModels, coordinators, navigation, models, state policies and helpers, including delegated functionality outside the main screen. Inspect existing unit and instrumentation tests, screenshots, assets and documentation. Screenshots supplement source inspection; do not infer missing behavior from screenshots alone. Use the [Android reference and source map](docs/android-reference.md) as an entry point, then inspect the current source.
- **Audit before implementation.** Compare Android with the current Web implementation in a concise parity analysis: visual structure/styling; interactions, gestures and animations; navigation/system Back; state transitions/lifecycle; loading, disabled and empty states; errors/recovery; timers, polling and background/resume; keyboard, focus, accessibility and scrolling; mobile/desktop behavior; and backend interactions. Classify each relevant behavior as `COMPLETE`, `PARTIAL`, `MISSING` or `PLATFORM-LIMITED`. An endpoint or button alone does not establish completeness.
- **Implement parity within the authorized scope.** Reproduce Android behavior by default, preserving secondary actions, gestures, confirmation dialogs and unusual states instead of substituting simplified controls. Do not invent business rules. Reuse the Web architecture where appropriate, adapt desktop layouts responsively while preserving Android's mobile experience, and support touch, pointer, mouse and keyboard accessibility. When faithful browser reproduction is impossible, document the limitation and implement the closest justified alternative.
- **Respect both owners and repository boundaries.** Android defines the user experience; the backend defines authoritative API contracts and domain state. Do not change backend contracts, lifecycle policies, schedulers or persistence to compensate for missing Web functionality. Report independently discovered backend defects separately; do not fix them as part of a Web task.
- **Maintain one parity matrix.** Update the relevant functional area of [docs/android-parity-matrix.md](docs/android-parity-matrix.md) with Android source references, expected behavior, Web implementation locations, parity status, evidence class and outstanding differences. Keep entries current and concise; link source documentation instead of copying it, do not create duplicate parity documents, and put task narratives in the commit or PR, not the matrix. Never describe untested behavior as verified.
- **Validate parity, not just compilation.** For every feature, add focused behavioral and regression tests covering relevant gestures, navigation, edge cases and state changes. Compare important UI states against Android screenshots and source; validate mobile and desktop layouts. Distinguish simulated browser tests from real-device testing and report unsupported, incomplete or unverified behavior. Passing typecheck, unit tests and build alone does not establish Android parity.
- **Report discrepancies proactively.** At delivery, state what Android functionality was audited, what was implemented, what is functionally equivalent, what remains partial or missing, justified browser differences, tests performed and remaining validation. Identify relevant omissions without waiting for the developer to find them. An audit does not authorize unrelated implementation or scope expansion; report larger or unrelated gaps for later prioritization.
