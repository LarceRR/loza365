# Loza365 refactoring progress

Started: 2026-12-16
Target branch: `main`
Source audit: `deep-research-report.md` supplied for this task.
Product requirements: `Loza365 — технический план ИИ-агент поддержки (1).md`.

## Working rules

- Preserve product behavior, demo data, API contracts, database semantics, and the current stack.
- Fix confirmed security/correctness defects before structural cleanup.
- Split modules by cohesive responsibilities; do not create wrappers or abstractions without real consumers.
- Every behavior change must have a regression test. Structural moves must preserve behavior.
- Do not add credentials or weaken security controls.
- Commit small, logically grouped changes to `main`.
- Treat audit findings as leads and verify them against the current source before editing.

## Verified audit review

| Audit area | Verified state | Action |
| --- | --- | --- |
| Chat page (F1) | Initially 907 lines; UI, state, requests, realtime and workflow actions were mixed. | Decomposed into page composition, header, message list, composer, typed contracts, workspace hook and dedicated Socket.IO hook. Removed the 3-second REST polling loop; reconnect still performs authoritative REST synchronization. |
| Manager page (F2) | Initially 628 lines; queue, ticket detail, requests and rendering helpers were mixed. | Decomposed into page composition, queue, ticket detail, typed contracts, workspace hook and manager presentation helpers. |
| Shared UI logic (F3/E) | Chat and manager had identical Markdown/message rendering functions. | Moved the renderer into `apps/web/src/components/message-text.tsx`; each view supplies its own CSS-module class. No speculative shared CSS rewrite. |
| Backend task persistence (F4) | `ConversationsRepository` handled both chat history and assistant queue claim/complete/retry operations. | Extracted `AssistantTaskRepository`, queue contracts and regression tests; shared BigInt serialization, Prisma JSON normalization and unique-constraint detection. |
| Change-request workflow (F4) | `ChangeRequestsService` mixed proposal creation/idempotency with confirmation/cancellation and verification. | Extracted `ChangeProposalService`; retained the public `ChangeRequestsService` facade and kept row-lock/revision/audit transaction logic in the confirmation lifecycle. |
| Assistant orchestration (F4) | System prompt was embedded inside the orchestrator. | Extracted `buildSystemPrompt` into `assistant/prompts/system.prompt.ts` with guardrail tests. |
| Auth/authorization (F5) | Client/manager controllers use `SessionGuard` and `RolesGuard`; `PolicyService` verifies resource ownership/permissions. Email confirmation uses a one-time token; dev mailbox methods reject production. | Existing controls retained; no blanket guard rewrite. |
| Concurrent changes (F6) | Confirm flow uses a transaction, row locks for pending action/entity, current policy re-checks and revision-conditioned writes. | Existing concurrency protections retained and covered by current regression tests. |
| Environment/secrets (F7) | `.env*` is ignored except `.env.example`; production requires `COOKIE_SECRET`. The example contains documented synthetic demo values, not a live key. | No secret-related code change confirmed. |
| Types (F8) | API TypeScript config already enables `strict: true`; searches found no `@ts-ignore` or `as any` matches. | No redundant tsconfig rewrite. |
| External failures (F9) | OpenRouter already has a 30-second timeout, bounded network retries, HTTP/JSON validation and sanitized diagnostics. The task worker persists retry/final failure state; handoff failure is surfaced rather than reported as success. | Verified existing protections; no duplicate retry framework added. No standalone Telegram HTTP client exists in the source tree. |
| README (F10) | Contains install, DB, seed, dev, test and demo instructions. | No documentation rewrite based on the audit's unsupported absence claim. |
| Rate limiting | Chat has a per-session in-process limiter (20 requests/minute) on message and handoff writes. | Existing protection retained. It is process-local; shared storage would be needed only for a multi-instance deployment. |

## Status

- [x] Confirm repository, default branch, recent commits, root structure, manifests, CI workflow, API instructions, and key file sizes.
- [x] Add this progress journal before implementation.
- [x] Read the product technical plan and relevant architecture, code-cleanup and security audit methodology.
- [x] Verify key security, ownership, change-confirmation, queue, provider failure, documentation and environment controls before editing.
- [x] Decompose chat UI and workspace logic; extract Socket.IO lifecycle.
- [x] Remove continuous 3-second REST polling; retain initial and reconnect synchronization.
- [x] Decompose manager queue and ticket-detail UI.
- [x] Consolidate duplicated chat/manager message rendering.
- [x] Separate assistant queue persistence from conversation history and add persistence tests.
- [x] Separate change proposal creation from confirmation/cancellation service.
- [x] Extract assistant system prompt and add guardrail tests.
- [x] Complete a full green GitHub Actions run on the latest application changes.
- [x] Review the final diff and record remaining architectural limits.

## Implementation log

### 2026-12-16 - Frontend decomposition and realtime

- `apps/web/src/app/chat/page.tsx`: 907 → 79 lines. View responsibilities are in `chat-header.tsx`, `chat-messages.tsx`, and `chat-composer.tsx`. Types are in `chat.types.ts`; state and commands are in `use-chat-workspace.ts` (478 lines); Socket.IO connection and event lifecycle are in `use-chat-realtime.ts` (66 lines).
- `use-chat-workspace.ts` now delegates realtime to the dedicated hook and no longer polls `/chat/conversation` every 3 seconds. On socket reconnect it requests one authoritative REST refresh.
- `apps/web/src/app/manager/page.tsx`: 628 → 65 lines. Queue and selected ticket presentation moved to `manager-ticket-queue.tsx` and `manager-ticket-detail.tsx`; local formatting utilities are in `manager-presentation.tsx`. Session and queue actions remain in `use-manager-workspace.ts`.
- The identical Markdown message renderer used by both views is now shared; CSS ownership remains per view.
- Structural moves preserve current UI markup, endpoints, payloads, and business rules. The only intentional networking change is removing redundant periodic REST polling in favor of the existing Socket.IO event path and reconnect resync.

### 2026-12-16 - Backend boundaries

- `AssistantTaskRepository` now owns PostgreSQL task claiming (`SKIP LOCKED`), lock-token fencing, atomic completion, retry and terminal failure. `ConversationsRepository` remains focused on conversation/message persistence.
- Added tests for task claim ordering/lock token, duplicate-claim handling, atomic reply creation, lost locks, retry, and final failure.
- `ChangeProposalService` owns proposal validation, idempotency by assistant task, superseding older pending proposals and proposal audit events. `ChangeRequestsService` retains confirmation/cancellation, row locks, version checks, readback verification and audit.
- Moved prompt construction into `assistant/prompts/system.prompt.ts`; tests preserve date injection and key conversation-continuity/questionnaire rules.
- Shared helpers now cover message sequence serialization, Prisma JSON normalization and Prisma unique-constraint detection.

### 2026-12-17 - Test login profile layout

- Removed the login page's top brand/test-environment header and footer; the page now focuses on the two profile panels.
- Split the API profile response into separate client and manager sections without changing `/auth/test-profiles`, `/auth/fake-login`, session behavior, or post-login redirects.
- Both panels use the same profile-card component and equal-width flex layout. Profile cards wrap into two columns on desktop; the panels stack on narrower screens and cards become a single column on small phones.
- Rebuilt `apps/web/src/app/login/page.module.css` to use Flexbox only. Verified there are no `display: grid`, `grid-template`, `place-items`, or grid-area declarations in this stylesheet.
- Added `apps/web/e2e/login-profiles.spec.ts` to verify separate role sections, absence of the old header, two-column cards, desktop side-by-side panels, mobile stacking, and no horizontal overflow.
- Profile selection API and CLIENT/MANAGER redirects are unchanged.

### 2026-12-17 - Replicate LLM provider

- Added `LLM_PROVIDER=openrouter|replicate`; the default remains OpenRouter for existing deployments.
- Added the official `replicate@1.4.0` JavaScript SDK and a dedicated Nest provider using `replicate.stream()`.
- The Replicate adapter defaults to `deepseek-ai/deepseek-v3.1`, serializes conversation history and tool results into DeepSeek's native marker format, and maps validated tool calls back into the existing `LlmProvider` contract.
- Added missing-token, streaming failure, malformed output, unknown-tool, multi-tool, prompt escaping and environment-selector regression tests.
- Replicate is an explicit provider selection; OpenRouter's existing production restriction is unchanged. No credentials or live provider calls are committed.

## Final verification

- Full application-code workflow: [`49888450821`](https://github.com/LarceRR/loza365/actions/runs/49888450821), validated application commit `6580c8ab80e7c9192660c6de1ae12dbf0cc1cc6d`, result **success**.
- Final journal revision workflow: [`49888980878`](https://github.com/LarceRR/loza365/actions/runs/49888980878), validated docs-only commit `5d504f01317027a18adfff47ccf62382e32a0501`, result **success**.
- Login profile layout workflow: [`50027663715`](https://github.com/LarceRR/loza365/actions/runs/50027663715), validated application commit `b7197aefa8ea477d76233679babcdee477c43697`, result **success**.
- The latest login-layout workflow completed database migration and seed, API/web lint, type-check, unit tests, API E2E, API and web production builds, Playwright browser setup and Playwright UI E2E.
- Diff against the starting revision: 33 files changed, 2,826 additions and 2,090 deletions.
- Local project commands were not run in this session because the repository was edited through GitHub and no project checkout/runtime was available. GitHub Actions is the verification source of truth for this work.

## Remaining known limits (not blockers for this refactor)

- `ChatRateLimiter` stores counters in the API process. A multi-instance deployment would require shared storage such as Redis; this was not introduced without a corresponding deployment need.
- CSS remains page-scoped because the overlapping selectors were not sufficiently identical to justify a broad style migration.
- OpenRouter remains disabled in production by the existing environment policy. This refactor does not change provider policy or introduce a new LLM vendor.
- No microservices, CQRS, new database, or wholesale stack migration were introduced.


### 2026-12-17 - Assistant prompt and customer-facing tool data

- Verified the reported role leak in `AssistantTools.list_my_certificates`: the model received raw `BUYER` / `OWNER` enum values and the original prompt itself referred to the raw owner enum. This was an application-contract issue, not just missing wording.
- Replaced the single dense prompt string with explicit sections covering identity, communication, source of truth, session-based authorization, tool use, clarification, certificates/orders, photos, changes, login email and manager handoff.
- Simplified questionnaire guidance: use a card for concrete choices; use one normal question for genuinely free-text information. Existing structured answers must not be repeated.
- Added customer-facing projections for certificate relationships, activation, certificate edit restrictions, order item types and photo stages. Raw internal enum values and authorization error codes are no longer passed to the model for these read tools.
- Unknown and inaccessible certificates/photos return the same neutral result at the assistant-tool boundary; server-side authorization remains authoritative.
- Added regression coverage for buyer/owner wording, localized order/certificate/photo data, neutral not-found behavior and the rewritten prompt contract.
- Final application commit: [`8b23d470`](https://github.com/LarceRR/loza365/commit/8b23d4706c05293eac4107eb969cedd11ab05f1b). Full CI run: [`50048920269`](https://github.com/LarceRR/loza365/actions/runs/50048920269), result **success** (lint, typecheck, unit tests, API E2E, builds and Playwright UI E2E).


### 2026-12-17 - Telegram status lookup and photo-diagnostics handoff delivery

- Added an account-level `get_telegram_connection_status` tool. A direct question about Telegram linkage now reads the signed-in profile's active connection and does not require or inspect a certificate.
- The photo-diagnostics projection now preserves the persisted handoff notice and explicit creation result instead of dropping the system message returned by `HandoffService`.
- `AssistantOrchestrator` recognizes handoffs created inside `get_photo_diagnostics` and returns the persisted notice immediately rather than making another model call.
- `AssistantTaskProcessor` now publishes the authoritative task state whenever the normal reply commit returns no row, even when a deduplicated handoff has no new system notice. This prevents a stale client-side PROCESSING state from leaving the typing indicator visible indefinitely.
- Regression tests cover Telegram connection status without a certificate, photo-tool handoff notice propagation, one-pass orchestration after handoff and terminal task-state publication.
- Final application commit: [`9db72248`](https://github.com/LarceRR/loza365/commit/9db72248533f322ced553ffaf62124e6c31564f6). Full CI run: [`50052027033`](https://github.com/LarceRR/loza365/actions/runs/50052027033), result **success** (lint, typecheck, unit tests, API E2E, builds and Playwright UI E2E).


### 2026-12-17 - Profile-name intent and immediate change reconciliation

- The model now classifies profile-name requests semantically through a discriminated tool contract: `given_name` changes only the given-name component; `full_name` replaces the complete supplied value. The backend does not infer operation type from user text or word count.
- The prompt instructs the model to ask for a missing given name when the customer supplies surname and patronymic, to ask about ambiguous partial names, and to use the full-name operation only when the complete name is known.
- Profile-domain application preserves the existing surname and patronymic for an explicit given-name operation. It rejects an unrecognizable stored format rather than overwriting unknown components. Authorization, revision checks, idempotency and confirmation remain unchanged.
- After confirmation or cancellation, the chat performs one read-after-write reconciliation of `/auth/me` and `/chat/conversation`. The persisted system message and profile name therefore appear in the existing UI without a manual page reload or periodic polling.
- Added domain, proposal-service, tool-contract, prompt and Playwright regression tests, including immediate system-message rendering and account-menu refresh.
