export type RecentReportRow = {
  prNumber: number;
  title: string;
  riskBand: string;
  confidence: number;
  analyzedAt: string;
};

export type IngestedPullRequestRow = {
  prNumber: number;
  title: string;
  authorLogin: string | null;
  mergedAt: string | null;
  state: string;
  updatedAt: string;
  htmlUrl: string;
  completedAiStepCount: number;
  hasStoredRiskReport: boolean;
  hasFullAnalysis: boolean;
  finalSynthesisAnalyzedAt: string | null;
};

export type PullRequestDetailRow = {
  id: number;
  repositoryFullName: string;
  prNumber: number;
  title: string;
  body: string | null;
  state: string;
  isDraft: number;
  authorLogin: string | null;
  createdAt: string;
  updatedAt: string;
  mergedAt: string | null;
  additions: number;
  deletions: number;
  changedFilesCount: number;
  htmlUrl: string;
};

export type PullRequestFileRow = {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  changes: number;
  patch: string | null;
};

export type PullRequestReviewRow = {
  githubReviewId: number;
  reviewerLogin: string | null;
  state: string;
  submittedAt: string | null;
  body: string | null;
};

export type PullRequestCommentRow = {
  githubCommentId: number;
  authorLogin: string | null;
  body: string;
  createdAt: string;
  updatedAt: string;
};

export type PullRequestReviewCommentRow = {
  id: number;
  githubCommentId: number;
  reviewId: number | null;
  inReplyToId: number | null;
  path: string | null;
  line: number | null;
  originalLine: number | null;
  side: string | null;
  originalPosition: number | null;
  authorLogin: string | null;
  body: string;
  createdAt: string;
  updatedAt: string;
  htmlUrl: string | null;
};

export type PullRequestCheckRow = {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  detailsUrl: string | null;
  startedAt: string | null;
  completedAt: string | null;
};

export type PullRequestLabelRow = {
  id: number;
  labelName: string;
  labelDescription: string | null;
  labelColor: string | null;
};

export type PullRequestCommitRow = {
  id: number;
  githubCommitSha: string;
  authorLogin: string | null;
  commitHeadline: string;
  commitMessageFull: string;
  committedAt: string | null;
};

export type PullRequestSignalRow = {
  id: number;
  signalKey: string;
  signalValueString: string | null;
  signalValueNumber: number | null;
  signalValueBoolean: number | null;
  evidenceJson: string | null;
};

export type InvestigatorStepOutputRow = {
  id: number;
  stepKey: string;
  stepVersion: string;
  status: string;
  providerName: string | null;
  modelName: string | null;
  outputJson: string;
  rawOutputText: string | null;
  analyzedAt: string;
};

export type RiskReportRow = {
  id: number;
  reportVersion: string;
  riskBand: string;
  confidence: number;
  score: number;
  summary: string;
  reportJson: string;
  analyzedAt: string;
};

export type PullRequestEvidenceBundle = {
  pullRequest: PullRequestDetailRow;
  files: PullRequestFileRow[];
  reviews: PullRequestReviewRow[];
  comments: PullRequestCommentRow[];
  reviewComments: PullRequestReviewCommentRow[];
  checks: PullRequestCheckRow[];
  labels: PullRequestLabelRow[];
  commits: PullRequestCommitRow[];
  signals: PullRequestSignalRow[];
  repoMemorySummaryJson: string | null;
  changeIntentStep: InvestigatorStepOutputRow | null;
  discussionStep: InvestigatorStepOutputRow | null;
  failureModeStep: InvestigatorStepOutputRow | null;
  rolloutAdvisorStep: InvestigatorStepOutputRow | null;
  conservativeReviewerStep: InvestigatorStepOutputRow | null;
  optimisticReviewerStep: InvestigatorStepOutputRow | null;
  finalSynthesisStep: InvestigatorStepOutputRow | null;
  latestRiskReport: RiskReportRow | null;
};

export type DatabaseSnapshot = {
  repositoryCount: number;
  pullRequestCount: number;
  reportCount: number;
  recentReports: RecentReportRow[];
};

type InvestigatorStepKey =
  | "change_intent_analyzer"
  | "discussion_analyzer"
  | "failure_mode_generator"
  | "rollout_advisor"
  | "conservative_reviewer"
  | "optimistic_reviewer"
  | "final_synthesis";

const requiredDashboardAiStepKeys: InvestigatorStepKey[] = [
  "change_intent_analyzer",
  "discussion_analyzer",
  "failure_mode_generator",
  "rollout_advisor",
  "conservative_reviewer",
  "optimistic_reviewer",
  "final_synthesis",
];

async function getResults<T>(statement: D1PreparedStatement) {
  const { results } = await statement.all<T>();
  return results;
}

async function getLatestInvestigatorStep(
  db: D1Database,
  pullRequestId: number,
  stepKey: InvestigatorStepKey,
) {
  return db
    .prepare(`
      SELECT
        id,
        step_key AS stepKey,
        step_version AS stepVersion,
        status,
        provider_name AS providerName,
        model_name AS modelName,
        output_json AS outputJson,
        raw_output_text AS rawOutputText,
        analyzed_at AS analyzedAt
      FROM investigator_step_outputs
      WHERE pull_request_id = ?
        AND step_key = ?
      ORDER BY analyzed_at DESC
      LIMIT 1
    `)
    .bind(pullRequestId, stepKey)
    .first<InvestigatorStepOutputRow>();
}

async function getLatestRiskReport(db: D1Database, pullRequestId: number) {
  return db
    .prepare(`
      SELECT
        id,
        report_version AS reportVersion,
        risk_band AS riskBand,
        confidence,
        score,
        summary,
        report_json AS reportJson,
        analyzed_at AS analyzedAt
      FROM risk_reports
      WHERE pull_request_id = ?
      ORDER BY analyzed_at DESC
      LIMIT 1
    `)
    .bind(pullRequestId)
    .first<RiskReportRow>();
}

export async function getRecentReports(db: D1Database, limit = 5) {
  const statement = db
    .prepare(`
      SELECT
        pr.pr_number AS prNumber,
        pr.title AS title,
        rr.risk_band AS riskBand,
        rr.confidence AS confidence,
        rr.analyzed_at AS analyzedAt
      FROM risk_reports rr
      INNER JOIN pull_requests pr ON pr.id = rr.pull_request_id
      ORDER BY rr.analyzed_at DESC
      LIMIT ?
    `)
    .bind(limit);

  const { results } = await statement.all<RecentReportRow>();

  return results;
}

export async function getIngestedPullRequests(db: D1Database, repositoryFullName: string, limit = 50) {
  const stepPlaceholders = requiredDashboardAiStepKeys.map(() => "?").join(", ");
  const statement = db
    .prepare(`
      SELECT
        pr.pr_number AS prNumber,
        pr.title AS title,
        pr.author_login AS authorLogin,
        pr.merged_at_github AS mergedAt,
        pr.state AS state,
        pr.updated_at_github AS updatedAt,
        pr.html_url AS htmlUrl,
        COALESCE(ai.completedAiStepCount, 0) AS completedAiStepCount,
        CASE WHEN rr.pullRequestId IS NULL THEN 0 ELSE 1 END AS hasStoredRiskReport,
        CASE
          WHEN COALESCE(ai.completedAiStepCount, 0) = ${requiredDashboardAiStepKeys.length}
            AND rr.pullRequestId IS NOT NULL
          THEN 1
          ELSE 0
        END AS hasFullAnalysis,
        fs.finalSynthesisAnalyzedAt AS finalSynthesisAnalyzedAt
      FROM pull_requests pr
      INNER JOIN repositories r ON r.id = pr.repository_id
      LEFT JOIN (
        SELECT
          pull_request_id AS pullRequestId,
          COUNT(DISTINCT step_key) AS completedAiStepCount
        FROM investigator_step_outputs
        WHERE status = 'completed'
          AND step_key IN (${stepPlaceholders})
        GROUP BY pull_request_id
      ) ai ON ai.pullRequestId = pr.id
      LEFT JOIN (
        SELECT DISTINCT
          pull_request_id AS pullRequestId
        FROM risk_reports
      ) rr ON rr.pullRequestId = pr.id
      LEFT JOIN (
        SELECT
          pull_request_id,
          MAX(analyzed_at) AS finalSynthesisAnalyzedAt
        FROM investigator_step_outputs
        WHERE status = 'completed'
          AND step_key = 'final_synthesis'
        GROUP BY pull_request_id
      ) fs ON fs.pull_request_id = pr.id
      WHERE r.full_name = ?
      ORDER BY hasFullAnalysis DESC, pr.pr_number DESC
      LIMIT ?
    `)
    .bind(...requiredDashboardAiStepKeys, repositoryFullName, limit);

  const rows = await getResults<
    Omit<IngestedPullRequestRow, "hasStoredRiskReport" | "hasFullAnalysis"> & {
      hasStoredRiskReport: number;
      hasFullAnalysis: number;
    }
  >(statement);

  return rows.map((row) => ({
    ...row,
    hasStoredRiskReport: row.hasStoredRiskReport === 1,
    hasFullAnalysis: row.hasFullAnalysis === 1,
  }));
}

export async function getPullRequestEvidence(
  db: D1Database,
  repositoryFullName: string,
  pullRequestNumber: number,
): Promise<PullRequestEvidenceBundle | null> {
  const pullRequest = await db
    .prepare(`
      SELECT
        pr.id AS id,
        r.full_name AS repositoryFullName,
        pr.pr_number AS prNumber,
        pr.title AS title,
        pr.body AS body,
        pr.state AS state,
        pr.is_draft AS isDraft,
        pr.author_login AS authorLogin,
        pr.created_at_github AS createdAt,
        pr.updated_at_github AS updatedAt,
        pr.merged_at_github AS mergedAt,
        pr.additions AS additions,
        pr.deletions AS deletions,
        pr.changed_files_count AS changedFilesCount,
        pr.html_url AS htmlUrl
      FROM pull_requests pr
      INNER JOIN repositories r ON r.id = pr.repository_id
      WHERE r.full_name = ? AND pr.pr_number = ?
      LIMIT 1
    `)
    .bind(repositoryFullName, pullRequestNumber)
    .first<PullRequestDetailRow>();

  if (!pullRequest) {
    return null;
  }

  const [files, reviews, comments, reviewComments, checks, labels, commits, signals, repoMemorySummary, changeIntentStep, discussionStep, failureModeStep, rolloutAdvisorStep, conservativeReviewerStep, optimisticReviewerStep, finalSynthesisStep, latestRiskReport] =
    await Promise.all([
    getResults<PullRequestFileRow>(
      db
        .prepare(`
          SELECT
            filename,
            status,
            additions,
            deletions,
            changes,
            patch
          FROM pull_request_files
          WHERE pull_request_id = ?
          ORDER BY changes DESC, filename ASC
        `)
        .bind(pullRequest.id),
    ),
    getResults<PullRequestReviewRow>(
      db
        .prepare(`
          SELECT
            github_review_id AS githubReviewId,
            reviewer_login AS reviewerLogin,
            state,
            submitted_at AS submittedAt,
            body
          FROM pull_request_reviews
          WHERE pull_request_id = ?
          ORDER BY submitted_at DESC, github_review_id DESC
        `)
        .bind(pullRequest.id),
    ),
    getResults<PullRequestCommentRow>(
      db
        .prepare(`
          SELECT
            github_comment_id AS githubCommentId,
            author_login AS authorLogin,
            body,
            created_at_github AS createdAt,
            updated_at_github AS updatedAt
          FROM pull_request_comments
          WHERE pull_request_id = ?
          ORDER BY created_at_github ASC, github_comment_id ASC
        `)
        .bind(pullRequest.id),
    ),
    getResults<PullRequestReviewCommentRow>(
      db
        .prepare(`
          SELECT
            id,
            github_comment_id AS githubCommentId,
            review_id AS reviewId,
            in_reply_to_id AS inReplyToId,
            path,
            line,
            original_line AS originalLine,
            side,
            original_position AS originalPosition,
            author_login AS authorLogin,
            body,
            created_at_github AS createdAt,
            updated_at_github AS updatedAt,
            html_url AS htmlUrl
          FROM pull_request_review_comments
          WHERE pull_request_id = ?
          ORDER BY created_at_github ASC, github_comment_id ASC
        `)
        .bind(pullRequest.id),
    ),
    getResults<PullRequestCheckRow>(
      db
        .prepare(`
          SELECT
            id,
            name,
            status,
            conclusion,
            details_url AS detailsUrl,
            started_at AS startedAt,
            completed_at AS completedAt
          FROM pull_request_checks
          WHERE pull_request_id = ?
          ORDER BY name ASC, completed_at DESC
        `)
        .bind(pullRequest.id),
    ),
    getResults<PullRequestLabelRow>(
      db
        .prepare(`
          SELECT
            id,
            label_name AS labelName,
            label_description AS labelDescription,
            label_color AS labelColor
          FROM pull_request_labels
          WHERE pull_request_id = ?
          ORDER BY label_name ASC
        `)
        .bind(pullRequest.id),
    ),
    getResults<PullRequestCommitRow>(
      db
        .prepare(`
          SELECT
            id,
            github_commit_sha AS githubCommitSha,
            author_login AS authorLogin,
            commit_headline AS commitHeadline,
            commit_message_full AS commitMessageFull,
            committed_at AS committedAt
          FROM pull_request_commits
          WHERE pull_request_id = ?
          ORDER BY committed_at DESC, github_commit_sha ASC
        `)
        .bind(pullRequest.id),
    ),
    getResults<PullRequestSignalRow>(
      db
        .prepare(`
          SELECT
            id,
            signal_key AS signalKey,
            signal_value_string AS signalValueString,
            signal_value_number AS signalValueNumber,
            signal_value_boolean AS signalValueBoolean,
            evidence_json AS evidenceJson
          FROM risk_signals
          WHERE pull_request_id = ?
          ORDER BY CASE signal_key
            WHEN 'docs_only_change' THEN 1
            WHEN 'tests_changed' THEN 2
            WHEN 'source_changed_without_tests' THEN 3
            WHEN 'risky_path_touched' THEN 4
            WHEN 'total_files_changed' THEN 5
            WHEN 'total_additions' THEN 6
            WHEN 'total_deletions' THEN 7
            WHEN 'review_count' THEN 8
            WHEN 'issue_comment_count' THEN 9
            WHEN 'review_comment_count' THEN 10
            WHEN 'ci_status' THEN 11
            ELSE 99
          END, signal_key ASC
        `)
        .bind(pullRequest.id),
    ),
    db
      .prepare(`
        SELECT
          payload_json AS payloadJson
        FROM repo_memories rm
        INNER JOIN repositories r ON r.id = rm.repository_id
        WHERE r.full_name = ?
          AND rm.memory_type = 'pr_repo_memory_summary'
          AND rm.subject_key = ?
        LIMIT 1
      `)
      .bind(repositoryFullName, `pr/${pullRequestNumber}`)
      .first<{ payloadJson: string | null }>(),
    getLatestInvestigatorStep(db, pullRequest.id, "change_intent_analyzer"),
    getLatestInvestigatorStep(db, pullRequest.id, "discussion_analyzer"),
    getLatestInvestigatorStep(db, pullRequest.id, "failure_mode_generator"),
    getLatestInvestigatorStep(db, pullRequest.id, "rollout_advisor"),
    getLatestInvestigatorStep(db, pullRequest.id, "conservative_reviewer"),
    getLatestInvestigatorStep(db, pullRequest.id, "optimistic_reviewer"),
    getLatestInvestigatorStep(db, pullRequest.id, "final_synthesis"),
    getLatestRiskReport(db, pullRequest.id),
  ]);

  return {
    pullRequest,
    files,
    reviews,
    comments,
    reviewComments,
    checks,
    labels,
    commits,
    signals,
    repoMemorySummaryJson: repoMemorySummary?.payloadJson ?? null,
    changeIntentStep: changeIntentStep ?? null,
    discussionStep: discussionStep ?? null,
    failureModeStep: failureModeStep ?? null,
    rolloutAdvisorStep: rolloutAdvisorStep ?? null,
    conservativeReviewerStep: conservativeReviewerStep ?? null,
    optimisticReviewerStep: optimisticReviewerStep ?? null,
    finalSynthesisStep: finalSynthesisStep ?? null,
    latestRiskReport: latestRiskReport ?? null,
  };
}

export async function getDatabaseSnapshot(db: D1Database): Promise<DatabaseSnapshot> {
  const counts = await db
    .prepare(`
      SELECT
        (SELECT COUNT(*) FROM repositories) AS repositoryCount,
        (SELECT COUNT(*) FROM pull_requests) AS pullRequestCount,
        (SELECT COUNT(*) FROM risk_reports) AS reportCount
    `)
    .first<{
      repositoryCount: number;
      pullRequestCount: number;
      reportCount: number;
    }>();

  return {
    repositoryCount: counts?.repositoryCount ?? 0,
    pullRequestCount: counts?.pullRequestCount ?? 0,
    reportCount: counts?.reportCount ?? 0,
    recentReports: await getRecentReports(db),
  };
}
