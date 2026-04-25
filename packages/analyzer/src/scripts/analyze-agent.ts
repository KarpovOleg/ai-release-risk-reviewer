import { createAiProviderFromEnv } from "../ai/factory.js";
import { StructuredOutputError } from "../ai/structured-output.js";
import {
  describeInvestigatorAgentTarget,
  normalizeInvestigatorAgentTarget,
  runInvestigatorWorkflow,
  type InvestigatorAgentTarget,
} from "../investigators/run-investigator-steps.js";
import { loadAnalyzerEnv } from "../config/env.js";
import { loadStoredPullRequestEvidenceSource } from "../persistence/local-d1-read.js";
import { createCliArgs, parsePositiveInteger, parseRepoTarget } from "./cli.js";

function formatElapsed(milliseconds: number) {
  const totalSeconds = Math.max(0, Math.round(milliseconds / 100) / 10);

  if (totalSeconds < 60) {
    return `${totalSeconds.toFixed(1)}s`;
  }

  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds - minutes * 60;
  return `${minutes}m ${seconds.toFixed(1)}s`;
}

function summarizeTargetResult(targetStep: InvestigatorAgentTarget, result: Awaited<ReturnType<typeof runInvestigatorWorkflow>>) {
  switch (targetStep) {
    case "change-intent":
      return `change_type=${result.changeIntentResult?.analysis.change_type}`;
    case "discussion":
      return `concern_level=${result.discussionResult?.analysis.concern_level}`;
    case "failure-mode":
      return `overall_failure_risk=${result.failureModeResult?.analysis.overall_failure_risk}, modes=${result.failureModeResult?.analysis.failure_modes.length ?? 0}`;
    case "rollout-advisor":
      return `recommended_rollout=${result.rolloutAdvisorResult?.analysis.recommended_rollout}`;
    case "conservative-reviewer":
      return `provisional_risk_level=${result.conservativeReviewerResult?.analysis.provisional_risk_level}`;
    case "optimistic-reviewer":
      return `provisional_risk_level=${result.optimisticReviewerResult?.analysis.provisional_risk_level}`;
    case "final-synthesis":
      return `final_risk_level=${result.finalSynthesisResult?.analysis.final_risk_level}, policy_band=${result.finalReportResult?.riskBand}, score=${result.finalReportResult?.score}`;
  }
}

async function main() {
  loadAnalyzerEnv();

  const { getArgumentValue, hasFlag } = createCliArgs();
  const verbose = hasFlag("verbose");
  const dryRun = hasFlag("dry-run");
  const runStartedAt = Date.now();
  const stepStartedAt = new Map<string, number>();
  const log = (message: string) => {
    console.log(`[+${formatElapsed(Date.now() - runStartedAt)}] ${message}`);
  };
  const verboseLog = (message: string) => {
    if (verbose) {
      log(message);
    }
  };

  const rawTargetStep = getArgumentValue("agent");

  if (!rawTargetStep) {
    throw new Error("Missing --agent");
  }

  const targetStep = normalizeInvestigatorAgentTarget(rawTargetStep);
  const repo = parseRepoTarget(getArgumentValue);
  const rawPullRequestNumber = getArgumentValue("pr-number");

  if (!rawPullRequestNumber) {
    throw new Error("Missing --pr-number");
  }

  const pullRequestNumber = parsePositiveInteger(rawPullRequestNumber, "pull request number");
  const source = loadStoredPullRequestEvidenceSource(repo, pullRequestNumber);

  if (!source) {
    throw new Error(`No stored evidence found for ${repo.owner}/${repo.repo} PR #${pullRequestNumber}`);
  }

  log(
    `Running ${describeInvestigatorAgentTarget(targetStep)} for ${repo.owner}/${repo.repo} PR #${pullRequestNumber}${dryRun ? " (dry-run)" : ""}`,
  );

  const provider = createAiProviderFromEnv();
  verboseLog(`Initialized AI provider: ${provider.name}`);

  const result = await runInvestigatorWorkflow(provider, repo, pullRequestNumber, source, {
    targetStep,
    persistMode: dryRun ? "none" : "selected",
    hooks: {
      onStepStart: ({ stepKey, stepLabel, stepTarget: currentStepTarget }) => {
        stepStartedAt.set(stepKey, Date.now());
        const stage = currentStepTarget === targetStep ? "target" : "prerequisite";
        log(`${stepLabel}: waiting for Ollama output (${stage})`);
      },
      onStepValidated: ({ stepKey, stepLabel, provider: providerName, model }) => {
        const startedAt = stepStartedAt.get(stepKey) ?? runStartedAt;
        verboseLog(`${stepLabel}: validated structured output from ${providerName}/${model} in ${formatElapsed(Date.now() - startedAt)}`);
      },
      onStepPersisting: ({ stepLabel, stepTarget: currentStepTarget }) => {
        const stage = currentStepTarget === targetStep ? "target" : "prerequisite";
        log(`${stepLabel}: persisting to local D1 (${stage})`);
      },
      onStepPersisted: ({ stepKey, stepLabel, stepTarget: currentStepTarget }) => {
        const startedAt = stepStartedAt.get(stepKey) ?? runStartedAt;
        const stage = currentStepTarget === targetStep ? "target" : "prerequisite";
        log(`${stepLabel}: persisted in ${formatElapsed(Date.now() - startedAt)} (${stage})`);
      },
      onStepPersistenceSkipped: ({ stepKey, stepLabel, reason, stepTarget: currentStepTarget }) => {
        const startedAt = stepStartedAt.get(stepKey) ?? runStartedAt;
        const stage = currentStepTarget === targetStep ? "target" : "prerequisite";
        log(`${stepLabel}: skipped D1 persistence (${reason}, ${stage}, ${formatElapsed(Date.now() - startedAt)})`);
      },
    },
  });

  log(
    `${dryRun ? "Computed" : "Stored"} ${describeInvestigatorAgentTarget(targetStep)} result: ${summarizeTargetResult(targetStep, result)}`,
  );
}

main().catch((error) => {
  if (error instanceof StructuredOutputError) {
    console.error(error.message);
    console.error("Structured output attempts:");

    for (const attempt of error.attempts) {
      const parseError = attempt.parseError ? `parse_error=${attempt.parseError}` : "parse_error=none";
      const validationError = attempt.validationError ? `validation_error=${attempt.validationError}` : "validation_error=none";
      console.error(
        `- attempt ${attempt.attempt}: ${parseError}; ${validationError}; raw_output_chars=${attempt.rawOutputText.length}`,
      );
    }
  } else {
    console.error(error instanceof Error ? error.message : error);
  }

  process.exitCode = 1;
});
