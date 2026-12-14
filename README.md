# Loza365

Loza365 is a TypeScript monorepo with a Next.js web app and a NestJS API.

## Requirements

- Node.js 20.9 or newer
- npm
- Docker Compose

## Getting started

Install dependencies and prepare local configuration:

```sh
npm install
```

In PowerShell, copy the example configuration and prepare the database:

```powershell
Copy-Item .env.example .env
npm run db:up
npm run db:reset
```

`db:reset` applies Prisma migrations and loads demonstration customer and
manager profiles. The local PostgreSQL container listens on port `5433`; set
`DATABASE_URL` in `.env` to override it.

Start the API and web app in separate terminals:

```sh
npm run dev:api
npm run dev:web
```

The API is available at http://localhost:3001 and the web app at
http://localhost:3000. Open the web app to choose a test profile and sign in.
The API exposes `GET /auth/test-profiles`, `POST /auth/fake-login`,
`GET /auth/me`, and `POST /auth/logout`. Fake login is disabled in production.

## Build and tests

```sh
npm run build:api
npm run build:web
npm run test:api
npm run lint:api
npm run lint:web
```

App source lives in `apps/web` and `apps/api`; each app has its own
TypeScript configuration and package scripts.