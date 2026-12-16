# API

NestJS API for Loza365. The root [README](../../README.md) covers setup, local database configuration, application flows, and workspace commands.

From the repository root, use the pnpm workspace:

- `pnpm --filter @loza365/api dev` starts the API with watch mode.
- `pnpm --filter @loza365/api test` runs API unit tests.
- `pnpm --filter @loza365/api test:e2e` runs database-backed integration tests; use only a verified disposable database.
- `pnpm --filter @loza365/api lint` checks API source and tests.
- `pnpm --filter @loza365/api build` builds the API.

See `src/main.ts`, `src/app.module.ts`, and `prisma/schema.prisma` for application bootstrap, module wiring, and data model.
