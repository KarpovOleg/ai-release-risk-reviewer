import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { BackfillStrategy } from "../backfill/strategy.js";
import { getLocalD1Paths } from "./local-d1.js";
import type { PullRequestRepoMemorySummary, RepoTarget } from "../types/domain.js";

type StoredPullRequestEvidenceSource = {
  repo: RepoTarget;
  pullRequest: {
    id: number;
    number: number;
    title: string;
    body: string | null;
    state: string;
    isDraft: number;
    authorLogin: string | null;
    createdAt: string;
    additions: number;
    deletions: number;
    changedFilesCount: number;
    updatedAt: string;
    mergedAt: string | null;
    htmlUrl: string;
  };
  files: Array<{
    filename: string;
    status: string;
    additions: number;
    deletions: number;
    changes: number;
  }>;
  reviews: Array<{
    githubReviewId: number;
    reviewerLogin: string | null;
    state: string;
    submittedAt: string | null;
    body: string | null;
  }>;
  comments: Array<{
    githubCommentId: number;
    authorLogin: string | null;
    body: string;
    createdAt: string;
    updatedAt: string;
  }>;
  reviewComments: Array<{
    githubCommentId: number;
    reviewId: number | null;
    inReplyToId: number | null;
    authorLogin: string | null;
    body: string;
    path: string | null;
    line: number | null;
    originalLine: number | null;
    side: string | null;
    originalPosition: number | null;
    createdAt: string;
    updatedAt: string;
    htmlUrl: string | null;
  }>;
  checks: Array<{
    name: string;
    status: string;
    conclusion: string | null;
  }>;
  labels: Array<{
    labelName: string;
  }>;
  commits: Array<{
    githubCommitSha: string;
    authorLogin: string | null;
    commitHeadline: string;
    commitMessageFull: string;
    committedAt: string | null;
  }>;
  signals: Array<{
    signalKey: string;
    signalValueString: string | null;
    signalValueNumber: number | null;
    signalValueBoolean: number | null;
    evidenceJson: string | null;
  }>;
  repoMemorySummary: PullRequestRepoMemorySummary | null;
};

export type PullRequestEvidenceSource = StoredPullRequestEvidenceSource;
// Compatibility aliases for older signal/analyzer module names.
export type PullRequestSignalSource = PullRequestEvidenceSource;
export type PullRequestAnalysisSource = PullRequestEvidenceSource;

type PullRequestCandidate = {
  prNumber: number;
  title: string;
};

type SqlParameter = string | number | bigint | Uint8Array | null;

function getRepositoryFullName(repo: RepoTarget) {
  return `${repo.owner}/${repo.repo}`;
}

function collectSqliteFiles(rootDirectory: string, matches: string[] = []) {
  if (!existsSync(rootDirectory)) {
    return matches;
  }

  for (const entry of readdirSync(rootDirectory, { withFileTypes: true })) {
    const fullPath = path.join(rootDirectory, entry.name);

    if (entry.isDirectory()) {
      collectSqliteFiles(fullPath, matches);
      continue;
    }

    if (entry.isFile() && entry.name.endsWith(".sqlite")) {
      matches.push(fullPath);
    }
  }

  return matches;
}

export function getLocalD1SqlitePath() {
  const { appsWebRoot } = getLocalD1Paths();
  const wranglerStateRoot = path.join(appsWebRoot, ".wrangler", "state");
  const matches = collectSqliteFiles(wranglerStateRoot)
    .filter((candidate) => !candidate.endsWith(".sqlite-shm") && !candidate.endsWith(".sqlite-wal"))
    .sort((left, right) => statSync(right).mtimeMs - statSync(left).mtimeMs);

  const sqlitePath = matches[0];

  if (!sqlitePath) {
    throw new Error("Unable to locate a local D1 SQLite file. Run pnpm db:setup:local first.");
  }

  return sqlitePath;
}

export function withLocalD1Database<T>(run: (database: DatabaseSync) => T) {
  const database = new DatabaseSync(getLocalD1SqlitePath());

  try {
    return run(database);
  } finally {
    database.close();
  }
}

function getOne<T>(database: DatabaseSync, sql: string, ...params: SqlParameter[]) {
  return database.prepare(sql).get(...params) as T | undefined;
}

function getAll<T>(database: DatabaseSync, sql: string, ...params: SqlParameter[]) {
  return database.prepare(sql).all(...params) as T[];
}

function parseOptionalJson<T>(payloadJson: string | null | undefined) {
  if (!payloadJson) {
    return null;
  }

  try {
    return JSON.parse(payloadJson) as T;
  } catch {
    return null;
  }
}

function listStoredPullRequestCandidatesWithStrategy(
  database: DatabaseSync,
  repo: RepoTarget,
  strategy: BackfillStrategy,
) {
  const repositoryFullName = getRepositoryFullName(repo);

  switch (strategy.mode) {
    case "recent-updated": {
      const statement = database.prepare(`
        SELECT
          pr.pr_number AS prNumber,
          pr.title AS title
        FROM pull_requests pr
        INNER JOIN repositories r ON r.id = pr.repository_id
        WHERE r.full_name = ?
        ORDER BY pr.updated_at_github DESC, pr.pr_number DESC
        ${strategy.limit === undefined ? "" : "LIMIT ?"}
      `);

      return (strategy.limit === undefined
        ? statement.all(repositoryFullName)
        : statement.all(repositoryFullName, strategy.limit)) as PullRequestCandidate[];
    }
    case "merged-since-date": {
      const statement = database.prepare(`
        SELECT
          pr.pr_number AS prNumber,
          pr.title AS title
        FROM pull_requests pr
        INNER JOIN repositories r ON r.id = pr.repository_id
        WHERE r.full_name = ?
          AND pr.merged_at_github IS NOT NULL
          AND pr.merged_at_github >= ?
        ORDER BY pr.merged_at_github ASC, pr.pr_number ASC
        ${strategy.limit === undefined ? "" : "LIMIT ?"}
      `);
      const mergedSinceTimestamp = `${strategy.mergedSinceDate}T00:00:00Z`;

      return (strategy.limit === undefined
        ? statement.all(repositoryFullName, mergedSinceTimestamp)
        : statement.all(repositoryFullName, mergedSinceTimestamp, strategy.limit)) as PullRequestCandidate[];
    }
    case "pr-number-range": {
      const statement = database.prepare(`
        SELECT
          pr.pr_number AS prNumber,
          pr.title AS title
        FROM pull_requests pr
        INNER JOIN repositories r ON r.id = pr.repository_id
        WHERE r.full_name = ?
          AND pr.pr_number BETWEEN ? AND ?
        ORDER BY pr.pr_number ASC
      `);

      return statement.all(
        repositoryFullName,
        strategy.prNumberStart,
        strategy.prNumberEnd,
      ) as PullRequestCandidate[];
    }
  }
}

export function listStoredPullRequestCandidates(repo: RepoTarget, strategy: BackfillStrategy): PullRequestCandidate[] {
  return withLocalD1Database((database) => {
    return listStoredPullRequestCandidatesWithStrategy(database, repo, strategy);
  });
}

export function listStoredPullRequestSignalCandidates(repo: RepoTarget, limit?: number): PullRequestCandidate[] {
  return listStoredPullRequestCandidates(repo, {
    mode: "recent-updated",
    limit,
  });
}

function loadStoredPullRequest(
  database: DatabaseSync,
  repositoryFullName: string,
  pullRequestNumber: number,
) {
  return getOne<PullRequestEvidenceSource["pullRequest"]>(
    database,
    `
      SELECT
        pr.id AS id,
        pr.pr_number AS number,
        pr.title AS title,
        pr.body AS body,
        pr.state AS state,
        pr.is_draft AS isDraft,
        pr.author_login AS authorLogin,
        pr.created_at_github AS createdAt,
        pr.additions AS additions,
        pr.deletions AS deletions,
        pr.changed_files_count AS changedFilesCount,
        pr.updated_at_github AS updatedAt,
        pr.merged_at_github AS mergedAt,
        pr.html_url AS htmlUrl
      FROM pull_requests pr
      INNER JOIN repositories r ON r.id = pr.repository_id
      WHERE r.full_name = ? AND pr.pr_number = ?
      LIMIT 1
    `,
    repositoryFullName,
    pullRequestNumber,
  );
}

function loadStoredPullRequestFiles(database: DatabaseSync, pullRequestId: number) {
  return getAll<PullRequestEvidenceSource["files"][number]>(
    database,
    `
      SELECT
        filename,
        status,
        additions,
        deletions,
        changes
      FROM pull_request_files
      WHERE pull_request_id = ?
      ORDER BY filename ASC
    `,
    pullRequestId,
  );
}

function loadStoredPullRequestReviews(database: DatabaseSync, pullRequestId: number) {
  return getAll<PullRequestEvidenceSource["reviews"][number]>(
    database,
    `
      SELECT
        github_review_id AS githubReviewId,
        reviewer_login AS reviewerLogin,
        state,
        submitted_at AS submittedAt,
        body
      FROM pull_request_reviews
      WHERE pull_request_id = ?
      ORDER BY submitted_at DESC, github_review_id DESC
    `,
    pullRequestId,
  );
}

function loadStoredPullRequestComments(database: DatabaseSync, pullRequestId: number) {
  return getAll<PullRequestEvidenceSource["comments"][number]>(
    database,
    `
      SELECT
        github_comment_id AS githubCommentId,
        author_login AS authorLogin,
        body,
        created_at_github AS createdAt,
        updated_at_github AS updatedAt
      FROM pull_request_comments
      WHERE pull_request_id = ?
      ORDER BY created_at_github ASC, github_comment_id ASC
    `,
    pullRequestId,
  );
}

function loadStoredPullRequestReviewComments(database: DatabaseSync, pullRequestId: number) {
  return getAll<PullRequestEvidenceSource["reviewComments"][number]>(
    database,
    `
      SELECT
        github_comment_id AS githubCommentId,
        review_id AS reviewId,
        in_reply_to_id AS inReplyToId,
        author_login AS authorLogin,
        body,
        path,
        line,
        original_line AS originalLine,
        side,
        original_position AS originalPosition,
        created_at_github AS createdAt,
        updated_at_github AS updatedAt,
        html_url AS htmlUrl
      FROM pull_request_review_comments
      WHERE pull_request_id = ?
      ORDER BY created_at_github ASC, github_comment_id ASC
    `,
    pullRequestId,
  );
}

function loadStoredPullRequestChecks(database: DatabaseSync, pullRequestId: number) {
  return getAll<PullRequestEvidenceSource["checks"][number]>(
    database,
    `
      SELECT
        name,
        status,
        conclusion
      FROM pull_request_checks
      WHERE pull_request_id = ?
      ORDER BY name ASC
    `,
    pullRequestId,
  );
}

function loadStoredPullRequestLabels(database: DatabaseSync, pullRequestId: number) {
  return getAll<PullRequestEvidenceSource["labels"][number]>(
    database,
    `
      SELECT
        label_name AS labelName
      FROM pull_request_labels
      WHERE pull_request_id = ?
      ORDER BY label_name ASC
    `,
    pullRequestId,
  );
}

function loadStoredPullRequestCommits(database: DatabaseSync, pullRequestId: number) {
  return getAll<PullRequestEvidenceSource["commits"][number]>(
    database,
    `
      SELECT
        github_commit_sha AS githubCommitSha,
        author_login AS authorLogin,
        commit_headline AS commitHeadline,
        commit_message_full AS commitMessageFull,
        committed_at AS committedAt
      FROM pull_request_commits
      WHERE pull_request_id = ?
      ORDER BY committed_at DESC, github_commit_sha ASC
    `,
    pullRequestId,
  );
}

function loadStoredPullRequestSignals(database: DatabaseSync, pullRequestId: number) {
  return getAll<PullRequestEvidenceSource["signals"][number]>(
    database,
    `
      SELECT
        signal_key AS signalKey,
        signal_value_string AS signalValueString,
        signal_value_number AS signalValueNumber,
        signal_value_boolean AS signalValueBoolean,
        evidence_json AS evidenceJson
      FROM risk_signals
      WHERE pull_request_id = ?
      ORDER BY signal_key ASC
    `,
    pullRequestId,
  );
}

function loadStoredPullRequestRepoMemorySummary(
  database: DatabaseSync,
  repositoryFullName: string,
  pullRequestNumber: number,
) {
  const row = getOne<{ payloadJson: string }>(
    database,
    `
      SELECT
        payload_json AS payloadJson
      FROM repo_memories rm
      INNER JOIN repositories r ON r.id = rm.repository_id
      WHERE r.full_name = ?
        AND rm.memory_type = 'pr_repo_memory_summary'
        AND rm.subject_key = ?
      LIMIT 1
    `,
    repositoryFullName,
    `pr/${pullRequestNumber}`,
  );

  return parseOptionalJson<PullRequestRepoMemorySummary>(row?.payloadJson);
}

export function loadStoredPullRequestEvidenceSource(
  repo: RepoTarget,
  pullRequestNumber: number,
): PullRequestEvidenceSource | null {
  return withLocalD1Database((database) => {
    const repositoryFullName = getRepositoryFullName(repo);
    const pullRequest = loadStoredPullRequest(database, repositoryFullName, pullRequestNumber);

    if (!pullRequest) {
      return null;
    }

    return {
      repo,
      pullRequest,
      files: loadStoredPullRequestFiles(database, pullRequest.id),
      reviews: loadStoredPullRequestReviews(database, pullRequest.id),
      comments: loadStoredPullRequestComments(database, pullRequest.id),
      reviewComments: loadStoredPullRequestReviewComments(database, pullRequest.id),
      checks: loadStoredPullRequestChecks(database, pullRequest.id),
      labels: loadStoredPullRequestLabels(database, pullRequest.id),
      commits: loadStoredPullRequestCommits(database, pullRequest.id),
      signals: loadStoredPullRequestSignals(database, pullRequest.id),
      repoMemorySummary: loadStoredPullRequestRepoMemorySummary(database, repositoryFullName, pullRequestNumber),
    };
  });
}

export function loadStoredPullRequestSignalSource(
  repo: RepoTarget,
  pullRequestNumber: number,
): PullRequestSignalSource | null {
  return loadStoredPullRequestEvidenceSource(repo, pullRequestNumber);
}

// Compatibility wrapper for older analyzer entrypoints.
export function loadStoredPullRequestAnalysisSource(
  repo: RepoTarget,
  pullRequestNumber: number,
): PullRequestAnalysisSource | null {
  return loadStoredPullRequestEvidenceSource(repo, pullRequestNumber);
}
