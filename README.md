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
