import { createAiProviderFromEnv } from "../ai/factory.js";
import { StructuredOutputError } from "../ai/structured-output.js";
import { loadAnalyzerEnv } from "../config/env.js";
import { runInvestigatorWorkflow } from "../investigators/run-investigator-steps.js";
import { loadStoredPullRequestEvidenceSource } from "../persistence/local-d1-read.js";
import { createCliArgs, parsePositiveInteger, parseRepoTarget } from "./cli.js";

const progressBarWidth = 24;

function renderProgressBar(percent: number, label: string, done = false) {
  const boundedPercent = Math.max(0, Math.min(100, Math.round(percent)));
  const filledWidth = Math.round((boundedPercent / 100) * progressBarWidth);
  const bar = `${"#".repeat(filledWidth)}${"-".repeat(progressBarWidth - filledWidth)}`;
  const line = `[${bar}] ${String(boundedPercent).padStart(3, " ")}% ${label}`;

  if (process.stdout.isTTY) {
    process.stdout.write(`\r${line}${done ? "\n" : ""}`);
    return;
  }

  console.log(line);
}

function formatElapsed(milliseconds: number) {
  const totalSeconds = Math.max(0, Math.round(milliseconds / 100) / 10);

  if (totalSeconds < 60) {
    return `${totalSeconds.toFixed(1)}s`;
  }

  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds - minutes * 60;
  return `${minutes}m ${seconds.toFixed(1)}s`;
}

async function withProgressDuring<T>(
  startPercent: number,
  endPercent: number,
  label: string,
  run: () => Promise<T>,
) {
  let currentPercent = startPercent;
  renderProgressBar(currentPercent, label);

  const interval = setInterval(() => {
    currentPercent = Math.min(endPercent, currentPercent + 3);
    renderProgressBar(currentPercent, label);
  }, 1200);

  try {
    return await run();
  } finally {
    clearInterval(interval);
  }
}

async function main() {
  const { getArgumentValue, hasFlag } = createCliArgs();
  const verbose = hasFlag("verbose");
  const dryRun = hasFlag("dry-run");
  const runStartedAt = Date.now();
  const stepStartedAt = new Map<string, number>();
  const verboseLog = (message: string) => {
    if (!verbose) {
      return;
    }

    console.log(`[+${formatElapsed(Date.now() - runStartedAt)}] ${message}`);
  };
  const updateProgress = (percent: number, label: string, done = false) => {
    if (verbose) {
      return;
    }

    renderProgressBar(percent, label, done);
  };

  loadAnalyzerEnv();

  updateProgress(5, "Loaded analyzer environment");
  verboseLog("Loaded analyzer environment");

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

  updateProgress(25, "Loaded normalized D1 evidence");
  verboseLog(`Loaded normalized D1 evidence for ${repo.owner}/${repo.repo} PR #${pullRequestNumber}`);
  console.log(
    `Running full investigator workflow for ${repo.owner}/${repo.repo} PR #${pullRequestNumber}${dryRun ? " (dry-run)" : ""}`,
  );

  const provider = createAiProviderFromEnv();
  updateProgress(35, "Initialized AI provider");
  verboseLog(`Initialized AI provider: ${provider.name}`);
  const runInvestigatorSteps = () =>
      runInvestigatorWorkflow(provider, repo, pullRequestNumber, source, {
        persistMode: dryRun ? "none" : "all",
        hooks: {
          onStepStart: ({ stepKey, stepLabel }) => {
            stepStartedAt.set(stepKey, Date.now());
            verboseLog(`${stepLabel}: waiting for Ollama output`);
          },
          onStepValidated: ({ stepKey, stepLabel, provider: providerName, model }) => {
            const startedAt = stepStartedAt.get(stepKey) ?? runStartedAt;
            verboseLog(`${stepLabel}: validated structured output from ${providerName}/${model} in ${formatElapsed(Date.now() - startedAt)}`);
          },
          onStepPersisting: ({ stepLabel }) => {
            verboseLog(`${stepLabel}: persisting result to local D1`);
          },
          onStepPersisted: ({ stepKey, stepLabel }) => {
            const startedAt = stepStartedAt.get(stepKey) ?? runStartedAt;
            verboseLog(`${stepLabel}: persisted in ${formatElapsed(Date.now() - startedAt)}`);
          },
          onStepPersistenceSkipped: ({ stepLabel, reason }) => {
            verboseLog(`${stepLabel}: skipped D1 persistence (${reason})`);
          },
        },
      });
  const {
    changeIntentResult,
    discussionResult,
    failureModeResult,
    rolloutAdvisorResult,
    conservativeReviewerResult,
    optimisticReviewerResult,
    finalSynthesisResult,
    finalReportResult,
  } = verbose
    ? await runInvestigatorSteps()
    : await withProgressDuring(40, 94, "Running investigator steps", runInvestigatorSteps);

  updateProgress(100, dryRun ? "Computed investigator step results" : "Persisted investigator step results", true);
  verboseLog(`Completed all investigator steps in ${formatElapsed(Date.now() - runStartedAt)}`);
  console.log(
    `${dryRun ? "Computed" : "Stored"} investigator outputs: change_intent=${changeIntentResult?.analysis.change_type}, discussion=${discussionResult?.analysis.concern_level}, failure_risk=${failureModeResult?.analysis.overall_failure_risk}, rollout=${rolloutAdvisorResult?.analysis.recommended_rollout}, conservative=${conservativeReviewerResult?.analysis.provisional_risk_level}, optimistic=${optimisticReviewerResult?.analysis.provisional_risk_level}, final_risk=${finalSynthesisResult?.analysis.final_risk_level}, policy_band=${finalReportResult?.riskBand}, score=${finalReportResult?.score}`,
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
