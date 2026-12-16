# Loza365 refactoring progress

Started: 2026-12-16
Target branch: `main`
Source audit: `deep-research-report.md` supplied for this task.
Product requirements: `Loza365 — технический план ИИ-агент поддержки (1).md`.

## Working rules

- Preserve all existing product behavior, demo data, API contracts, database semantics, and the current stack.
- Fix confirmed security/correctness defects before structural cleanup.
- Split modules by cohesive responsibilities; do not create wrappers or abstractions without real consumers.
- Every behavior change must have a regression test. Structural moves must preserve behavior.
- Do not add credentials or weaken security controls.
- Commit small, logically grouped changes to `main`.
- Treat every audit finding as a lead and verify it against the current source before changing code.

## Status

- [x] Confirm repository, default branch, recent commits, root structure, manifests, CI workflow, API instructions, and key file sizes.
- [x] Add this progress journal before implementation.
- [ ] Complete source-level verification of audit findings and product requirements.
- [ ] Implement confirmed security and correctness fixes.
- [ ] Refactor the oversized chat and manager pages without changing their behavior.
- [ ] Refactor oversized backend services/repositories along proven domain seams.
- [ ] Consolidate only confirmed repeated frontend code/styles.
- [ ] Add or strengthen regression tests for changed behavior and boundaries.
- [ ] Verify lint, type-check, tests, and builds through GitHub Actions.
- [ ] Review final diff and update this journal with completed work and remaining limitations.

## Findings and implementation log

The supplied audit identifies candidate areas including the chat and manager pages, assistant orchestration, conversations persistence, change requests, and photo delivery. These remain **unverified leads** until their implementations and callers are inspected.

No application source has been changed yet. Runtime checks have not been run at this point.
