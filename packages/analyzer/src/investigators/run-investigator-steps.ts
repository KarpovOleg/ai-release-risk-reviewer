import type { AiProvider } from "../ai/provider.js";
import type { PullRequestEvidenceSource } from "../persistence/local-d1-read.js";
import { upsertInvestigatorStepOutputs, upsertRiskReports } from "../persistence/local-d1.js";
import type { InvestigatorStepPersistenceRecord, RiskReportPersistenceRecord } from "../persistence/local-d1.js";
import type { FinalRiskReport, RepoTarget } from "../types/domain.js";
import {
  computeDeterministicPolicyOverlay,
  deterministicPolicyOverlayReportVersion,
} from "../reports/policy-overlay.js";
import { analyzeChangeIntent, changeIntentStepKey, changeIntentStepVersion } from "./change-intent-analyzer.js";
import { analyzeDiscussion, discussionStepKey, discussionStepVersion } from "./discussion-analyzer.js";
import { failureModeStepKey, failureModeStepVersion, generateFailureModes } from "./failure-mode-generator.js";
import { finalSynthesisStepKey, finalSynthesisStepVersion, synthesizeFinalAssessment } from "./final-synthesis.js";
import {
  analyzeReviewerPerspective,
  conservativeReviewerStepKey,
  conservativeReviewerStepVersion,
  optimisticReviewerStepKey,
  optimisticReviewerStepVersion,
} from "./reviewer-pass.js";
import { adviseRollout, rolloutAdvisorStepKey, rolloutAdvisorStepVersion } from "./rollout-advisor.js";

export const investigatorAgentTargets = [
  "change-intent",
  "discussion",
  "failure-mode",
  "rollout-advisor",
  "conservative-reviewer",
  "optimistic-reviewer",
  "final-synthesis",
] as const;

export type InvestigatorAgentTarget = (typeof investigatorAgentTargets)[number];
export type InvestigatorPersistenceMode = "all" | "selected" | "none";
export type InvestigatorStepPersistenceSkipReason = "dry-run" | "selected-step-only";

const investigatorStepMetadata = {
  "change-intent": {
    stepKey: changeIntentStepKey,
    stepVersion: changeIntentStepVersion,
    stepLabel: "Change Intent Analyzer",
  },
  discussion: {
    stepKey: discussionStepKey,
    stepVersion: discussionStepVersion,
    stepLabel: "Discussion Analyzer",
  },
  "failure-mode": {
    stepKey: failureModeStepKey,
    stepVersion: failureModeStepVersion,
    stepLabel: "Failure Mode Generator",
  },
  "rollout-advisor": {
    stepKey: rolloutAdvisorStepKey,
    stepVersion: rolloutAdvisorStepVersion,
    stepLabel: "Rollout Advisor",
  },
  "conservative-reviewer": {
    stepKey: conservativeReviewerStepKey,
    stepVersion: conservativeReviewerStepVersion,
    stepLabel: "Conservative Reviewer Pass",
  },
  "optimistic-reviewer": {
    stepKey: optimisticReviewerStepKey,
    stepVersion: optimisticReviewerStepVersion,
    stepLabel: "Optimistic Reviewer Pass",
  },
  "final-synthesis": {
    stepKey: finalSynthesisStepKey,
    stepVersion: finalSynthesisStepVersion,
    stepLabel: "Final Synthesis Pass",
  },
} as const;

type InvestigatorResultWithMetadata<TAnalysis> = {
  analysis: TAnalysis;
  provider: string;
  model: string;
  rawOutputText: string;
  rawResponseJson: string | null;
  analyzedAt: string;
};

export type InvestigatorStepHookEvent = {
  stepTarget: InvestigatorAgentTarget;
  stepKey: string;
  stepLabel: string;
};

export type InvestigatorStepRunHooks = {
  onStepStart?: (event: InvestigatorStepHookEvent) => void;
  onStepValidated?: (event: InvestigatorStepHookEvent & { provider: string; model: string }) => void;
  onStepPersisting?: (event: InvestigatorStepHookEvent) => void;
  onStepPersisted?: (event: InvestigatorStepHookEvent) => void;
  onStepPersistenceSkipped?: (event: InvestigatorStepHookEvent & { reason: InvestigatorStepPersistenceSkipReason }) => void;
};

export type InvestigatorWorkflowResults = {
  changeIntentResult?: Awaited<ReturnType<typeof analyzeChangeIntent>>;
  discussionResult?: Awaited<ReturnType<typeof analyzeDiscussion>>;
  failureModeResult?: Awaited<ReturnType<typeof generateFailureModes>>;
  rolloutAdvisorResult?: Awaited<ReturnType<typeof adviseRollout>>;
  conservativeReviewerResult?: Awaited<ReturnType<typeof analyzeReviewerPerspective>>;
  optimisticReviewerResult?: Awaited<ReturnType<typeof analyzeReviewerPerspective>>;
  finalSynthesisResult?: Awaited<ReturnType<typeof synthesizeFinalAssessment>>;
  finalReportResult?: DeterministicPolicyOverlayResult;
};

export type PersistedInvestigatorResults = {
  changeIntentResult: Awaited<ReturnType<typeof analyzeChangeIntent>>;
  discussionResult: Awaited<ReturnType<typeof analyzeDiscussion>>;
  failureModeResult: Awaited<ReturnType<typeof generateFailureModes>>;
  rolloutAdvisorResult: Awaited<ReturnType<typeof adviseRollout>>;
  conservativeReviewerResult: Awaited<ReturnType<typeof analyzeReviewerPerspective>>;
  optimisticReviewerResult: Awaited<ReturnType<typeof analyzeReviewerPerspective>>;
  finalSynthesisResult: Awaited<ReturnType<typeof synthesizeFinalAssessment>>;
  finalReportResult: DeterministicPolicyOverlayResult;
};

export type RunInvestigatorWorkflowOptions = {
  targetStep?: InvestigatorAgentTarget;
  persistMode?: InvestigatorPersistenceMode;
  hooks?: InvestigatorStepRunHooks;
};

export function normalizeInvestigatorAgentTarget(rawTarget: string): InvestigatorAgentTarget {
  const normalized = rawTarget.trim().toLowerCase();

  switch (normalized) {
    case "change-intent":
    case "change_intent":
    case "change_intent_analyzer":
      return "change-intent";
    case "discussion":
    case "discussion_analyzer":
      return "discussion";
    case "failure-mode":
    case "failure_mode":
    case "failure_mode_generator":
      return "failure-mode";
    case "rollout-advisor":
    case "rollout_advisor":
      return "rollout-advisor";
    case "conservative-reviewer":
    case "conservative_reviewer":
      return "conservative-reviewer";
    case "optimistic-reviewer":
    case "optimistic_reviewer":
      return "optimistic-reviewer";
    case "final-synthesis":
    case "final_synthesis":
      return "final-synthesis";
    default:
      throw new Error(
        `Unknown --agent value: ${rawTarget}. Expected one of: ${investigatorAgentTargets.join(", ")}`,
      );
  }
}

export function describeInvestigatorAgentTarget(target: InvestigatorAgentTarget) {
  return investigatorStepMetadata[target].stepLabel;
}

export function getRequiredInvestigatorStepTargets(targetStep?: InvestigatorAgentTarget): InvestigatorAgentTarget[] {
  switch (targetStep) {
    case undefined:
      return [...investigatorAgentTargets];
    case "change-intent":
      return ["change-intent"];
    case "discussion":
      return ["discussion"];
    case "failure-mode":
      return ["change-intent", "discussion", "failure-mode"];
    case "rollout-advisor":
      return ["change-intent", "discussion", "failure-mode", "rollout-advisor"];
    case "conservative-reviewer":
      return ["change-intent", "discussion", "failure-mode", "rollout-advisor", "conservative-reviewer"];
    case "optimistic-reviewer":
      return ["change-intent", "discussion", "failure-mode", "rollout-advisor", "optimistic-reviewer"];
    case "final-synthesis":
      return [...investigatorAgentTargets];
  }
}

function assertWorkflowResult<T>(value: T | undefined, label: string) {
  if (value === undefined) {
    throw new Error(`${label} was not produced during workflow execution`);
  }

  return value;
}

function createStepEvent(stepTarget: InvestigatorAgentTarget): InvestigatorStepHookEvent {
  const metadata = investigatorStepMetadata[stepTarget];

  return {
    stepTarget,
    stepKey: metadata.stepKey,
    stepLabel: metadata.stepLabel,
  };
}

function shouldPersistStep(
  stepTarget: InvestigatorAgentTarget,
  targetStep: InvestigatorAgentTarget | undefined,
  persistMode: InvestigatorPersistenceMode,
) {
  if (persistMode === "all") {
    return true;
  }

  if (persistMode === "selected") {
    if (
      targetStep === "final-synthesis" &&
      (stepTarget === "conservative-reviewer" || stepTarget === "optimistic-reviewer" || stepTarget === "final-synthesis")
    ) {
      return true;
    }

    return targetStep === stepTarget;
  }

  return false;
}

function getPersistenceSkipReason(persistMode: InvestigatorPersistenceMode): InvestigatorStepPersistenceSkipReason {
  return persistMode === "none" ? "dry-run" : "selected-step-only";
}

function shouldPersistFinalReport(targetStep: InvestigatorAgentTarget | undefined, persistMode: InvestigatorPersistenceMode) {
  if (persistMode === "all") {
    return true;
  }

  if (persistMode === "selected") {
    return targetStep === "final-synthesis";
  }

  return false;
}

function buildInvestigatorStepPersistenceRecord<TAnalysis>(
  repo: RepoTarget,
  pullRequestNumber: number,
  stepTarget: InvestigatorAgentTarget,
  result: InvestigatorResultWithMetadata<TAnalysis>,
): InvestigatorStepPersistenceRecord {
  const metadata = investigatorStepMetadata[stepTarget];

  return {
    repo,
    pullRequestNumber,
    stepKey: metadata.stepKey,
    stepVersion: metadata.stepVersion,
    status: "completed",
    providerName: result.provider,
    modelName: result.model,
    outputJson: JSON.stringify(result.analysis),
    rawOutputText: result.rawOutputText,
    rawResponseJson: result.rawResponseJson,
    analyzedAt: result.analyzedAt,
  };
}

async function persistInvestigatorStepResult<TAnalysis>(
  repo: RepoTarget,
  pullRequestNumber: number,
  stepTarget: InvestigatorAgentTarget,
  result: InvestigatorResultWithMetadata<TAnalysis>,
  targetStep: InvestigatorAgentTarget | undefined,
  persistMode: InvestigatorPersistenceMode,
  hooks: InvestigatorStepRunHooks | undefined,
) {
  const stepEvent = createStepEvent(stepTarget);

  if (!shouldPersistStep(stepTarget, targetStep, persistMode)) {
    hooks?.onStepPersistenceSkipped?.({
      ...stepEvent,
      reason: getPersistenceSkipReason(persistMode),
    });
    return;
  }

  hooks?.onStepPersisting?.(stepEvent);
  await upsertInvestigatorStepOutputs([
    buildInvestigatorStepPersistenceRecord(repo, pullRequestNumber, stepTarget, result),
  ]);
  hooks?.onStepPersisted?.(stepEvent);
}

export type DeterministicPolicyOverlayResult = {
  analysis: FinalRiskReport;
  reportVersion: string;
  riskBand: string;
  score: number;
  confidence: number;
  summary: string;
  analyzedAt: string;
};

function buildRiskReportPersistenceRecord(
  repo: RepoTarget,
  pullRequestNumber: number,
  result: DeterministicPolicyOverlayResult,
): RiskReportPersistenceRecord {
  return {
    repo,
    pullRequestNumber,
    reportVersion: result.reportVersion,
    riskBand: result.riskBand,
    confidence: result.confidence,
    score: result.score,
    summary: result.summary,
    reportJson: JSON.stringify(result.analysis),
    analyzedAt: result.analyzedAt,
  };
}

async function persistDeterministicPolicyOverlayReport(
  repo: RepoTarget,
  pullRequestNumber: number,
  result: DeterministicPolicyOverlayResult,
  targetStep: InvestigatorAgentTarget | undefined,
  persistMode: InvestigatorPersistenceMode,
) {
  if (!shouldPersistFinalReport(targetStep, persistMode)) {
    return;
  }

  await upsertRiskReports([
    buildRiskReportPersistenceRecord(repo, pullRequestNumber, result),
  ]);
}

async function runChangeIntentStep(
  provider: AiProvider,
  repo: RepoTarget,
  pullRequestNumber: number,
  source: PullRequestEvidenceSource,
  targetStep: InvestigatorAgentTarget | undefined,
  persistMode: InvestigatorPersistenceMode,
  hooks: InvestigatorStepRunHooks | undefined,
) {
  const stepTarget = "change-intent" as const;
  const stepEvent = createStepEvent(stepTarget);

  hooks?.onStepStart?.(stepEvent);
  const result = await analyzeChangeIntent(provider, source);
  hooks?.onStepValidated?.({
    ...stepEvent,
    provider: result.provider,
    model: result.model,
  });
  await persistInvestigatorStepResult(repo, pullRequestNumber, stepTarget, result, targetStep, persistMode, hooks);
  return result;
}

async function runDiscussionStep(
  provider: AiProvider,
  repo: RepoTarget,
  pullRequestNumber: number,
  source: PullRequestEvidenceSource,
  targetStep: InvestigatorAgentTarget | undefined,
  persistMode: InvestigatorPersistenceMode,
  hooks: InvestigatorStepRunHooks | undefined,
) {
  const stepTarget = "discussion" as const;
  const stepEvent = createStepEvent(stepTarget);

  hooks?.onStepStart?.(stepEvent);
  const result = await analyzeDiscussion(provider, source);
  hooks?.onStepValidated?.({
    ...stepEvent,
    provider: result.provider,
    model: result.model,
  });
  await persistInvestigatorStepResult(repo, pullRequestNumber, stepTarget, result, targetStep, persistMode, hooks);
  return result;
}

async function runFailureModeStep(
  provider: AiProvider,
  repo: RepoTarget,
  pullRequestNumber: number,
  source: PullRequestEvidenceSource,
  changeIntentResult: Awaited<ReturnType<typeof analyzeChangeIntent>>,
  discussionResult: Awaited<ReturnType<typeof analyzeDiscussion>>,
  targetStep: InvestigatorAgentTarget | undefined,
  persistMode: InvestigatorPersistenceMode,
  hooks: InvestigatorStepRunHooks | undefined,
) {
  const stepTarget = "failure-mode" as const;
  const stepEvent = createStepEvent(stepTarget);

  hooks?.onStepStart?.(stepEvent);
  const result = await generateFailureModes(provider, source, changeIntentResult.analysis, discussionResult.analysis);
  hooks?.onStepValidated?.({
    ...stepEvent,
    provider: result.provider,
    model: result.model,
  });
  await persistInvestigatorStepResult(repo, pullRequestNumber, stepTarget, result, targetStep, persistMode, hooks);
  return result;
}

async function runRolloutAdvisorStep(
  provider: AiProvider,
  repo: RepoTarget,
  pullRequestNumber: number,
  source: PullRequestEvidenceSource,
  changeIntentResult: Awaited<ReturnType<typeof analyzeChangeIntent>>,
  discussionResult: Awaited<ReturnType<typeof analyzeDiscussion>>,
  failureModeResult: Awaited<ReturnType<typeof generateFailureModes>>,
  targetStep: InvestigatorAgentTarget | undefined,
  persistMode: InvestigatorPersistenceMode,
  hooks: InvestigatorStepRunHooks | undefined,
) {
  const stepTarget = "rollout-advisor" as const;
  const stepEvent = createStepEvent(stepTarget);

  hooks?.onStepStart?.(stepEvent);
  const result = await adviseRollout(
    provider,
    source,
    changeIntentResult.analysis,
    discussionResult.analysis,
    failureModeResult.analysis,
  );
  hooks?.onStepValidated?.({
    ...stepEvent,
    provider: result.provider,
    model: result.model,
  });
  await persistInvestigatorStepResult(repo, pullRequestNumber, stepTarget, result, targetStep, persistMode, hooks);
  return result;
}

async function runConservativeReviewerStep(
  provider: AiProvider,
  repo: RepoTarget,
  pullRequestNumber: number,
  source: PullRequestEvidenceSource,
  changeIntentResult: Awaited<ReturnType<typeof analyzeChangeIntent>>,
  discussionResult: Awaited<ReturnType<typeof analyzeDiscussion>>,
  failureModeResult: Awaited<ReturnType<typeof generateFailureModes>>,
  rolloutAdvisorResult: Awaited<ReturnType<typeof adviseRollout>>,
  targetStep: InvestigatorAgentTarget | undefined,
  persistMode: InvestigatorPersistenceMode,
  hooks: InvestigatorStepRunHooks | undefined,
) {
  const stepTarget = "conservative-reviewer" as const;
  const stepEvent = createStepEvent(stepTarget);

  hooks?.onStepStart?.(stepEvent);
  const result = await analyzeReviewerPerspective(
    provider,
    "conservative",
    source,
    changeIntentResult.analysis,
    discussionResult.analysis,
    failureModeResult.analysis,
    rolloutAdvisorResult.analysis,
  );
  hooks?.onStepValidated?.({
    ...stepEvent,
    provider: result.provider,
    model: result.model,
  });
  await persistInvestigatorStepResult(repo, pullRequestNumber, stepTarget, result, targetStep, persistMode, hooks);
  return result;
}

async function runOptimisticReviewerStep(
  provider: AiProvider,
  repo: RepoTarget,
  pullRequestNumber: number,
  source: PullRequestEvidenceSource,
  changeIntentResult: Awaited<ReturnType<typeof analyzeChangeIntent>>,
  discussionResult: Awaited<ReturnType<typeof analyzeDiscussion>>,
  failureModeResult: Awaited<ReturnType<typeof generateFailureModes>>,
  rolloutAdvisorResult: Awaited<ReturnType<typeof adviseRollout>>,
  targetStep: InvestigatorAgentTarget | undefined,
  persistMode: InvestigatorPersistenceMode,
  hooks: InvestigatorStepRunHooks | undefined,
) {
  const stepTarget = "optimistic-reviewer" as const;
  const stepEvent = createStepEvent(stepTarget);

  hooks?.onStepStart?.(stepEvent);
  const result = await analyzeReviewerPerspective(
    provider,
    "optimistic",
    source,
    changeIntentResult.analysis,
    discussionResult.analysis,
    failureModeResult.analysis,
    rolloutAdvisorResult.analysis,
  );
  hooks?.onStepValidated?.({
    ...stepEvent,
    provider: result.provider,
    model: result.model,
  });
  await persistInvestigatorStepResult(repo, pullRequestNumber, stepTarget, result, targetStep, persistMode, hooks);
  return result;
}

async function runFinalSynthesisStep(
  provider: AiProvider,
  repo: RepoTarget,
  pullRequestNumber: number,
  source: PullRequestEvidenceSource,
  changeIntentResult: Awaited<ReturnType<typeof analyzeChangeIntent>>,
  discussionResult: Awaited<ReturnType<typeof analyzeDiscussion>>,
  failureModeResult: Awaited<ReturnType<typeof generateFailureModes>>,
  rolloutAdvisorResult: Awaited<ReturnType<typeof adviseRollout>>,
  conservativeReviewerResult: Awaited<ReturnType<typeof analyzeReviewerPerspective>>,
  optimisticReviewerResult: Awaited<ReturnType<typeof analyzeReviewerPerspective>>,
  targetStep: InvestigatorAgentTarget | undefined,
  persistMode: InvestigatorPersistenceMode,
  hooks: InvestigatorStepRunHooks | undefined,
) {
  const stepTarget = "final-synthesis" as const;
  const stepEvent = createStepEvent(stepTarget);

  hooks?.onStepStart?.(stepEvent);
  const result = await synthesizeFinalAssessment(
    provider,
    source,
    changeIntentResult.analysis,
    discussionResult.analysis,
    failureModeResult.analysis,
    rolloutAdvisorResult.analysis,
    conservativeReviewerResult.analysis,
    optimisticReviewerResult.analysis,
  );
  hooks?.onStepValidated?.({
    ...stepEvent,
    provider: result.provider,
    model: result.model,
  });
  await persistInvestigatorStepResult(repo, pullRequestNumber, stepTarget, result, targetStep, persistMode, hooks);
  return result;
}

export async function runInvestigatorWorkflow(
  provider: AiProvider,
  repo: RepoTarget,
  pullRequestNumber: number,
  source: PullRequestEvidenceSource,
  options: RunInvestigatorWorkflowOptions = {},
): Promise<InvestigatorWorkflowResults> {
  const persistMode = options.persistMode ?? "all";
  const requiredSteps = getRequiredInvestigatorStepTargets(options.targetStep);
  const hooks = options.hooks;
  const results: InvestigatorWorkflowResults = {};

  if (requiredSteps.includes("change-intent")) {
    results.changeIntentResult = await runChangeIntentStep(
      provider,
      repo,
      pullRequestNumber,
      source,
      options.targetStep,
      persistMode,
      hooks,
    );
  }

  if (requiredSteps.includes("discussion")) {
    results.discussionResult = await runDiscussionStep(
      provider,
      repo,
      pullRequestNumber,
      source,
      options.targetStep,
      persistMode,
      hooks,
    );
  }

  if (requiredSteps.includes("failure-mode")) {
    results.failureModeResult = await runFailureModeStep(
      provider,
      repo,
      pullRequestNumber,
      source,
      assertWorkflowResult(results.changeIntentResult, "Change Intent Analyzer result"),
      assertWorkflowResult(results.discussionResult, "Discussion Analyzer result"),
      options.targetStep,
      persistMode,
      hooks,
    );
  }

  if (requiredSteps.includes("rollout-advisor")) {
    results.rolloutAdvisorResult = await runRolloutAdvisorStep(
      provider,
      repo,
      pullRequestNumber,
      source,
      assertWorkflowResult(results.changeIntentResult, "Change Intent Analyzer result"),
      assertWorkflowResult(results.discussionResult, "Discussion Analyzer result"),
      assertWorkflowResult(results.failureModeResult, "Failure Mode Generator result"),
      options.targetStep,
      persistMode,
      hooks,
    );
  }

  if (requiredSteps.includes("conservative-reviewer")) {
    results.conservativeReviewerResult = await runConservativeReviewerStep(
      provider,
      repo,
      pullRequestNumber,
      source,
      assertWorkflowResult(results.changeIntentResult, "Change Intent Analyzer result"),
      assertWorkflowResult(results.discussionResult, "Discussion Analyzer result"),
      assertWorkflowResult(results.failureModeResult, "Failure Mode Generator result"),
      assertWorkflowResult(results.rolloutAdvisorResult, "Rollout Advisor result"),
      options.targetStep,
      persistMode,
      hooks,
    );
  }

  if (requiredSteps.includes("optimistic-reviewer")) {
    results.optimisticReviewerResult = await runOptimisticReviewerStep(
      provider,
      repo,
      pullRequestNumber,
      source,
      assertWorkflowResult(results.changeIntentResult, "Change Intent Analyzer result"),
      assertWorkflowResult(results.discussionResult, "Discussion Analyzer result"),
      assertWorkflowResult(results.failureModeResult, "Failure Mode Generator result"),
      assertWorkflowResult(results.rolloutAdvisorResult, "Rollout Advisor result"),
      options.targetStep,
      persistMode,
      hooks,
    );
  }

  if (requiredSteps.includes("final-synthesis")) {
    results.finalSynthesisResult = await runFinalSynthesisStep(
      provider,
      repo,
      pullRequestNumber,
      source,
      assertWorkflowResult(results.changeIntentResult, "Change Intent Analyzer result"),
      assertWorkflowResult(results.discussionResult, "Discussion Analyzer result"),
      assertWorkflowResult(results.failureModeResult, "Failure Mode Generator result"),
      assertWorkflowResult(results.rolloutAdvisorResult, "Rollout Advisor result"),
      assertWorkflowResult(results.conservativeReviewerResult, "Conservative Reviewer Pass result"),
      assertWorkflowResult(results.optimisticReviewerResult, "Optimistic Reviewer Pass result"),
      options.targetStep,
      persistMode,
      hooks,
    );

    const analyzedAt = results.finalSynthesisResult.analyzedAt;
    const analysis = computeDeterministicPolicyOverlay({
      source,
      changeIntent: assertWorkflowResult(results.changeIntentResult, "Change Intent Analyzer result").analysis,
      discussion: assertWorkflowResult(results.discussionResult, "Discussion Analyzer result").analysis,
      failureModes: assertWorkflowResult(results.failureModeResult, "Failure Mode Generator result").analysis,
      rolloutAdvice: assertWorkflowResult(results.rolloutAdvisorResult, "Rollout Advisor result").analysis,
      conservativeReview: assertWorkflowResult(results.conservativeReviewerResult, "Conservative Reviewer Pass result").analysis,
      optimisticReview: assertWorkflowResult(results.optimisticReviewerResult, "Optimistic Reviewer Pass result").analysis,
      finalSynthesis: results.finalSynthesisResult.analysis,
    });

    results.finalReportResult = {
      analysis,
      reportVersion: deterministicPolicyOverlayReportVersion,
      riskBand: analysis.deterministic_risk_band,
      score: analysis.score,
      confidence: analysis.confidence,
      summary: analysis.summary,
      analyzedAt,
    };

    await persistDeterministicPolicyOverlayReport(
      repo,
      pullRequestNumber,
      results.finalReportResult,
      options.targetStep,
      persistMode,
    );
  }

  return results;
}

export async function runAndPersistInvestigatorSteps(
  provider: AiProvider,
  repo: RepoTarget,
  pullRequestNumber: number,
  source: PullRequestEvidenceSource,
  hooks?: InvestigatorStepRunHooks,
): Promise<PersistedInvestigatorResults> {
  const results = await runInvestigatorWorkflow(provider, repo, pullRequestNumber, source, {
    persistMode: "all",
    hooks,
  });

  return {
    changeIntentResult: assertWorkflowResult(results.changeIntentResult, "Change Intent Analyzer result"),
    discussionResult: assertWorkflowResult(results.discussionResult, "Discussion Analyzer result"),
    failureModeResult: assertWorkflowResult(results.failureModeResult, "Failure Mode Generator result"),
    rolloutAdvisorResult: assertWorkflowResult(results.rolloutAdvisorResult, "Rollout Advisor result"),
    conservativeReviewerResult: assertWorkflowResult(results.conservativeReviewerResult, "Conservative Reviewer Pass result"),
    optimisticReviewerResult: assertWorkflowResult(results.optimisticReviewerResult, "Optimistic Reviewer Pass result"),
    finalSynthesisResult: assertWorkflowResult(results.finalSynthesisResult, "Final Synthesis Pass result"),
    finalReportResult: assertWorkflowResult(results.finalReportResult, "Deterministic policy overlay report"),
  };
}
