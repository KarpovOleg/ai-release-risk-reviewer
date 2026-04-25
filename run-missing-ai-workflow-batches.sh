#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

BATCH_SIZE="${BATCH_SIZE:-5}"
START_FROM_PR="${START_FROM_PR:-}"
END_AT_PR="${END_AT_PR:-}"

if ! [[ "$BATCH_SIZE" =~ ^[1-9][0-9]*$ ]]; then
  echo "BATCH_SIZE must be a positive integer. Got: $BATCH_SIZE" >&2
  exit 1
fi

if [[ -n "$START_FROM_PR" ]] && ! [[ "$START_FROM_PR" =~ ^[1-9][0-9]*$ ]]; then
  echo "START_FROM_PR must be a positive integer when provided. Got: $START_FROM_PR" >&2
  exit 1
fi

if [[ -n "$END_AT_PR" ]] && ! [[ "$END_AT_PR" =~ ^[1-9][0-9]*$ ]]; then
  echo "END_AT_PR must be a positive integer when provided. Got: $END_AT_PR" >&2
  exit 1
fi

if [[ -n "$START_FROM_PR" && -n "$END_AT_PR" ]] && (( START_FROM_PR > END_AT_PR )); then
  echo "START_FROM_PR cannot be greater than END_AT_PR." >&2
  exit 1
fi

TARGET_OWNER_VALUE="${TARGET_OWNER:-fastapi}"
TARGET_REPO_VALUE="${TARGET_REPO:-fastapi}"
REPO_FULL_NAME="${TARGET_OWNER_VALUE}/${TARGET_REPO_VALUE}"

declare -a ALL_PRS=()
declare -a PENDING_PRS=()
declare -a SKIPPED_PRS=()
declare -a COMPLETED_PRS=()
declare -a FAILED_PRS=()

while IFS=$'\t' read -r pr_number completed_step_count; do
  if ! [[ "$pr_number" =~ ^[0-9]+$ && "$completed_step_count" =~ ^[0-9]+$ ]]; then
    continue
  fi

  ALL_PRS+=("$pr_number")

  if [[ -n "$START_FROM_PR" ]] && (( pr_number < START_FROM_PR )); then
    continue
  fi

  if [[ -n "$END_AT_PR" ]] && (( pr_number > END_AT_PR )); then
    continue
  fi

  if [[ "$completed_step_count" == "7" ]]; then
    SKIPPED_PRS+=("$pr_number")
  else
    PENDING_PRS+=("$pr_number")
  fi
done < <(
  DOTENV_CONFIG_QUIET=true NODE_OPTIONS=--disable-warning=ExperimentalWarning pnpm --filter analyzer exec tsx --eval '
    import { loadAnalyzerEnv } from "./src/config/env.ts";
    import { withLocalD1Database } from "./src/persistence/local-d1-read.ts";

    loadAnalyzerEnv();

    const repoFullName = `${process.env.TARGET_OWNER ?? "fastapi"}/${process.env.TARGET_REPO ?? "fastapi"}`;
    const requiredStepKeys = [
      "change_intent_analyzer",
      "discussion_analyzer",
      "failure_mode_generator",
      "rollout_advisor",
      "conservative_reviewer",
      "optimistic_reviewer",
      "final_synthesis",
    ];

    const placeholders = requiredStepKeys.map(() => "?").join(", ");

    const rows = withLocalD1Database((database) => {
      return database.prepare(`
        SELECT
          pr.pr_number AS prNumber,
          COUNT(DISTINCT CASE WHEN iso.step_key IN (${placeholders}) THEN iso.step_key END) AS completedStepCount
        FROM pull_requests pr
        INNER JOIN repositories r ON r.id = pr.repository_id
        LEFT JOIN investigator_step_outputs iso ON iso.pull_request_id = pr.id
        WHERE r.full_name = ?
        GROUP BY pr.id
        ORDER BY pr.pr_number ASC
      `).all(...requiredStepKeys, repoFullName) as Array<{ prNumber: number; completedStepCount: number }>;
    });

    for (const row of rows) {
      console.log(`${row.prNumber}\t${row.completedStepCount}`);
    }
  '
)

echo "Repository: $REPO_FULL_NAME"
echo "Total ingested PRs: ${#ALL_PRS[@]}"
echo "Already complete (all 7 AI steps present): ${#SKIPPED_PRS[@]}"
echo "Pending AI workflow: ${#PENDING_PRS[@]}"
echo "Batch size: $BATCH_SIZE"
echo "Start from PR: ${START_FROM_PR:-beginning}"
echo "End at PR: ${END_AT_PR:-end}"

if [[ ${#PENDING_PRS[@]} -eq 0 ]]; then
  echo "No pending PRs found. Nothing to run."
  exit 0
fi

for ((offset=0; offset<${#PENDING_PRS[@]}; offset+=BATCH_SIZE)); do
  batch=("${PENDING_PRS[@]:offset:BATCH_SIZE}")
  batch_number=$((offset / BATCH_SIZE + 1))

  echo
  echo "Batch ${batch_number}: ${batch[*]}"

  for pr_number in "${batch[@]}"; do
    echo "Running PR #${pr_number}"

    if DOTENV_CONFIG_QUIET=true pnpm analyzer:workflow:pr -- --pr-number "$pr_number" --verbose; then
      COMPLETED_PRS+=("$pr_number")
      echo "Completed PR #${pr_number}"
    else
      FAILED_PRS+=("$pr_number")
      echo "Failed PR #${pr_number}" >&2
    fi
  done
done

echo
echo "Completed PR numbers: ${COMPLETED_PRS[*]:-none}"

if [[ ${#FAILED_PRS[@]} -gt 0 ]]; then
  echo "Failed PR numbers: ${FAILED_PRS[*]}" >&2
  exit 1
fi

echo "All pending PRs completed successfully."
