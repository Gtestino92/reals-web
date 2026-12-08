# Reals Web documentation

Coding-agent workflow rules live in [AGENTS.md](../AGENTS.md). Backend contracts and lifecycle semantics are owned by [`reals-backend/docs/commons`](../../reals-backend/docs/commons/); Android product behavior is owned by [`reals-app`](../../reals-app/docs/README.md). Those are references, not React implementation instructions.

## Current references

- [Frontend architecture](frontend-architecture.md): system context, module map, state and async ownership, dependency rules, navigation retention, chats, contacts and onboarding media.
- [Android parity matrix](android-parity-matrix.md): current parity by functional area, with Android and Web references, evidence class, browser exceptions and open items.
- [Pending-work register](pending-work.md): physical QA status, deferred features, release gates and cross-repository follow-ups.
- [Android reference](android-reference.md): Android source map and visual tokens.
- [Testing](testing.md): validation workflow, test selection, CI, browser harnesses and physical QA scenarios not yet executed. Tool inventory: [tools/README.md](../tools/README.md).

## Feature runtime references

- [Authentication session review](auth-session-review.md): session and persistence invariants, and the open iPhone Safari investigation.
- [Onboarding and profile mutation review](onboarding-mutation-review.md): setup, legal, profile, photo grid and crop invariants.
- [Home and matchmaking](home-review.md): surfaces, read policy, queue and location invariants, availability discovery.
- [Home management](home-management.md): ACTIVE profile, preferences, affinities and account surfaces.
- [First Chat runtime reference](first-chat-review.md): ownership, invariants, mutual exit, stale-projection suppression, audio admission and the two-user protocol.
- [Browser tab return (resume glitch)](resume-glitch.md): tab-return and background revalidation policy.
- [Single active application tab](single-active-tab.md): Web-specific tab ownership.

## Security, environments and identity

- [Admin backoffice security](admin-security.md): administrative authorization, MFA, media, moderation and release gates.
- [Web security technical debt](security-technical-debt.md): open security work and release gates.
- [Local development](local-development.md): Vite, proxy, Docker services and Android tunnel.
- [Deployment configuration](deployment.md): environments, Cloudflare Pages, response headers and shared-contact providers.
- [Browser identity](browser-identity.md): favicon and app icons, manifest and verification limits.

## Evidence and history

- Versioned screenshots: [evidence/](evidence/) and [shared-contacts/](shared-contacts/). The repository-root `artifacts/` directory is git-ignored local harness output; links into it only resolve on the machine that produced them (see [tools/README.md](../tools/README.md)).
- Documents consolidated on 2026-12-08 (architecture, First Chat UI and stale-projection reviews, Home availability, crop and photo-grid reviews, lifecycle UX, navigation flicker, runtime refinements, UX/runtime audit, POC log) remain readable at [docs @ 32b0a39](https://github.com/Gtestino92/reals-web/tree/32b0a39cd28434c01844ac6e2ceab77ec1231ba0/docs). Their current content lives in the documents above.

Scheduling reads use `GET /api/connections/{connectionId}/scheduling-snapshot`. Confirm the endpoint is deployed in the target environment before releasing this Web client. See the [backend API contract](../../reals-backend/docs/commons/api.md#connections-and-scheduling) and [matrix area 10](android-parity-matrix.md#10-scheduling-coordination).
