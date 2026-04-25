# AI Release Risk Reviewer

**AI drives the investigation. Deterministic logic provides evidence and guardrails.**

AI Release Risk Reviewer is a read-only, AI-first system that analyzes pull requests and produces a structured release-risk assessment before code ships.

The goal is not to replace human reviewers or CI checks. The goal is to give engineering teams a smarter, faster way to understand **what changed, why it may be risky, what evidence is missing, and what should be verified before release**.

This project is designed as a **shadow analysis tool**: it does not post to GitHub, modify repositories, or gate merges. Instead, it observes public pull requests, builds an evidence store from repository activity, and runs an AI investigator workflow over that evidence to generate grounded, explainable risk reports.

## Why this project exists

Engineering teams already have many useful signals: changed files, reviews, CI status, test changes, discussion threads, and historical bugfix patterns. But those signals are scattered across GitHub and are often interpreted manually, inconsistently, or too late.

This project brings those signals together and asks a better question than “did CI pass?”:

**Is this pull request likely to create release risk, and what should we do about it?**

That makes it a practical AI application for engineering leadership, not just a code-generation demo.

## What makes it AI-first

The core idea is that the LLM is not used only for summarization. It acts as a **read-only engineering investigator**.

Given a pull request, the system:

- understands the intent of the change
- analyzes the PR description and discussion comments
- inspects risky files and subsystems
- uses deterministic signals and repository history to spot test-related risk
- proposes realistic failure modes
- advises on rollout caution and verification steps
- compares the change with similar historical PRs
- synthesizes uncertainty and confidence from multiple viewpoints
- applies a deterministic policy overlay on top of stored AI outputs

The AI does not operate blindly. It can only reason over collected evidence, and every conclusion is tied back to observable repository data.

## Architecture

The system follows a simple principle:

**GitHub data → Evidence store → AI investigator workflow → Structured risk report → Deterministic policy overlay**

### 1. GitHub data ingestion
The system reads pull request metadata from public repositories, including:

- PR title, body, commits, changed files, timestamps
- review activity and PR discussion comments
- CI/check status
- merge outcomes and historical pull request patterns

### 2. Evidence store
All repository signals are normalized into a local evidence store. This gives the AI a stable, queryable view of the change instead of forcing it to reason over raw GitHub pages.

### 3. AI investigator workflow
A multi-step AI workflow analyzes the pull request through specialized lenses:

- **Change-intent analyzer**  
  Classifies what kind of change this is, what parts of the system it touches, and what the likely blast radius is.

- **Discussion analyzer**  
  Reviews PR comments and review discussion for signals such as reviewer concern, unresolved ambiguity, scope creep, or design uncertainty.

- **Failure-mode generator**  
  Predicts plausible ways the change could fail in production and connects those risks to concrete checks.

- **Rollout advisor**  
  Recommends whether the change looks safe for normal release, staged rollout, extra validation, or elevated human review.

- **Conservative and optimistic reviewer passes**  
  Challenge the earlier outputs from two different release-review perspectives before the final synthesis.

- **Final synthesis**  
  Produces the main AI summary while keeping the final risk band anchored by deterministic policy logic.

Repo memory is injected as repository-derived context throughout the workflow rather than treated as a standalone free-form agent.

### 4. Deterministic policy overlay
The final report is constrained by deterministic signals and policy logic, such as:

- diff size and churn
- sensitive directories or subsystems
- missing or weak test evidence
- review coverage
- CI/check failures
- historical risk patterns

This keeps the system explainable and grounded. AI leads the investigation, but hard signals still anchor the outcome.

## Result

For each pull request, the system produces a structured report such as:

- overall risk level
- confidence score
- likely blast radius
- key evidence
- deterministic test-related signals
- potential failure modes
- rollout cautions
- recommended pre-merge checks
- similar historical PR patterns

The result is not just a score. It is a **decision-support artifact** for engineers and engineering leaders.

## Why this project matters

This project sits at the intersection of:

- AI-assisted software delivery
- release engineering
- engineering productivity
- quality and risk management
- human-in-the-loop decision systems

It shows how AI can be applied to real engineering workflows in a way that is useful, auditable, and operationally realistic.

## Why this is a strong engineering leadership project

This project reflects how an Engineering Manager should think about AI adoption:

- start with a real workflow problem
- use AI where semantic reasoning adds value
- keep decisions grounded in evidence
- add policy and guardrails around the model
- make outputs explainable to humans
- optimize for trust, not novelty

In other words, this is not “an LLM wrapped around GitHub.”  
It is an **AI-first release-risk investigation system** designed with the same concerns an engineering leader would bring to production software: reliability, explainability, risk reduction, and practical team value.

## Interview pitch

I built this project to explore how AI can improve engineering decision-making before release, not just generate code. The system ingests pull request data, review discussion, CI signals, and historical repository patterns, then runs a multi-step AI investigation to understand change intent, surface test-related risk signals, predict failure modes, and recommend rollout caution. The key design principle is that AI drives the investigation, while deterministic logic provides evidence and guardrails. That makes the output useful for real engineering teams: explainable, grounded, and aligned with how release risk is actually managed.

## Current scope

The current implementation is set up for:

- **Target repo:** `fastapi/fastapi`
- **Mode:** read-only shadow analysis
- **Initial analysis:** local-first
- **Database:** D1 in local development, then Cloudflare D1 remotely
- **Public deployment:** Cloudflare dashboard serving precomputed analyses
- **No GitHub write interactions**

## Local vs deployed architecture

- **Local analyzer workflow**
  Uses the `packages/analyzer` CLI, Ollama on `localhost`, and local D1 via Wrangler. This is where ingestion, deterministic signals, repo memory, and AI investigator steps run today.
- **Deployed dashboard workflow**
  Uses the `apps/web` Cloudflare Worker built through OpenNext. The deployed app reads from remote Cloudflare D1 only and stays read-only. It does not trigger live analysis, call Ollama, or mutate GitHub.
- **Shared contract**
  Both local and deployed modes use the same normalized D1 schema and the same `DB` binding name in the web app. Only the backing database changes: local D1 in development, remote D1 in production.

## Monorepo layout

```text
apps/
  web/         Next.js dashboard + Cloudflare Worker runtime
packages/
  analyzer/    GitHub ingestion, evidence building, AI investigator workflow
```

## Local development

Normal local development uses real GitHub-ingested data, not demo rows.

1. Install dependencies:

```bash
pnpm install
```

2. Configure your GitHub PAT and save it in `.env`:

```bash
cp .env.example .env
```

3. Apply the local D1 schema:

```bash
pnpm db:setup:local
```

4. Ingest recent real pull requests from `fastapi/fastapi`:

```bash
pnpm ingest:latest
```

5. Compute deterministic signals:

```bash
pnpm signals:latest
```

6. Build repo memory from stored PRs:

```bash
pnpm analyzer:repo-memory
```

7. Run the AI investigator workflow for one PR. This also writes the final deterministic report:

```bash
pnpm analyzer:workflow:pr -- --pr-number 15112
```

8. Start the dashboard:

```bash
pnpm dev
```

If you want a one-command bootstrap for steps 3 and 4 only, use:

```bash
pnpm dev:bootstrap
```

## Cloudflare deployment

The public dashboard deploys from `apps/web` through OpenNext and reads from remote D1 in the `production` Wrangler environment.

Before the first remote migration or deploy:

1. Keep the analyzer local-first. Do not move Ollama or live PR analysis into the deployed app.
2. Use the configured production D1 database in `apps/web/wrangler.jsonc`.
3. Apply remote migrations before the first publish or deploy.

Wrangler is intentionally installed in `apps/web`, because that package owns the Cloudflare Worker and `wrangler.jsonc`. The repo root exposes wrapper scripts so you can run the common Cloudflare commands from the root without relying on a global install.

Current data publishing is intentionally simple:

- local D1 stays the source of truth for development and analysis
- remote D1 is populated by a repo-scoped full-refresh publish bundle prepared locally
- the deployed dashboard stays read-only and serves precomputed results only

Common commands:

```bash
pnpm wrangler:version
pnpm wrangler:login
pnpm d1:create:remote
pnpm db:migrate:local
pnpm db:migrate:remote
pnpm analyzer:publish:prepare
pnpm analyzer:publish:remote
pnpm deploy:cloudflare
```

See [docs/D1_PUBLISHING.md](docs/D1_PUBLISHING.md) for the exact local-to-remote D1 publish workflow and limitations.

## Next steps

1. Implement a dedicated test-gap analyst instead of relying only on deterministic test-related signals.
2. Scale the historical backfill closer to the intended last ~1000 PRs for stronger repo memory.
3. Add scheduled remote refresh on Cloudflare once the local-first publish flow is stable.
