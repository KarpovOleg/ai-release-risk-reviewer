import { z } from "zod";
import type { AiProvider } from "../ai/provider.js";
import { generateStructuredOutput } from "../ai/structured-output.js";
import type { PullRequestEvidenceSource } from "../persistence/local-d1-read.js";
import type { DiscussionAnalysis } from "../types/domain.js";

export const discussionStepKey = "discussion_analyzer";
export const discussionStepVersion = "v1";

const concernLevels = ["none", "low", "moderate", "high"] as const;
const discussionSignalKeys = new Set(["review_count", "issue_comment_count", "review_comment_count", "ci_status"]);

const discussionAnalysisSchema = z.object({
  concern_level: z.enum(concernLevels),
  themes: z.array(z.string().min(3).max(120)).max(8),
  unresolved_questions: z.array(z.string().min(5).max(240)).max(8),
  reviewer_concerns: z.array(z.string().min(5).max(240)).max(8),
  requested_followups: z.array(z.string().min(5).max(240)).max(8),
  confidence: z.number().min(0).max(1),
  reasoning: z.string().min(30).max(1000),
  evidence_refs: z.array(z.string().min(1)).min(1).max(16),
});

type EvidenceRefEntry = {
  ref: string;
};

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

function selectReviews(source: PullRequestEvidenceSource) {
  return source.reviews
    .filter((review) => review.body?.trim() || review.state.toUpperCase() !== "APPROVED")
    .slice(0, 8);
}

function selectIssueComments(source: PullRequestEvidenceSource) {
  return source.comments.slice(-10);
}

function selectReviewComments(source: PullRequestEvidenceSource) {
  return source.reviewComments.slice(-12);
}

function selectDiscussionSignals(source: PullRequestEvidenceSource) {
  return source.signals.filter((signal) => discussionSignalKeys.has(signal.signalKey));
}

function createEvidenceCatalog(
  source: PullRequestEvidenceSource,
  reviews: ReturnType<typeof selectReviews>,
  issueComments: ReturnType<typeof selectIssueComments>,
  reviewComments: ReturnType<typeof selectReviewComments>,
) {
  const entries: EvidenceRefEntry[] = [
    { ref: "pr.title" },
    ...reviews.map((review) => ({ ref: `review:${review.githubReviewId}` })),
    ...issueComments.map((comment) => ({ ref: `issue_comment:${comment.githubCommentId}` })),
    ...reviewComments.map((comment) => ({ ref: `review_comment:${comment.githubCommentId}` })),
    ...selectDiscussionSignals(source).map((signal) => ({ ref: `signal:${signal.signalKey}` })),
  ];

  if (source.pullRequest.body?.trim()) {
    entries.push({ ref: "pr.body" });
  }

  if (source.repoMemorySummary) {
    entries.push({ ref: "repo_memory:summary" });
  }

  return entries;
}

function buildPromptInput(
  source: PullRequestEvidenceSource,
  reviews: ReturnType<typeof selectReviews>,
  issueComments: ReturnType<typeof selectIssueComments>,
  reviewComments: ReturnType<typeof selectReviewComments>,
  evidenceCatalog: EvidenceRefEntry[],
) {
  const discussionSignals = selectDiscussionSignals(source);
  const allowedEvidenceRefStrings = evidenceCatalog.map((entry) => entry.ref);
  const hasDiscussionText = reviews.some((review) => review.body?.trim()) || issueComments.length > 0 || reviewComments.length > 0;

  return {
    pull_request_metadata: {
      pr_number: source.pullRequest.number,
      title: source.pullRequest.title,
      body: trimText(source.pullRequest.body, 700),
      state: source.pullRequest.state,
      author_login: source.pullRequest.authorLogin,
      merged_at: source.pullRequest.mergedAt,
    },
    discussion_overview: {
      review_count: source.reviews.length,
      issue_comment_count: source.comments.length,
      review_comment_count: source.reviewComments.length,
      sparse_discussion: !hasDiscussionText,
    },
    reviews: reviews.map((review) => ({
      evidence_ref: `review:${review.githubReviewId}`,
      reviewer_login: review.reviewerLogin,
      state: review.state,
      submitted_at: review.submittedAt,
      body: trimText(review.body, 500),
    })),
    issue_comments: issueComments.map((comment) => ({
      evidence_ref: `issue_comment:${comment.githubCommentId}`,
      author_login: comment.authorLogin,
      created_at: comment.createdAt,
      body: trimText(comment.body, 500),
    })),
    review_comments: reviewComments.map((comment) => ({
      evidence_ref: `review_comment:${comment.githubCommentId}`,
      author_login: comment.authorLogin,
      created_at: comment.createdAt,
      path: comment.path,
      line: comment.line ?? comment.originalLine ?? comment.originalPosition,
      body: trimText(comment.body, 500),
    })),
    deterministic_signals: discussionSignals.map((signal) => ({
      evidence_ref: `signal:${signal.signalKey}`,
      signal_key: signal.signalKey,
      signal_value: getSignalValue(signal),
    })),
    repo_memory_summary: source.repoMemorySummary
      ? {
          evidence_ref: "repo_memory:summary",
          touches_sensitive_areas: source.repoMemorySummary.touchesSensitiveAreas,
          matched_sensitive_paths: source.repoMemorySummary.matchedSensitivePaths.slice(0, 3).map((pathMemory) => ({
            path: pathMemory.path,
            path_type: pathMemory.pathType,
            bugfix_count: pathMemory.bugfixCount,
          })),
        }
      : null,
    allowed_evidence_ref_strings: allowedEvidenceRefStrings,
  };
}

function validateDiscussionResult(
  result: DiscussionAnalysis,
  allowedRefs: Set<string>,
  discussionEvidenceRefs: Set<string>,
  hasDiscussionText: boolean,
) {
  if (new Set(result.evidence_refs).size !== result.evidence_refs.length) {
    return "evidence_refs must be unique";
  }

  const unknownRefs = result.evidence_refs.filter((ref) => !allowedRefs.has(ref));

  if (unknownRefs.length > 0) {
    return `evidence_refs must reference stored evidence only. Unknown refs: ${unknownRefs.join(", ")}`;
  }

  if (discussionEvidenceRefs.size > 0 && !result.evidence_refs.some((ref) => discussionEvidenceRefs.has(ref))) {
    return "evidence_refs must include at least one stored review or comment reference";
  }

  if (!hasDiscussionText) {
    if (result.concern_level === "moderate" || result.concern_level === "high") {
      return "concern_level must stay none or low when stored discussion is sparse";
    }

    if (result.unresolved_questions.length > 0 || result.reviewer_concerns.length > 0 || result.requested_followups.length > 0) {
      return "unresolved_questions, reviewer_concerns, and requested_followups must be empty when stored discussion is sparse";
    }
  }

  return null;
}

export type DiscussionAnalyzerResult = {
  analysis: DiscussionAnalysis;
  provider: string;
  model: string;
  rawOutputText: string;
  rawResponseJson: string | null;
  analyzedAt: string;
};

export async function analyzeDiscussion(
  provider: AiProvider,
  source: PullRequestEvidenceSource,
): Promise<DiscussionAnalyzerResult> {
  const reviews = selectReviews(source);
  const issueComments = selectIssueComments(source);
  const reviewComments = selectReviewComments(source);
  const evidenceCatalog = createEvidenceCatalog(source, reviews, issueComments, reviewComments);
  const allowedEvidenceRefs = new Set(evidenceCatalog.map((entry) => entry.ref));
  const discussionEvidenceRefs = new Set(
    evidenceCatalog
      .map((entry) => entry.ref)
      .filter((ref) => ref.startsWith("review:") || ref.startsWith("issue_comment:") || ref.startsWith("review_comment:")),
  );
  const hasDiscussionText = reviews.some((review) => review.body?.trim()) || issueComments.length > 0 || reviewComments.length > 0;
  const promptInput = buildPromptInput(source, reviews, issueComments, reviewComments, evidenceCatalog);

  const result = await generateStructuredOutput({
    provider,
    schema: discussionAnalysisSchema,
    schemaName: "DiscussionAnalysis",
    outputContract: [
      "Return JSON only with the exact keys required by the schema.",
      `concern_level must be one of: ${concernLevels.join(", ")}`,
      "themes, unresolved_questions, reviewer_concerns, and requested_followups may be empty arrays when discussion is sparse.",
      "Do not hallucinate unresolved items. If the stored discussion is sparse or administrative, prefer concern_level 'none' or 'low' and keep unresolved_questions, reviewer_concerns, and requested_followups empty.",
      "Keep all themes and concerns engineering-specific and grounded in the stored review, issue comment, and inline discussion evidence.",
      "evidence_refs must be an array of string refs only, never objects.",
      "For claims about reviewer concerns or unresolved questions, cite stored review/comment refs, not just signals.",
      "Use deterministic signals only for discussion context such as counts or CI state.",
      "Avoid generic wording like 'there was discussion' or 'reviewers had concerns'.",
      "Example shape only:",
      JSON.stringify(
        {
          concern_level: "moderate",
          themes: ["warning semantics", "background task overwrite behavior"],
          unresolved_questions: ["Whether warning-only handling is sufficient for future API behavior changes."],
          reviewer_concerns: ["Discussion focuses on making the overwrite behavior visible instead of silently discarding injected tasks."],
          requested_followups: ["Keep regression coverage around both warning and no-warning paths as the routing behavior evolves."],
          confidence: 0.81,
          reasoning:
            "The stored discussion is narrow but directly tied to the warning behavior, and the comments focus on making the runtime edge case explicit rather than changing broader request handling.",
          evidence_refs: ["issue_comment:123456789", "review_comment:987654321", "signal:ci_status"],
        },
        null,
        2,
      ),
    ].join("\n"),
    systemPrompt:
      "You are the Discussion Analyzer for a read-only release-risk investigation system. Analyze stored review and comment discussion only, and identify release-risk-relevant discussion patterns without inventing missing debate.",
    userPrompt: `Analyze the following normalized pull request discussion evidence and produce the discussion analysis JSON.\n\n${JSON.stringify(promptInput, null, 2)}`,
    temperature: 0,
    maxOutputTokens: 500,
    validateValue: (value) => validateDiscussionResult(value, allowedEvidenceRefs, discussionEvidenceRefs, hasDiscussionText),
  });

  return {
    analysis: result.value,
    provider: result.provider,
    model: result.model,
    rawOutputText: result.rawOutputText,
    rawResponseJson: result.rawResponseJson,
    analyzedAt: new Date().toISOString(),
  };
}
