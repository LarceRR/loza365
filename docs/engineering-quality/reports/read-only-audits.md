# Read-only audits

Date: 2026-12-16  
Baseline: `74c07ebd3cba57f66d31c16430e1b8a8c58fcaf0`  
Scope: repository source, configuration, migration/schema files and existing tests. No application source or dependency manifests were changed during these audits.

## Skills and method

Read the current instructions for [architecture](https://raw.githubusercontent.com/khasky/awesome-agent-skills/main/skills/awesome-architecture-audit/SKILL.md), [security](https://raw.githubusercontent.com/khasky/awesome-agent-skills/main/skills/awesome-security-audit/SKILL.md), [slop](https://raw.githubusercontent.com/khasky/awesome-agent-skills/main/skills/awesome-slop-audit/SKILL.md), [dependency](https://raw.githubusercontent.com/khasky/awesome-agent-skills/main/skills/awesome-dependency-audit/SKILL.md), and [database](https://raw.githubusercontent.com/khasky/awesome-agent-skills/main/skills/awesome-database-audit/SKILL.md), plus the architecture design vocabulary reference. The two security audit references `references/checklists.md` and `references/verification.md` could not be retrieved: the web reader could not open them, and the connected GitHub file reader failed with an HTTP transport error. Active penetration testing was not performed. Dependency scanner/registry checks were not run because the audit skill requires approval for those calls and no approval was requested.

Evidence was gathered from code paths and package scripts. Confidence reflects whether the issue is directly shown in source, not a claim about runtime deployment. Severity is a prioritization estimate.

## Confirmed findings

### A1 — Concurrent first access can create multiple active conversations

- **Severity:** Medium; **confidence:** High.
- **Evidence:** `apps/api/src/conversations/conversations.repository.ts:60-89` performs `findFirst` for a profile's non-closed conversation and inserts a new row separately. `ConversationsService.getCurrent`, `requestManager`, and `send` call this find-then-create behavior. The Prisma model and migration `apps/api/prisma/migrations/0012_conversations_profile_id_index/migration.sql` provide an ordinary `profileId` index, not a uniqueness constraint for the active status condition.
- **Impact:** simultaneous initial requests can both observe no active conversation and create separate active sessions, splitting the user's subsequent messages.
- **Suggested fix:** serialize the find-or-create operation on the profile row in a database transaction, then test the transaction contract and add a DB-backed concurrent regression when a disposable database is available. Avoid adding a uniqueness migration until existing data and desired closed/reopened semantics are verified.

### S1 — Assistant logs can include recipient names and raw tool data

- **Severity:** Medium; **confidence:** High.
- **Evidence:** `apps/api/src/assistant/assistant-orchestrator.ts` logs serialized tool arguments/results around lines 258-275. `redactSensitiveText` around lines 280-291 strips selected email/phone/password/token patterns but not names. `PinoLogger` (`apps/api/src/common/pino-logger.ts:4-9, 51-53`) redacts structured fields, but the assistant payload is embedded in a string. `getByCode` returns `recipientName` in `apps/api/src/certificates/certificates.service.ts:115-123`, and `assistant-tools.ts:197-202` passes that result to the orchestrator.
- **Impact:** application logs can retain personal data and tool output despite the apparent redaction layer.
- **Suggested fix:** stop logging raw arguments/results; log tool name, call id, success/failure, and safe error category only. Add a regression asserting a synthetic recipient name never reaches captured logs.

### S2 — One-time email confirmation performs state change through GET

- **Severity:** Medium; **confidence:** High for the state change, medium for real-world triggering by scanners.
- **Evidence:** `apps/api/src/email-change/email-change.controller.ts:46-51` maps `GET confirm` to `EmailChangeService.confirm`; the service updates the login email, marks the request confirmed, and clears the token. `apps/web/src/app/account/email-change/confirm/page.tsx:15-32` automatically fetches this API URL on page load.
- **Impact:** link previewing or automated email-link fetchers can consume the one-time token and change the address before a user deliberately confirms. No external scanner behavior was reproduced.
- **Suggested fix:** make the page load informational and require an explicit user action that submits a POST to the API. Preserve token expiry, single-use, and success/error semantics with API and UI regression tests.

### D1 — Prisma schema validation passes

- **Severity:** Informational; **confidence:** High.
- **Evidence:** `pnpm.cmd --filter @loza365/api exec prisma validate --schema prisma/schema.prisma` completed successfully. The schema and 18 numbered handwritten migrations use PostgreSQL, typed enums, foreign keys, timestamp columns and multiple useful indexes.
- **Limit:** validation does not establish that migrations apply cleanly to a real database, nor query plans or data integrity for a populated deployment.

### Q1 — Package-specific READMEs and API agent instructions contain stale starter claims

- **Severity:** Low; **confidence:** High.
- **Evidence:** `apps/api/README.md` and `apps/web/README.md` are framework starter text, while root `README.md` and workspace scripts document the actual application. `apps/api/AGENTS.md` says default port 3000 and references `ObserveModule`; actual default is 3001 (`apps/api/src/config/env.ts:15`) and `apps/api/src/app.module.ts` does not import it. The API package README also suggests npm-based starter commands that do not match the pnpm workspace.
- **Impact:** contributors can follow incorrect setup or architecture guidance.
- **Suggested fix:** update only inaccurate app-specific material while preserving valid framework guidance and nested web instructions.

## Recommendations and items needing verification

- **Architecture / release scope, Medium, confidence Medium:** `AuthService` intentionally blocks test profiles and fake login in production, and no normal production login path was found in the controller. Root documentation describes a demo-oriented app. Confirm whether production authentication is in scope before making changes; this is not treated as a defect without that requirement.
- **Privacy / external data, Medium, confidence Medium:** the non-production OpenRouter provider sends model messages (`apps/api/src/assistant/openrouter.provider.ts:63`) and tool outputs can contain certificate recipient names. Actual database content and deployment environment are unknown; root docs warn not to submit real customer data. Verify whether non-production databases may contain real personal data and enforce an appropriate boundary if so.
- **Database performance, Low, confidence Low:** message retrieval uses conversation/time ordering while schema includes a conversation/sentAt index and global sequence. Need representative `EXPLAIN` plans and workload before proposing an index.
- **Session retention, Low, confidence Low:** session expiry is enforced in auth code, but no periodic cleanup was found. Retention requirements and production volume are unknown; verify before adding a job.
- **Dependency vulnerabilities, not assessed:** manifests and lockfile were inspected; exact pnpm version and one committed lockfile are present. No advisory database or registry scan was run, so no vulnerability-free claim is made. Node is not pinned in a version file/engines field despite README specifying `>=20.9`.
- **Automated gates, Medium, confidence High:** no `.github`/`.circleci` CI workflow was found. Recommend a CI gate after baseline test/build blockers are resolved; choice of hosting and required checks remain a project decision.
- **Architecture simplification:** repeated API URL fallback logic exists in six web pages. This is a maintainability opportunity, not a demonstrated defect and not prioritized over correctness/security findings.

## Audit commands and results

- `pnpm.cmd --filter @loza365/api exec prisma validate --schema prisma/schema.prisma` → PASS, valid Prisma schema.
- Source searches for `TODO`, `FIXME`, debugger statements, and source `console.log` found no material unresolved markers; script CLI logging is expected.
- Manifest, lockfile, migrations, Prisma schema, API modules, assistant tools, logger, email confirmation, and tests were read. No active security scan, penetration test, database write, migration apply, registry request, or dependency upgrade was performed.

## Limitations

The API and web unit/build baseline is recorded separately in [baseline report](baseline.md). Docker could not connect to its engine; live database race/performance/migration checks are unavailable. Security reference files could not be retrieved. Dependency advisories and deployment configuration were not checked. Findings are source-level and do not establish production exposure.
