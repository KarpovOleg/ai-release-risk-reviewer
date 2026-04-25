# Context for Codex / VSCode

## Locked decisions

- Project: **AI Release Risk Reviewer**
- Goal: emphasize **AI-first investigation** plus **Engineering Manager / release governance** thinking
- Principle: **AI drives the investigation. Deterministic logic provides evidence and guardrails.**
- Mode: **read-only shadow analysis only**
- No posting to GitHub, no PR comments, no check-runs
- Initial target repo: **fastapi/fastapi**
- Initial backfill: roughly **last 1000 PRs**
- GitHub auth: **PAT**, authenticated REST usage
- Initial AI analysis: **local-first**
- Local database: **D1 local via Wrangler**
- Cloud deployment target: **Cloudflare**
- Public product shape: **read-only dashboard with stored analyses**
- Scheduled cloud refresh later: **12h / 24h cron**

## Product framing

This is not “LLM wraps GitHub”.
This is an **AI-first release-risk investigation system**.

The AI should:
- understand change intent
- analyze PR discussion comments
- inspect risky files and subsystems
- identify likely test gaps
- propose realistic failure modes
- advise on rollout caution
- retrieve similar historical PRs
- use historical bugfix PRs to learn “critical” parts of the repo
- debate uncertainty / confidence before final synthesis

Deterministic logic should:
- normalize GitHub evidence
- compute hard signals
- anchor every AI conclusion to evidence IDs
- apply final policy overlay / score bands

## Preferred stack

- Frontend: **Next.js + TypeScript**
- Backend/runtime: **TypeScript on Cloudflare Workers**
- GitHub API: **Octokit.js**
- Database: **D1** (local first)
- AI: local first now; cloud-hosted later only if bounded

## Architectural flow

GitHub data
↓
Evidence store
↓
AI investigator workflow
- change-intent analyzer
- discussion analyzer
- failure-mode generator
- rollout advisor
- conservative reviewer pass
- optimistic reviewer pass
- final synthesis
↓
Structured risk report
↓
Deterministic scoring / policy overlay

## Current implemented workflow

Today the repo already has:

- normalized GitHub evidence ingestion into local D1
- deterministic signals
- repo memory from historical PR patterns
- AI investigator steps for:
  - change intent
  - discussion
  - failure modes
  - rollout advice
  - conservative review
  - optimistic review
  - final synthesis
- deterministic policy overlay persisted into `risk_reports`
- a read-only dashboard that runs locally and can deploy publicly on Cloudflare

Still planned:

- a dedicated test-gap analyst
- larger historical backfill by default
- scheduled Cloudflare refresh

## What to build first

### Phase 1
- D1 schema
- GitHub PR ingestion
- evidence bundle generator
- one saved analysis page
- placeholder AI agent contracts

### Phase 2
- local analysis runner
- report persistence
- similar-PR retrieval
- bugfix-memory builder

### Phase 3
- public dashboard
- scheduled incremental ingestion on Cloudflare

## Tone of implementation

- evidence-first
- explainable
- practical
- product-quality structure, not hackathon chaos
- Deterministic logic should compute derived policy fields after model parsing; the LLM should focus on semantic judgment, not fields that are trivially inferable from explicit rules.
