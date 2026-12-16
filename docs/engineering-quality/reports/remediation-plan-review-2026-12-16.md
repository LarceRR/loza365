# Remediation plan simplification review

Reviewed: [engineering remediation plan](../remediation-plan.md), 2026-12-16, against source at `74c07ebd3cba57f66d31c16430e1b8a8c58fcaf0`. Code claims were checked against current repository call sites. The plan was not edited by this review. No prior rejected proposals were present in earlier progress rounds.

| ID | Finding | What goes away | Priority |
|---|---|---|---|
| C1 | Keep tests tied to current service contracts | No speculative extra email service assertions | Recommended |
| C2 | Do not require web README rewrite if simple pointer suffices | One optional documentation rewrite | Recommended |
| C3 | Keep live DB race test as a verification requirement, not a local code batch gate | No unsafe configured-DB setup | Required constraint |

## C1 — Keep tests tied to current service contracts

**In the plan:** Batch 1 permits adding a narrow regression if an intended assertion is missing.  
**Why:** existing service tests already target old address preservation and expired token behavior; their current failure is before assertions because a transaction double lacks `devMail.updateMany` at `email-change.service.ts:179`.  
**Proposal:** repair the fixture, run the current tests unchanged, and add an assertion only if the existing test body demonstrably omits the requirement.  
**What goes away:** speculative additional email service assertion(s).  
**Price:** none; unchanged tests preserve baseline intent.

## C2 — Limit documentation changes to verified inaccuracies

**In the plan:** Batch 5 includes replacing package starter README text, including a conditional web README update.  
**Why:** inaccurate API AGENTS claims are directly evidenced, but broad README replacement is larger than correcting its stale commands and linking to root docs.  
**Proposal:** first compare current README text and scripts; prefer a short accurate package-specific guide or pointer. Change web docs only if a concrete misdirection remains.  
**What goes away:** up to one broad web README rewrite and unnecessary boilerplate removal.  
**Price:** starter wording may remain if it does not mislead or harm maintainability.

## C3 — Preserve the live database verification boundary

**In the plan:** Batch 4 proposes a transaction lock plus DB test when disposable PostgreSQL becomes available.  
**Why:** the repository's DB E2E mutates rows; local Docker is unavailable and target DB cannot be verified. No plan mechanism can make the current unknown database safe.
**Proposal:** use a unit contract test locally and leave the concurrency claim as unverified until disposable PostgreSQL exists.  
**What goes away:** no database provisioning/reset step in this work.  
**Price:** race fix cannot be called fully verified until the DB test passes.

## Minor items

- CI workflow choice is outside this remediation plan because no hosted CI is configured; recommendation only.
- Repeated web API URL defaults are low-risk maintainability cleanup with no proven behavior issue; omit from implementation.

## Contradictions

- No contradiction found between plan requirements and reviewed source. The commit-plan skill's replay and commit-message outputs do not apply: this work is not creating a commit series or rewriting history.

## Net effect

The plan is narrowed to evidence-based assertions and a source-correcting docs pass. No API compatibility contract, DB schema, migration or user data is removed or changed by this simplification review.
