import { describeBackfillStrategy, parseBackfillStrategyOptions } from "../backfill/strategy.js";
import { loadAnalyzerEnv } from "../config/env.js";
import { loadStoredPullRequestEvidenceSource, listStoredPullRequestCandidates } from "../persistence/local-d1-read.js";
import { persistDeterministicSignals } from "../persistence/local-d1.js";
import { extractDeterministicSignals } from "../signals/extract-deterministic-signals.js";
import { createCliArgs, parsePositiveInteger, parseRepoTarget } from "./cli.js";
import type { DeterministicSignal, RepoTarget } from "../types/domain.js";

const defaultBatchLimit = 20;

function parseStoredSelectionStrategy(getArgumentValue: (...names: string[]) => string | undefined) {
  return parseBackfillStrategyOptions({
    mode: getArgumentValue("mode"),
    rawLimit: getArgumentValue("limit"),
    mergedSinceDate: getArgumentValue("merged-since-date", "merged-since"),
    prNumberStart: getArgumentValue("pr-number-start"),
    prNumberEnd: getArgumentValue("pr-number-end"),
    defaultRecentLimit: defaultBatchLimit,
  });
}

function getSignalDisplayValue(signal: DeterministicSignal) {
  if (signal.signalValueString !== null) {
    return signal.signalValueString;
  }

  if (signal.signalValueNumber !== null) {
    return String(signal.signalValueNumber);
  }

  if (signal.signalValueBoolean !== null) {
    return signal.signalValueBoolean ? "true" : "false";
  }

  return "null";
}

async function computeAndPersistSignals(repo: RepoTarget, pullRequestNumber: number) {
  const source = loadStoredPullRequestEvidenceSource(repo, pullRequestNumber);

  if (!source) {
    throw new Error(`No ingested evidence was found for PR #${pullRequestNumber}`);
  }

  const signals = extractDeterministicSignals(source);

  await persistDeterministicSignals([
    {
      repo,
      pullRequestNumber,
      signals,
    },
  ]);

  return {
    title: source.pullRequest.title,
    signals,
  };
}

async function main() {
  loadAnalyzerEnv();
  const { getArgumentValue } = createCliArgs();

  const repo = parseRepoTarget(getArgumentValue);
  const rawPullRequestNumber = getArgumentValue("pr-number");

  if (rawPullRequestNumber) {
    const pullRequestNumber = parsePositiveInteger(rawPullRequestNumber, "PR number");
    const result = await computeAndPersistSignals(repo, pullRequestNumber);

    console.log(`Computed ${result.signals.length} deterministic signals for PR #${pullRequestNumber}: ${result.title}`);

    for (const signal of result.signals) {
      console.log(`- ${signal.signalKey}: ${getSignalDisplayValue(signal)}`);
    }

    console.log("Persisted deterministic signals into local D1");
    return;
  }

  const strategy = parseStoredSelectionStrategy(getArgumentValue);
  const candidates = listStoredPullRequestCandidates(repo, strategy);

  if (candidates.length === 0) {
    throw new Error(`No ingested pull requests were found for ${repo.owner}/${repo.repo}`);
  }

  console.log(`Computing deterministic signals for ${candidates.length} ingested pull requests from ${repo.owner}/${repo.repo}`);
  console.log(`Stored PR selection: ${describeBackfillStrategy(strategy)}`);

  for (const candidate of candidates) {
    const result = await computeAndPersistSignals(repo, candidate.prNumber);
    const ciStatus = result.signals.find((signal) => signal.signalKey === "ci_status")?.signalValueString ?? "unknown";

    console.log(`- PR #${candidate.prNumber}: persisted ${result.signals.length} signals (ci_status=${ciStatus})`);
  }

  console.log("Read-only / shadow-analysis deterministic signal extraction complete");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
