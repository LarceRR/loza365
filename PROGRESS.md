# Loza365 refactoring progress

Started: 2026-12-16
Target branch: `main`
Source audit: `deep-research-report.md` supplied for this task.
Product requirements: `Loza365 — технический план ИИ-агент поддержки (1).md`.

## Working rules

- Preserve existing product behavior, demo data, API contracts, database semantics, and the current stack.
- Fix confirmed security/correctness defects before structural cleanup.
- Split modules by cohesive responsibilities; do not create wrappers or abstractions without real consumers.
- Every behavior change must have a regression test. Structural moves must preserve behavior.
- Do not add credentials or weaken security controls.
- Commit small, logically grouped changes to `main`.
- Treat every audit finding as a lead and verify it against the current source before changing code.

## Verified audit review

| Audit area | Verified state | Action |
| --- | --- | --- |
| Chat page (F1) | Initially 907 lines; state, effects, REST, Socket.IO and actions were mixed with JSX. | Split into view, typed contracts and workspace hook. |
| Manager page (F2) | Initially 628 lines; queue state, API calls and ticket actions were mixed with JSX. | Split into view, typed contracts and workspace hook. |
| Shared styling (F3) | Brand tokens already exist in `apps/web/src/app/globals.css`. The two large page stylesheets have page-specific rules; identical declarations have not yet been established. | No speculative CSS consolidation. |
| Auth/authorization (F5) | Client and manager API controllers use `SessionGuard` and `RolesGuard`; `PolicyService` enforces resource permissions. Email confirmation uses a one-time token; dev mailbox methods reject production. | No blanket guard rewrite. Continue checking route-specific edges. |
| Concurrent changes (F6) | Confirm flow uses a transaction, row locks for pending action/entity, current policy re-checks and revision-conditioned writes. | Do not duplicate existing concurrency controls. |
| Environment/secrets (F7) | `.env*` is ignored except `.env.example`; production requires `COOKIE_SECRET`. The example contains documented synthetic demo values, not a live key. | No secret-related code change confirmed. |
| README (F10) | Contains install, DB, seed, dev, test and demo instructions. | No documentation rewrite based on the audit's unsupported absence claim. |
| Rate limiting | Chat has a per-session in-process limiter (20 requests/minute) on message and handoff writes. | Existing protection retained; assess multi-instance limitation separately. |

## Status

- [x] Confirm repository, default branch, recent commits, root structure, manifests, CI workflow, API instructions, and key file sizes.
- [x] Add this progress journal before implementation.
- [x] Read the product technical plan and relevant architecture, code-cleanup and security audit methodology.
- [x] Verify key security, ownership, change-confirmation, queue, documentation and environment controls before editing.
- [x] Refactor chat page into `page.tsx`, `chat.types.ts` and `use-chat-workspace.ts`.
- [x] Refactor manager page into `page.tsx`, `manager.types.ts` and `use-manager-workspace.ts`.
- [ ] Obtain a green CI run for both frontend refactors (type-check failures were found and fixes pushed; latest run is queued).
- [ ] Refactor backend persistence boundaries where the code proves separate responsibilities.
- [ ] Review remaining security/correctness findings, including dev-only endpoints and external provider failure paths.
- [ ] Add regression tests for any behavior changes and new persistence boundaries.
- [ ] Verify lint, type-check, unit tests, API E2E, builds and Playwright E2E through GitHub Actions.
- [ ] Review final diff and record any genuinely unassessed areas.

## Implementation log

### 2026-12-16 - Frontend page decomposition

- `apps/web/src/app/chat/page.tsx`: 907 → 383 lines. JSX/view remains in the page; its typed data contracts are in `chat.types.ts`; state, REST operations, Socket.IO synchronization, confirmation, handoff and questionnaire actions are in `use-chat-workspace.ts`.
- `apps/web/src/app/manager/page.tsx`: 628 → 392 lines. Its data contracts are in `manager.types.ts`; session handling, queue/ticket loading, polling, claim/reply/resolve operations are in `use-manager-workspace.ts`.
- No deliberate UI markup, endpoint, API shape, database, or product behavior changes were made in these moves.
- CI correctly caught missing hook destructuring and an outdated imported type after extraction. Both fixes have been pushed; the latest CI is pending. Earlier failed CI runs are not considered verification.

### Confirmed architecture notes

- The chat queue is stored in PostgreSQL and processed by a background poller. The project is not using an in-memory-only queue.
- `assistant-orchestrator.ts`, `change-requests.service.ts`, `handoff.repository.ts` and `photos.service.ts` need concern-based review; file size alone is not evidence that they should be split.
- Chat message formatting is duplicated in two page files; the code-cleanup methodology requires a third occurrence before consolidating similar code, so it remains local for now.

## Verification notes

- Local project commands were not run in this session because the repository was edited through GitHub and no project checkout/runtime was available.
- GitHub Actions is the source of truth for lint, type-check, unit/API E2E, production builds and Playwright UI tests. Only successful completed runs count as verification.
- Do not mark the work complete while the latest relevant CI run is pending or failing.
