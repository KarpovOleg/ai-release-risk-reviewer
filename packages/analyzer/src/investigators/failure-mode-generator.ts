import { z } from "zod";
import type { AiProvider } from "../ai/provider.js";
import { generateStructuredOutput } from "../ai/structured-output.js";
import type { PullRequestEvidenceSource } from "../persistence/local-d1-read.js";
import type { ChangeIntentAnalysis, DiscussionAnalysis, FailureModeAnalysis } from "../types/domain.js";

export const failureModeStepKey = "failure_mode_generator";
export const failureModeStepVersion = "v1";

const riskLevels = ["low", "moderate", "high"] as const;
const impactLevels = ["low", "moderate", "high", "critical"] as const;
const likelihoodLevels = ["unlikely", "possible", "likely"] as const;

const failureModeAnalysisSchema = z.object({
  overall_failure_risk: z.enum(riskLevels),
  confidence: z.number().min(0).max(1),
  reasoning: z.string().min(30).max(1200),
  evidence_refs: z.array(z.string().min(1)).min(1).max(20),
  failure_modes: z
    .array(
      z.object({
        title: z.string().min(5).max(160),
        description: z.string().min(20).max(500),
        impact: z.enum(impactLevels),
        likelihood: z.enum(likelihoodLevels),
        recommended_check: z.string().min(10).max(240),
        evidence_refs: z.array(z.string().min(1)).min(1).max(10),
      }),
    )
    .max(5),
});

type EvidenceRefEntry = {
  ref: string;
};

function uniqueRefs(refs: Array<string | undefined>) {
  return [...new Set(refs.filter((ref): ref is string => Boolean(ref)))];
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
    "docs_only_change",
    "tests_changed",
    "source_changed_without_tests",
    "risky_path_touched",
    "total_files_changed",
    "total_additions",
    "total_deletions",
    "review_count",
    "issue_comment_count",
    "review_comment_count",
    "ci_status",
  ]);

  return source.signals.filter((signal) => relevantKeys.has(signal.signalKey));
}

function selectReviews(source: PullRequestEvidenceSource) {
  return source.reviews
    .filter((review) => review.body?.trim() || review.state.toUpperCase() !== "APPROVED")
    .slice(0, 4);
}

function selectIssueComments(source: PullRequestEvidenceSource) {
  return source.comments.slice(-4);
}

function selectReviewComments(source: PullRequestEvidenceSource) {
  return source.reviewComments.slice(-4);
}

function createEvidenceCatalog(
  source: PullRequestEvidenceSource,
  reviews: ReturnType<typeof selectReviews>,
  issueComments: ReturnType<typeof selectIssueComments>,
  reviewComments: ReturnType<typeof selectReviewComments>,
) {
  const entries: EvidenceRefEntry[] = [
    { ref: "pr.title" },
    ...source.files.slice(0, 20).map((file) => ({ ref: `file:${file.filename}` })),
    ...source.labels.map((label) => ({ ref: `label:${label.labelName}` })),
    ...source.commits.slice(0, 12).map((commit) => ({ ref: `commit:${commit.githubCommitSha}` })),
    ...selectRelevantSignals(source).map((signal) => ({ ref: `signal:${signal.signalKey}` })),
    ...reviews.map((review) => ({ ref: `review:${review.githubReviewId}` })),
    ...issueComments.map((comment) => ({ ref: `issue_comment:${comment.githubCommentId}` })),
    ...reviewComments.map((comment) => ({ ref: `review_comment:${comment.githubCommentId}` })),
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
  reviews: ReturnType<typeof selectReviews>,
  issueComments: ReturnType<typeof selectIssueComments>,
  reviewComments: ReturnType<typeof selectReviewComments>,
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
    labels: source.labels.map((label) => ({
      evidence_ref: `label:${label.labelName}`,
      label_name: label.labelName,
    })),
    commit_summaries: source.commits.slice(0, 12).map((commit) => ({
      evidence_ref: `commit:${commit.githubCommitSha}`,
      sha: commit.githubCommitSha,
      author_login: commit.authorLogin,
      commit_headline: commit.commitHeadline,
      committed_at: commit.committedAt,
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
          similar_pull_requests: source.repoMemorySummary.similarPullRequests.slice(0, 4).map((similarPullRequest) => ({
            evidence_ref: `repo_memory:similar_pr:${similarPullRequest.prNumber}`,
            pr_number: similarPullRequest.prNumber,
            title: similarPullRequest.title,
            similarity_score: similarPullRequest.similarityScore,
            reasons: similarPullRequest.reasons,
          })),
        }
      : null,
    discussion_evidence: {
      reviews: reviews.map((review) => ({
        evidence_ref: `review:${review.githubReviewId}`,
        reviewer_login: review.reviewerLogin,
        state: review.state,
        body: trimText(review.body, 300),
      })),
      issue_comments: issueComments.map((comment) => ({
        evidence_ref: `issue_comment:${comment.githubCommentId}`,
        author_login: comment.authorLogin,
        body: trimText(comment.body, 300),
      })),
      review_comments: reviewComments.map((comment) => ({
        evidence_ref: `review_comment:${comment.githubCommentId}`,
        author_login: comment.authorLogin,
        path: comment.path,
        line: comment.line ?? comment.originalLine ?? comment.originalPosition,
        body: trimText(comment.body, 300),
      })),
    },
    prior_investigator_outputs: {
      change_intent: {
        change_type: changeIntent.change_type,
        change_summary: changeIntent.change_summary,
        subsystems: changeIntent.subsystems,
        likely_blast_radius: changeIntent.likely_blast_radius,
      },
      discussion_analysis: {
        concern_level: discussion.concern_level,
        themes: discussion.themes,
        unresolved_questions: discussion.unresolved_questions,
        reviewer_concerns: discussion.reviewer_concerns,
        requested_followups: discussion.requested_followups,
      },
    },
    allowed_evidence_ref_strings: evidenceCatalog.map((entry) => entry.ref),
  };
}

export function buildFailureModeExample(evidenceCatalog: EvidenceRefEntry[]) {
  const refs = evidenceCatalog.map((entry) => entry.ref);
  const fileRefs = refs.filter((ref) => ref.startsWith("file:"));
  const signalRefs = refs.filter((ref) => ref.startsWith("signal:"));
  const repoMemoryRefs = refs.filter((ref) => ref.startsWith("repo_memory:sensitive_path:") || ref === "repo_memory:summary");
  const discussionRefs = refs.filter(
    (ref) => ref.startsWith("review:") || ref.startsWith("issue_comment:") || ref.startsWith("review_comment:"),
  );

  const topLevelEvidenceRefs = uniqueRefs([
    fileRefs[0],
    signalRefs[0],
    repoMemoryRefs[0],
    discussionRefs[0],
    refs[0],
  ]).slice(0, 4);
  const failureModeEvidenceRefs = uniqueRefs([
    fileRefs[0],
    fileRefs[1],
    signalRefs[0],
    repoMemoryRefs[0],
    discussionRefs[0],
    refs[0],
  ]).slice(0, 4);

  return {
    overall_failure_risk: "moderate",
    confidence: 0.78,
    reasoning:
      "The change touches behaviorally important code paths, the deterministic signals suggest non-trivial validation needs, and the stored history points to edge cases worth checking before merge.",
    evidence_refs: topLevelEvidenceRefs.length > 0 ? topLevelEvidenceRefs : ["pr.title"],
    failure_modes: [
      {
        title: "One runtime path escapes the intended guard or validation",
        description:
          "A less-common code path could bypass the updated logic and leave behavior inconsistent with the main path exercised by the current change.",
        impact: "high",
        likelihood: "possible",
        recommended_check:
          "Add a focused regression test or manual verification path that exercises the alternate branch and asserts the intended behavior stays consistent.",
        evidence_refs: failureModeEvidenceRefs.length > 0 ? failureModeEvidenceRefs : ["pr.title"],
      },
    ],
  };
}

function isConcreteEvidenceRef(ref: string) {
  return (
    ref.startsWith("file:") ||
    ref.startsWith("signal:") ||
    ref.startsWith("review:") ||
    ref.startsWith("issue_comment:") ||
    ref.startsWith("review_comment:") ||
    ref.startsWith("repo_memory:") ||
    ref.startsWith("commit:") ||
    ref.startsWith("label:") ||
    ref === "pr.title" ||
    ref === "pr.body"
  );
}

function validateFailureModeResult(result: FailureModeAnalysis, allowedRefs: Set<string>) {
  if (new Set(result.evidence_refs).size !== result.evidence_refs.length) {
    return "top-level evidence_refs must be unique";
  }

  const unknownTopLevelRefs = result.evidence_refs.filter((ref) => !allowedRefs.has(ref));

  if (unknownTopLevelRefs.length > 0) {
    return `top-level evidence_refs must reference stored evidence only. Unknown refs: ${unknownTopLevelRefs.join(", ")}`;
  }

  if (result.overall_failure_risk !== "low" && result.failure_modes.length === 0) {
    return "moderate or high overall_failure_risk requires at least one failure mode";
  }

  for (const failureMode of result.failure_modes) {
    if (new Set(failureMode.evidence_refs).size !== failureMode.evidence_refs.length) {
      return `failure mode "${failureMode.title}" has duplicate evidence_refs`;
    }

    const unknownRefs = failureMode.evidence_refs.filter((ref) => !allowedRefs.has(ref));

    if (unknownRefs.length > 0) {
      return `failure mode "${failureMode.title}" references unknown stored evidence: ${unknownRefs.join(", ")}`;
    }

    if (!failureMode.evidence_refs.some((ref) => isConcreteEvidenceRef(ref))) {
      return `failure mode "${failureMode.title}" must cite concrete stored evidence`;
    }
  }

  return null;
}

export type FailureModeGeneratorResult = {
  analysis: FailureModeAnalysis;
  provider: string;
  model: string;
  rawOutputText: string;
  rawResponseJson: string | null;
  analyzedAt: string;
};

export async function generateFailureModes(
  provider: AiProvider,
  source: PullRequestEvidenceSource,
  changeIntent: ChangeIntentAnalysis,
  discussion: DiscussionAnalysis,
): Promise<FailureModeGeneratorResult> {
  const reviews = selectReviews(source);
  const issueComments = selectIssueComments(source);
  const reviewComments = selectReviewComments(source);
  const evidenceCatalog = createEvidenceCatalog(source, reviews, issueComments, reviewComments);
  const allowedEvidenceRefs = new Set(evidenceCatalog.map((entry) => entry.ref));
  const promptInput = buildPromptInput(source, changeIntent, discussion, reviews, issueComments, reviewComments, evidenceCatalog);
  const exampleOutput = buildFailureModeExample(evidenceCatalog);

  const result = await generateStructuredOutput({
    provider,
    schema: failureModeAnalysisSchema,
    schemaName: "FailureModeAnalysis",
    outputContract: [
      "Return JSON only with the exact keys required by the schema.",
      `overall_failure_risk must be one of: ${riskLevels.join(", ")}`,
      `failure_modes[].impact must be one of: ${impactLevels.join(", ")}`,
      `failure_modes[].likelihood must be one of: ${likelihoodLevels.join(", ")}`,
      "Use only evidence_refs from allowed_evidence_ref_strings.",
      "Every failure mode must cite concrete stored evidence, not generic intuition.",
      "Recommended checks must be specific and actionable, such as a targeted regression test, focused manual verification path, or explicit CI assertion.",
      "Do not invent runtime behavior unsupported by the stored evidence, deterministic signals, repo memory, or prior investigator outputs.",
      "Keep the output engineering-specific and release-risk focused. Avoid generic wording like 'could break functionality' or 'add more tests'.",
      "If the evidence points to low shipping risk, it is acceptable to return failure_modes as an empty array.",
      "Every failure_modes item must include its own evidence_refs array.",
      "Do not copy example evidence_refs unless they are also valid for the current PR. Prefer refs from allowed_evidence_ref_strings.",
      "Example shape only:",
      JSON.stringify(exampleOutput, null, 2),
    ].join("\n"),
    systemPrompt:
      "You are the Failure Mode Generator for a read-only release-risk investigation system. Predict realistic engineering failure modes if the pull request ships, and recommend concrete pre-merge checks that would reduce those risks.",
    userPrompt: `Analyze the following normalized pull request evidence and prior investigator outputs, then produce the failure mode JSON.\n\n${JSON.stringify(promptInput, null, 2)}`,
    temperature: 0,
    maxOutputTokens: 900,
    validateValue: (value) => validateFailureModeResult(value, allowedEvidenceRefs),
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
