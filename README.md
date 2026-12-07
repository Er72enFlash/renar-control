# Renar Control

Private ops dashboard for Renar Studio. It is one Cloudflare Worker: a Hono API plus a React SPA served as static assets, with D1 for data. It lives at control.renarstudio.com, behind Cloudflare Access.

- **Setup for Eren:** [docs/SETUP.md](docs/SETUP.md)
- **Product context:** [PRODUCT.md](PRODUCT.md)

## Develop

```bash
npm install
cp .dev.vars.example .dev.vars   # local only; DEV_AUTH_BYPASS=1 works on localhost only
npm run db:migrate:local
npm run dev:api                  # Worker on :8787 (cron test: /__scheduled)
npm run dev                      # Vite on :5173, proxies /api to :8787
```

`npm test` runs the unit tests. `npm run build` type-checks both halves and builds `dist/`.

## Deploy

Workers Builds deploys on every push to the production branch:

- Build command: `npm run build`
- Deploy command: `npx wrangler deploy`

The build token has **no D1 permission**, so new migrations in `migrations/` are applied by hand **before** the push that needs them:

```bash
npm run db:migrate:remote
```

Or apply them through the Cloudflare MCP and record each one in `d1_migrations`.

## Layout

```
migrations/          D1 schema (SQL)
src/worker/          Hono API, Access JWT check, Make sync, Telegram alerts, cron
src/shared/types.ts  API types shared by the Worker and the app
src/app/             React app: pages, components, i18n (TR default, EN), styles
public/              self-hosted fonts and brand marks (from renar-studio), theme.js
test/                vitest unit tests
```
