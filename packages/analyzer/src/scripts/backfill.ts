import {
  defaultPatchStorageMaxLength,
  defaultPatchStorageMode,
  describePatchStorage,
  type PatchStorageMode,
  type PatchStorageOptions,
} from "../backfill/patch-storage.js";
import {
  describeBackfillStrategy,
  parseBackfillStrategyOptions,
  resolveBackfillCandidates,
} from "../backfill/strategy.js";
import { createGitHubClient } from "../github/client.js";
import { fetchPullRequestChecks } from "../github/fetch-pull-request-checks.js";
import { fetchPullRequestComments } from "../github/fetch-pull-request-comments.js";
import { fetchPullRequestCommits } from "../github/fetch-pull-request-commits.js";
import { fetchPullRequestDetails } from "../github/fetch-pull-request-details.js";
import { fetchPullRequestFiles } from "../github/fetch-pull-request-files.js";
import { fetchPullRequestList } from "../github/fetch-pull-request-list.js";
import { fetchPullRequestReviewComments } from "../github/fetch-pull-request-review-comments.js";
import { fetchPullRequestReviews } from "../github/fetch-pull-request-reviews.js";
import { loadAnalyzerEnv } from "../config/env.js";
import { persistPullRequestIngestionBatch } from "../persistence/local-d1.js";
import { createCliArgs, parseOptionalPositiveInteger, parseRepoTarget } from "./cli.js";
import type { PullRequestIngestionRecord, RepoTarget } from "../types/domain.js";

const defaultRecentLimit = 20;
const defaultPersistBatchSize = 5;

function parseBackfillStrategy(getArgumentValue: (...names: string[]) => string | undefined) {
  return parseBackfillStrategyOptions({
    mode: getArgumentValue("mode") ?? process.env.BACKFILL_MODE,
    rawLimit: getArgumentValue("limit") ?? process.env.INGEST_LIMIT,
    mergedSinceDate: getArgumentValue("merged-since-date", "merged-since") ?? process.env.MERGED_SINCE_DATE,
    prNumberStart: getArgumentValue("pr-number-start") ?? process.env.PR_NUMBER_START,
    prNumberEnd: getArgumentValue("pr-number-end") ?? process.env.PR_NUMBER_END,
    defaultRecentLimit: defaultRecentLimit,
  });
}

function parsePatchStorageOptions(getArgumentValue: (...names: string[]) => string | undefined): PatchStorageOptions {
  const mode = (getArgumentValue("patch-storage-mode", "patch-storage") ??
    process.env.PATCH_STORAGE_MODE ??
    defaultPatchStorageMode) as PatchStorageMode;

  if (mode !== "full" && mode !== "truncated" && mode !== "none") {
    throw new Error(`Unsupported patch storage mode: ${mode}`);
  }

  const maxLength =
    parseOptionalPositiveInteger(
      getArgumentValue("patch-max-length") ?? process.env.PATCH_STORAGE_MAX_LENGTH,
      "patch max length",
    ) ?? defaultPatchStorageMaxLength;

  return {
    mode,
    maxLength,
  };
}

async function fetchPullRequestRecord(
  repo: RepoTarget,
  pullRequestNumber: number,
  githubClient: ReturnType<typeof createGitHubClient>,
  patchStorage: PatchStorageOptions,
) {
  const pullRequest = await fetchPullRequestDetails(githubClient, repo, pullRequestNumber);
  const [files, reviews, comments, reviewComments, checks, commits] = await Promise.all([
    fetchPullRequestFiles(githubClient, repo, pullRequestNumber, patchStorage),
    fetchPullRequestReviews(githubClient, repo, pullRequestNumber),
    fetchPullRequestComments(githubClient, repo, pullRequestNumber),
    fetchPullRequestReviewComments(githubClient, repo, pullRequestNumber),
    fetchPullRequestChecks(githubClient, repo, pullRequest.headSha),
    fetchPullRequestCommits(githubClient, repo, pullRequestNumber),
  ]);

  return {
    repo,
    pullRequest,
    files,
    reviews,
    comments,
    reviewComments,
    checks,
    commits,
    labels: pullRequest.labels,
  } satisfies PullRequestIngestionRecord;
}

async function flushPreparedRecords(records: PullRequestIngestionRecord[]) {
  if (records.length === 0) {
    return 0;
  }

  await persistPullRequestIngestionBatch(records);
  const persistedCount = records.length;
  records.length = 0;
  return persistedCount;
}

async function main() {
  loadAnalyzerEnv();
  const { getArgumentValue } = createCliArgs();

  const repo = parseRepoTarget(getArgumentValue);
  const strategy = parseBackfillStrategy(getArgumentValue);
  const patchStorage = parsePatchStorageOptions(getArgumentValue);
  const githubClient = createGitHubClient();
  const persistBatchSize = defaultPersistBatchSize;

  console.log(`Starting read-only PR ingestion for ${repo.owner}/${repo.repo}`);
  console.log(`Backfill strategy: ${describeBackfillStrategy(strategy)}`);
  console.log(`Patch storage: ${describePatchStorage(patchStorage)}`);
  console.log(`Persist batch size: ${persistBatchSize}`);

  const pullRequests = await resolveBackfillCandidates(githubClient, repo, strategy);
  const records: PullRequestIngestionRecord[] = [];
  let persistedCount = 0;

  for (const pullRequest of pullRequests) {
    console.log(`Fetching PR #${pullRequest.number}${pullRequest.title ? `: ${pullRequest.title}` : ""}`);

    try {
      const record = await fetchPullRequestRecord(repo, pullRequest.number, githubClient, patchStorage);
      records.push(record);

      console.log(
        `Prepared PR #${record.pullRequest.number} (${record.files.length} files, ${record.reviews.length} reviews, ${record.reviewComments.length} inline comments, ${record.comments.length} thread comments, ${record.labels.length} labels, ${record.commits.length} commits, ${record.checks.length} checks)`,
      );

      if (records.length >= persistBatchSize) {
        persistedCount += await flushPreparedRecords(records);
        console.log(`Persisted ${persistedCount} pull requests so far`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown fetch failure";
      console.error(`Skipping PR #${pullRequest.number}: ${message}`);
    }
  }

  persistedCount += await flushPreparedRecords(records);

  console.log(`Persisted ${persistedCount} pull requests into local D1`);
  console.log("Read-only / shadow-analysis ingestion complete");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
