import type { PullRequestEvidenceSource } from "../persistence/local-d1-read.js";
import type {
  ChangeIntentAnalysis,
  DiscussionAnalysis,
  FailureModeAnalysis,
  FailureRiskLevel,
  FinalRiskPolicyFlag,
  FinalRiskReport,
  FinalRiskScoreBreakdownItem,
  FinalSynthesisAnalysis,
  ReviewerPerspectiveAnalysis,
  RolloutAdvisorAnalysis,
} from "../types/domain.js";
import { getSignalValue } from "../investigators/synthesis-shared.js";

export const deterministicPolicyOverlayReportVersion = "policy_overlay_v1";

type BuildDeterministicPolicyOverlayInput = {
  source: PullRequestEvidenceSource;
  changeIntent: ChangeIntentAnalysis;
  discussion: DiscussionAnalysis;
  failureModes: FailureModeAnalysis;
  rolloutAdvice: RolloutAdvisorAnalysis;
  conservativeReview: ReviewerPerspectiveAnalysis;
  optimisticReview: ReviewerPerspectiveAnalysis;
  finalSynthesis: FinalSynthesisAnalysis;
};

function uniqueStrings(values: Array<string | null | undefined>) {
  return [...new Set(values.filter((value): value is string => Boolean(value)))];
}

function clampNumber(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function getSignalValueByKey(source: PullRequestEvidenceSource, signalKey: string) {
  const signal = source.signals.find((candidate) => candidate.signalKey === signalKey);
  return signal ? getSignalValue(signal) : null;
}

function toBooleanSignalValue(value: string | number | boolean | null) {
  return value === true;
}

function toNumberSignalValue(value: string | number | boolean | null) {
  return typeof value === "number" ? value : null;
}

function roundConfidence(value: number) {
  return Math.round(clampNumber(value, 0, 1) * 100) / 100;
}

function mapRiskLevelToBaseScore(riskLevel: FailureRiskLevel) {
  switch (riskLevel) {
    case "low":
      return 20;
    case "moderate":
      return 50;
    case "high":
      return 80;
  }
}

function mapScoreToRiskBand(score: number): FailureRiskLevel {
  if (score >= 65) {
    return "high";
  }

  if (score >= 35) {
    return "moderate";
  }

  return "low";
}

function appendScoreBreakdown(
  items: FinalRiskScoreBreakdownItem[],
  label: string,
  delta: number,
  reason: string,
  evidenceRefs: string[],
) {
  items.push({
    label,
    delta,
    reason,
    evidence_refs: uniqueStrings(evidenceRefs),
  });
}

function buildPolicyFlags(input: BuildDeterministicPolicyOverlayInput, riskBand: FailureRiskLevel) {
  const ciStatus = String(getSignalValueByKey(input.source, "ci_status") ?? "unknown");
  const sourceChangedWithoutTests = toBooleanSignalValue(
    getSignalValueByKey(input.source, "source_changed_without_tests"),
  );
  const touchesSensitiveArea = input.source.repoMemorySummary?.touchesSensitiveAreas ?? false;

  const flags: FinalRiskPolicyFlag[] = [
    {
      key: "ci_blocked",
      value: ciStatus !== "passing",
      reason:
        ciStatus === "passing"
          ? "Stored CI checks do not currently indicate a blocked merge signal."
          : `Stored CI status is ${ciStatus}, so the PR should not be treated as ready without further validation.`,
      evidence_refs: uniqueStrings(ciStatus !== "passing" ? ["signal:ci_status"] : []),
    },
    {
      key: "requires_extra_validation",
      value: input.rolloutAdvice.extra_validation_required || sourceChangedWithoutTests,
      reason: input.rolloutAdvice.extra_validation_required
        ? "The rollout advice explicitly calls for extra validation before merge."
        : sourceChangedWithoutTests
          ? "Source files changed without matching stored test changes, so targeted validation is still warranted."
          : "No extra deterministic validation trigger was raised beyond the stored rollout guidance.",
      evidence_refs: uniqueStrings(
        input.rolloutAdvice.extra_validation_required
          ? ["agent:rollout_advisor", ...input.rolloutAdvice.evidence_refs]
          : sourceChangedWithoutTests
            ? ["signal:source_changed_without_tests"]
            : [],
      ),
    },
    {
      key: "requires_human_review",
      value:
        input.rolloutAdvice.recommended_rollout === "elevated_human_review" ||
        (toNumberSignalValue(getSignalValueByKey(input.source, "review_count")) === 0 && riskBand !== "low"),
      reason:
        input.rolloutAdvice.recommended_rollout === "elevated_human_review"
          ? "The rollout advice already escalates this PR to elevated human review."
          : "No completed review coverage is stored while the final deterministic band remains above low risk.",
      evidence_refs: uniqueStrings(
        input.rolloutAdvice.recommended_rollout === "elevated_human_review"
          ? ["agent:rollout_advisor", ...input.rolloutAdvice.evidence_refs]
          : ["signal:review_count", "agent:final_synthesis"],
      ),
    },
    {
      key: "touches_sensitive_area",
      value: touchesSensitiveArea,
      reason: touchesSensitiveArea
        ? "Repo memory marks at least one touched path as historically sensitive."
        : "Repo memory does not currently mark the touched paths as historically sensitive.",
      evidence_refs: uniqueStrings(touchesSensitiveArea ? ["repo_memory:summary"] : []),
    },
    {
      key: "possible_test_gap",
      value: sourceChangedWithoutTests,
      reason: sourceChangedWithoutTests
        ? "Stored signals indicate source changes without matching test updates."
        : "Stored deterministic signals do not currently indicate an obvious source-without-tests gap.",
      evidence_refs: uniqueStrings(sourceChangedWithoutTests ? ["signal:source_changed_without_tests"] : []),
    },
  ];

  return flags satisfies FinalRiskPolicyFlag[];
}

export function computeDeterministicPolicyOverlay(input: BuildDeterministicPolicyOverlayInput): FinalRiskReport {
  const scoreBreakdown: FinalRiskScoreBreakdownItem[] = [];
  const baselineScore = mapRiskLevelToBaseScore(input.finalSynthesis.final_risk_level);
  appendScoreBreakdown(
    scoreBreakdown,
    "Final synthesis baseline",
    baselineScore,
    `Baseline score derived from final synthesis risk level ${input.finalSynthesis.final_risk_level}.`,
    ["agent:final_synthesis", ...input.finalSynthesis.evidence_refs],
  );

  const ciStatus = String(getSignalValueByKey(input.source, "ci_status") ?? "unknown");
  if (ciStatus === "failing") {
    appendScoreBreakdown(
      scoreBreakdown,
      "CI failing",
      20,
      "Stored CI checks are failing, which materially increases release risk.",
      ["signal:ci_status"],
    );
  } else if (ciStatus === "pending") {
    appendScoreBreakdown(
      scoreBreakdown,
      "CI pending",
      8,
      "Stored CI checks are still pending, so the release picture is not fully closed yet.",
      ["signal:ci_status"],
    );
  }

  if (toBooleanSignalValue(getSignalValueByKey(input.source, "risky_path_touched"))) {
    appendScoreBreakdown(
      scoreBreakdown,
      "Risky path touched",
      10,
      "Stored deterministic signals mark one or more touched paths as risky.",
      ["signal:risky_path_touched"],
    );
  }

  if (toBooleanSignalValue(getSignalValueByKey(input.source, "source_changed_without_tests"))) {
    appendScoreBreakdown(
      scoreBreakdown,
      "Source changed without tests",
      15,
      "Source files changed without matching stored test changes.",
      ["signal:source_changed_without_tests"],
    );
  }

  const reviewCount = toNumberSignalValue(getSignalValueByKey(input.source, "review_count"));
  if (reviewCount === 0) {
    appendScoreBreakdown(
      scoreBreakdown,
      "No completed reviews",
      8,
      "No review records are stored for this PR.",
      ["signal:review_count"],
    );
  }

  if (input.discussion.concern_level === "moderate") {
    appendScoreBreakdown(
      scoreBreakdown,
      "Moderate discussion concern",
      8,
      "Discussion analysis found moderate review or comment concern.",
      ["agent:discussion", ...input.discussion.evidence_refs],
    );
  } else if (input.discussion.concern_level === "high") {
    appendScoreBreakdown(
      scoreBreakdown,
      "High discussion concern",
      15,
      "Discussion analysis found high review or comment concern.",
      ["agent:discussion", ...input.discussion.evidence_refs],
    );
  }

  if (input.failureModes.overall_failure_risk === "moderate") {
    appendScoreBreakdown(
      scoreBreakdown,
      "Moderate failure-mode risk",
      10,
      "Failure mode generation found realistic moderate release failure risk.",
      ["agent:failure_modes", ...input.failureModes.evidence_refs],
    );
  } else if (input.failureModes.overall_failure_risk === "high") {
    appendScoreBreakdown(
      scoreBreakdown,
      "High failure-mode risk",
      20,
      "Failure mode generation found concrete high release failure risk scenarios.",
      ["agent:failure_modes", ...input.failureModes.evidence_refs],
    );
  }

  switch (input.rolloutAdvice.recommended_rollout) {
    case "cautious":
      appendScoreBreakdown(
        scoreBreakdown,
        "Cautious rollout",
        8,
        "Rollout advice recommends a cautious release posture.",
        ["agent:rollout_advisor", ...input.rolloutAdvice.evidence_refs],
      );
      break;
    case "staged":
      appendScoreBreakdown(
        scoreBreakdown,
        "Staged rollout",
        15,
        "Rollout advice recommends staged release handling.",
        ["agent:rollout_advisor", ...input.rolloutAdvice.evidence_refs],
      );
      break;
    case "elevated_human_review":
      appendScoreBreakdown(
        scoreBreakdown,
        "Elevated human review",
        25,
        "Rollout advice escalates this PR to elevated human review.",
        ["agent:rollout_advisor", ...input.rolloutAdvice.evidence_refs],
      );
      break;
    case "normal":
      break;
  }

  if (input.source.repoMemorySummary?.touchesSensitiveAreas) {
    appendScoreBreakdown(
      scoreBreakdown,
      "Historically sensitive area",
      8,
      "Repo memory indicates that this PR touches historically sensitive areas.",
      ["repo_memory:summary"],
    );
  }

  const totalFilesChanged = toNumberSignalValue(getSignalValueByKey(input.source, "total_files_changed"));
  if (typeof totalFilesChanged === "number") {
    if (totalFilesChanged > 50) {
      appendScoreBreakdown(
        scoreBreakdown,
        "Large file count",
        15,
        `The PR changes ${totalFilesChanged} files, which increases coordination and regression risk.`,
        ["signal:total_files_changed"],
      );
    } else if (totalFilesChanged > 20) {
      appendScoreBreakdown(
        scoreBreakdown,
        "Medium-large file count",
        8,
        `The PR changes ${totalFilesChanged} files, which increases review surface area.`,
        ["signal:total_files_changed"],
      );
    }
  }

  const totalAdditions = toNumberSignalValue(getSignalValueByKey(input.source, "total_additions"));
  if (typeof totalAdditions === "number") {
    if (totalAdditions > 1000) {
      appendScoreBreakdown(
        scoreBreakdown,
        "Very large additions",
        15,
        `The PR adds ${totalAdditions} lines, which raises integration and review risk.`,
        ["signal:total_additions"],
      );
    } else if (totalAdditions > 300) {
      appendScoreBreakdown(
        scoreBreakdown,
        "Large additions",
        8,
        `The PR adds ${totalAdditions} lines, which increases change surface area.`,
        ["signal:total_additions"],
      );
    }
  }

  const score = clampNumber(
    scoreBreakdown.reduce((total, item) => total + item.delta, 0),
    0,
    100,
  );
  const deterministicRiskBand = mapScoreToRiskBand(score);
  const policyFlags = buildPolicyFlags(input, deterministicRiskBand);
  const topReasons = uniqueStrings([
    ...input.finalSynthesis.top_reasons,
    ...scoreBreakdown
      .filter((item) => item.delta > 0)
      .sort((left, right) => right.delta - left.delta)
      .slice(0, 3)
      .map((item) => item.reason),
  ]).slice(0, 8);

  const recommendedHumanChecks = uniqueStrings([
    ...input.finalSynthesis.recommended_human_checks,
    ...input.rolloutAdvice.pre_merge_checks,
    ...input.failureModes.failure_modes.map((failureMode) => failureMode.recommended_check),
    ...input.conservativeReview.recommended_human_checks,
    ...input.optimisticReview.recommended_human_checks,
  ]).slice(0, 8);

  const confidenceValues = [
    input.changeIntent.confidence,
    input.discussion.confidence,
    input.failureModes.confidence,
    input.rolloutAdvice.confidence,
    input.conservativeReview.confidence,
    input.optimisticReview.confidence,
    input.finalSynthesis.confidence,
  ];
  const averageConfidence = confidenceValues.reduce((total, value) => total + value, 0) / confidenceValues.length;
  const uncertaintyPenalty = Math.min(0.15, input.finalSynthesis.key_uncertainties.length * 0.03)
    + Math.min(0.08, input.finalSynthesis.disagreements.length * 0.02);
  const confidence = roundConfidence(averageConfidence - uncertaintyPenalty);

  const evidenceRefs = uniqueStrings([
    "agent:final_synthesis",
    "agent:rollout_advisor",
    "agent:failure_modes",
    "agent:discussion",
    "agent:conservative_reviewer",
    "agent:optimistic_reviewer",
    ...input.finalSynthesis.evidence_refs,
    ...policyFlags.flatMap((flag) => flag.evidence_refs),
    ...scoreBreakdown.flatMap((item) => item.evidence_refs),
  ]).slice(0, 24);

  const activeFlagLabels = policyFlags
    .filter((flag) => flag.value)
    .map((flag) => flag.key.replace(/_/g, " "));
  const summaryTail = activeFlagLabels.length > 0 ? ` Active flags: ${activeFlagLabels.join(", ")}.` : "";
  const summary = `${deterministicRiskBand.charAt(0).toUpperCase()}${deterministicRiskBand.slice(1)} deterministic policy overlay (${score}/100). ${topReasons.slice(0, 2).join(" ")}${summaryTail}`.trim();

  return {
    report_type: "deterministic_policy_overlay",
    report_version: deterministicPolicyOverlayReportVersion,
    final_risk_level_from_synthesis: input.finalSynthesis.final_risk_level,
    deterministic_risk_band: deterministicRiskBand,
    score,
    confidence,
    summary,
    policy_flags: policyFlags,
    score_breakdown: scoreBreakdown,
    top_reasons: topReasons,
    recommended_human_checks: recommendedHumanChecks,
    evidence_refs: evidenceRefs,
  };
}
