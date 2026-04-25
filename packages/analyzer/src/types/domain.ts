export type RepoTarget = {
  owner: string;
  repo: string;
};

export type PullRequestSummary = {
  number: number;
  title: string;
  body: string | null;
  state: string;
  draft: boolean;
  authorLogin: string | null;
  htmlUrl: string;
  createdAt: string;
  updatedAt: string;
  mergedAt: string | null;
  additions: number;
  deletions: number;
  changedFiles: number;
};

export type PullRequestListItem = Pick<
  PullRequestSummary,
  "number" | "title" | "state" | "draft" | "htmlUrl" | "updatedAt"
>;

export type NormalizedPullRequestLabel = {
  labelName: string;
  labelDescription: string | null;
  labelColor: string | null;
};

export type PullRequestDetail = PullRequestSummary & {
  githubId: number;
  headSha: string;
  labels: NormalizedPullRequestLabel[];
};

export type NormalizedPullRequestFile = {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  changes: number;
  patch?: string;
};

export type NormalizedPullRequestReview = {
  githubReviewId: number;
  reviewerLogin: string | null;
  state: string;
  body: string | null;
  submittedAt: string | null;
};

export type NormalizedPullRequestComment = {
  githubCommentId: number;
  authorLogin: string | null;
  body: string;
  createdAt: string;
  updatedAt: string;
};

export type NormalizedPullRequestReviewComment = {
  githubCommentId: number;
  reviewId: number | null;
  inReplyToId: number | null;
  path: string | null;
  line: number | null;
  originalLine: number | null;
  side: string | null;
  originalPosition: number | null;
  authorLogin: string | null;
  body: string;
  createdAt: string;
  updatedAt: string;
  htmlUrl: string | null;
};

export type NormalizedPullRequestCheck = {
  name: string;
  status: string;
  conclusion: string | null;
  detailsUrl: string | null;
  startedAt: string | null;
  completedAt: string | null;
};

export type NormalizedPullRequestCommit = {
  githubCommitSha: string;
  authorLogin: string | null;
  commitHeadline: string;
  commitMessageFull: string;
  committedAt: string | null;
};

export type DeterministicSignalKey =
  | "docs_only_change"
  | "tests_changed"
  | "source_changed_without_tests"
  | "risky_path_touched"
  | "total_files_changed"
  | "total_additions"
  | "total_deletions"
  | "review_count"
  | "issue_comment_count"
  | "review_comment_count"
  | "ci_status";

export type DeterministicSignal = {
  signalKey: DeterministicSignalKey;
  signalValueString: string | null;
  signalValueNumber: number | null;
  signalValueBoolean: boolean | null;
  evidenceJson: string | null;
};

export type BugfixPullRequestProfile = {
  prNumber: number;
  title: string;
  isBugfixCandidate: boolean;
  bugfixScore: number;
  bugfixReasons: string[];
  labels: string[];
  files: string[];
  directories: string[];
  inferredChangeType: string | null;
};

export type SensitivePathMemory = {
  path: string;
  pathType: "file" | "directory";
  bugfixCount: number;
  examplePullRequests: number[];
};

export type SimilarPullRequestMatch = {
  prNumber: number;
  title: string;
  similarityScore: number;
  reasons: string[];
  isBugfixCandidate: boolean;
};

export type PullRequestRepoMemorySummary = {
  prNumber: number;
  touchesSensitiveAreas: boolean;
  matchedSensitivePaths: SensitivePathMemory[];
  similarPullRequests: SimilarPullRequestMatch[];
};

export type ChangeIntentType =
  | "bugfix"
  | "behavior_change"
  | "refactor"
  | "performance"
  | "test_only"
  | "docs_only"
  | "dependency_or_ci"
  | "api_surface_change"
  | "configuration_change"
  | "mixed";

export type ChangeIntentBlastRadius = "narrow" | "moderate" | "broad";

export type ChangeIntentAnalysis = {
  change_type: ChangeIntentType;
  change_summary: string;
  subsystems: string[];
  likely_blast_radius: ChangeIntentBlastRadius;
  confidence: number;
  reasoning: string;
  evidence_refs: string[];
};

export type DiscussionConcernLevel = "none" | "low" | "moderate" | "high";

export type DiscussionAnalysis = {
  concern_level: DiscussionConcernLevel;
  themes: string[];
  unresolved_questions: string[];
  reviewer_concerns: string[];
  requested_followups: string[];
  confidence: number;
  reasoning: string;
  evidence_refs: string[];
};

export type FailureRiskLevel = "low" | "moderate" | "high";
export type FailureModeImpact = "low" | "moderate" | "high" | "critical";
export type FailureModeLikelihood = "unlikely" | "possible" | "likely";

export type FailureModeItem = {
  title: string;
  description: string;
  impact: FailureModeImpact;
  likelihood: FailureModeLikelihood;
  recommended_check: string;
  evidence_refs: string[];
};

export type FailureModeAnalysis = {
  overall_failure_risk: FailureRiskLevel;
  confidence: number;
  reasoning: string;
  evidence_refs: string[];
  failure_modes: FailureModeItem[];
};

export type RecommendedRollout = "normal" | "cautious" | "staged" | "elevated_human_review";
export type RollbackComplexity = "simple" | "moderate" | "complex";

export type RolloutAdvisorAnalysis = {
  recommended_rollout: RecommendedRollout;
  extra_validation_required: boolean;
  rollback_complexity: RollbackComplexity;
  release_cautions: string[];
  pre_merge_checks: string[];
  confidence: number;
  reasoning: string;
  evidence_refs: string[];
};

export type ReviewerPerspective = "conservative" | "optimistic";

export type ReviewerPerspectiveAnalysis = {
  provisional_risk_level: FailureRiskLevel;
  key_reasons: string[];
  recommended_human_checks: string[];
  confidence: number;
  reasoning: string;
  evidence_refs: string[];
};

export type FinalSynthesisAnalysis = {
  final_risk_level: FailureRiskLevel;
  confidence: number;
  agreements: string[];
  disagreements: string[];
  key_uncertainties: string[];
  top_reasons: string[];
  recommended_human_checks: string[];
  evidence_refs: string[];
};

export type FinalRiskPolicyFlagKey =
  | "ci_blocked"
  | "requires_extra_validation"
  | "requires_human_review"
  | "touches_sensitive_area"
  | "possible_test_gap";

export type FinalRiskPolicyFlag = {
  key: FinalRiskPolicyFlagKey;
  value: boolean;
  reason: string;
  evidence_refs: string[];
};

export type FinalRiskScoreBreakdownItem = {
  label: string;
  delta: number;
  reason: string;
  evidence_refs: string[];
};

export type FinalRiskReport = {
  report_type: "deterministic_policy_overlay";
  report_version: string;
  final_risk_level_from_synthesis: FailureRiskLevel;
  deterministic_risk_band: FailureRiskLevel;
  score: number;
  confidence: number;
  summary: string;
  policy_flags: FinalRiskPolicyFlag[];
  score_breakdown: FinalRiskScoreBreakdownItem[];
  top_reasons: string[];
  recommended_human_checks: string[];
  evidence_refs: string[];
};

export type PullRequestIngestionRecord = {
  repo: RepoTarget;
  pullRequest: PullRequestDetail;
  files: NormalizedPullRequestFile[];
  reviews: NormalizedPullRequestReview[];
  comments: NormalizedPullRequestComment[];
  reviewComments: NormalizedPullRequestReviewComment[];
  checks: NormalizedPullRequestCheck[];
  commits: NormalizedPullRequestCommit[];
  labels: NormalizedPullRequestLabel[];
};
