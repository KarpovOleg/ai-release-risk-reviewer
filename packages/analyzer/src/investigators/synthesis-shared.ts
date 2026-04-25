import type { PullRequestEvidenceSource } from "../persistence/local-d1-read.js";
import type {
  ChangeIntentAnalysis,
  DiscussionAnalysis,
  FailureModeAnalysis,
  ReviewerPerspectiveAnalysis,
  RolloutAdvisorAnalysis,
} from "../types/domain.js";

export type SynthesisEvidenceRefEntry = {
  ref: string;
};

const synthesisSignalKeys = new Set([
  "tests_changed",
  "source_changed_without_tests",
  "risky_path_touched",
  "total_files_changed",
  "total_additions",
  "review_count",
  "issue_comment_count",
  "review_comment_count",
  "ci_status",
]);

function uniqueRefs(refs: Array<string | null | undefined>) {
  return [...new Set(refs.filter((ref): ref is string => Boolean(ref)))];
}

export function trimText(value: string | null | undefined, maxLength: number) {
  if (!value) {
    return null;
  }

  const normalized = value.trim();

  if (!normalized) {
    return null;
  }

  if (normalized.length <= maxLength) {
    return normalized;
  }

  return `${normalized.slice(0, maxLength)}...`;
}

export function getSignalValue(signal: PullRequestEvidenceSource["signals"][number]) {
  if (signal.signalValueString !== null) {
    return signal.signalValueString;
  }

  if (signal.signalValueNumber !== null) {
    return signal.signalValueNumber;
  }

  if (signal.signalValueBoolean !== null) {
    return signal.signalValueBoolean === 1;
  }

  return null;
}

export function selectSynthesisSignals(source: PullRequestEvidenceSource) {
  return source.signals.filter((signal) => synthesisSignalKeys.has(signal.signalKey));
}

export function createSynthesisEvidenceCatalog(
  source: PullRequestEvidenceSource,
  changeIntent: ChangeIntentAnalysis,
  discussion: DiscussionAnalysis,
  failureModes: FailureModeAnalysis,
  rolloutAdvice: RolloutAdvisorAnalysis,
  additionalAgentRefs: string[] = [],
) {
  const storedRefs = uniqueRefs([
    "pr.title",
    source.pullRequest.body?.trim() ? "pr.body" : null,
    ...source.files.slice(0, 6).map((file) => `file:${file.filename}`),
    ...selectSynthesisSignals(source).map((signal) => `signal:${signal.signalKey}`),
    ...source.reviews
      .filter((review) => review.body?.trim() || review.state.toUpperCase() !== "APPROVED")
      .slice(0, 2)
      .map((review) => `review:${review.githubReviewId}`),
    ...source.comments.slice(-2).map((comment) => `issue_comment:${comment.githubCommentId}`),
    ...source.reviewComments.slice(-3).map((comment) => `review_comment:${comment.githubCommentId}`),
    source.repoMemorySummary ? "repo_memory:summary" : null,
    ...(source.repoMemorySummary
      ? source.repoMemorySummary.matchedSensitivePaths.slice(0, 2).map((pathMemory) => `repo_memory:sensitive_path:${pathMemory.path}`)
      : []),
    ...changeIntent.evidence_refs,
    ...discussion.evidence_refs,
    ...failureModes.evidence_refs,
    ...failureModes.failure_modes.flatMap((failureMode) => failureMode.evidence_refs),
    ...rolloutAdvice.evidence_refs,
  ]);
  const agentRefs = uniqueRefs([
    "agent:change_intent",
    "agent:discussion",
    "agent:failure_modes",
    "agent:rollout_advisor",
    ...additionalAgentRefs,
  ]);

  return [
    ...storedRefs.map((ref) => ({ ref })),
    ...agentRefs.map((ref) => ({ ref })),
  ] satisfies SynthesisEvidenceRefEntry[];
}

export function buildBaseSynthesisPromptInput(
  source: PullRequestEvidenceSource,
  changeIntent: ChangeIntentAnalysis,
  discussion: DiscussionAnalysis,
  failureModes: FailureModeAnalysis,
  rolloutAdvice: RolloutAdvisorAnalysis,
  evidenceCatalog: SynthesisEvidenceRefEntry[],
) {
  return {
    pull_request_summary: {
      pr_number: source.pullRequest.number,
      title: source.pullRequest.title,
      body: trimText(source.pullRequest.body, 500),
      state: source.pullRequest.state,
      merged_at: source.pullRequest.mergedAt,
      additions: source.pullRequest.additions,
      deletions: source.pullRequest.deletions,
      changed_files_count: source.pullRequest.changedFilesCount,
      changed_paths: source.files.slice(0, 6).map((file) => ({
        evidence_ref: `file:${file.filename}`,
        filename: file.filename,
        status: file.status,
      })),
    },
    deterministic_signals: selectSynthesisSignals(source).map((signal) => ({
      evidence_ref: `signal:${signal.signalKey}`,
      signal_key: signal.signalKey,
      signal_value: getSignalValue(signal),
    })),
    discussion_snapshot: {
      review_count: source.reviews.length,
      issue_comment_count: source.comments.length,
      review_comment_count: source.reviewComments.length,
    },
    repo_memory_summary: source.repoMemorySummary
      ? {
          evidence_ref: "repo_memory:summary",
          touches_sensitive_areas: source.repoMemorySummary.touchesSensitiveAreas,
          matched_sensitive_paths: source.repoMemorySummary.matchedSensitivePaths.slice(0, 2).map((pathMemory) => ({
            evidence_ref: `repo_memory:sensitive_path:${pathMemory.path}`,
            path: pathMemory.path,
            path_type: pathMemory.pathType,
            bugfix_count: pathMemory.bugfixCount,
          })),
        }
      : null,
    prior_agent_outputs: {
      change_intent: {
        evidence_ref: "agent:change_intent",
        change_type: changeIntent.change_type,
        change_summary: changeIntent.change_summary,
        subsystems: changeIntent.subsystems,
        likely_blast_radius: changeIntent.likely_blast_radius,
        evidence_refs: changeIntent.evidence_refs,
      },
      discussion_analysis: {
        evidence_ref: "agent:discussion",
        concern_level: discussion.concern_level,
        themes: discussion.themes.slice(0, 4),
        unresolved_questions: discussion.unresolved_questions.slice(0, 3),
        reviewer_concerns: discussion.reviewer_concerns.slice(0, 3),
        requested_followups: discussion.requested_followups.slice(0, 3),
        evidence_refs: discussion.evidence_refs,
      },
      failure_modes: {
        evidence_ref: "agent:failure_modes",
        overall_failure_risk: failureModes.overall_failure_risk,
        failure_modes: failureModes.failure_modes.slice(0, 3).map((failureMode) => ({
          title: failureMode.title,
          impact: failureMode.impact,
          likelihood: failureMode.likelihood,
          recommended_check: failureMode.recommended_check,
          evidence_refs: failureMode.evidence_refs,
        })),
        evidence_refs: failureModes.evidence_refs,
      },
      rollout_advice: {
        evidence_ref: "agent:rollout_advisor",
        recommended_rollout: rolloutAdvice.recommended_rollout,
        extra_validation_required: rolloutAdvice.extra_validation_required,
        rollback_complexity: rolloutAdvice.rollback_complexity,
        release_cautions: rolloutAdvice.release_cautions.slice(0, 3),
        pre_merge_checks: rolloutAdvice.pre_merge_checks.slice(0, 3),
        evidence_refs: rolloutAdvice.evidence_refs,
      },
    },
    allowed_evidence_ref_strings: evidenceCatalog.map((entry) => entry.ref),
  };
}

export function buildReviewerPromptInput(
  source: PullRequestEvidenceSource,
  changeIntent: ChangeIntentAnalysis,
  discussion: DiscussionAnalysis,
  failureModes: FailureModeAnalysis,
  rolloutAdvice: RolloutAdvisorAnalysis,
  evidenceCatalog: SynthesisEvidenceRefEntry[],
) {
  return buildBaseSynthesisPromptInput(
    source,
    changeIntent,
    discussion,
    failureModes,
    rolloutAdvice,
    evidenceCatalog,
  );
}

export function buildFinalSynthesisPromptInput(
  source: PullRequestEvidenceSource,
  changeIntent: ChangeIntentAnalysis,
  discussion: DiscussionAnalysis,
  failureModes: FailureModeAnalysis,
  rolloutAdvice: RolloutAdvisorAnalysis,
  conservativeReview: ReviewerPerspectiveAnalysis,
  optimisticReview: ReviewerPerspectiveAnalysis,
  evidenceCatalog: SynthesisEvidenceRefEntry[],
) {
  return {
    ...buildBaseSynthesisPromptInput(
      source,
      changeIntent,
      discussion,
      failureModes,
      rolloutAdvice,
      evidenceCatalog,
    ),
    reviewer_passes: {
      conservative_reviewer: {
        evidence_ref: "agent:conservative_reviewer",
        provisional_risk_level: conservativeReview.provisional_risk_level,
        key_reasons: conservativeReview.key_reasons.slice(0, 4),
        recommended_human_checks: conservativeReview.recommended_human_checks.slice(0, 3),
        evidence_refs: conservativeReview.evidence_refs,
      },
      optimistic_reviewer: {
        evidence_ref: "agent:optimistic_reviewer",
        provisional_risk_level: optimisticReview.provisional_risk_level,
        key_reasons: optimisticReview.key_reasons.slice(0, 4),
        recommended_human_checks: optimisticReview.recommended_human_checks.slice(0, 3),
        evidence_refs: optimisticReview.evidence_refs,
      },
    },
  };
}
