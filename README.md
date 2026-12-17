# Loza365

Loza365 is a TypeScript monorepo with a Next.js web app and a NestJS API.

## Requirements

- Node.js 20.9 or newer
- pnpm 12
- Docker Compose

## Getting started

Install dependencies and configure the local environment:

```powershell
pnpm install
Copy-Item .env.example .env
pnpm db:up
pnpm db:reset
```

`db:reset` applies the flat, numbered SQL migrations in
`apps/api/prisma/migrations/` and imports the unchanged synthetic fixture from
`apps/api/demo.json`. The importer validates its Zod schema, references,
uniqueness, and current ownership intervals before writing the data. Demo users
share the password in `DEMO_PASSWORD`; it is stored as a scrypt hash. By
default, `FIXED_NOW` is the fixture timestamp, `2026-12-14T12:00:00+03:00`.
Migration `0005` archives legacy v1 tables as `legacy_v1_*` instead of dropping
them. Both `db:reset` and `db:seed` are restricted to loopback databases.

The local PostgreSQL container listens on port `5433`; set `DATABASE_URL` in
`.env` to override it. `db:reset` recreates the local `public` schema.

Start both applications:

```sh
pnpm dev
```

The API is available at http://localhost:3001 and the web app at
http://localhost:3000. Open the web app to choose a synthetic test profile and
sign in. The API exposes `GET /auth/test-profiles`, `POST /auth/fake-login`,
`GET /auth/me`, `POST /auth/logout`, and the authenticated customer chat at
`GET /chat/conversation`, `GET /chat/messages`, and `POST /chat/messages`.
Fake login is disabled in production.
The customer chat LLM provider is selected with `LLM_PROVIDER` (`openrouter` or
`replicate`; defaults to `openrouter`). For OpenRouter, set `OPENROUTER_API_KEY`;
`OPENROUTER_MODEL` defaults to `openai/gpt-4o-mini`. For Replicate, set
`REPLICATE_API_TOKEN`; `REPLICATE_MODEL` defaults to
`deepseek-ai/deepseek-v3.1`. The Replicate adapter uses DeepSeek V3.1's native
prompt and tool-call format, so use a compatible DeepSeek V3.1 model when
changing that setting. Provider credentials remain on the API server. Chat
messages and tool context are sent to the selected external provider; do not
send real customer data or secrets until its data-handling terms have been
reviewed. OpenRouter remains disabled in production; selecting Replicate is an
explicit opt-in to that provider.

After `pnpm db:reset`, run the standalone local API security checks with
`pnpm security:check` while the API is running. The script only contacts
loopback URLs, validates chat authentication, role, cursor isolation and input
boundaries, and does not send a chat message to the model.

## Build and tests

```sh
pnpm build:api
pnpm build:web
pnpm test
pnpm test:e2e
pnpm lint:api
pnpm lint:web
```

App source lives in `apps/web` and `apps/api`; each app has its own
TypeScript configuration and package scripts.
