import { z } from "zod";
import type { AiProvider } from "../ai/provider.js";
import { generateStructuredOutput } from "../ai/structured-output.js";
import type { PullRequestEvidenceSource } from "../persistence/local-d1-read.js";
import type {
  ChangeIntentAnalysis,
  DiscussionAnalysis,
  FailureRiskLevel,
  FailureModeAnalysis,
  ReviewerPerspective,
  ReviewerPerspectiveAnalysis,
  RolloutAdvisorAnalysis,
} from "../types/domain.js";
import {
  buildReviewerPromptInput,
  createSynthesisEvidenceCatalog,
} from "./synthesis-shared.js";

export const conservativeReviewerStepKey = "conservative_reviewer";
export const conservativeReviewerStepVersion = "v1";
export const optimisticReviewerStepKey = "optimistic_reviewer";
export const optimisticReviewerStepVersion = "v1";

const riskLevels = ["low", "moderate", "high"] as const;

const reviewerPerspectiveSchema = z.object({
  provisional_risk_level: z.enum(riskLevels),
  key_reasons: z.array(z.string().min(8).max(240)).min(1).max(6),
  recommended_human_checks: z.array(z.string().min(8).max(240)).max(6),
  confidence: z.number().min(0).max(1),
  reasoning: z.string().min(30).max(1000),
  evidence_refs: z.array(z.string().min(1)).min(1).max(16),
});

function validateReviewerPerspectiveResult(result: ReviewerPerspectiveAnalysis, allowedRefs: Set<string>) {
  if (new Set(result.evidence_refs).size !== result.evidence_refs.length) {
    return "evidence_refs must be unique";
  }

  const unknownRefs = result.evidence_refs.filter((ref) => !allowedRefs.has(ref));

  if (unknownRefs.length > 0) {
    return `evidence_refs must reference stored evidence or prior agent outputs only. Unknown refs: ${unknownRefs.join(", ")}`;
  }

  if (result.provisional_risk_level !== "low" && result.key_reasons.length === 0) {
    return "moderate or high provisional_risk_level requires at least one key reason";
  }

  return null;
}

function getPerspectivePromptText(perspective: ReviewerPerspective) {
  if (perspective === "conservative") {
    return [
      "Review this pull request like a conservative release reviewer.",
      "When the evidence is ambiguous, lean toward surfacing realistic edge-case risk and validation needs.",
      "Stay evidence-bound and do not invent unsupported runtime behavior.",
    ].join(" ");
  }

  return [
    "Review this pull request like an optimistic but still evidence-bound release reviewer.",
    "When the evidence is ambiguous, lean toward the least risky interpretation that is still supported by the stored evidence.",
    "Do not dismiss concrete concerns that are already grounded in the evidence.",
  ].join(" ");
}

function getPerspectiveExample(perspective: ReviewerPerspective) {
  const provisionalRiskLevel: FailureRiskLevel = perspective === "conservative" ? "moderate" : "low";

  return {
    provisional_risk_level: provisionalRiskLevel,
    key_reasons:
      perspective === "conservative"
        ? [
            "The change touches a behaviorally sensitive path and still needs explicit validation of an alternate edge case before merge.",
          ]
        : ["The change is narrow, has targeted evidence, and the stored discussion does not show broad release concern."],
    recommended_human_checks: [
      "Confirm the targeted regression coverage or manual verification path matches the riskier behavior described by the stored evidence.",
    ],
    confidence: 0.74,
    reasoning:
      perspective === "conservative"
        ? "The change is not large, but the combined evidence still supports a cautious interpretation of release risk around edge-case behavior and validation completeness."
        : "The evidence supports a narrower interpretation of risk because the change is focused and the stored discussion does not show broad disagreement or unresolved blockers.",
    evidence_refs: ["agent:change_intent", "agent:failure_modes", "agent:rollout_advisor"],
  };
}

export type ReviewerPassResult = {
  analysis: ReviewerPerspectiveAnalysis;
  provider: string;
  model: string;
  rawOutputText: string;
  rawResponseJson: string | null;
  analyzedAt: string;
};

export async function analyzeReviewerPerspective(
  provider: AiProvider,
  perspective: ReviewerPerspective,
  source: PullRequestEvidenceSource,
  changeIntent: ChangeIntentAnalysis,
  discussion: DiscussionAnalysis,
  failureModes: FailureModeAnalysis,
  rolloutAdvice: RolloutAdvisorAnalysis,
): Promise<ReviewerPassResult> {
  const evidenceCatalog = createSynthesisEvidenceCatalog(
    source,
    changeIntent,
    discussion,
    failureModes,
    rolloutAdvice,
  );
  const allowedEvidenceRefs = new Set(evidenceCatalog.map((entry) => entry.ref));
  const promptInput = buildReviewerPromptInput(
    source,
    changeIntent,
    discussion,
    failureModes,
    rolloutAdvice,
    evidenceCatalog,
  );

  const result = await generateStructuredOutput({
    provider,
    schema: reviewerPerspectiveSchema,
    schemaName: perspective === "conservative" ? "ConservativeReviewerOutput" : "OptimisticReviewerOutput",
    outputContract: [
      "Return JSON only with the exact keys required by the schema.",
      `provisional_risk_level must be one of: ${riskLevels.join(", ")}`,
      "Use only evidence_refs from allowed_evidence_ref_strings.",
      "You may cite real stored evidence refs or prior agent output refs.",
      "Keep the review engineering-specific and release-risk focused.",
      "recommended_human_checks must be concrete and actionable when present.",
      "Do not invent unsupported behavior or generic product-risk statements.",
      "Example shape only:",
      JSON.stringify(getPerspectiveExample(perspective), null, 2),
    ].join("\n"),
    systemPrompt: getPerspectivePromptText(perspective),
    userPrompt: `Analyze the following normalized pull request evidence and prior agent outputs, then produce the reviewer JSON.\n\n${JSON.stringify(promptInput, null, 2)}`,
    temperature: 0,
    maxOutputTokens: 450,
    validateValue: (value) => validateReviewerPerspectiveResult(value, allowedEvidenceRefs),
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
