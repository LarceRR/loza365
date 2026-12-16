# Repository technical overview

**Scope:** local repository `D:\loza365`, commit `74c07ebd3cba57f66d31c16430e1b8a8c58fcaf0`, inspected 2026-12-16. The Git worktree was clean at inspection. This is a source-grounded overview, not a claim about a deployed environment.

## Identity and stack

The checked-in manifests establish a private pnpm workspace with two application units: `@loza365/api` and `@loza365/web` (`package.json`, `pnpm-workspace.yaml`, package manifests). The API is TypeScript, NestJS 12, Prisma 6 and PostgreSQL (`apps/api/package.json`, `apps/api/prisma/schema.prisma`). The web app is Next.js 16 with React 19 and TypeScript (`apps/web/package.json`). Docker Compose defines only a PostgreSQL 17 Alpine service on host port 5433 (`docker-compose.yml`).

## Units and entry points

- **API:** `apps/api/src/main.ts` creates the Nest app, installs structured/request logging, configures credentialed CORS from `WEB_ORIGIN`, and listens on configured `PORT`. `apps/api/src/app.module.ts` composes config, Prisma, auth, profile, order, certificate, policy, knowledge, conversation, handoff and email-change modules.
- **Web:** App Router pages under `apps/web/src/app/` provide landing/profile selection, login, customer chat, manager workflow, email-change, and a development mailbox. `apps/web/src/app/layout.tsx` is the root UI layout.
- **Database:** Prisma schema and numbered SQL migrations under `apps/api/prisma/`; migration and local reset scripts under `apps/api/scripts/`.

## Main customer flow traced

1. The landing page/profile selection and login UI are in `apps/web/src/app/page.tsx` and `apps/web/src/app/login/page.tsx`.
2. The API `AuthController` exposes profile listing and fake login; `AuthService` rejects those operations in production, looks up the profile, creates a seven-day session, records login audit, and returns a signed cookie (`apps/api/src/auth/auth.controller.ts`, `apps/api/src/auth/auth.service.ts`).
3. The web chat page loads and interacts with `/chat` endpoints (`apps/web/src/app/chat/page.tsx`).
4. `ConversationsController` applies session and role guards, validates request payloads, rate-limits sends/handoffs, and delegates to `ConversationsService` (`apps/api/src/conversations/conversations.controller.ts`).
5. The service obtains/creates a conversation and welcome questionnaire or enqueues a user message; the repository persists it and the gateway publishes updates (`apps/api/src/conversations/conversations.service.ts`, `conversations.repository.ts`, `conversations.gateway.ts`, `assistant-task.processor.ts`).
6. Assistant orchestration and tool execution are internal provider/tool modules; the LLM provider may call OpenRouter outside production per root README/config. The precise worker startup, DB transaction boundaries, and browser polling/socket behavior need fuller tracing in audit stages.

## Data and external boundaries

The Prisma schema defines profile/session authentication, orders/items, certificates/ownership, vine/assignment/nameplate, photo delivery attempts, knowledge articles, conversation messages/tasks, handoff tickets, change requests/jobs, and audit records. PostgreSQL is wired through `apps/api/src/prisma/prisma.service.ts`; migrations are handwritten SQL. Root README says reset imports `apps/api/demo.json`, validates it, and is restricted to loopback databases; those safeguards will be read and verified in the database audit.

Environment names in `.env.example` include `DATABASE_URL`, `PORT`, `NODE_ENV`, `WEB_ORIGIN`, `COOKIE_SECRET`, `FIXED_NOW`, `DEMO_PASSWORD`, `OPENROUTER_API_KEY`, and `OPENROUTER_MODEL` (values intentionally omitted here). Root README documents OpenRouter use for non-production and fake-login restriction in production.

## Documentation comparison

Root README describes project setup and product flows. `apps/api/README.md` is an unmodified NestJS starter guide (including generic npm and Mau deployment instructions); `apps/web/README.md` is an unmodified Next starter guide. These package docs conflict with the actual pnpm workspace and current product structure, so they are confirmed documentation drift, not an implementation defect.

## Existing instructions

`apps/api/CLAUDE.md` consists of `@AGENTS.md`. `apps/api/AGENTS.md` contains Nest guidance and app-specific text; its claims need audit against the code before any edit. `apps/web/AGENTS.md` contains Next version-specific and database safety guidance. No instruction files were changed in Stage 0.

## Open questions

- Runtime environment and actual deployment topology are not represented by the checked-in Compose file alone.
- Whether CI or hosted branch protection imposes required gates is not established by the files inspected so far; full CI inventory is pending.
- Runtime verification, database availability, and integration prerequisites are pending Stage 1.
