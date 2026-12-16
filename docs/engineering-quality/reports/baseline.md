# Original verification baseline

Date: 2026-12-16  
Commit: `74c07ebd3cba57f66d31c16430e1b8a8c58fcaf0`  
Scope: local `main` checkout; checks use the repository's declared scripts. Node `v26.8.2`; pnpm `12.3.4`; Windows. No CI workflow files were found in `.github` or `.circleci`.

## Results

| Aspect | Baseline result | Attribution |
|---|---|---|
| Type checking (`pnpm.cmd typecheck`) | PASS; API and web `tsc --noEmit` both completed, exit 0. | Code |
| API lint (`pnpm.cmd lint:api`) | PASS, exit 0; four warnings (one `await-thenable`, three `unbound-method`) in `apps/api/src/conversations/conversations.gateway.spec.ts` lines 47, 51, 52, 80. | Existing lint warnings |
| Web lint (`pnpm.cmd lint:web`) | PASS, exit 0; no warnings printed. | Code |
| API unit suite (`pnpm.cmd test`) | FAIL: 24 files; 86 passed, 2 failed. Failures: `EmailChangeService` “keeps the old address until a one-time confirmation succeeds” and “rejects an expired confirmation token”; both hit `TypeError: tx.devMail.updateMany is not a function` in service line 179. No assertions were changed. | Baseline code/test mock mismatch, root cause pending audit |
| API production build (`pnpm.cmd build:api`) | PASS, exit 0 (`nest build`). | Code |
| Web production build (`pnpm.cmd build:web`) | FAIL: Next 16.5.1 cannot fetch Geist and Geist Mono from `fonts.googleapis.com` during `next/font` build (`apps/web/src/app/layout.tsx`). | Environment/network; font build behavior remains unverified offline |
| Web UI E2E (`pnpm.cmd test:e2e:ui`) | FAIL before tests: configured server could not start because another Next dev server was already running; config uses port 3100 while the existing server reported port 3000/PID 20268. Existing process was not stopped. | Environment/harness conflict; suite unverified |
| API E2E (`pnpm.cmd test:e2e`) | NOT RUN: test creates/deletes profile and session rows; no safe disposable database target was verified. Docker engine returned permission denied. | Environment / data safety |
| API `pnpm security:check` | NOT RUN: requires a running API and mutates then removes session records in its configured database; database target not verified. | Environment / data safety |
| LLM evaluation (`pnpm test:llm`) | NOT RUN: may contact an external model provider and needs credentials. | External-service boundary |
| Generated-artifact drift, live contract and downstream build | No dedicated declared command identified. | Not assessed |

## Tree effects

Before and after every executed baseline check, `git status --porcelain=v1 --ignored` showed the same pre-existing ignored local env files and ignored build/dependency artifacts: `apps/api/.env`, `apps/web/.env.local`, `node_modules/`, both package `node_modules/`, `apps/api/dist/`, `apps/web/.next/`, and TypeScript build metadata. Values of env files were not read. After the E2E attempt, `apps/web/test-results/` appeared as untracked output; it was absent in the initial clean worktree. No application source or tracked config changed.

The pnpm PowerShell script shim was blocked by the local authorization policy; all checks above used `pnpm.cmd` successfully.

## Reproduction

Run from the repository root with Node.js/pnpm available:

```powershell
pnpm.cmd typecheck
pnpm.cmd lint:api
pnpm.cmd lint:web
pnpm.cmd test
pnpm.cmd build:api
pnpm.cmd build:web
pnpm.cmd test:e2e:ui
```

Database-backed checks require a verified disposable local database and a working Docker/service setup; external LLM evaluation requires separate credentials and is not included in this baseline.

## Baseline limitations

This is one local run per command, not a flake study. The web build result is not representative of a network-enabled build. The UI E2E result does not indicate a product test failure. No runtime DB, provider, or deployed environment was exercised.

## Follow-up verification attempt after implementation

- `pnpm.cmd test` → PASS after fixture repair and added regressions: 25 files, 91 tests passed.
- `pnpm.cmd typecheck` → PASS (API and web).
- `pnpm.cmd lint:api` → PASS with the same four pre-existing gateway spec warnings. `pnpm.cmd lint:web` → PASS after adjusting the confirmation page initialization to repository lint rules.
- `pnpm.cmd build:api` → PASS.
- A second `pnpm.cmd test:e2e:ui` run successfully started the configured Next server and collected six scenarios. Worker error contexts show Chromium's `chrome-headless-shell.exe` is absent from the expected Playwright browser cache. The test process was interrupted after repeated workers stalled; no browser scenario completed. Browser binaries were not downloaded.
