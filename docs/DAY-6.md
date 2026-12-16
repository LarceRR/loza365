# Day 6 implementation notes

## Implemented

- Protected login-email change started by the assistant tool `start_login_email_change`.
- The request is bound to the authenticated client profile. The form requires the current password, then a new email address.
- Password verification uses the same scrypt format as the demo seed. A successful password check is valid for 10 minutes.
- Confirmation token is random, stored only as a SHA-256 hash, single-use, and expires after one hour.
- The previous login email remains active until confirmation. Only `profiles.login_email` changes; order delivery email and certificate recipient email are not modified.
- Confirmation is claimed conditionally in a transaction to prevent concurrent reuse. A repeated or expired link returns HTTP 410.
- `/dev/mailbox` and `POST /dev/reset` are available only outside production. Production email delivery is deliberately not faked; the endpoint returns 503 until a real mail provider is configured.
- Audit records include the request id. The id is propagated from the incoming chat request through the persisted assistant task to background tool execution.
- Tool audit events store the tool name and outcome code, never raw arguments.
- Pino string messages redact email, phone, password, authorization/cookie values, and long token-like strings. Structured log context is omitted by the application logger to avoid accidental PII leakage.
- Added a live 25-case LLM evaluation command and four Playwright browser journeys.

## Commands

- `pnpm db:migrate`
- `pnpm test`
- `pnpm test:e2e`
- `pnpm test:e2e:ui`
- `OPENROUTER_API_KEY=... pnpm test:llm`

The live LLM evaluation is intentionally not part of CI because it requires a provider key and incurs API usage. It writes an aggregate report to `apps/api/reports/llm-eval-latest.json`; report rows contain case ids and tool-selection results, not raw user text.

## Specification discrepancy

The detailed email-change flow in section 10.2 and the original four-page task PDF specify a one-hour confirmation link. The section 17 gap table says ten minutes. This implementation follows the detailed flow and original task PDF (one hour for the email link) and separately uses ten minutes for the password-verification window. The discrepancy should be confirmed before a production rollout.

## Browser test boundary

The Playwright tests exercise the real Next.js pages and browser interactions while stubbing the API boundary. Database authorization, email token lifecycle, and audit persistence are covered by API/unit tests. The browser suite is not a substitute for the API integration suite.
