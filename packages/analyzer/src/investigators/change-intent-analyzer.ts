import { z } from "zod";
import type { AiProvider } from "../ai/provider.js";
import { generateStructuredOutput } from "../ai/structured-output.js";
import type { PullRequestEvidenceSource } from "../persistence/local-d1-read.js";
import type { ChangeIntentAnalysis, PullRequestRepoMemorySummary } from "../types/domain.js";

export const changeIntentStepKey = "change_intent_analyzer";
export const changeIntentStepVersion = "v1";

const changeIntentTypes = [
  "bugfix",
  "behavior_change",
  "refactor",
  "performance",
  "test_only",
  "docs_only",
  "dependency_or_ci",
  "api_surface_change",
  "configuration_change",
  "mixed",
] as const;
const blastRadiusValues = ["narrow", "moderate", "broad"] as const;

const changeIntentAnalysisSchema = z.object({
  change_type: z.enum(changeIntentTypes),
  change_summary: z.string().min(20).max(500),
  subsystems: z.array(z.string().min(2).max(120)).min(1).max(8),
  likely_blast_radius: z.enum(blastRadiusValues),
  confidence: z.number().min(0).max(1),
  reasoning: z.string().min(30).max(1000),
  evidence_refs: z.array(z.string().min(1)).min(1).max(16),
});

function trimText(value: string | null | undefined, maxLength: number) {
  if (!value) {
    return null;
  }

  const normalized = value.trim();

  if (normalized.length <= maxLength) {
    return normalized;
  }

  return `${normalized.slice(0, maxLength)}...`;
}

type EvidenceRefEntry = {
  ref: string;
};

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

function createEvidenceCatalog(source: PullRequestEvidenceSource) {
  const fileEntries = source.files.slice(0, 20).map((file) => ({
    ref: `file:${file.filename}`,
  }));
  const commitEntries = source.commits.slice(0, 12).map((commit) => ({
    ref: `commit:${commit.githubCommitSha}`,
  }));
  const signalEntries = source.signals.map((signal) => ({
    ref: `signal:${signal.signalKey}`,
  }));
  const labelEntries = source.labels.map((label) => ({
    ref: `label:${label.labelName}`,
  }));
  const entries: EvidenceRefEntry[] = [
    {
      ref: "pr.metadata",
    },
    {
      ref: "pr.title",
    },
    ...fileEntries,
    ...labelEntries,
    ...commitEntries,
    ...signalEntries,
  ];

  if (source.pullRequest.body?.trim()) {
    entries.push({
      ref: "pr.body",
    });
  }

  if (source.repoMemorySummary) {
    entries.push({
      ref: "repo_memory:summary",
    });

    for (const pathMemory of source.repoMemorySummary.matchedSensitivePaths.slice(0, 5)) {
      entries.push({
        ref: `repo_memory:sensitive_path:${pathMemory.path}`,
      });
    }

    for (const similarPullRequest of source.repoMemorySummary.similarPullRequests.slice(0, 5)) {
      entries.push({
        ref: `repo_memory:similar_pr:${similarPullRequest.prNumber}`,
      });
    }
  }

  return entries;
}

function getParentDirectory(filename: string) {
  const normalizedPath = filename.replace(/\\/g, "/");
  const lastSlashIndex = normalizedPath.lastIndexOf("/");

  if (lastSlashIndex <= 0) {
    return null;
  }

  return normalizedPath.slice(0, lastSlashIndex);
}

function getBasenameStem(filename: string) {
  const basename = filename.split("/").at(-1) ?? filename;
  const dotIndex = basename.lastIndexOf(".");
  return dotIndex === -1 ? basename : basename.slice(0, dotIndex);
}

function buildSubsystemHints(source: PullRequestEvidenceSource) {
  const hints = new Set<string>();

  for (const file of source.files.slice(0, 20)) {
    const normalizedPath = file.filename.replace(/\\/g, "/");
    const topLevel = normalizedPath.split("/")[0];

    if (topLevel) {
      hints.add(topLevel);
    }

    const parentDirectory = getParentDirectory(normalizedPath);

    if (parentDirectory) {
      hints.add(parentDirectory);
    }

    if (normalizedPath.startsWith("fastapi/")) {
      hints.add(getBasenameStem(normalizedPath));
    }
  }

  return [...hints].sort((left, right) => left.localeCompare(right)).slice(0, 8);
}

function buildPromptInput(source: PullRequestEvidenceSource, repoMemorySummary: PullRequestRepoMemorySummary | null, evidenceCatalog: EvidenceRefEntry[]) {
  const trimmedBody = trimText(source.pullRequest.body, 1200);
  const allowedEvidenceRefStrings = evidenceCatalog.map((entry) => entry.ref);

  return {
    pull_request_metadata: {
      pr_number: source.pullRequest.number,
      title: source.pullRequest.title,
      body: trimmedBody,
      state: source.pullRequest.state,
      is_draft: source.pullRequest.isDraft === 1,
      author_login: source.pullRequest.authorLogin,
      created_at: source.pullRequest.createdAt,
      updated_at: source.pullRequest.updatedAt,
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
    deterministic_signals: source.signals.map((signal) => ({
      evidence_ref: `signal:${signal.signalKey}`,
      signal_key: signal.signalKey,
      signal_value: getSignalValue(signal),
    })),
    subsystem_hints: buildSubsystemHints(source),
    repo_memory_summary: repoMemorySummary
      ? {
          evidence_ref: "repo_memory:summary",
          touches_sensitive_areas: repoMemorySummary.touchesSensitiveAreas,
          matched_sensitive_paths: repoMemorySummary.matchedSensitivePaths.slice(0, 5).map((pathMemory) => ({
            evidence_ref: `repo_memory:sensitive_path:${pathMemory.path}`,
            path: pathMemory.path,
            path_type: pathMemory.pathType,
            bugfix_count: pathMemory.bugfixCount,
            example_pull_requests: pathMemory.examplePullRequests,
          })),
          similar_pull_requests: repoMemorySummary.similarPullRequests.slice(0, 5).map((similarPullRequest) => ({
            evidence_ref: `repo_memory:similar_pr:${similarPullRequest.prNumber}`,
            pr_number: similarPullRequest.prNumber,
            title: similarPullRequest.title,
            similarity_score: similarPullRequest.similarityScore,
            reasons: similarPullRequest.reasons,
            is_bugfix_candidate: similarPullRequest.isBugfixCandidate,
          })),
        }
      : null,
    allowed_evidence_ref_strings: allowedEvidenceRefStrings,
  };
}

function validateEvidenceRefs(result: ChangeIntentAnalysis, allowedRefs: Set<string>) {
  if (new Set(result.evidence_refs).size !== result.evidence_refs.length) {
    return "evidence_refs must be unique";
  }

  const unknownRefs = result.evidence_refs.filter((ref) => !allowedRefs.has(ref));

  if (unknownRefs.length > 0) {
    return `evidence_refs must reference stored evidence only. Unknown refs: ${unknownRefs.join(", ")}`;
  }

  return null;
}

export type ChangeIntentAnalyzerResult = {
  analysis: ChangeIntentAnalysis;
  provider: string;
  model: string;
  rawOutputText: string;
  rawResponseJson: string | null;
  analyzedAt: string;
};

export async function analyzeChangeIntent(
  provider: AiProvider,
  source: PullRequestEvidenceSource,
): Promise<ChangeIntentAnalyzerResult> {
  const repoMemorySummary = source.repoMemorySummary;
  const evidenceCatalog = createEvidenceCatalog(source);
  const allowedEvidenceRefs = new Set(evidenceCatalog.map((entry) => entry.ref));
  const promptInput = buildPromptInput(source, repoMemorySummary, evidenceCatalog);
  const result = await generateStructuredOutput({
    provider,
    schema: changeIntentAnalysisSchema,
    schemaName: "ChangeIntentAnalysis",
    outputContract: [
      "Return JSON only with the exact keys required by the schema.",
      `change_type must be one of: ${changeIntentTypes.join(", ")}`,
      `likely_blast_radius must be one of: ${blastRadiusValues.join(", ")}`,
      "change_summary must be a single sentence string, not an array, not a list, and not raw file paths.",
      "subsystems must be an array of short subsystem names as strings.",
      "confidence must be a number between 0 and 1.",
      "evidence_refs must be an array of string refs only, never objects.",
      "Write an engineering-specific change_summary that names concrete modules, behaviors, or subsystems touched by the PR.",
      "Write reasoning that explains why the change type and blast radius follow from the stored evidence.",
      "Use only evidence_refs from allowed_evidence_ref_strings.",
      "Do not mention raw HTML, web pages, or unstored GitHub context.",
      "Avoid generic wording like 'improves code' or 'updates functionality'.",
      "Example shape only:",
      JSON.stringify(
        {
          change_type: "behavior_change",
          change_summary:
            "Adjusts routing behavior when Response.background overwrites injected BackgroundTasks and adds regression coverage for the warning path.",
          subsystems: ["routing", "background task handling", "tests"],
          likely_blast_radius: "moderate",
          confidence: 0.84,
          reasoning:
            "The source change is in fastapi/routing.py and the paired test file adds focused regression coverage, so the intent is a targeted runtime behavior adjustment rather than a refactor.",
          evidence_refs: [
            "pr.title",
            "file:fastapi/routing.py",
            "file:tests/test_warn_background_tasks_overwritten.py",
            "signal:tests_changed",
          ],
        },
        null,
        2,
      ),
    ].join("\n"),
    systemPrompt:
      "You are the Change Intent Analyzer for a read-only release-risk investigation system. Infer the concrete engineering intent of the pull request from normalized evidence only.",
    userPrompt: `Analyze the following normalized pull request evidence and produce the change intent JSON.\n\n${JSON.stringify(promptInput, null, 2)}`,
    temperature: 0,
    maxOutputTokens: 450,
    validateValue: (value) => validateEvidenceRefs(value, allowedEvidenceRefs),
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
