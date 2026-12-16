# Test coverage gap analysis

Date: 2026-12-16  
Baseline commit: `74c07ebd3cba57f66d31c16430e1b8a8c58fcaf0`

## Skill and evidence

Read [awesome-test-gap-audit instructions](https://raw.githubusercontent.com/khasky/awesome-agent-skills/main/skills/awesome-test-gap-audit/SKILL.md) before this analysis. Compared controllers, services, repositories, UI flows and tests under `apps/api` and `apps/web`. Baseline execution is in [baseline report](baseline.md).

The API suite has 24 test files and baseline result 86 passed / 2 failed. UI E2E defines six mocked scenarios in `apps/web/e2e/demo-scenarios.spec.ts`; its configured server did not start in this environment. DB-backed E2E and `security:check` were not run because their configured DB target could not be verified and Docker was unavailable.

## Prioritized gaps

### P1 — Conversation creation race lacks a regression test

`ConversationsService` obtains or creates an active conversation through separate repository operations. Existing tests cover ordinary chat behavior, but no test asserts concurrent first access yields a single active conversation. Source evidence and remediation are documented as A1 in [read-only audits](read-only-audits.md). Add a repository/service regression and a DB-backed concurrency case when a disposable PostgreSQL instance is available.

### P1 — Sensitive tool output logging lacks a privacy regression

The assistant logs raw tool args and serialized results; certificate results can include recipient names. Existing tests cover assistant/tool behavior but do not assert personal data is excluded from logs. Add a test capturing logger output and asserting synthetic names and tool result data do not appear. See S1 in [read-only audits](read-only-audits.md).

### P1 — Email confirmation does not require an intentional user action

The API confirmation endpoint is GET and the web page invokes it automatically. Existing service tests cover token logic but not HTTP method semantics or a page load that must not consume a token. Add an API controller/request test that asserts confirmation is POST and a UI E2E case that checks page load is non-mutating until an explicit button action. Existing UI tests mock email change flow but could not be executed due server startup conflict. See S2 in [read-only audits](read-only-audits.md).

### P1 — Current email-change unit tests fail due incomplete transaction mock

Two existing tests fail before completing their expected behavior because `tx.devMail.updateMany` is absent from a transaction test double (`apps/api/src/email-change/email-change.service.ts:179`). Fix the mock to model the current transaction API, then add/retain assertions that old address remains until token confirmation, expired tokens are rejected, and outstanding dev-mail links are invalidated only on intended success. Do not weaken assertions.

### P2 — Full authorization boundaries need integration coverage

Existing role guard tests and mocked UI flows offer partial coverage, but DB-backed E2E is unavailable. Verify ownership and role denial through actual HTTP routes for conversation reads/sends, handoff requests, manager queue actions, and email-change initiation/confirmation. The repository has an API E2E script and a security check, but neither result is known from baseline.

### P2 — DB integrity and migration behavior lack executable evidence here

Prisma validation passes, but no disposable PostgreSQL target was available for migration apply, foreign-key behavior, idempotency uniqueness under contention, or concurrent conversation creation. Add/retain DB tests in an explicitly disposable CI service; never point them at an unknown configured DB.

### P2 — UI end-to-end and production build are unverified in this environment

The six UI E2E scenarios are mocked and the configured web server failed to start due a separate running Next process. The web build failed fetching Google fonts. No conclusion can be made about their normal CI behavior. Re-run in isolated environment with network/font access once available.

### P3 — LLM provider behavior lacks a safe automated check

The LLM evaluation command can contact an external provider and needs credentials. Keep this as opt-in evaluation; unit tests should continue to cover prompt/tool orchestration deterministically without making network calls.

## Strengths already present

API unit tests cover many domain services and authorization/policy branches; UI scenarios exercise basic chat, source display, certificate state, handoff, and email-change screens with mocks. Existing assertions should be preserved. The current two email-change failures appear to be a mock contract defect, not evidence that the underlying behavior is wrong; that needs targeted reproduction after the harness fix.

## Limitations

This is source/test mapping plus the baseline run, not a coverage-percentage analysis. DB-backed and browser E2E behavior remains unverified. No test was altered as part of this phase.

## Remediation disposition

- P1 concurrent first-access conversation creation: implemented as a profile-row lock, lookup, and insert in one Prisma transaction; unit contract test passes and fails if the old UUID cast is restored. Live PostgreSQL concurrency remains unverified.
- P1 assistant PII logging: fixed by omitting raw arguments/results from logs; regression test observed red against old behavior and passes now.
- P1 intentional email confirmation: API contract and UI changed to validated POST after explicit click; controller metadata test passes; Playwright case is updated for a double-click and one POST but Chromium is unavailable.
- P1 email-change baseline tests: test double now implements `devMail.updateMany`; original assertions pass.
- P2 integration and authorization gaps: remain outside local verification because no safe disposable database is available.
