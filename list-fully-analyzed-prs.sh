#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

START_FROM_PR="${START_FROM_PR:-}"
END_AT_PR="${END_AT_PR:-}"
REQUIRE_FINAL_REPORT="${REQUIRE_FINAL_REPORT:-true}"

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

if [[ "$REQUIRE_FINAL_REPORT" != "true" && "$REQUIRE_FINAL_REPORT" != "false" ]]; then
  echo "REQUIRE_FINAL_REPORT must be 'true' or 'false'. Got: $REQUIRE_FINAL_REPORT" >&2
  exit 1
fi

DOTENV_CONFIG_QUIET=true NODE_OPTIONS=--disable-warning=ExperimentalWarning pnpm --filter analyzer exec tsx --eval '
  import { loadAnalyzerEnv } from "./src/config/env.ts";
  import { deterministicPolicyOverlayReportVersion } from "./src/reports/policy-overlay.ts";
  import { withLocalD1Database } from "./src/persistence/local-d1-read.ts";

  loadAnalyzerEnv();

  const repoFullName = `${process.env.TARGET_OWNER ?? "fastapi"}/${process.env.TARGET_REPO ?? "fastapi"}`;
  const startFromPr = process.env.START_FROM_PR ? Number(process.env.START_FROM_PR) : null;
  const endAtPr = process.env.END_AT_PR ? Number(process.env.END_AT_PR) : null;
  const requireFinalReport = (process.env.REQUIRE_FINAL_REPORT ?? "true") === "true";
  const requiredStepKeys = [
    "change_intent_analyzer",
    "discussion_analyzer",
    "failure_mode_generator",
    "rollout_advisor",
    "conservative_reviewer",
    "optimistic_reviewer",
    "final_synthesis",
  ];

  const stepPlaceholders = requiredStepKeys.map(() => "?").join(", ");
  const sqlParams: Array<string | number> = [...requiredStepKeys, repoFullName];
  let rangeClause = "";

  if (startFromPr !== null) {
    rangeClause += " AND pr.pr_number >= ? ";
    sqlParams.push(startFromPr);
  }

  if (endAtPr !== null) {
    rangeClause += " AND pr.pr_number <= ? ";
    sqlParams.push(endAtPr);
  }

  const rows = withLocalD1Database((database) => {
    return database.prepare(`
      SELECT
        pr.pr_number AS prNumber,
        COUNT(DISTINCT CASE WHEN iso.step_key IN (${stepPlaceholders}) THEN iso.step_key END) AS completedStepCount,
        MAX(CASE WHEN rr.report_version = ? THEN 1 ELSE 0 END) AS hasFinalReport
      FROM pull_requests pr
      INNER JOIN repositories r ON r.id = pr.repository_id
      LEFT JOIN investigator_step_outputs iso ON iso.pull_request_id = pr.id
      LEFT JOIN risk_reports rr ON rr.pull_request_id = pr.id
      WHERE r.full_name = ?
      ${rangeClause}
      GROUP BY pr.id
      ORDER BY pr.pr_number ASC
    `).all(...sqlParams.slice(0, requiredStepKeys.length), deterministicPolicyOverlayReportVersion, ...sqlParams.slice(requiredStepKeys.length)) as Array<{
      prNumber: number;
      completedStepCount: number;
      hasFinalReport: number;
    }>;
  });

  for (const row of rows) {
    const hasAllAiSteps = row.completedStepCount === requiredStepKeys.length;
    const hasFinalReport = row.hasFinalReport === 1;

    if (!hasAllAiSteps) {
      continue;
    }

    if (requireFinalReport && !hasFinalReport) {
      continue;
    }

    console.log(String(row.prNumber));
  }
' "$@"
