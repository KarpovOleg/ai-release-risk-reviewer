import { z } from "zod";
import type { AiProvider } from "../ai/provider.js";
import { generateStructuredOutput } from "../ai/structured-output.js";
import type { PullRequestEvidenceSource } from "../persistence/local-d1-read.js";
import type {
  ChangeIntentAnalysis,
  DiscussionAnalysis,
  FailureModeAnalysis,
  RolloutAdvisorAnalysis,
} from "../types/domain.js";

export const rolloutAdvisorStepKey = "rollout_advisor";
export const rolloutAdvisorStepVersion = "v1";

const rolloutValues = ["normal", "cautious", "staged", "elevated_human_review"] as const;
const rollbackComplexityValues = ["simple", "moderate", "complex"] as const;

const rolloutAdvisorModelOutputSchema = z.object({
  recommended_rollout: z.enum(rolloutValues),
  extra_validation_required: z.boolean().optional(),
  rollback_complexity: z.enum(rollbackComplexityValues),
  release_cautions: z.array(z.string().min(5).max(240)).max(8),
  pre_merge_checks: z.array(z.string().min(10).max(240)).max(8),
  confidence: z.number().min(0).max(1),
  reasoning: z.string().min(30).max(1200),
  evidence_refs: z.array(z.string().min(1)).min(1).max(20),
});

const rolloutAdvisorAnalysisSchema = z.object({
  recommended_rollout: z.enum(rolloutValues),
  extra_validation_required: z.boolean(),
  rollback_complexity: z.enum(rollbackComplexityValues),
  release_cautions: z.array(z.string().min(5).max(240)).max(8),
  pre_merge_checks: z.array(z.string().min(10).max(240)).max(8),
  confidence: z.number().min(0).max(1),
  reasoning: z.string().min(30).max(1200),
  evidence_refs: z.array(z.string().min(1)).min(1).max(20),
});

type RolloutAdvisorModelOutput = z.infer<typeof rolloutAdvisorModelOutputSchema>;

type EvidenceRefEntry = {
  ref: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function trimText(value: string | null | undefined, maxLength: number) {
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

function getSignalValue(signal: PullRequestEvidenceSource["signals"][number]) {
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

function selectRelevantSignals(source: PullRequestEvidenceSource) {
  const relevantKeys = new Set([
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

  return source.signals.filter((signal) => relevantKeys.has(signal.signalKey));
}

function selectDiscussionEvidence(source: PullRequestEvidenceSource) {
  const reviews = source.reviews
    .filter((review) => review.body?.trim() || review.state.toUpperCase() !== "APPROVED")
    .slice(0, 3);
  const issueComments = source.comments.slice(-3);
  const reviewComments = source.reviewComments.slice(-3);

  return {
    reviews,
    issueComments,
    reviewComments,
  };
}

function createEvidenceCatalog(
  source: PullRequestEvidenceSource,
  discussionEvidence: ReturnType<typeof selectDiscussionEvidence>,
) {
  const entries: EvidenceRefEntry[] = [
    { ref: "pr.title" },
    ...source.files.slice(0, 20).map((file) => ({ ref: `file:${file.filename}` })),
    ...source.labels.map((label) => ({ ref: `label:${label.labelName}` })),
    ...source.commits.slice(0, 12).map((commit) => ({ ref: `commit:${commit.githubCommitSha}` })),
    ...selectRelevantSignals(source).map((signal) => ({ ref: `signal:${signal.signalKey}` })),
    ...discussionEvidence.reviews.map((review) => ({ ref: `review:${review.githubReviewId}` })),
    ...discussionEvidence.issueComments.map((comment) => ({ ref: `issue_comment:${comment.githubCommentId}` })),
    ...discussionEvidence.reviewComments.map((comment) => ({ ref: `review_comment:${comment.githubCommentId}` })),
  ];

  if (source.pullRequest.body?.trim()) {
    entries.push({ ref: "pr.body" });
  }

  if (source.repoMemorySummary) {
    entries.push({ ref: "repo_memory:summary" });

    for (const pathMemory of source.repoMemorySummary.matchedSensitivePaths.slice(0, 4)) {
      entries.push({ ref: `repo_memory:sensitive_path:${pathMemory.path}` });
    }

    for (const similarPullRequest of source.repoMemorySummary.similarPullRequests.slice(0, 4)) {
      entries.push({ ref: `repo_memory:similar_pr:${similarPullRequest.prNumber}` });
    }
  }

  return entries;
}

function buildPromptInput(
  source: PullRequestEvidenceSource,
  changeIntent: ChangeIntentAnalysis,
  discussion: DiscussionAnalysis,
  failureModes: FailureModeAnalysis,
  discussionEvidence: ReturnType<typeof selectDiscussionEvidence>,
  evidenceCatalog: EvidenceRefEntry[],
) {
  return {
    pull_request_metadata: {
      pr_number: source.pullRequest.number,
      title: source.pullRequest.title,
      body: trimText(source.pullRequest.body, 700),
      state: source.pullRequest.state,
      merged_at: source.pullRequest.mergedAt,
      additions: source.pullRequest.additions,
      deletions: source.pullRequest.deletions,
      changed_files_count: source.pullRequest.changedFilesCount,
    },
    changed_files: source.files.slice(0, 20).map((file) => ({
      evidence_ref: `file:${file.filename}`,
      filename: file.filename,
      status: file.status,
      additions: file.additions,
      deletions: file.deletions,
      changes: file.changes,
    })),
    deterministic_signals: selectRelevantSignals(source).map((signal) => ({
      evidence_ref: `signal:${signal.signalKey}`,
      signal_key: signal.signalKey,
      signal_value: getSignalValue(signal),
    })),
    repo_memory_summary: source.repoMemorySummary
      ? {
          evidence_ref: "repo_memory:summary",
          touches_sensitive_areas: source.repoMemorySummary.touchesSensitiveAreas,
          matched_sensitive_paths: source.repoMemorySummary.matchedSensitivePaths.slice(0, 4).map((pathMemory) => ({
            evidence_ref: `repo_memory:sensitive_path:${pathMemory.path}`,
            path: pathMemory.path,
            path_type: pathMemory.pathType,
            bugfix_count: pathMemory.bugfixCount,
          })),
        }
      : null,
    discussion_evidence: {
      reviews: discussionEvidence.reviews.map((review) => ({
        evidence_ref: `review:${review.githubReviewId}`,
        reviewer_login: review.reviewerLogin,
        state: review.state,
        body: trimText(review.body, 240),
      })),
      issue_comments: discussionEvidence.issueComments.map((comment) => ({
        evidence_ref: `issue_comment:${comment.githubCommentId}`,
        author_login: comment.authorLogin,
        body: trimText(comment.body, 240),
      })),
      review_comments: discussionEvidence.reviewComments.map((comment) => ({
        evidence_ref: `review_comment:${comment.githubCommentId}`,
        author_login: comment.authorLogin,
        path: comment.path,
        line: comment.line ?? comment.originalLine ?? comment.originalPosition,
        body: trimText(comment.body, 240),
      })),
    },
    prior_investigator_outputs: {
      change_intent: {
        change_type: changeIntent.change_type,
        change_summary: changeIntent.change_summary,
        likely_blast_radius: changeIntent.likely_blast_radius,
        subsystems: changeIntent.subsystems,
      },
      discussion_analysis: {
        concern_level: discussion.concern_level,
        themes: discussion.themes,
        unresolved_questions: discussion.unresolved_questions,
        reviewer_concerns: discussion.reviewer_concerns,
        requested_followups: discussion.requested_followups,
      },
      failure_mode_summary: {
        overall_failure_risk: failureModes.overall_failure_risk,
        failure_modes: failureModes.failure_modes.slice(0, 4).map((mode) => ({
          title: mode.title,
          impact: mode.impact,
          likelihood: mode.likelihood,
          recommended_check: mode.recommended_check,
        })),
      },
    },
    allowed_evidence_ref_strings: evidenceCatalog.map((entry) => entry.ref),
  };
}

function validateEvidenceRefs(evidenceRefs: string[], allowedRefs: Set<string>) {
  if (new Set(evidenceRefs).size !== evidenceRefs.length) {
    return "evidence_refs must be unique";
  }

  const unknownRefs = evidenceRefs.filter((ref) => !allowedRefs.has(ref));

  if (unknownRefs.length > 0) {
    return `evidence_refs must reference stored evidence only. Unknown refs: ${unknownRefs.join(", ")}`;
  }

  return null;
}

function validateRolloutAdvisorModelOutput(result: RolloutAdvisorModelOutput, allowedRefs: Set<string>) {
  const evidenceRefError = validateEvidenceRefs(result.evidence_refs, allowedRefs);

  if (evidenceRefError) {
    return evidenceRefError;
  }

  if ((result.recommended_rollout === "cautious" || result.recommended_rollout === "staged" || result.recommended_rollout === "elevated_human_review") &&
      result.release_cautions.length === 0 &&
      result.pre_merge_checks.length === 0) {
    return "non-normal rollout recommendations must include release_cautions or pre_merge_checks";
  }

  return null;
}

export function computeExtraValidationRequired(input: {
  recommended_rollout: RolloutAdvisorAnalysis["recommended_rollout"];
  release_cautions: string[];
  pre_merge_checks: string[];
}) {
  return (
    input.recommended_rollout === "cautious" ||
    input.recommended_rollout === "staged" ||
    input.recommended_rollout === "elevated_human_review" ||
    input.release_cautions.length > 0 ||
    input.pre_merge_checks.length > 0
  );
}

function validateRolloutAdvisorResult(result: RolloutAdvisorAnalysis, allowedRefs: Set<string>) {
  const evidenceRefError = validateEvidenceRefs(result.evidence_refs, allowedRefs);

  if (evidenceRefError) {
    return evidenceRefError;
  }

  if ((result.recommended_rollout === "cautious" || result.recommended_rollout === "staged" || result.recommended_rollout === "elevated_human_review") &&
      result.release_cautions.length === 0 &&
      result.pre_merge_checks.length === 0) {
    return "non-normal rollout recommendations must include release_cautions or pre_merge_checks";
  }

  const expectedExtraValidationRequired = computeExtraValidationRequired(result);

  if (result.extra_validation_required !== expectedExtraValidationRequired) {
    return `extra_validation_required must be derived deterministically from recommended_rollout, release_cautions, and pre_merge_checks (expected ${expectedExtraValidationRequired})`;
  }

  if (result.recommended_rollout === "elevated_human_review" && !result.extra_validation_required) {
    return "elevated_human_review requires extra_validation_required=true";
  }

  return null;
}

export function repairRolloutAdvisorParsedJson(parsedJson: unknown) {
  if (!isRecord(parsedJson)) {
    return parsedJson;
  }

  const repaired = { ...parsedJson };

  if (typeof repaired.extra_validation_required === "string") {
    if (repaired.extra_validation_required === "true") {
      repaired.extra_validation_required = true;
    }

    if (repaired.extra_validation_required === "false") {
      repaired.extra_validation_required = false;
    }
  }

  if (typeof repaired.extra_validation_required === "boolean") {
    return repaired;
  }

  const recommendedRollout =
    typeof repaired.recommended_rollout === "string" ? repaired.recommended_rollout : null;
  const preMergeChecks = Array.isArray(repaired.pre_merge_checks)
    ? repaired.pre_merge_checks.filter((item) => typeof item === "string" && item.trim().length > 0)
    : [];
  const releaseCautions = Array.isArray(repaired.release_cautions)
    ? repaired.release_cautions.filter((item) => typeof item === "string" && item.trim().length > 0)
    : [];

  repaired.extra_validation_required =
    preMergeChecks.length > 0 ||
    releaseCautions.length > 0 ||
    recommendedRollout === "cautious" ||
    recommendedRollout === "staged" ||
    recommendedRollout === "elevated_human_review";

  return repaired;
}

export type RolloutAdvisorResult = {
  analysis: RolloutAdvisorAnalysis;
  provider: string;
  model: string;
  rawOutputText: string;
  rawResponseJson: string | null;
  analyzedAt: string;
};

export function normalizeRolloutAdvisorModelOutput(modelOutput: RolloutAdvisorModelOutput) {
  return rolloutAdvisorAnalysisSchema.parse({
    recommended_rollout: modelOutput.recommended_rollout,
    extra_validation_required: computeExtraValidationRequired(modelOutput),
    rollback_complexity: modelOutput.rollback_complexity,
    release_cautions: modelOutput.release_cautions,
    pre_merge_checks: modelOutput.pre_merge_checks,
    confidence: modelOutput.confidence,
    reasoning: modelOutput.reasoning,
    evidence_refs: modelOutput.evidence_refs,
  });
}

export async function adviseRollout(
  provider: AiProvider,
  source: PullRequestEvidenceSource,
  changeIntent: ChangeIntentAnalysis,
  discussion: DiscussionAnalysis,
  failureModes: FailureModeAnalysis,
): Promise<RolloutAdvisorResult> {
  const discussionEvidence = selectDiscussionEvidence(source);
  const evidenceCatalog = createEvidenceCatalog(source, discussionEvidence);
  const allowedEvidenceRefs = new Set(evidenceCatalog.map((entry) => entry.ref));
  const promptInput = buildPromptInput(source, changeIntent, discussion, failureModes, discussionEvidence, evidenceCatalog);

  const result = await generateStructuredOutput({
    provider,
    schema: rolloutAdvisorModelOutputSchema,
    schemaName: "RolloutAdvisorModelOutput",
    outputContract: [
      "Return JSON only with the exact keys required by the schema.",
      "The JSON object must include exactly these top-level keys: recommended_rollout, rollback_complexity, release_cautions, pre_merge_checks, confidence, reasoning, evidence_refs.",
      `recommended_rollout must be one of: ${rolloutValues.join(", ")}`,
      `rollback_complexity must be one of: ${rollbackComplexityValues.join(", ")}`,
      "Use only evidence_refs from allowed_evidence_ref_strings.",
      "Keep rollout advice concrete, release-risk focused, and evidence-linked.",
      "pre_merge_checks must be specific and actionable, such as a targeted regression test, focused manual verification path, explicit CI assertion, or required reviewer confirmation.",
      "Do not give generic advice like 'test thoroughly' or 'monitor carefully' unless it is tied to concrete stored evidence.",
      "Do not cite prior AI outputs in evidence_refs; use only stored evidence references.",
      "Example shape only:",
      JSON.stringify(
        {
          recommended_rollout: "cautious",
          rollback_complexity: "moderate",
          release_cautions: [
            "Routing changes touch a historically sensitive FastAPI path and the stored discussion focuses on warning semantics for background task overwrite handling.",
          ],
          pre_merge_checks: [
            "Add a focused regression test that covers alternate Response construction paths and verifies the warning fires only when injected BackgroundTasks would be discarded.",
          ],
          confidence: 0.82,
          reasoning:
            "The change is small in file count but it adjusts runtime behavior in a sensitive routing path, CI is not yet fully green, and the failure-mode step identified a concrete warning-path regression risk worth validating before merge.",
          evidence_refs: ["file:fastapi/routing.py", "signal:ci_status", "repo_memory:sensitive_path:fastapi/routing.py", "review_comment:123456789"],
        },
        null,
        2,
      ),
    ].join("\n"),
    systemPrompt:
      "You are the Rollout Advisor for a read-only release-risk investigation system. Recommend a sensible release posture for the pull request using only normalized stored evidence and prior investigator summaries as context.",
    userPrompt: `Analyze the following normalized pull request evidence and prior investigator outputs, then produce the rollout advisor JSON.\n\n${JSON.stringify(promptInput, null, 2)}`,
    temperature: 0,
    maxOutputTokens: 700,
    repairParsedJson: repairRolloutAdvisorParsedJson,
    validateValue: (value) => validateRolloutAdvisorModelOutput(value, allowedEvidenceRefs),
  });

  const analysis = normalizeRolloutAdvisorModelOutput(result.value);
  const finalValidationError = validateRolloutAdvisorResult(analysis, allowedEvidenceRefs);

  if (finalValidationError) {
    throw new Error(finalValidationError);
  }

  return {
    analysis,
    provider: result.provider,
    model: result.model,
    rawOutputText: result.rawOutputText,
    rawResponseJson: result.rawResponseJson,
    analyzedAt: new Date().toISOString(),
  };
}
