# Loza365

Loza365 is a TypeScript monorepo with a Next.js web app and a NestJS API. It is a synthetic support-agent demo, not a production customer-support deployment.

## Project documentation

- [Component architecture](docs/architecture.svg)
- [Architecture decisions and trade-offs](docs/DECISIONS.md)
- [Current capabilities and limitations](docs/LIMITATIONS.md)
- [Demo and acceptance scenarios](docs/DEMO.md)
- [Day 7 delivery status](docs/DAY-7-STATUS.md)

## Requirements

- Node.js 20.9 or newer
- pnpm 12
- Docker Compose

## Getting started

Install dependencies and configure the local environment:

~~~powershell
pnpm install
Copy-Item .env.example .env
pnpm db:up
pnpm db:reset
~~~

The reset command is destructive: it recreates the local public schema, applies the numbered SQL migrations and imports the synthetic fixture from apps/api/demo.json. It refuses to run in production and only accepts a loopback database host. Use it only with a disposable local database.

The importer validates the fixture schema, references, unique identifiers and current ownership intervals before writing data. The current snapshot is dated 2026-12-14 12:00 Europe/Moscow. FIXED_NOW uses that timestamp by default so the demo is repeatable.

DEMO_PASSWORD is used by the seed to create the demo profiles' password hash for the protected email-change flow. The profile selector itself uses fake login by profile ID and does not authenticate with that password. Fake login and test-profile listing are disabled in production.

The local PostgreSQL container listens on port 5433. Set DATABASE_URL in .env to override it. Do not point db:reset at a database containing data you need to keep.

Start both applications:

~~~sh
pnpm dev
~~~

The web app is available at http://localhost:3000 and the API at http://localhost:3001. The login page lists synthetic test profiles. The API exposes authenticated customer chat and manager ticket flows.

The assistant uses OpenRouter outside production. Set OPENROUTER_API_KEY in .env; OPENROUTER_MODEL defaults to openai/gpt-4o-mini. The provider is disabled in production until an approved provider is configured. Do not send real customer data to the demo provider.

## Verification

Run the checks relevant to the change:

~~~sh
pnpm typecheck
pnpm lint:api
pnpm lint:web
pnpm test
pnpm test:e2e
pnpm build:api
pnpm build:web
pnpm test:e2e:ui
~~~

Additional checks:

- Start the local API, then run pnpm security:check. The script only contacts loopback addresses and cleans up the test sessions it creates.
- Run pnpm test:llm only when an OpenRouter API key is configured and an external model call is acceptable. The evaluation uses synthetic prompts and writes its result under apps/api/reports/.
- The GitHub Actions workflow runs database migration and seed, lint, typecheck, API unit and integration tests, API and web builds, and Playwright Chromium E2E on pull requests and pushes to main.

Application source lives in apps/api and apps/web. Workspace commands are defined in the root package.json.