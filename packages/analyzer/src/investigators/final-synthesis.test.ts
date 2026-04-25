import test from "node:test";
import assert from "node:assert/strict";
import { computeFinalRiskLevel } from "./final-synthesis.js";
import type {
  DiscussionAnalysis,
  FailureModeAnalysis,
  ReviewerPerspectiveAnalysis,
  RolloutAdvisorAnalysis,
} from "../types/domain.js";

function createReviewer(level: ReviewerPerspectiveAnalysis["provisional_risk_level"]): ReviewerPerspectiveAnalysis {
  return {
    provisional_risk_level: level,
    key_reasons: ["reason"],
    recommended_human_checks: [],
    confidence: 0.7,
    reasoning: "reasoning",
    evidence_refs: ["agent:change_intent"],
  };
}

function createDiscussion(level: DiscussionAnalysis["concern_level"]): DiscussionAnalysis {
  return {
    concern_level: level,
    themes: [],
    unresolved_questions: [],
    reviewer_concerns: [],
    requested_followups: [],
    confidence: 0.7,
    reasoning: "reasoning",
    evidence_refs: ["review:1"],
  };
}

function createFailureModes(level: FailureModeAnalysis["overall_failure_risk"]): FailureModeAnalysis {
  return {
    overall_failure_risk: level,
    confidence: 0.7,
    reasoning: "reasoning",
    evidence_refs: ["signal:ci_status"],
    failure_modes: [],
  };
}

function createRollout(rollout: RolloutAdvisorAnalysis["recommended_rollout"]): RolloutAdvisorAnalysis {
  return {
    recommended_rollout: rollout,
    extra_validation_required: rollout !== "normal",
    rollback_complexity: "moderate",
    release_cautions: [],
    pre_merge_checks: [],
    confidence: 0.7,
    reasoning: "reasoning",
    evidence_refs: ["agent:failure_modes"],
  };
}

test("computeFinalRiskLevel returns high for elevated human review rollout", () => {
  assert.equal(
    computeFinalRiskLevel({
      conservativeReview: createReviewer("moderate"),
      optimisticReview: createReviewer("low"),
      discussion: createDiscussion("low"),
      failureModes: createFailureModes("moderate"),
      rolloutAdvice: createRollout("elevated_human_review"),
    }),
    "high",
  );
});

test("computeFinalRiskLevel returns low when all inputs are low risk", () => {
  assert.equal(
    computeFinalRiskLevel({
      conservativeReview: createReviewer("low"),
      optimisticReview: createReviewer("low"),
      discussion: createDiscussion("none"),
      failureModes: createFailureModes("low"),
      rolloutAdvice: createRollout("normal"),
    }),
    "low",
  );
});

test("computeFinalRiskLevel returns moderate for mixed inputs", () => {
  assert.equal(
    computeFinalRiskLevel({
      conservativeReview: createReviewer("moderate"),
      optimisticReview: createReviewer("low"),
      discussion: createDiscussion("moderate"),
      failureModes: createFailureModes("moderate"),
      rolloutAdvice: createRollout("cautious"),
    }),
    "moderate",
  );
});
