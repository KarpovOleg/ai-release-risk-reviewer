import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { DatabaseSync } from "node:sqlite";
import {
  buildDeterministicSignalStatements,
  buildIngestionStatements,
  buildInvestigatorStepUpsertStatements,
  buildRepoMemoryUpsertStatements,
  buildRepositoryScopedRefreshStatements,
  buildRiskReportUpsertStatements,
  buildStatementBatchSql,
  chunkStatementGroupsForExecution,
  getLocalD1Paths,
} from "../persistence/local-d1.js";
import { withLocalD1Database } from "../persistence/local-d1-read.js";
import type {
  DeterministicSignalPersistenceRecord,
  InvestigatorStepPersistenceRecord,
  RepoMemoryPersistenceRecord,
  RiskReportPersistenceRecord,
} from "../persistence/local-d1.js";
import type {
  NormalizedPullRequestCheck,
  NormalizedPullRequestComment,
  NormalizedPullRequestCommit,
  NormalizedPullRequestFile,
  NormalizedPullRequestLabel,
  NormalizedPullRequestReview,
  NormalizedPullRequestReviewComment,
  PullRequestIngestionRecord,
  RepoTarget,
} from "../types/domain.js";

// This module intentionally implements a simple repo-scoped full refresh.
// Local D1 remains the source of truth for analysis; publishing just exports
// selected stored rows into deterministic SQL batches for remote D1.
const repoRoot = fileURLToPath(new URL("../../../../", import.meta.url));
const defaultPublishRoot = path.join(repoRoot, ".publish", "d1-remote");

type PublishCounts = {
  pullRequests: number;
  files: number;
  reviews: number;
  comments: number;
  reviewComments: number;
  checks: number;
  labels: number;
  commits: number;
  signals: number;
  repoMemories: number;
  investigatorSteps: number;
  riskReports: number;
};

type PublishDataset = {
  ingestionRecords: PullRequestIngestionRecord[];
  signalRecords: DeterministicSignalPersistenceRecord[];
  repoMemories: RepoMemoryPersistenceRecord[];
  investigatorSteps: InvestigatorStepPersistenceRecord[];
  riskReports: RiskReportPersistenceRecord[];
  counts: PublishCounts;
};

export type RemoteD1PublishManifest = {
  formatVersion: 1;
  generatedAt: string;
  mode: "repo-full-refresh";
  repo: RepoTarget;
  repoFullName: string;
  outputDirectory: string;
  includeRiskReports: boolean;
  sqlFiles: string[];
  counts: PublishCounts;
};

type PrepareRemoteD1PublishOptions = {
  repo: RepoTarget;
  outputDirectory?: string;
  includeRiskReports?: boolean;
};

type ApplyRemoteD1PublishOptions = {
  bundleDirectory: string;
  databaseName?: string;
  onFileStart?: (file: string, index: number, total: number) => void;
};

type PublishPullRequestRow = {
  githubPrId: number;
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

type PublishFileRow = {
  prNumber: number;
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  changes: number;
  patch: string | null;
};

type PublishRepoMemoryRow = {
  memoryType: string;
  subjectKey: string;
  payloadJson: string;
  createdAt: string;
};

type PublishInvestigatorStepRow = {
  pullRequestNumber: number;
  stepKey: string;
  stepVersion: string;
  status: string;
  providerName: string | null;
  modelName: string | null;
  outputJson: string;
  rawOutputText: string | null;
  rawResponseJson: string | null;
  analyzedAt: string;
};

type PublishRiskReportRow = {
  pullRequestNumber: number;
  reportVersion: string;
  riskBand: string;
  confidence: number;
  score: number;
  summary: string;
  reportJson: string;
  analyzedAt: string;
};

function getRepositoryFullName(repo: RepoTarget) {
  return `${repo.owner}/${repo.repo}`;
}

export function getDefaultPublishOutputDirectory(repo: RepoTarget) {
  return path.join(defaultPublishRoot, `${repo.owner}-${repo.repo}`);
}

function getOutputDirectory(repo: RepoTarget, explicitOutputDirectory?: string) {
  if (explicitOutputDirectory) {
    return path.resolve(repoRoot, explicitOutputDirectory);
  }

  return getDefaultPublishOutputDirectory(repo);
}

function getAll<T>(database: DatabaseSync, sql: string, ...params: Array<string | number>) {
  return database.prepare(sql).all(...params) as T[];
}

function getOne<T>(database: DatabaseSync, sql: string, ...params: Array<string | number>) {
  return database.prepare(sql).get(...params) as T | undefined;
}

function createEmptyCounts(): PublishCounts {
  return {
    pullRequests: 0,
    files: 0,
    reviews: 0,
    comments: 0,
    reviewComments: 0,
    checks: 0,
    labels: 0,
    commits: 0,
    signals: 0,
    repoMemories: 0,
    investigatorSteps: 0,
    riskReports: 0,
  };
}

function requireRepositoryExists(database: DatabaseSync, repo: RepoTarget) {
  const repositoryFullName = getRepositoryFullName(repo);
  const row = getOne<{ fullName: string }>(
    database,
    `
      SELECT full_name AS fullName
      FROM repositories
      WHERE full_name = ?
      LIMIT 1
    `,
    repositoryFullName,
  );

  if (!row) {
    throw new Error(`No local D1 repository data found for ${repositoryFullName}. Run backfill locally first.`);
  }
}

function loadPublishDataset(repo: RepoTarget, includeRiskReports: boolean): PublishDataset {
  return withLocalD1Database((database) => {
    requireRepositoryExists(database, repo);

    const repositoryFullName = getRepositoryFullName(repo);
    const counts = createEmptyCounts();
    const recordsByPullRequest = new Map<number, PullRequestIngestionRecord>();

    const pullRequestRows = getAll<PublishPullRequestRow>(
      database,
      `
        SELECT
          pr.github_pr_id AS githubPrId,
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
        WHERE r.full_name = ?
        ORDER BY pr.pr_number ASC
      `,
      repositoryFullName,
    );

    for (const row of pullRequestRows) {
      const labels: NormalizedPullRequestLabel[] = [];

      recordsByPullRequest.set(row.prNumber, {
        repo,
        pullRequest: {
          githubId: row.githubPrId,
          number: row.prNumber,
          title: row.title,
          body: row.body,
          state: row.state,
          draft: row.isDraft === 1,
          authorLogin: row.authorLogin,
          htmlUrl: row.htmlUrl,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
          mergedAt: row.mergedAt,
          additions: row.additions,
          deletions: row.deletions,
          changedFiles: row.changedFilesCount,
          // Local D1 does not persist head SHA. Publish SQL does not need it.
          headSha: "",
          labels,
        },
        files: [],
        reviews: [],
        comments: [],
        reviewComments: [],
        checks: [],
        commits: [],
        labels,
      });
    }

    const ingestionRecords = Array.from(recordsByPullRequest.values());
    counts.pullRequests = ingestionRecords.length;

    const pushRow = <T>(prNumber: number, row: T, assign: (record: PullRequestIngestionRecord) => T[]) => {
      const record = recordsByPullRequest.get(prNumber);

      if (!record) {
        throw new Error(`Unable to map publish row back to pull request #${prNumber}.`);
      }

      assign(record).push(row);
    };

    for (const row of getAll<PublishFileRow>(
      database,
      `
        SELECT
          pr.pr_number AS prNumber,
          f.filename AS filename,
          f.status AS status,
          f.additions AS additions,
          f.deletions AS deletions,
          f.changes AS changes,
          f.patch AS patch
        FROM pull_request_files f
        INNER JOIN pull_requests pr ON pr.id = f.pull_request_id
        INNER JOIN repositories r ON r.id = pr.repository_id
        WHERE r.full_name = ?
        ORDER BY pr.pr_number ASC, f.filename ASC
      `,
      repositoryFullName,
    )) {
      pushRow(
        row.prNumber,
        {
          filename: row.filename,
          status: row.status,
          additions: row.additions,
          deletions: row.deletions,
          changes: row.changes,
          patch: row.patch ?? undefined,
        },
        (record) => record.files,
      );
      counts.files += 1;
    }

    for (const row of getAll<NormalizedPullRequestReview & { prNumber: number }>(
      database,
      `
        SELECT
          pr.pr_number AS prNumber,
          rv.github_review_id AS githubReviewId,
          rv.reviewer_login AS reviewerLogin,
          rv.state AS state,
          rv.body AS body,
          rv.submitted_at AS submittedAt
        FROM pull_request_reviews rv
        INNER JOIN pull_requests pr ON pr.id = rv.pull_request_id
        INNER JOIN repositories r ON r.id = pr.repository_id
        WHERE r.full_name = ?
        ORDER BY pr.pr_number ASC, rv.github_review_id ASC
      `,
      repositoryFullName,
    )) {
      pushRow(row.prNumber, row, (record) => record.reviews);
      counts.reviews += 1;
    }

    for (const row of getAll<NormalizedPullRequestComment & { prNumber: number }>(
      database,
      `
        SELECT
          pr.pr_number AS prNumber,
          c.github_comment_id AS githubCommentId,
          c.author_login AS authorLogin,
          c.body AS body,
          c.created_at_github AS createdAt,
          c.updated_at_github AS updatedAt
        FROM pull_request_comments c
        INNER JOIN pull_requests pr ON pr.id = c.pull_request_id
        INNER JOIN repositories r ON r.id = pr.repository_id
        WHERE r.full_name = ?
        ORDER BY pr.pr_number ASC, c.github_comment_id ASC
      `,
      repositoryFullName,
    )) {
      pushRow(row.prNumber, row, (record) => record.comments);
      counts.comments += 1;
    }

    for (const row of getAll<NormalizedPullRequestReviewComment & { prNumber: number }>(
      database,
      `
        SELECT
          pr.pr_number AS prNumber,
          rc.github_comment_id AS githubCommentId,
          rc.review_id AS reviewId,
          rc.in_reply_to_id AS inReplyToId,
          rc.path AS path,
          rc.line AS line,
          rc.original_line AS originalLine,
          rc.side AS side,
          rc.original_position AS originalPosition,
          rc.author_login AS authorLogin,
          rc.body AS body,
          rc.created_at_github AS createdAt,
          rc.updated_at_github AS updatedAt,
          rc.html_url AS htmlUrl
        FROM pull_request_review_comments rc
        INNER JOIN pull_requests pr ON pr.id = rc.pull_request_id
        INNER JOIN repositories r ON r.id = pr.repository_id
        WHERE r.full_name = ?
        ORDER BY pr.pr_number ASC, rc.github_comment_id ASC
      `,
      repositoryFullName,
    )) {
      pushRow(row.prNumber, row, (record) => record.reviewComments);
      counts.reviewComments += 1;
    }

    for (const row of getAll<NormalizedPullRequestCheck & { prNumber: number }>(
      database,
      `
        SELECT
          pr.pr_number AS prNumber,
          ch.name AS name,
          ch.status AS status,
          ch.conclusion AS conclusion,
          ch.details_url AS detailsUrl,
          ch.started_at AS startedAt,
          ch.completed_at AS completedAt
        FROM pull_request_checks ch
        INNER JOIN pull_requests pr ON pr.id = ch.pull_request_id
        INNER JOIN repositories r ON r.id = pr.repository_id
        WHERE r.full_name = ?
        ORDER BY pr.pr_number ASC, ch.name ASC, ch.completed_at ASC
      `,
      repositoryFullName,
    )) {
      pushRow(row.prNumber, row, (record) => record.checks);
      counts.checks += 1;
    }

    for (const row of getAll<NormalizedPullRequestLabel & { prNumber: number }>(
      database,
      `
        SELECT
          pr.pr_number AS prNumber,
          l.label_name AS labelName,
          l.label_description AS labelDescription,
          l.label_color AS labelColor
        FROM pull_request_labels l
        INNER JOIN pull_requests pr ON pr.id = l.pull_request_id
        INNER JOIN repositories r ON r.id = pr.repository_id
        WHERE r.full_name = ?
        ORDER BY pr.pr_number ASC, l.label_name ASC
      `,
      repositoryFullName,
    )) {
      pushRow(row.prNumber, row, (record) => record.labels);
      counts.labels += 1;
    }

    for (const row of getAll<NormalizedPullRequestCommit & { prNumber: number }>(
      database,
      `
        SELECT
          pr.pr_number AS prNumber,
          c.github_commit_sha AS githubCommitSha,
          c.author_login AS authorLogin,
          c.commit_headline AS commitHeadline,
          c.commit_message_full AS commitMessageFull,
          c.committed_at AS committedAt
        FROM pull_request_commits c
        INNER JOIN pull_requests pr ON pr.id = c.pull_request_id
        INNER JOIN repositories r ON r.id = pr.repository_id
        WHERE r.full_name = ?
        ORDER BY pr.pr_number ASC, c.committed_at ASC, c.github_commit_sha ASC
      `,
      repositoryFullName,
    )) {
      pushRow(row.prNumber, row, (record) => record.commits);
      counts.commits += 1;
    }

    const signalRecords = getAll<
      {
        prNumber: number;
        signalKey: DeterministicSignalPersistenceRecord["signals"][number]["signalKey"];
        signalValueString: string | null;
        signalValueNumber: number | null;
        signalValueBoolean: number | null;
        evidenceJson: string | null;
        createdAt: string;
      }
    >(
      database,
      `
        SELECT
          pr.pr_number AS prNumber,
          s.signal_key AS signalKey,
          s.signal_value_string AS signalValueString,
          s.signal_value_number AS signalValueNumber,
          s.signal_value_boolean AS signalValueBoolean,
          s.evidence_json AS evidenceJson,
          s.created_at AS createdAt
        FROM risk_signals s
        INNER JOIN pull_requests pr ON pr.id = s.pull_request_id
        INNER JOIN repositories r ON r.id = pr.repository_id
        WHERE r.full_name = ?
        ORDER BY pr.pr_number ASC, s.signal_key ASC
      `,
      repositoryFullName,
    ).reduce<Map<number, DeterministicSignalPersistenceRecord>>((records, row) => {
      const existing = records.get(row.prNumber);

      if (existing) {
        existing.signals.push({
          signalKey: row.signalKey,
          signalValueString: row.signalValueString,
          signalValueNumber: row.signalValueNumber,
          signalValueBoolean: row.signalValueBoolean === null ? null : row.signalValueBoolean !== 0,
          evidenceJson: row.evidenceJson,
        });
        return records;
      }

      records.set(row.prNumber, {
        repo,
        pullRequestNumber: row.prNumber,
        createdAt: row.createdAt,
        signals: [
          {
            signalKey: row.signalKey,
            signalValueString: row.signalValueString,
            signalValueNumber: row.signalValueNumber,
            signalValueBoolean: row.signalValueBoolean === null ? null : row.signalValueBoolean !== 0,
            evidenceJson: row.evidenceJson,
          },
        ],
      });

      return records;
    }, new Map());

    counts.signals = Array.from(signalRecords.values()).reduce((total, record) => total + record.signals.length, 0);

    const repoMemories = getAll<PublishRepoMemoryRow>(
      database,
      `
        SELECT
          rm.memory_type AS memoryType,
          rm.subject_key AS subjectKey,
          rm.payload_json AS payloadJson,
          rm.created_at AS createdAt
        FROM repo_memories rm
        INNER JOIN repositories r ON r.id = rm.repository_id
        WHERE r.full_name = ?
        ORDER BY rm.memory_type ASC, rm.subject_key ASC
      `,
      repositoryFullName,
    ).map((row) => ({
      repo,
      memoryType: row.memoryType,
      subjectKey: row.subjectKey,
      payloadJson: row.payloadJson,
      createdAt: row.createdAt,
    }));
    counts.repoMemories = repoMemories.length;

    const investigatorSteps = getAll<PublishInvestigatorStepRow>(
      database,
      `
        SELECT
          pr.pr_number AS pullRequestNumber,
          iso.step_key AS stepKey,
          iso.step_version AS stepVersion,
          iso.status AS status,
          iso.provider_name AS providerName,
          iso.model_name AS modelName,
          iso.output_json AS outputJson,
          iso.raw_output_text AS rawOutputText,
          iso.raw_response_json AS rawResponseJson,
          iso.analyzed_at AS analyzedAt
        FROM investigator_step_outputs iso
        INNER JOIN pull_requests pr ON pr.id = iso.pull_request_id
        INNER JOIN repositories r ON r.id = pr.repository_id
        WHERE r.full_name = ?
        ORDER BY pr.pr_number ASC, iso.step_key ASC, iso.step_version ASC
      `,
      repositoryFullName,
    ).map((row) => ({
      repo,
      pullRequestNumber: row.pullRequestNumber,
      stepKey: row.stepKey,
      stepVersion: row.stepVersion,
      status: row.status,
      providerName: row.providerName,
      modelName: row.modelName,
      outputJson: row.outputJson,
      rawOutputText: row.rawOutputText,
      rawResponseJson: row.rawResponseJson,
      analyzedAt: row.analyzedAt,
    }));
    counts.investigatorSteps = investigatorSteps.length;

    const riskReports = includeRiskReports
      ? getAll<PublishRiskReportRow>(
          database,
          `
            SELECT
              pr.pr_number AS pullRequestNumber,
              rr.report_version AS reportVersion,
              rr.risk_band AS riskBand,
              rr.confidence AS confidence,
              rr.score AS score,
              rr.summary AS summary,
              rr.report_json AS reportJson,
              rr.analyzed_at AS analyzedAt
            FROM risk_reports rr
            INNER JOIN pull_requests pr ON pr.id = rr.pull_request_id
            INNER JOIN repositories r ON r.id = pr.repository_id
            WHERE r.full_name = ?
            ORDER BY pr.pr_number ASC, rr.report_version ASC
          `,
          repositoryFullName,
        ).map((row) => ({
          repo,
          pullRequestNumber: row.pullRequestNumber,
          reportVersion: row.reportVersion,
          riskBand: row.riskBand,
          confidence: row.confidence,
          score: row.score,
          summary: row.summary,
          reportJson: row.reportJson,
          analyzedAt: row.analyzedAt,
        }))
      : [];
    counts.riskReports = riskReports.length;

    if (
      counts.pullRequests === 0 &&
      counts.repoMemories === 0 &&
      counts.investigatorSteps === 0 &&
      counts.riskReports === 0
    ) {
      throw new Error(`No publishable local D1 data found for ${repositoryFullName}.`);
    }

    return {
      ingestionRecords,
      signalRecords: Array.from(signalRecords.values()),
      repoMemories,
      investigatorSteps,
      riskReports,
      counts,
    };
  });
}

function writeSqlBatchFiles(
  outputDirectory: string,
  filenamePrefix: string,
  statementGroups: string[][],
) {
  const files: string[] = [];
  const batches = chunkStatementGroupsForExecution(statementGroups);

  for (const [index, statements] of batches.entries()) {
    const filename = `${filenamePrefix}-${String(index + 1).padStart(3, "0")}.sql`;
    writeFileSync(path.join(outputDirectory, filename), buildStatementBatchSql(statements), "utf8");
    files.push(filename);
  }

  return files;
}

function writeManifest(outputDirectory: string, manifest: RemoteD1PublishManifest) {
  writeFileSync(path.join(outputDirectory, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
}

export function prepareRemoteD1PublishBundle(options: PrepareRemoteD1PublishOptions): RemoteD1PublishManifest {
  const includeRiskReports = options.includeRiskReports ?? true;
  const outputDirectory = getOutputDirectory(options.repo, options.outputDirectory);
  const dataset = loadPublishDataset(options.repo, includeRiskReports);
  const sqlFiles: string[] = [];

  rmSync(outputDirectory, { recursive: true, force: true });
  mkdirSync(outputDirectory, { recursive: true });

  const refreshStatements = buildRepositoryScopedRefreshStatements(options.repo, { includeRiskReports });
  writeFileSync(path.join(outputDirectory, "000-refresh.sql"), buildStatementBatchSql(refreshStatements), "utf8");
  sqlFiles.push("000-refresh.sql");

  sqlFiles.push(
    ...writeSqlBatchFiles(
      outputDirectory,
      "010-pr-evidence",
      dataset.ingestionRecords.map((record) => buildIngestionStatements(record)),
    ),
  );

  sqlFiles.push(
    ...writeSqlBatchFiles(
      outputDirectory,
      "020-signals",
      dataset.signalRecords.map((record) => buildDeterministicSignalStatements(record)),
    ),
  );

  sqlFiles.push(
    ...writeSqlBatchFiles(
      outputDirectory,
      "030-repo-memories",
      dataset.repoMemories.map((memory) => buildRepoMemoryUpsertStatements(memory)),
    ),
  );

  sqlFiles.push(
    ...writeSqlBatchFiles(
      outputDirectory,
      "040-investigator-steps",
      dataset.investigatorSteps.map((record) => buildInvestigatorStepUpsertStatements(record)),
    ),
  );

  if (includeRiskReports && dataset.riskReports.length > 0) {
    sqlFiles.push(
      ...writeSqlBatchFiles(
        outputDirectory,
        "050-risk-reports",
        dataset.riskReports.map((report) => buildRiskReportUpsertStatements(report)),
      ),
    );
  }

  const manifest: RemoteD1PublishManifest = {
    formatVersion: 1,
    generatedAt: new Date().toISOString(),
    mode: "repo-full-refresh",
    repo: options.repo,
    repoFullName: getRepositoryFullName(options.repo),
    outputDirectory,
    includeRiskReports,
    sqlFiles,
    counts: dataset.counts,
  };

  writeManifest(outputDirectory, manifest);
  return manifest;
}

export function readRemoteD1PublishManifest(bundleDirectory: string) {
  const resolvedBundleDirectory = path.resolve(repoRoot, bundleDirectory);
  const manifestPath = path.join(resolvedBundleDirectory, "manifest.json");
  const raw = readFileSync(manifestPath, "utf8");
  const parsed = JSON.parse(raw) as RemoteD1PublishManifest;

  return {
    manifest: parsed,
    bundleDirectory: resolvedBundleDirectory,
  };
}

export function applyRemoteD1PublishBundle(options: ApplyRemoteD1PublishOptions) {
  const { manifest, bundleDirectory } = readRemoteD1PublishManifest(options.bundleDirectory);
  const { appsWebRoot, databaseName, wranglerBinary } = getLocalD1Paths();
  const targetDatabaseName = options.databaseName ?? databaseName;

  for (const [index, file] of manifest.sqlFiles.entries()) {
    options.onFileStart?.(file, index, manifest.sqlFiles.length);
    const sqlFile = path.join(bundleDirectory, file);
    const result = spawnSync(
      wranglerBinary,
      ["d1", "execute", targetDatabaseName, "--config", "wrangler.jsonc", "--remote", "--env", "production", "--file", sqlFile],
      {
        cwd: appsWebRoot,
        encoding: "utf8",
      },
    );

    if (result.status !== 0) {
      const details = [result.stderr?.trim(), result.stdout?.trim()].filter(Boolean).join("\n\n");
      throw new Error(
        `Failed to publish ${file} to remote D1 (status ${result.status ?? "unknown"}).${
          details ? `\n\n${details}` : ""
        }`,
      );
    }
  }

  return manifest;
}

export function listPreparedPublishArtifacts(bundleDirectory: string) {
  const resolvedBundleDirectory = path.resolve(repoRoot, bundleDirectory);

  return readdirSync(resolvedBundleDirectory)
    .filter((entry) => entry.endsWith(".sql"))
    .sort((left, right) => left.localeCompare(right));
}
