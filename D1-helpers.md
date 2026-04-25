# D1 Helpers

Useful local D1 commands for checking which ingested PRs have stored AI investigator output.

Run all commands from the repo root.

## AI step keys

The current stored investigator step keys are:

- `change_intent_analyzer`
- `discussion_analyzer`
- `failure_mode_generator`
- `rollout_advisor`
- `conservative_reviewer`
- `optimistic_reviewer`
- `final_synthesis`

## PRs that have any AI-generated content

```bash
pnpm --filter web exec wrangler d1 execute release-risk-db --local --command "SELECT pr.pr_number, pr.title, COUNT(iso.step_key) AS ai_step_count, GROUP_CONCAT(iso.step_key) AS stored_steps, MAX(iso.analyzed_at) AS last_ai_at FROM pull_requests pr INNER JOIN repositories r ON r.id = pr.repository_id LEFT JOIN investigator_step_outputs iso ON iso.pull_request_id = pr.id WHERE r.full_name = 'fastapi/fastapi' GROUP BY pr.id HAVING COUNT(iso.step_key) > 0 ORDER BY pr.pr_number DESC LIMIT 50;"
```

## PRs that have the full stored workflow

This means all 7 investigator step rows exist in D1.

```bash
pnpm --filter web exec wrangler d1 execute release-risk-db --local --command "SELECT pr.pr_number, pr.title, COUNT(iso.step_key) AS ai_step_count, MAX(iso.analyzed_at) AS last_ai_at FROM pull_requests pr INNER JOIN repositories r ON r.id = pr.repository_id LEFT JOIN investigator_step_outputs iso ON iso.pull_request_id = pr.id WHERE r.full_name = 'fastapi/fastapi' GROUP BY pr.id HAVING COUNT(iso.step_key) = 7 ORDER BY pr.pr_number DESC;"
```

## PRs missing the main AI summary

This checks for missing `final_synthesis`.

```bash
pnpm --filter web exec wrangler d1 execute release-risk-db --local --command "SELECT pr.pr_number, pr.title FROM pull_requests pr INNER JOIN repositories r ON r.id = pr.repository_id LEFT JOIN investigator_step_outputs iso ON iso.pull_request_id = pr.id AND iso.step_key = 'final_synthesis' WHERE r.full_name = 'fastapi/fastapi' AND iso.id IS NULL ORDER BY pr.pr_number DESC LIMIT 100;"
```

## PR step coverage plus final report status

This shows which stored AI steps exist for each PR, plus whether the deterministic final report exists.

```bash
pnpm --filter web exec wrangler d1 execute release-risk-db --local --command "SELECT pr.pr_number, pr.title, MAX(CASE WHEN iso.step_key = 'change_intent_analyzer' THEN 1 ELSE 0 END) AS change_intent, MAX(CASE WHEN iso.step_key = 'discussion_analyzer' THEN 1 ELSE 0 END) AS discussion, MAX(CASE WHEN iso.step_key = 'failure_mode_generator' THEN 1 ELSE 0 END) AS failure_modes, MAX(CASE WHEN iso.step_key = 'rollout_advisor' THEN 1 ELSE 0 END) AS rollout, MAX(CASE WHEN iso.step_key = 'conservative_reviewer' THEN 1 ELSE 0 END) AS conservative, MAX(CASE WHEN iso.step_key = 'optimistic_reviewer' THEN 1 ELSE 0 END) AS optimistic, MAX(CASE WHEN iso.step_key = 'final_synthesis' THEN 1 ELSE 0 END) AS final_synthesis, MAX(CASE WHEN rr.report_version = 'policy_overlay_v1' THEN 1 ELSE 0 END) AS final_report FROM pull_requests pr INNER JOIN repositories r ON r.id = pr.repository_id LEFT JOIN investigator_step_outputs iso ON iso.pull_request_id = pr.id LEFT JOIN risk_reports rr ON rr.pull_request_id = pr.id WHERE r.full_name = 'fastapi/fastapi' GROUP BY pr.id ORDER BY pr.pr_number DESC LIMIT 100;"
```

## PRs that have all AI steps but are missing the final deterministic report

These PRs already have all 7 investigator steps stored, but do not yet have `policy_overlay_v1` in `risk_reports`.

```bash
pnpm --filter web exec wrangler d1 execute release-risk-db --local --command "SELECT pr.pr_number, pr.title FROM pull_requests pr INNER JOIN repositories r ON r.id = pr.repository_id LEFT JOIN investigator_step_outputs iso ON iso.pull_request_id = pr.id LEFT JOIN risk_reports rr ON rr.pull_request_id = pr.id WHERE r.full_name = 'fastapi/fastapi' GROUP BY pr.id HAVING MAX(CASE WHEN iso.step_key = 'change_intent_analyzer' THEN 1 ELSE 0 END) = 1 AND MAX(CASE WHEN iso.step_key = 'discussion_analyzer' THEN 1 ELSE 0 END) = 1 AND MAX(CASE WHEN iso.step_key = 'failure_mode_generator' THEN 1 ELSE 0 END) = 1 AND MAX(CASE WHEN iso.step_key = 'rollout_advisor' THEN 1 ELSE 0 END) = 1 AND MAX(CASE WHEN iso.step_key = 'conservative_reviewer' THEN 1 ELSE 0 END) = 1 AND MAX(CASE WHEN iso.step_key = 'optimistic_reviewer' THEN 1 ELSE 0 END) = 1 AND MAX(CASE WHEN iso.step_key = 'final_synthesis' THEN 1 ELSE 0 END) = 1 AND MAX(CASE WHEN rr.report_version = 'policy_overlay_v1' THEN 1 ELSE 0 END) = 0 ORDER BY pr.pr_number DESC;"
```

## Count of PRs ready for final deterministic report backfill

```bash
pnpm --filter web exec wrangler d1 execute release-risk-db --local --command "SELECT COUNT(*) AS prs_ready_for_final_report FROM ( SELECT pr.id FROM pull_requests pr INNER JOIN repositories r ON r.id = pr.repository_id LEFT JOIN investigator_step_outputs iso ON iso.pull_request_id = pr.id LEFT JOIN risk_reports rr ON rr.pull_request_id = pr.id WHERE r.full_name = 'fastapi/fastapi' GROUP BY pr.id HAVING MAX(CASE WHEN iso.step_key = 'change_intent_analyzer' THEN 1 ELSE 0 END) = 1 AND MAX(CASE WHEN iso.step_key = 'discussion_analyzer' THEN 1 ELSE 0 END) = 1 AND MAX(CASE WHEN iso.step_key = 'failure_mode_generator' THEN 1 ELSE 0 END) = 1 AND MAX(CASE WHEN iso.step_key = 'rollout_advisor' THEN 1 ELSE 0 END) = 1 AND MAX(CASE WHEN iso.step_key = 'conservative_reviewer' THEN 1 ELSE 0 END) = 1 AND MAX(CASE WHEN iso.step_key = 'optimistic_reviewer' THEN 1 ELSE 0 END) = 1 AND MAX(CASE WHEN iso.step_key = 'final_synthesis' THEN 1 ELSE 0 END) = 1 AND MAX(CASE WHEN rr.report_version = 'policy_overlay_v1' THEN 1 ELSE 0 END) = 0 );"
```
