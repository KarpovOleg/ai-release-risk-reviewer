# Local-to-Remote D1 Publishing

This project keeps **local D1** as the source of truth for ingestion, deterministic signals, repo memory, and AI investigator outputs.

The public Cloudflare dashboard reads from **remote D1** only.

## Current publish mode

- Mode: **repo-scoped full refresh**
- Source: local analyzed D1
- Target: remote Cloudflare D1 in Wrangler `production`
- Scope: one repository at a time, defaulting to `fastapi/fastapi`

This is intentionally simple and explicit. It is **not** a live sync process and it is **not** incremental yet.

## Workflow

1. Analyze PR data locally into local D1.
2. Prepare a deterministic SQL publish bundle from local D1.
3. Apply schema migrations to remote D1.
4. Publish the prepared SQL bundle into remote D1.

## Commands

From the repo root.

### Local analysis

```bash
pnpm analyzer:backfill -- --limit 200
pnpm analyzer:signals -- --limit 200
pnpm analyzer:repo-memory
pnpm analyzer:workflow:batch -- --limit 20
```

### Local DB preparation

This exports a repo-scoped SQL bundle from local D1 into `.publish/d1-remote/<owner>-<repo>`.

```bash
pnpm analyzer:publish:prepare
```

Optional custom output directory:

```bash
pnpm analyzer:publish:prepare -- --output-dir .publish/d1-remote/manual-fastapi
```

### Remote D1 migration

```bash
pnpm db:migrate:remote
```

### Remote D1 publish/import

```bash
pnpm analyzer:publish:remote
```

Optional custom bundle directory:

```bash
pnpm analyzer:publish:remote -- --bundle-dir .publish/d1-remote/manual-fastapi
```

## What gets published

The publish bundle includes the current dashboard/read-model data for the selected repo:

- repositories
- pull_requests
- pull_request_files
- pull_request_reviews
- pull_request_comments
- pull_request_review_comments
- pull_request_checks
- pull_request_labels
- pull_request_commits
- risk_signals
- repo_memories
- investigator_step_outputs
- risk_reports, if present

## Limitations

- The current approach is **full refresh**, not incremental sync.
- The publish is **repo-scoped**, not global across all repositories.
- The remote publish is **not atomic across all SQL files**. If a later file fails, rerun the same publish bundle to converge remote D1 back to the intended state.
- Remote D1 must already exist and have the latest schema via `pnpm db:migrate:remote`.
- This workflow does **not** run AI in Cloudflare and does **not** add user-triggered live analysis.
