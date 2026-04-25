import type { PullRequestEvidenceSource } from "../persistence/local-d1-read.js";
import type { BugfixPullRequestProfile } from "../types/domain.js";

const strongBugfixKeywords = ["bugfix", "fix", "fixed", "fixes", "hotfix", "regression", "repair", "resolve", "resolved", "revert"];
const weakBugfixKeywords = ["bug", "broken", "crash", "error", "exception", "failure", "failing", "incorrect", "invalid", "warning", "workaround"];
const strongBugfixLabelKeywords = ["bug", "bugfix", "fix", "regression"];
const negativeChangeKeywords = ["add", "bump", "chore", "cleanup", "docs", "documentation", "feat", "feature", "refactor", "support", "upgrade"];
const negativeLabelKeywords = ["docs", "documentation", "enhancement", "feature", "refactor", "dependencies", "chore"];

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function findMatchedKeywords(text: string, keywords: readonly string[]) {
  const normalizedText = text.toLowerCase();

  return keywords.filter((keyword) => {
    const pattern = new RegExp(`\\b${escapeRegExp(keyword)}\\b`, "i");
    return pattern.test(normalizedText);
  });
}

function getParentDirectory(filename: string) {
  const normalizedPath = filename.replace(/\\/g, "/");
  const lastSlashIndex = normalizedPath.lastIndexOf("/");

  if (lastSlashIndex <= 0) {
    return null;
  }

  return normalizedPath.slice(0, lastSlashIndex);
}

function getUniqueSortedValues(values: Array<string | null>) {
  return [...new Set(values.filter((value): value is string => Boolean(value)))].sort((left, right) => left.localeCompare(right));
}

export function classifyBugfixPullRequest(source: PullRequestEvidenceSource): BugfixPullRequestProfile {
  const title = source.pullRequest.title ?? "";
  const body = source.pullRequest.body ?? "";
  const labelNames = source.labels.map((label) => label.labelName);
  const commitTexts = source.commits.map((commit) => `${commit.commitHeadline}\n${commit.commitMessageFull}`).join("\n");

  const titleStrongMatches = findMatchedKeywords(title, strongBugfixKeywords);
  const titleWeakMatches = findMatchedKeywords(title, weakBugfixKeywords);
  const bodyStrongMatches = findMatchedKeywords(body, strongBugfixKeywords);
  const bodyWeakMatches = findMatchedKeywords(body, weakBugfixKeywords);
  const labelStrongMatches = labelNames.flatMap((label) => findMatchedKeywords(label, strongBugfixLabelKeywords));
  const labelNegativeMatches = labelNames.flatMap((label) => findMatchedKeywords(label, negativeLabelKeywords));
  const titleNegativeMatches = findMatchedKeywords(title, negativeChangeKeywords);
  const bodyNegativeMatches = findMatchedKeywords(body, negativeChangeKeywords);
  const commitStrongMatches = findMatchedKeywords(commitTexts, strongBugfixKeywords);
  const commitWeakMatches = findMatchedKeywords(commitTexts, weakBugfixKeywords);
  const commitNegativeMatches = findMatchedKeywords(commitTexts, negativeChangeKeywords);
  const bugfixReasons: string[] = [];
  let bugfixScore = 0;

  if (labelStrongMatches.length > 0) {
    bugfixScore += 3;
    bugfixReasons.push(`bugfix labels: ${getUniqueSortedValues(labelStrongMatches).join(", ")}`);
  }

  if (titleStrongMatches.length > 0) {
    bugfixScore += 2;
    bugfixReasons.push(`title bugfix keywords: ${getUniqueSortedValues(titleStrongMatches).join(", ")}`);
  }

  if (titleWeakMatches.length > 0) {
    bugfixScore += 1;
    bugfixReasons.push(`title issue keywords: ${getUniqueSortedValues(titleWeakMatches).join(", ")}`);
  }

  if (bodyStrongMatches.length > 0) {
    bugfixScore += 1;
    bugfixReasons.push(`body bugfix keywords: ${getUniqueSortedValues(bodyStrongMatches).join(", ")}`);
  }

  if (bodyWeakMatches.length > 0) {
    bugfixScore += 1;
    bugfixReasons.push(`body issue keywords: ${getUniqueSortedValues(bodyWeakMatches).join(", ")}`);
  }

  if (commitStrongMatches.length > 0) {
    bugfixScore += 1;
    bugfixReasons.push(`commit bugfix keywords: ${getUniqueSortedValues(commitStrongMatches).join(", ")}`);
  }

  if (commitWeakMatches.length > 0) {
    bugfixScore += 1;
    bugfixReasons.push(`commit issue keywords: ${getUniqueSortedValues(commitWeakMatches).join(", ")}`);
  }

  if (labelNegativeMatches.length > 0) {
    bugfixScore -= 2;
    bugfixReasons.push(`non-bugfix labels: ${getUniqueSortedValues(labelNegativeMatches).join(", ")}`);
  }

  if (titleNegativeMatches.length > 0) {
    bugfixScore -= 2;
    bugfixReasons.push(`title non-bugfix keywords: ${getUniqueSortedValues(titleNegativeMatches).join(", ")}`);
  }

  if (bodyNegativeMatches.length > 0) {
    bugfixScore -= 1;
    bugfixReasons.push(`body non-bugfix keywords: ${getUniqueSortedValues(bodyNegativeMatches).join(", ")}`);
  }

  if (commitNegativeMatches.length > 0) {
    bugfixScore -= 1;
    bugfixReasons.push(`commit non-bugfix keywords: ${getUniqueSortedValues(commitNegativeMatches).join(", ")}`);
  }

  const isBugfixCandidate = labelStrongMatches.length > 0 || bugfixScore >= 2;

  return {
    prNumber: source.pullRequest.number,
    title: source.pullRequest.title,
    isBugfixCandidate,
    bugfixScore,
    bugfixReasons,
    labels: labelNames.sort((left, right) => left.localeCompare(right)),
    files: source.files.map((file) => file.filename).sort((left, right) => left.localeCompare(right)),
    directories: getUniqueSortedValues(source.files.map((file) => getParentDirectory(file.filename))),
    inferredChangeType: null,
  };
}
