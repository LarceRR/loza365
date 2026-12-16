# Engineering remediation plan

Date: 2026-12-16  
Baseline: `74c07ebd3cba57f66d31c16430e1b8a8c58fcaf0`  
Scope: local pnpm monorepo. The baseline has 24 API test files; 86 passed and 2 failed. API/web typecheck and lint pass; API build passes; web build and browser E2E are environmentally blocked as documented in [baseline](baseline.md).

## Requirements and acceptance criteria

- **R1 — Existing email-change behavior:** current-address verification, one-time token expiry, and intended confirmation semantics remain covered; repair incomplete mock, never relax assertions.
- **R2 — Conversation uniqueness:** a profile's simultaneous first requests converge on one active conversation while closed conversations can still be followed by a new active one.
- **R3 — Log privacy:** assistant logs contain useful tool operation metadata but no raw user arguments or tool result payloads, including names.
- **R4 — Deliberate confirmation:** loading the emailed confirmation page does not change account state. A deliberate action submits the one-time token; expiry and single use stay enforced.
- **R5 — Contributor accuracy:** inaccurate API-specific instructions/readmes are corrected while valid framework guidance remains intact.

## Plan

### Batch 1 — Repair email-change test fixture

Fix the transaction double to model the current `devMail.updateMany` call and inspect the existing assertions. Add a narrow regression only if code inspection shows a missing assertion around the already intended behavior.

**Acceptance:** the two baseline email-change tests reach their original assertions and pass; no expectation is weakened. Run the targeted service spec, then full API unit suite and typecheck.

### Batch 2 — Remove raw assistant payloads from logs

Change tool-call logging to include stable operation metadata/outcome and safe error category only. Do not send tool args or serialized results through the text redactor. Add a logger-capture test with a synthetic recipient name and other synthetic private content.

**Acceptance:** focused test proves payload fields do not appear in logs while tool success/failure remains diagnosable; assistant tests and API lint/typecheck pass.

### Batch 3 — Make email confirmation deliberate

Change the state-mutating API action to POST and update the browser page to show a confirmation action before sending the token. Preserve success/error messages, URL cleanup, cache/referrer protections and token validation. Search all callers and update UI E2E mocks/expectations.

**Acceptance:** controller or HTTP test establishes GET has no state-changing handler and POST invokes confirmation; UI test establishes initial page load issues no confirmation request and explicit click issues one POST. Existing email change service behavior remains passing.

**Compatibility risk:** any third-party consumer of the existing GET endpoint would need updating. Repository search finds the web confirmation page as its consumer; no external consumers are known. Do not retain an unsafe GET alias.

### Batch 4 — Serialize conversation find-or-create

Inspect all service callers and transaction test doubles. Implement profile-row locking within one transaction around active lookup and insert. Keep existing state selection/order and closed conversation behavior. Add repository contract/unit regression; do not add a schema uniqueness migration absent live data verification.

**Acceptance:** unit test verifies transaction lock precedes lookup/create and service paths use the atomic operation. Existing conversation tests pass. A live concurrent PostgreSQL test is still required when a disposable DB is available; local unit evidence alone cannot prove database isolation semantics.

### Batch 5 — Correct stale contributor docs

Update only demonstrably false API-specific claims in `apps/api/AGENTS.md` and replace package starter README text with concise links to actual workspace commands/architecture. Update the web README only where it materially misdirects contributors. Preserve existing framework-specific generated instructions in `apps/web/AGENTS.md`.

**Acceptance:** every command and port named is checked against package scripts/config; no valid agent instructions are removed.

## Alternatives and trade-offs

- **Email confirmation:** keep GET and add more referrer/no-store headers (small, but does not stop automated fetching); use an explicit POST action (recommended, protects intent and has one client call site); require an authenticated in-app session (stronger constraint but conflicts with email confirmation as a recovery/verification link).
- **Conversation race:** add a partial unique database index (strong final invariant, but requires migration, existing-row cleanup and exact status semantics); lock the profile row around transaction (smallest compatible change, serializes per-profile starts, needs real PostgreSQL verification); leave as is (retains duplicate active sessions).
- **Assistant logs:** expand regex-based redaction (cannot reliably detect names or future private fields); omit raw payloads at the source (recommended, simple and independent of redaction completeness); remove tool logs entirely (privacy-safe but loses useful operation visibility).

## Recommendation

Implement batches 1–4 in order with focused tests first, then batch 5 if its current docs remain as described on final diff inspection. The tested contract favors preserving existing application surfaces, removing raw payload exposure, explicit confirmation intent, and a DB transaction that does not require data cleanup. No dependencies or schema changes are planned. If review of email-link consumer expectations or deployment auth scope contradicts current repository docs, pause the relevant batch and document the new evidence.

## Non-goals

No dependency upgrade, new framework, production login design, live DB migration, active penetration test, external provider call, CI platform selection, broad refactor, or UI font redesign. No database reset or data cleanup.

## Risks and pre-mortem

- **GET callers outside the repository break:** early signal is an untracked consumer found during full repo/code search or user report; search every source/config/docs occurrence before changing the route, and note the one known web caller.
- **Transaction lock is ineffective under configured isolation:** unit tests pass while concurrent DB starts still duplicate; treat a disposable Postgres concurrency regression as required before claiming that risk resolved. No production DB is used.
- **Log changes remove needed diagnosis:** operation failures become opaque; retain tool name, id, duration if already measured, status and safe error category, then inspect representative test logs.

## Rollout and rollback

These are local code changes with no schema/data migration. Email API route and web consumer must ship together; rollback both together if confirmation POST fails in browser verification. Conversation repository/service change rolls back as a unit if DB concurrency verification fails. Log change is reversible and does not alter external behavior. No release/deployment is performed.

## Open questions

- Is a production login flow intended for this demo-oriented repository? No auth design is included without this requirement.
- Can non-production databases contain real customer personal data sent through OpenRouter? Deployment data is not available here.
- Can a disposable Postgres service and isolated UI E2E server be provisioned for final verification? Current environment cannot verify these checks.
