# Cloudflare Deployment

This project keeps analysis local-first while making the dashboard deployable publicly on Cloudflare.

## Architecture

- Local analyzer:
  - runs from `packages/analyzer`
  - uses Ollama on `http://localhost:11434`
  - reads and writes local D1 via Wrangler
- Deployed dashboard:
  - runs from `apps/web`
  - is built with OpenNext for Cloudflare Workers
  - reads remote Cloudflare D1 through the same `DB` binding name
  - does not run live AI analysis
  - stays read-only / shadow-analysis only

The deployed app serves precomputed, stored results only.

Local analyzed data is published into remote D1 explicitly through the repo-scoped full-refresh workflow documented in [D1_PUBLISHING.md](./D1_PUBLISHING.md).

## Wrangler config

`apps/web/wrangler.jsonc` is split intentionally:

- top-level bindings and vars:
  - used by local development and local preview
  - local D1 is resolved through Wrangler/Miniflare
- `env.production`:
  - used for remote D1 migrations and public deploys
  - is configured to point at the production D1 database for this demo project

The current production D1 entry is:

```json
{
  "binding": "DB",
  "database_name": "ai-release-risk-reviewer-prod",
  "database_id": "77595a69-a9b3-4848-a6ed-6af3465763db"
}
```

## Where Wrangler lives

Wrangler belongs to the `apps/web` package, because that package contains the Cloudflare Worker app and the `wrangler.jsonc` deployment config.

You can run Cloudflare commands in either of these ways:

- from the repo root via the root wrapper scripts
- from `apps/web` directly via the package-local scripts

The root wrappers are the recommended path for day-to-day use because they keep the workflow reproducible without relying on a global `wrangler` install.

## Commands

From the repo root:

### Check local Wrangler

```bash
pnpm wrangler:version
```

### Log into Cloudflare

```bash
pnpm wrangler:login
```

### Create the remote D1 database

```bash
pnpm d1:create:remote
```

### Local dev

```bash
pnpm dev
```

### Local D1 migrations

```bash
pnpm db:migrate:local
```

### Remote D1 migrations

```bash
pnpm db:migrate:remote
```

### Prepare local analyzed data for publish

```bash
pnpm analyzer:publish:prepare
```

### Publish prepared local data into remote D1

```bash
pnpm analyzer:publish:remote
```

### Cloudflare deploy

```bash
pnpm deploy:cloudflare
```

## Notes

- The analyzer package remains local-only and does not require Cloudflare execution.
- The public app should read from remote D1 only.
- Do not add user-triggered live analysis to the deployed app.
- Current remote data publishing is repo-scoped full refresh, not incremental sync.
