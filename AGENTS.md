# AGENTS.md

## Project Brief

- Read [docs/CONTEXT_FOR_CODEX.md](docs/CONTEXT_FOR_CODEX.md) before making architectural or workflow changes.
- Project: AI Release Risk Reviewer
- Mode: read-only shadow analysis only
- Initial target repo: `fastapi/fastapi`
- Product shape: normalized GitHub evidence, deterministic signals, AI investigation, stored reports, read-only dashboard

## Hard Rules

- Never post to GitHub, mutate external repositories, create PR comments, or publish check-runs/status updates.
- Use TypeScript only for application, analyzer, and runtime code.
- Use local D1 via Wrangler for development and local testing.
- Default AI provider is Ollama on localhost.
- Default model is `llama3.2`.
- All AI investigator steps must use strict structured JSON outputs with schema validation.
- Prefer normalized D1 evidence as agent input; do not use raw GitHub HTML as primary agent context.
- Keep agent outputs grounded with `evidence_refs`.
- Keep the system read-only and deterministic unless a task explicitly expands that scope.

## Boundaries

- Do not replace existing architecture decisions without first explaining why.
- Do not introduce new external services, paid APIs, or cloud dependencies unless explicitly requested.
- Do not add broad abstractions or framework-heavy refactors unless they clearly reduce complexity.
- Prefer extending existing modules over creating parallel implementations.
- Keep database migrations forward-only and explicit.

## LLM vs Deterministic Logic

- Do not require the LLM to produce fields that are better computed deterministically.
- If a field is policy-like, easily inferred, or derived from other fields, compute it in code after parsing the model output.
- Ask the LLM for:
  - interpretation
  - classification
  - prioritization
  - hypotheses
  - explanation
- Prefer deterministic code for:
  - booleans derived from other fields
  - policy overlays
  - simple enums that follow explicit rules
  - normalization and defaulting
- Validate the final normalized result against the internal schema before storing it.
- Keep raw model output for debugging when practical.
- Do not silently coerce broad invalid model output into valid output; only allow narrow, explicit normalization where justified.

## AI Output Rules

- Every AI investigator result should store:
  - validated structured output
  - raw model output when practical
- If model output fails schema validation, fail safely and surface the error clearly.
- Do not silently coerce invalid model output into valid output.
- Keep prompts concise, evidence-bound, and engineering-specific.
- Avoid generic product-language or vague risk statements.
- Use strict JSON schema validation for every agent result.

## UI Rules

- Keep the dashboard read-only.
- Clearly separate observed evidence from AI interpretation.
- Prefer simple, developer-focused UI over polished but complex UI.
- Show `evidence_refs` in a readable way when practical.

## Working Style

- Prefer small, focused changes over broad refactors.
- Preserve idempotent persistence where practical.
- Keep local development simple and reproducible.
- After implementation, explain every file change and include the relevant run or test commands.