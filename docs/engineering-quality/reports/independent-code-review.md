# Independent code review

Date: 2026-12-16  
Reviewed ref: working tree against `HEAD` at baseline commit `74c07ebd3cba57f66d31c16430e1b8a8c58fcaf0`, including untracked engineering-quality deliverables and controller regression test. Generated Playwright `test-results` excluded.

## Review setup

Read [awesome-code-review](https://raw.githubusercontent.com/khasky/awesome-agent-skills/main/skills/awesome-code-review/SKILL.md), its [hazard-shapes](https://github.com/khasky/awesome-agent-skills/blob/main/skills/awesome-code-review/references/hazard-shapes.md) and [smell-baseline](https://github.com/khasky/awesome-agent-skills/blob/main/skills/awesome-code-review/references/smell-baseline.md), [awesome-code-review-jury](https://raw.githubusercontent.com/khasky/awesome-agent-skills/main/skills/awesome-code-review-jury/SKILL.md), and its [briefs](https://github.com/khasky/awesome-agent-skills/blob/main/skills/awesome-code-review-jury/references/briefs.md).

Three blind reviewer sessions used one byte-identical brief. Models: gpt-6-luna (reviewer-1 and reviewer-3) and gpt-5.6-luna (reviewer-2). A separate gpt-5.6-luna judge received only reviewer reports. Two model families were available. One cross-examination round was run. Reviewer write access was forbidden by brief, not technically disabled.

## Judge verdict and fixes

### P1 — Conversation identifier was cast to the wrong type (confirmed, unanimous after cross-examination)

- **Evidence:** `Profile.id` is `VARCHAR(40)` (`apps/api/prisma/schema.prisma:148`); demo profiles include `U1` and `U2` (`apps/api/demo.json:15-24`). The added row-lock query originally used `$1::uuid` before any find/create call. PostgreSQL rejects those values. This was source/type evidence; no live DB request ran.
- **Fix:** changed the lock SQL to `$1::varchar(40)` and changed the repository test fixture to `U1`.
- **Mutation proof:** temporarily restored the old UUID cast and ran `pnpm.cmd --filter @loza365/api exec vitest run src/conversations/conversations.repository.spec.ts -t "locks the profile"`; the test failed on the exact SQL expectation. The varchar cast was restored afterward.
- **Verification:** the corrected targeted repository suite passed as part of the 5-file focused run (25 tests); the full API suite passed 25 files / 91 tests.

### P2 — Stage tracker contradicted its detailed section (confirmed)

- **Evidence:** `PROGRESS.md` labeled Stage 4 `NOT_STARTED` in the tracker, while the detailed Stage 4 section said `COMPLETED` and linked the finished plan/review.
- **Fix:** tracker row now marks Stage 4 completed. The progress document remains the process source of truth.

### Unconfirmed verification limits

- **PostgreSQL concurrency:** the profile lock, lookup, and insert are in one Prisma transaction; tests only check mock call order. A concurrent integration test against a disposable PostgreSQL database has not run. Judge suggested adding this before release readiness.
- **Browser confirmation:** the Playwright scenario checks no request before click and one POST after a double-click; Chromium is missing from the local cache, so browser execution is unavailable. The page now starts in a non-interactive loading state and uses a synchronous in-flight ref guard.
- **GET API external compatibility:** repository call-site search found only in-repo web consumers, now using POST. External clients are unknown. This is a compatibility risk to verify with API consumers; the unsafe GET behavior is not restored.

## Follow-up review

After the first review, changed the UUID cast and test fixture, marked Stage 4 completed in the tracker, and guarded email confirmation against clicks before token initialization and repeated submission. A second blind jury review of the corrected diff found no P0–P3 findings. Its separate judge found no evidence-backed release blocker and marked unverified the PostgreSQL concurrency check, browser E2E, and external GET consumers. This review stage is complete; the remaining execution gaps are tracked under Stage 9.
