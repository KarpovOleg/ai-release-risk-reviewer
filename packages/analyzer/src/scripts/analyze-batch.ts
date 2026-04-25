import { describeBackfillStrategy, parseBackfillStrategyOptions } from "../backfill/strategy.js";
import { createAiProviderFromEnv } from "../ai/factory.js";
import { StructuredOutputError } from "../ai/structured-output.js";
import { loadAnalyzerEnv } from "../config/env.js";
import { runInvestigatorWorkflow } from "../investigators/run-investigator-steps.js";
import { loadStoredPullRequestEvidenceSource, listStoredPullRequestCandidates } from "../persistence/local-d1-read.js";
import { createCliArgs, parseRepoTarget } from "./cli.js";

function parseStoredSelectionStrategy(getArgumentValue: (...names: string[]) => string | undefined) {
  return parseBackfillStrategyOptions({
    mode: getArgumentValue("mode"),
    rawLimit: getArgumentValue("limit"),
    mergedSinceDate: getArgumentValue("merged-since-date", "merged-since"),
    prNumberStart: getArgumentValue("pr-number-start"),
    prNumberEnd: getArgumentValue("pr-number-end"),
  });
}

function formatStepSummary(result: Awaited<ReturnType<typeof runInvestigatorWorkflow>>) {
  return `change_intent=${result.changeIntentResult?.analysis.change_type}, discussion=${result.discussionResult?.analysis.concern_level}, failure_risk=${result.failureModeResult?.analysis.overall_failure_risk}, rollout=${result.rolloutAdvisorResult?.analysis.recommended_rollout}, final_risk=${result.finalSynthesisResult?.analysis.final_risk_level}, policy_band=${result.finalReportResult?.riskBand}, score=${result.finalReportResult?.score}`;
}

async function main() {
  loadAnalyzerEnv();
  const { getArgumentValue, hasFlag } = createCliArgs();

  const repo = parseRepoTarget(getArgumentValue);
  const strategy = parseStoredSelectionStrategy(getArgumentValue);
  const failFast = hasFlag("fail-fast");
  const dryRun = hasFlag("dry-run");
  const candidates = listStoredPullRequestCandidates(repo, strategy);

  if (candidates.length === 0) {
    throw new Error(`No ingested pull requests were found for ${repo.owner}/${repo.repo}`);
  }

  const provider = createAiProviderFromEnv();
  let successCount = 0;
  let failureCount = 0;

  console.log(
    `Running full investigator workflow batch for ${candidates.length} ingested pull requests from ${repo.owner}/${repo.repo}${failFast ? " (fail-fast)" : ""}${dryRun ? " (dry-run)" : ""}`,
  );
  console.log(`Stored PR selection: ${describeBackfillStrategy(strategy)}`);

  for (const [index, candidate] of candidates.entries()) {
    const prefix = `[${index + 1}/${candidates.length}]`;
    const source = loadStoredPullRequestEvidenceSource(repo, candidate.prNumber);

    if (!source) {
      failureCount += 1;
      console.error(`${prefix} PR #${candidate.prNumber} failed: no stored evidence found`);

      if (failFast) {
        break;
      }

      continue;
    }

    console.log(`${prefix} PR #${candidate.prNumber}: ${candidate.title}`);

    try {
      const result = await runInvestigatorWorkflow(provider, repo, candidate.prNumber, source, {
        persistMode: dryRun ? "none" : "all",
      });
      successCount += 1;
      console.log(`${prefix} ${dryRun ? "computed" : "persisted"} investigator outputs (${formatStepSummary(result)})`);
    } catch (error) {
      failureCount += 1;

      if (error instanceof StructuredOutputError) {
        console.error(`${prefix} PR #${candidate.prNumber} failed: ${error.message}`);
        console.error(`${prefix} invalid attempts captured: ${error.attempts.length}`);
      } else {
        console.error(`${prefix} PR #${candidate.prNumber} failed: ${error instanceof Error ? error.message : error}`);
      }

      if (failFast) {
        break;
      }
    }
  }

  console.log(`Batch complete: ${successCount} succeeded, ${failureCount} failed${dryRun ? " (dry-run)" : ""}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
