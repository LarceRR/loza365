# Loza365

Loza365 is a TypeScript monorepo with a Next.js web app and a NestJS API.

## Requirements

- Node.js 20.9 or newer
- npm

## Getting started

Install dependencies from the repository root:

```sh
npm install
```

Run either app in development mode:

```sh
npm run dev:web
npm run dev:api
```

The web app is available at http://localhost:3000 and the API at
http://localhost:3001.

## Build

```sh
npm run build:web
npm run build:api
```

App source lives in `apps/web` and `apps/api`; each app has its own
TypeScript configuration and package scripts.