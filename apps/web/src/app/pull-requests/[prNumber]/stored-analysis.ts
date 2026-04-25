import type { PullRequestEvidenceBundle } from "@/lib/db";
import type {
  ChangeIntentAnalysis,
  DiscussionAnalysis,
  FinalRiskReport,
  FinalSynthesisAnalysis,
  FailureModeAnalysis,
  PullRequestRepoMemorySummary,
  ReviewerPerspectiveAnalysis,
  RolloutAdvisorAnalysis,
} from "../../../../../../packages/analyzer/src/types/domain.js";

export type {
  ChangeIntentAnalysis,
  DiscussionAnalysis,
  FinalRiskReport,
  FinalSynthesisAnalysis,
  FailureModeAnalysis,
  ReviewerPerspectiveAnalysis,
  RolloutAdvisorAnalysis,
};

export type RepoMemorySummary = PullRequestRepoMemorySummary;

function parseStoredAnalysis<T>(payloadJson: string | null) {
  if (!payloadJson) {
    return null;
  }

  try {
    return JSON.parse(payloadJson) as T;
  } catch {
    return null;
  }
}

export function parsePullRequestStoredAnalyses(
  evidence: Pick<
    PullRequestEvidenceBundle,
    | "repoMemorySummaryJson"
    | "changeIntentStep"
    | "discussionStep"
    | "failureModeStep"
    | "rolloutAdvisorStep"
    | "conservativeReviewerStep"
    | "optimisticReviewerStep"
    | "finalSynthesisStep"
    | "latestRiskReport"
  >,
) {
  return {
    repoMemorySummary: parseStoredAnalysis<RepoMemorySummary>(evidence.repoMemorySummaryJson),
    changeIntentAnalysis: parseStoredAnalysis<ChangeIntentAnalysis>(evidence.changeIntentStep?.outputJson ?? null),
    discussionAnalysis: parseStoredAnalysis<DiscussionAnalysis>(evidence.discussionStep?.outputJson ?? null),
    failureModeAnalysis: parseStoredAnalysis<FailureModeAnalysis>(evidence.failureModeStep?.outputJson ?? null),
    rolloutAdvisorAnalysis: parseStoredAnalysis<RolloutAdvisorAnalysis>(evidence.rolloutAdvisorStep?.outputJson ?? null),
    conservativeReviewerAnalysis: parseStoredAnalysis<ReviewerPerspectiveAnalysis>(evidence.conservativeReviewerStep?.outputJson ?? null),
    optimisticReviewerAnalysis: parseStoredAnalysis<ReviewerPerspectiveAnalysis>(evidence.optimisticReviewerStep?.outputJson ?? null),
    finalSynthesisAnalysis: parseStoredAnalysis<FinalSynthesisAnalysis>(evidence.finalSynthesisStep?.outputJson ?? null),
    finalRiskReport: parseStoredAnalysis<FinalRiskReport>(evidence.latestRiskReport?.reportJson ?? null),
  };
}
