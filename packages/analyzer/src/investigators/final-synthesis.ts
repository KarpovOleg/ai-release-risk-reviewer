import { z } from "zod";
import type { AiProvider } from "../ai/provider.js";
import { generateStructuredOutput } from "../ai/structured-output.js";
import type { PullRequestEvidenceSource } from "../persistence/local-d1-read.js";
import type {
  ChangeIntentAnalysis,
  DiscussionAnalysis,
  FailureModeAnalysis,
  FailureRiskLevel,
  FinalSynthesisAnalysis,
  ReviewerPerspectiveAnalysis,
  RolloutAdvisorAnalysis,
} from "../types/domain.js";
import {
  buildFinalSynthesisPromptInput,
  createSynthesisEvidenceCatalog,
} from "./synthesis-shared.js";

export const finalSynthesisStepKey = "final_synthesis";
export const finalSynthesisStepVersion = "v1";

const riskLevels = ["low", "moderate", "high"] as const;

const finalSynthesisModelOutputSchema = z.object({
  confidence: z.number().min(0).max(1),
  agreements: z.array(z.string().min(5).max(240)).max(8),
  disagreements: z.array(z.string().min(5).max(240)).max(8),
  key_uncertainties: z.array(z.string().min(5).max(240)).max(8),
  top_reasons: z.array(z.string().min(5).max(240)).min(1).max(8),
  recommended_human_checks: z.array(z.string().min(8).max(240)).max(8),
  evidence_refs: z.array(z.string().min(1)).min(1).max(20),
});

const finalSynthesisAnalysisSchema = z.object({
  final_risk_level: z.enum(riskLevels),
  confidence: z.number().min(0).max(1),
  agreements: z.array(z.string().min(5).max(240)).max(8),
  disagreements: z.array(z.string().min(5).max(240)).max(8),
  key_uncertainties: z.array(z.string().min(5).max(240)).max(8),
  top_reasons: z.array(z.string().min(5).max(240)).min(1).max(8),
  recommended_human_checks: z.array(z.string().min(8).max(240)).max(8),
  evidence_refs: z.array(z.string().min(1)).min(1).max(20),
});

type FinalSynthesisModelOutput = z.infer<typeof finalSynthesisModelOutputSchema>;

function validateEvidenceRefs(evidenceRefs: string[], allowedRefs: Set<string>) {
  if (new Set(evidenceRefs).size !== evidenceRefs.length) {
    return "evidence_refs must be unique";
  }

  const unknownRefs = evidenceRefs.filter((ref) => !allowedRefs.has(ref));

  if (unknownRefs.length > 0) {
    return `evidence_refs must reference stored evidence or prior agent outputs only. Unknown refs: ${unknownRefs.join(", ")}`;
  }

  return null;
}

function mapRiskLevelToScore(level: FailureRiskLevel) {
  switch (level) {
    case "low":
      return 1;
    case "moderate":
      return 2;
    case "high":
      return 3;
  }
}

function mapRolloutToScore(rollout: RolloutAdvisorAnalysis["recommended_rollout"]) {
  switch (rollout) {
    case "normal":
      return 1;
    case "cautious":
      return 2;
    case "staged":
      return 2;
    case "elevated_human_review":
      return 3;
  }
}

function mapDiscussionConcernToScore(concernLevel: DiscussionAnalysis["concern_level"]) {
  switch (concernLevel) {
    case "none":
      return 0;
    case "low":
      return 1;
    case "moderate":
      return 2;
    case "high":
      return 3;
  }
}

export function computeFinalRiskLevel(input: {
  conservativeReview: ReviewerPerspectiveAnalysis;
  optimisticReview: ReviewerPerspectiveAnalysis;
  discussion: DiscussionAnalysis;
  failureModes: FailureModeAnalysis;
  rolloutAdvice: RolloutAdvisorAnalysis;
}) {
  const conservativeScore = mapRiskLevelToScore(input.conservativeReview.provisional_risk_level);
  const optimisticScore = mapRiskLevelToScore(input.optimisticReview.provisional_risk_level);
  const failureScore = mapRiskLevelToScore(input.failureModes.overall_failure_risk);
  const rolloutScore = mapRolloutToScore(input.rolloutAdvice.recommended_rollout);
  const discussionScore = mapDiscussionConcernToScore(input.discussion.concern_level);

  if (rolloutScore === 3) {
    return "high" as const;
  }

  if (failureScore === 3 && (conservativeScore >= 2 || optimisticScore >= 2 || discussionScore >= 2)) {
    return "high" as const;
  }

  if (conservativeScore === 3 && optimisticScore >= 2) {
    return "high" as const;
  }

  if (
    conservativeScore === 1 &&
    optimisticScore === 1 &&
    failureScore === 1 &&
    rolloutScore === 1 &&
    discussionScore <= 1
  ) {
    return "low" as const;
  }

  return "moderate" as const;
}

function validateFinalSynthesisModelOutput(result: FinalSynthesisModelOutput, allowedRefs: Set<string>) {
  const evidenceRefError = validateEvidenceRefs(result.evidence_refs, allowedRefs);

  if (evidenceRefError) {
    return evidenceRefError;
  }

  if (result.agreements.length === 0 && result.disagreements.length === 0 && result.key_uncertainties.length === 0) {
    return "At least one of agreements, disagreements, or key_uncertainties must be non-empty";
  }

  return null;
}

function validateFinalSynthesisResult(result: FinalSynthesisAnalysis, allowedRefs: Set<string>) {
  return validateEvidenceRefs(result.evidence_refs, allowedRefs);
}

function normalizeFinalSynthesisModelOutput(
  modelOutput: FinalSynthesisModelOutput,
  inputs: {
    conservativeReview: ReviewerPerspectiveAnalysis;
    optimisticReview: ReviewerPerspectiveAnalysis;
    discussion: DiscussionAnalysis;
    failureModes: FailureModeAnalysis;
    rolloutAdvice: RolloutAdvisorAnalysis;
  },
) {
  return finalSynthesisAnalysisSchema.parse({
    final_risk_level: computeFinalRiskLevel(inputs),
    confidence: modelOutput.confidence,
    agreements: modelOutput.agreements,
    disagreements: modelOutput.disagreements,
    key_uncertainties: modelOutput.key_uncertainties,
    top_reasons: modelOutput.top_reasons,
    recommended_human_checks: modelOutput.recommended_human_checks,
    evidence_refs: modelOutput.evidence_refs,
  });
}

export type FinalSynthesisResult = {
  analysis: FinalSynthesisAnalysis;
  provider: string;
  model: string;
  rawOutputText: string;
  rawResponseJson: string | null;
  analyzedAt: string;
};

export async function synthesizeFinalAssessment(
  provider: AiProvider,
  source: PullRequestEvidenceSource,
  changeIntent: ChangeIntentAnalysis,
  discussion: DiscussionAnalysis,
  failureModes: FailureModeAnalysis,
  rolloutAdvice: RolloutAdvisorAnalysis,
  conservativeReview: ReviewerPerspectiveAnalysis,
  optimisticReview: ReviewerPerspectiveAnalysis,
): Promise<FinalSynthesisResult> {
  const evidenceCatalog = createSynthesisEvidenceCatalog(
    source,
    changeIntent,
    discussion,
    failureModes,
    rolloutAdvice,
    ["agent:conservative_reviewer", "agent:optimistic_reviewer"],
  );
  const allowedEvidenceRefs = new Set(evidenceCatalog.map((entry) => entry.ref));
  const promptInput = buildFinalSynthesisPromptInput(
    source,
    changeIntent,
    discussion,
    failureModes,
    rolloutAdvice,
    conservativeReview,
    optimisticReview,
    evidenceCatalog,
  );
  const deterministicRiskLevel = computeFinalRiskLevel({
    conservativeReview,
    optimisticReview,
    discussion,
    failureModes,
    rolloutAdvice,
  });

  const result = await generateStructuredOutput({
    provider,
    schema: finalSynthesisModelOutputSchema,
    schemaName: "FinalSynthesisModelOutput",
    outputContract: [
      "Return JSON only with the exact keys required by the schema.",
      "Use only evidence_refs from allowed_evidence_ref_strings.",
      "You may cite real stored evidence refs or prior agent output refs.",
      "Do not include final_risk_level in the JSON. It is computed deterministically after parsing.",
      "Keep the synthesis grounded, concise, and engineering-specific.",
      "Use disagreements only for real tension between the conservative and optimistic reviewer passes or between earlier agent outputs.",
      "Do not invent evidence, hidden discussion, or unsupported runtime behavior.",
      `The deterministic final_risk_level computed after parsing will be: ${deterministicRiskLevel}. Focus on synthesizing why, where the reviewers agree or disagree, and what a human should check next.`,
      "Example shape only:",
      JSON.stringify(
        {
          confidence: 0.78,
          agreements: [
            "Both reviewer passes agree the change touches behavior that warrants explicit validation before merge.",
          ],
          disagreements: [
            "The conservative reviewer treats the edge-case risk as likely enough to justify more caution, while the optimistic reviewer sees the blast radius as narrower.",
          ],
          key_uncertainties: [
            "It is still unclear whether the intended behavior has been exercised across the less common path highlighted by the prior failure-mode analysis.",
          ],
          top_reasons: [
            "The failure-mode and rollout-advisor steps both point to concrete pre-merge validation work rather than a routine merge.",
          ],
          recommended_human_checks: [
            "Verify the focused regression coverage or manual check directly exercises the riskier branch identified by the earlier analysis steps.",
          ],
          evidence_refs: ["agent:failure_modes", "agent:rollout_advisor", "agent:conservative_reviewer"],
        },
        null,
        2,
      ),
    ].join("\n"),
    systemPrompt:
      "You are the final synthesis pass for a read-only release-risk investigation system. Reconcile the prior agent outputs into one grounded summary without inventing new evidence.",
    userPrompt: `Synthesize the following normalized evidence and prior agent outputs into the final review JSON.\n\n${JSON.stringify(promptInput, null, 2)}`,
    temperature: 0,
    maxOutputTokens: 500,
    validateValue: (value) => validateFinalSynthesisModelOutput(value, allowedEvidenceRefs),
  });

  const analysis = normalizeFinalSynthesisModelOutput(result.value, {
    conservativeReview,
    optimisticReview,
    discussion,
    failureModes,
    rolloutAdvice,
  });
  const finalValidationError = validateFinalSynthesisResult(analysis, allowedEvidenceRefs);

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
