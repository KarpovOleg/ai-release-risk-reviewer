import assert from "node:assert/strict";
import test from "node:test";
import { computeDeterministicPolicyOverlay } from "./policy-overlay.js";
import type { PullRequestEvidenceSource } from "../persistence/local-d1-read.js";
import type {
  ChangeIntentAnalysis,
  DiscussionAnalysis,
  FailureModeAnalysis,
  FinalSynthesisAnalysis,
  ReviewerPerspectiveAnalysis,
  RolloutAdvisorAnalysis,
} from "../types/domain.js";

function createSignal(signalKey: string, value: string | number | boolean | null) {
  return {
    signalKey,
    signalValueString: typeof value === "string" ? value : null,
    signalValueNumber: typeof value === "number" ? value : null,
    signalValueBoolean: typeof value === "boolean" ? (value ? 1 : 0) : null,
    evidenceJson: null,
  };
}

function createSource(signals: PullRequestEvidenceSource["signals"], touchesSensitiveAreas = false): PullRequestEvidenceSource {
  return {
    repo: { owner: "fastapi", repo: "fastapi" },
    pullRequest: {
      id: 1,
      number: 15112,
      title: "Example PR",
      body: "Example body",
      state: "open",
      isDraft: 0,
      authorLogin: "example",
      createdAt: "2026-03-01T00:00:00Z",
      additions: 50,
      deletions: 10,
      changedFilesCount: 2,
      updatedAt: "2026-03-01T01:00:00Z",
      mergedAt: null,
      htmlUrl: "https://github.com/fastapi/fastapi/pull/15112",
    },
    files: [
      {
        filename: "fastapi/routing.py",
        status: "modified",
        additions: 20,
        deletions: 5,
        changes: 25,
      },
    ],
    reviews: [],
    comments: [],
    reviewComments: [],
    checks: [],
    labels: [],
    commits: [],
    signals,
    repoMemorySummary: touchesSensitiveAreas
      ? {
          prNumber: 15112,
          touchesSensitiveAreas: true,
          matchedSensitivePaths: [
            {
              path: "fastapi/routing.py",
              pathType: "file",
              bugfixCount: 2,
              examplePullRequests: [15093, 15112],
            },
          ],
          similarPullRequests: [],
        }
      : null,
  };
}

const changeIntent: ChangeIntentAnalysis = {
  change_type: "behavior_change",
  change_summary: "Changes routing behavior.",
  subsystems: ["routing"],
  likely_blast_radius: "moderate",
  confidence: 0.8,
  reasoning: "Routing behavior changes.",
  evidence_refs: ["file:fastapi/routing.py"],
};

const discussion: DiscussionAnalysis = {
  concern_level: "low",
  themes: [],
  unresolved_questions: [],
  reviewer_concerns: [],
  requested_followups: [],
  confidence: 0.8,
  reasoning: "Discussion is light.",
  evidence_refs: ["signal:review_count"],
};

const failureModes: FailureModeAnalysis = {
  overall_failure_risk: "low",
  confidence: 0.82,
  reasoning: "Low failure risk.",
  evidence_refs: ["file:fastapi/routing.py"],
  failure_modes: [],
};

const rolloutAdvice: RolloutAdvisorAnalysis = {
  recommended_rollout: "normal",
  extra_validation_required: false,
  rollback_complexity: "simple",
  release_cautions: [],
  pre_merge_checks: [],
  confidence: 0.81,
  reasoning: "Normal rollout.",
  evidence_refs: ["file:fastapi/routing.py"],
};

const conservativeReview: ReviewerPerspectiveAnalysis = {
  provisional_risk_level: "low",
  key_reasons: [],
  recommended_human_checks: [],
  confidence: 0.78,
  reasoning: "Low conservative risk.",
  evidence_refs: ["agent:failure_modes"],
};

const optimisticReview: ReviewerPerspectiveAnalysis = {
  provisional_risk_level: "low",
  key_reasons: [],
  recommended_human_checks: [],
  confidence: 0.83,
  reasoning: "Low optimistic risk.",
  evidence_refs: ["agent:rollout_advisor"],
};

const finalSynthesis: FinalSynthesisAnalysis = {
  final_risk_level: "low",
  confidence: 0.79,
  agreements: ["All views agree this looks routine."],
  disagreements: [],
  key_uncertainties: [],
  top_reasons: ["The stored evidence does not currently show a strong release blocker."],
  recommended_human_checks: [],
  evidence_refs: ["agent:failure_modes"],
};

test("computeDeterministicPolicyOverlay stays low for a quiet PR", () => {
  const report = computeDeterministicPolicyOverlay({
    source: createSource([
      createSignal("ci_status", "passing"),
      createSignal("risky_path_touched", false),
      createSignal("source_changed_without_tests", false),
      createSignal("review_count", 2),
      createSignal("total_files_changed", 2),
      createSignal("total_additions", 50),
    ]),
    changeIntent,
    discussion,
    failureModes,
    rolloutAdvice,
    conservativeReview,
    optimisticReview,
    finalSynthesis,
  });

  assert.equal(report.deterministic_risk_band, "low");
  assert.equal(report.policy_flags.find((flag) => flag.key === "ci_blocked")?.value, false);
});

test("computeDeterministicPolicyOverlay escalates for failing CI and elevated rollout", () => {
  const report = computeDeterministicPolicyOverlay({
    source: createSource([
      createSignal("ci_status", "failing"),
      createSignal("risky_path_touched", true),
      createSignal("source_changed_without_tests", true),
      createSignal("review_count", 0),
      createSignal("total_files_changed", 25),
      createSignal("total_additions", 450),
    ], true),
    changeIntent,
    discussion: {
      ...discussion,
      concern_level: "high",
      evidence_refs: ["review_comment:1"],
    },
    failureModes: {
      ...failureModes,
      overall_failure_risk: "high",
      evidence_refs: ["agent:discussion"],
    },
    rolloutAdvice: {
      ...rolloutAdvice,
      recommended_rollout: "elevated_human_review",
      extra_validation_required: true,
      evidence_refs: ["agent:failure_modes"],
    },
    conservativeReview: {
      ...conservativeReview,
      provisional_risk_level: "high",
    },
    optimisticReview: {
      ...optimisticReview,
      provisional_risk_level: "moderate",
    },
    finalSynthesis: {
      ...finalSynthesis,
      final_risk_level: "high",
      top_reasons: ["Multiple stored signals indicate elevated release risk."],
    },
  });

  assert.equal(report.deterministic_risk_band, "high");
  assert.ok(report.score >= 65);
  assert.equal(report.policy_flags.find((flag) => flag.key === "requires_human_review")?.value, true);
  assert.equal(report.policy_flags.find((flag) => flag.key === "possible_test_gap")?.value, true);
});
