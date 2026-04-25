import { describeBackfillStrategy, parseBackfillStrategyOptions } from "../backfill/strategy.js";
import { loadAnalyzerEnv } from "../config/env.js";
import { loadStoredPullRequestEvidenceSource, listStoredPullRequestCandidates } from "../persistence/local-d1-read.js";
import { replaceRepoMemoriesForTypes } from "../persistence/local-d1.js";
import { buildRepoMemorySnapshot, repoMemoryTypes } from "../repo-memory/build-repo-memory.js";
import { classifyBugfixPullRequest } from "../repo-memory/classify-bugfix-pr.js";
import { createCliArgs, parseRepoTarget } from "./cli.js";
import type { BugfixPullRequestProfile, RepoTarget } from "../types/domain.js";

function parseStoredSelectionStrategy(getArgumentValue: (...names: string[]) => string | undefined) {
  return parseBackfillStrategyOptions({
    mode: getArgumentValue("mode"),
    rawLimit: getArgumentValue("limit"),
    mergedSinceDate: getArgumentValue("merged-since-date", "merged-since"),
    prNumberStart: getArgumentValue("pr-number-start"),
    prNumberEnd: getArgumentValue("pr-number-end"),
  });
}

async function main() {
  loadAnalyzerEnv();
  const { getArgumentValue } = createCliArgs();

  const repo = parseRepoTarget(getArgumentValue);
  const strategy = parseStoredSelectionStrategy(getArgumentValue);
  const candidates = listStoredPullRequestCandidates(repo, strategy);

  if (candidates.length === 0) {
    throw new Error(`No ingested pull requests were found for ${repo.owner}/${repo.repo}`);
  }

  console.log(
    `Building deterministic repo memory for ${repo.owner}/${repo.repo} from ${candidates.length} ingested pull requests`,
  );
  console.log(`Stored PR selection: ${describeBackfillStrategy(strategy)}`);

  const profiles: BugfixPullRequestProfile[] = [];

  for (const candidate of candidates) {
    const source = loadStoredPullRequestEvidenceSource(repo, candidate.prNumber);

    if (!source) {
      console.warn(`Skipping PR #${candidate.prNumber}: missing stored evidence`);
      continue;
    }

    const profile = classifyBugfixPullRequest(source);
    profiles.push(profile);
  }

  if (profiles.length === 0) {
    throw new Error(`Unable to build repo memory for ${repo.owner}/${repo.repo}: no PR profiles were generated`);
  }

  const repoMemories = buildRepoMemorySnapshot(repo, profiles);
  await replaceRepoMemoriesForTypes(repo, [...repoMemoryTypes], repoMemories);

  const bugfixCandidateCount = profiles.filter((profile) => profile.isBugfixCandidate).length;

  console.log(`Persisted ${repoMemories.length} repo memory rows into local D1`);
  console.log(`Likely bugfix PRs: ${bugfixCandidateCount} / ${profiles.length}`);
  console.log("Read-only / deterministic repo memory build complete");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
