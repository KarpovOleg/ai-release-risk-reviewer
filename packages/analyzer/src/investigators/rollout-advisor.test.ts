import assert from "node:assert/strict";
import test from "node:test";
import {
  computeExtraValidationRequired,
  normalizeRolloutAdvisorModelOutput,
  repairRolloutAdvisorParsedJson,
} from "./rollout-advisor.js";

function createBaseModelOutput() {
  return {
    recommended_rollout: "normal" as const,
    rollback_complexity: "moderate" as const,
    release_cautions: [] as string[],
    pre_merge_checks: [] as string[],
    confidence: 0.82,
    reasoning:
      "The stored evidence shows a small change footprint with clear reviewer context and no extra release caution signals.",
    evidence_refs: ["file:fastapi/routing.py"],
  };
}

test("normalizeRolloutAdvisorModelOutput handles omitted extra_validation_required", () => {
  const normalized = normalizeRolloutAdvisorModelOutput(createBaseModelOutput());

  assert.equal(normalized.extra_validation_required, false);
});

test("repairRolloutAdvisorParsedJson normalizes string true/false values", () => {
  const normalizedTrue = repairRolloutAdvisorParsedJson({
    ...createBaseModelOutput(),
    extra_validation_required: "true",
  }) as { extra_validation_required?: unknown };
  const normalizedFalse = repairRolloutAdvisorParsedJson({
    ...createBaseModelOutput(),
    extra_validation_required: "false",
  }) as { extra_validation_required?: unknown };

  assert.equal(normalizedTrue.extra_validation_required, true);
  assert.equal(normalizedFalse.extra_validation_required, false);
});

test("computeExtraValidationRequired returns true for cautious, staged, and elevated human review", () => {
  assert.equal(
    computeExtraValidationRequired({
      recommended_rollout: "cautious",
      release_cautions: [],
      pre_merge_checks: [],
    }),
    true,
  );
  assert.equal(
    computeExtraValidationRequired({
      recommended_rollout: "staged",
      release_cautions: [],
      pre_merge_checks: [],
    }),
    true,
  );
  assert.equal(
    computeExtraValidationRequired({
      recommended_rollout: "elevated_human_review",
      release_cautions: [],
      pre_merge_checks: [],
    }),
    true,
  );
});

test("computeExtraValidationRequired returns false for normal rollout with no cautions or checks", () => {
  assert.equal(
    computeExtraValidationRequired({
      recommended_rollout: "normal",
      release_cautions: [],
      pre_merge_checks: [],
    }),
    false,
  );
});
