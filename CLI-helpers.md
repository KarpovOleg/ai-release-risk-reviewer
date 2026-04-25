# CLI Helpers

Useful bash commands for local setup, ingestion, deterministic analysis, AI investigator runs, and local dashboard work.

Run all commands from the repo root.

## First-time setup

```bash
corepack enable
pnpm install
```

If `pnpm install` asks for build-script approval, approve these:

- `esbuild`
- `sharp`
- `workerd`

Then rerun:

```bash
pnpm install
```

Create local env:

```bash
cp .env.example .env
```

Set at least:

```bash
GITHUB_TOKEN=your_pat_here
AI_PROVIDER=ollama
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=llama3.2
OLLAMA_NUM_CTX=8192
```

Optional, if you want to avoid repeating repo flags in analyzer commands:

```bash
TARGET_OWNER=fastapi
TARGET_REPO=fastapi
```

## Local database setup

Apply local migrations:

```bash
pnpm db:migrate:local
```

Schema-only local setup:

```bash
pnpm db:setup:local
```

## Cloudflare / Wrangler

Wrangler is installed locally in `apps/web`, because that package owns the Cloudflare Worker and `wrangler.jsonc`.

Recommended commands from the repo root:

```bash
pnpm wrangler:version
pnpm wrangler:login
pnpm d1:create:remote
pnpm db:migrate:remote
pnpm deploy:cloudflare
```

If you prefer to run them inside `apps/web`:

```bash
cd apps/web
pnpm wrangler:version
pnpm wrangler:login
pnpm d1:create:remote
pnpm db:migrate:remote
pnpm deploy:cloudflare
```

## Remote D1 publish

Prepare a repo-scoped publish bundle from local analyzed D1:

```bash
pnpm analyzer:publish:prepare
```

Publish bundle files land in:

```bash
.publish/d1-remote/fastapi-fastapi
```

Apply remote schema migrations first:

```bash
pnpm db:migrate:remote
```

Then publish the prepared bundle into remote D1:

```bash
pnpm analyzer:publish:remote
```

Then deploy the public dashboard:

```bash
pnpm deploy:cloudflare
```

Custom output/bundle directory:

```bash
pnpm analyzer:publish:prepare -- --output-dir .publish/d1-remote/manual-fastapi
pnpm analyzer:publish:remote -- --bundle-dir .publish/d1-remote/manual-fastapi
```

## Local development

Start the app:

```bash
pnpm dev
```

Production-style local preview:

```bash
pnpm preview
```

Typecheck everything:

```bash
pnpm typecheck
```

Build the web app:

```bash
pnpm build
```

## Cleaning

Full local clean, including local D1 state:

```bash
pnpm clean
```

Clean build and install artifacts but keep local D1:

```bash
pnpm clean:keep-db
```

Equivalent manual command:

```bash
rm -rf \
  node_modules \
  packages/analyzer/node_modules \
  packages/analyzer/dist \
  apps/web/node_modules \
  apps/web/.next \
  apps/web/.open-next \
  apps/web/tsconfig.tsbuildinfo \
  coverage
```

## Ollama

Start the local Ollama server if needed:

```bash
ollama serve
```

Pull the default model:

```bash
ollama pull llama3.2
```

Check local models:

```bash
ollama list
```

Check loaded/running models:

```bash
ollama ps
```

Smoke-test the configured AI provider:

```bash
pnpm analyzer:ai:smoke
```

## GitHub ingestion

Latest 20 PRs:

```bash
pnpm ingest:latest
```

Equivalent explicit backfill command:

```bash
pnpm analyzer:backfill -- --mode recent-updated --limit 20
```

Merged since a date:

```bash
pnpm analyzer:backfill -- --mode merged-since-date --merged-since-date 2025-01-01
```

PR number range:

```bash
pnpm analyzer:backfill -- --mode pr-number-range --pr-number-start 14000 --pr-number-end 14100
```

Backfill with no patch storage:

```bash
pnpm analyzer:backfill -- --limit 200 --patch-storage-mode none
```

Backfill with truncated patches:

```bash
pnpm analyzer:backfill -- --limit 200 --patch-storage-mode truncated --patch-max-length 4000
```

Backfill with full patches:

```bash
pnpm analyzer:backfill -- --limit 20 --patch-storage-mode full
```

## Deterministic signals

Latest 20 stored PRs:

```bash
pnpm analyzer:signals
```

Explicit latest 20:

```bash
pnpm analyzer:signals -- --mode recent-updated --limit 20
```

Signals for stored PRs merged since a date:

```bash
pnpm analyzer:signals -- --mode merged-since-date --merged-since-date 2025-01-01
```

Signals for a PR-number range:

```bash
pnpm analyzer:signals -- --mode pr-number-range --pr-number-start 14000 --pr-number-end 14100
```

One PR:

```bash
pnpm analyzer:signals -- --pr-number 15112
```

## Repo memory

Build repo memory for all stored PRs:

```bash
pnpm analyzer:repo-memory
```

Repo memory for stored PRs merged since a date:

```bash
pnpm analyzer:repo-memory -- --mode merged-since-date --merged-since-date 2025-01-01
```

Repo memory for a stored PR-number range:

```bash
pnpm analyzer:repo-memory -- --mode pr-number-range --pr-number-start 14000 --pr-number-end 14100
```

## AI investigator workflow

Run the Change Intent Analyzer for one PR:

```bash
pnpm analyzer:agent -- --agent change-intent --pr-number 15112
```

Run the Discussion Analyzer for one PR:

```bash
pnpm analyzer:agent -- --agent discussion --pr-number 15112
```

Run the Failure Mode Generator for one PR:

```bash
pnpm analyzer:agent -- --agent failure-mode --pr-number 15112
```

Run the Rollout Advisor for one PR:

```bash
pnpm analyzer:agent -- --agent rollout-advisor --pr-number 15112
```

Run the Conservative Reviewer pass for one PR:

```bash
pnpm analyzer:agent -- --agent conservative-reviewer --pr-number 15112
```

Run the Optimistic Reviewer pass for one PR:

```bash
pnpm analyzer:agent -- --agent optimistic-reviewer --pr-number 15112
```

Run the Final Synthesis pass for one PR:

```bash
pnpm analyzer:agent -- --agent final-synthesis --pr-number 15112 --verbose
```

Dry-run one selected agent:

```bash
pnpm analyzer:agent -- --agent final-synthesis --pr-number 15112 --verbose --dry-run
```

Run the full workflow for one PR:

```bash
pnpm analyzer:workflow:pr -- --pr-number 15112 --verbose
```

Dry-run the full workflow for one PR:

```bash
pnpm analyzer:workflow:pr -- --pr-number 15112 --verbose --dry-run
```

## Batch AI workflow

Latest 20 stored PRs:

```bash
pnpm analyzer:workflow:batch -- --limit 20
```

Dry-run the latest 20:

```bash
pnpm analyzer:workflow:batch -- --limit 20 --dry-run
```

Fail fast on batch errors:

```bash
pnpm analyzer:workflow:batch -- --limit 20 --fail-fast
```

Batch over a PR-number range:

```bash
pnpm analyzer:workflow:batch -- --mode pr-number-range --pr-number-start 14901 --pr-number-end 14920
```

Batch over stored PRs merged since a date:

```bash
pnpm analyzer:workflow:batch -- --mode merged-since-date --merged-since-date 2025-01-01
```

## Sequential PR-number chunks

Three PRs at a time:

```bash
pnpm analyzer:workflow:batch -- --mode pr-number-range --pr-number-start 14901 --pr-number-end 14903
pnpm analyzer:workflow:batch -- --mode pr-number-range --pr-number-start 14904 --pr-number-end 14906
pnpm analyzer:workflow:batch -- --mode pr-number-range --pr-number-start 14907 --pr-number-end 14909
```

Looped chunk run:

```bash
for start in 14901 14904 14907; do
  end=$((start + 2))
  pnpm analyzer:workflow:batch -- --mode pr-number-range --pr-number-start "$start" --pr-number-end "$end"
done
```

## Recommended end-to-end flows

From a clean clone:

```bash
corepack enable
pnpm install
cp .env.example .env
pnpm db:setup:local
pnpm ingest:latest
pnpm dev
```

Fresh local rebuild and reimport:

```bash
pnpm clean
pnpm install
pnpm db:setup:local
pnpm analyzer:backfill -- --limit 200
pnpm analyzer:signals -- --limit 200
pnpm analyzer:repo-memory
pnpm analyzer:workflow:pr -- --pr-number 15112 --verbose
pnpm dev
```

After ingesting 200 PRs:

```bash
pnpm analyzer:signals -- --limit 200
pnpm analyzer:repo-memory
pnpm analyzer:workflow:batch -- --limit 20
pnpm dev
```

## Local D1 inspection

See [`D1-helpers.md`](D1-helpers.md) for query commands covering:

- PRs with any AI content
- PRs with full 7-step AI coverage
- PRs missing `final_synthesis`
- per-step coverage
- one-PR investigator-step inspection
