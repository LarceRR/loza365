# Web

Next.js App Router frontend for Loza365. The root [README](../../README.md) covers setup and the application flows.

From the repository root, use the pnpm workspace:

- `pnpm --filter @loza365/web dev` starts the development server.
- `pnpm --filter @loza365/web lint` runs ESLint.
- `pnpm --filter @loza365/web build` creates the production build.
- `pnpm --filter @loza365/web test:e2e:ui` runs Playwright browser scenarios.

Routes live under `src/app`; shared interface pieces are under `src/components`.
