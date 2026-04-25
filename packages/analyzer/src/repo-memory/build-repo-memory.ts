import type { RepoMemoryPersistenceRecord } from "../persistence/local-d1.js";
import type { BugfixPullRequestProfile, PullRequestRepoMemorySummary, RepoTarget, SensitivePathMemory, SimilarPullRequestMatch } from "../types/domain.js";

const bugfixFileFrequencyMemoryType = "bugfix_frequency_file";
const bugfixDirectoryFrequencyMemoryType = "bugfix_frequency_directory";
const bugfixPullRequestProfileMemoryType = "bugfix_pr_profile";
const pullRequestRepoMemorySummaryType = "pr_repo_memory_summary";
const repositoryMemoryMetadataType = "repo_memory_metadata";
const sensitiveFileThreshold = 2;
const sensitiveDirectoryThreshold = 2;
const maxExamplePullRequests = 5;
const maxMatchedSensitivePaths = 5;
const maxSimilarPullRequests = 5;

function getUniqueSortedValues(values: string[]) {
  return [...new Set(values)].sort((left, right) => left.localeCompare(right));
}

function intersect(left: string[], right: string[]) {
  const rightSet = new Set(right);
  return left.filter((value) => rightSet.has(value));
}

function addFrequencyEntry(
  map: Map<string, SensitivePathMemory>,
  path: string,
  pathType: SensitivePathMemory["pathType"],
  pullRequestNumber: number,
) {
  const current = map.get(path);

  if (!current) {
    map.set(path, {
      path,
      pathType,
      bugfixCount: 1,
      examplePullRequests: [pullRequestNumber],
    });
    return;
  }

  current.bugfixCount += 1;
  current.examplePullRequests = getUniqueSortedValues([...current.examplePullRequests.map(String), String(pullRequestNumber)])
    .map(Number)
    .sort((left, right) => right - left)
    .slice(0, maxExamplePullRequests);
}

function buildSensitivePathMaps(profiles: BugfixPullRequestProfile[]) {
  const fileMap = new Map<string, SensitivePathMemory>();
  const directoryMap = new Map<string, SensitivePathMemory>();

  for (const profile of profiles.filter((candidate) => candidate.isBugfixCandidate)) {
    for (const file of profile.files) {
      addFrequencyEntry(fileMap, file, "file", profile.prNumber);
    }

    for (const directory of profile.directories) {
      addFrequencyEntry(directoryMap, directory, "directory", profile.prNumber);
    }
  }

  return {
    fileMap,
    directoryMap,
  };
}

function buildSimilarPullRequests(target: BugfixPullRequestProfile, profiles: BugfixPullRequestProfile[]) {
  const similarPullRequests = profiles
    .filter((candidate) => candidate.prNumber !== target.prNumber && candidate.prNumber < target.prNumber)
    .map((candidate) => {
      const overlappingFiles = intersect(target.files, candidate.files);
      const overlappingDirectories = intersect(target.directories, candidate.directories);
      const overlappingLabels = intersect(target.labels, candidate.labels);

      let similarityScore = overlappingFiles.length * 4 + overlappingDirectories.length * 2 + overlappingLabels.length;

      if (target.isBugfixCandidate && candidate.isBugfixCandidate) {
        similarityScore += 1;
      }

      if (similarityScore <= 0) {
        return null;
      }

      const reasons: string[] = [];

      if (overlappingFiles.length > 0) {
        reasons.push(`overlapping files: ${overlappingFiles.join(", ")}`);
      }

      if (overlappingDirectories.length > 0) {
        reasons.push(`overlapping directories: ${overlappingDirectories.join(", ")}`);
      }

      if (overlappingLabels.length > 0) {
        reasons.push(`shared labels: ${overlappingLabels.join(", ")}`);
      }

      if (target.isBugfixCandidate && candidate.isBugfixCandidate) {
        reasons.push("both likely bugfix PRs");
      }

      return {
        prNumber: candidate.prNumber,
        title: candidate.title,
        similarityScore,
        reasons,
        isBugfixCandidate: candidate.isBugfixCandidate,
      } satisfies SimilarPullRequestMatch;
    })
    .filter((candidate): candidate is SimilarPullRequestMatch => candidate !== null)
    .sort((left, right) => {
      if (right.similarityScore !== left.similarityScore) {
        return right.similarityScore - left.similarityScore;
      }

      return right.prNumber - left.prNumber;
    })
    .slice(0, maxSimilarPullRequests);

  return similarPullRequests;
}

function buildPullRequestRepoMemorySummary(
  profile: BugfixPullRequestProfile,
  allProfiles: BugfixPullRequestProfile[],
  fileMap: Map<string, SensitivePathMemory>,
  directoryMap: Map<string, SensitivePathMemory>,
): PullRequestRepoMemorySummary {
  const matchedSensitiveFiles = profile.files.flatMap((path) => {
    const entry = fileMap.get(path);
    return entry && entry.bugfixCount >= sensitiveFileThreshold ? [entry] : [];
  });
  const matchedSensitiveDirectories = profile.directories.flatMap((path) => {
    const entry = directoryMap.get(path);
    return entry && entry.bugfixCount >= sensitiveDirectoryThreshold ? [entry] : [];
  });
  const matchedSensitivePaths = [...matchedSensitiveFiles, ...matchedSensitiveDirectories]
    .sort((left, right) => {
      if (right.bugfixCount !== left.bugfixCount) {
        return right.bugfixCount - left.bugfixCount;
      }

      if (left.pathType !== right.pathType) {
        return left.pathType.localeCompare(right.pathType);
      }

      return left.path.localeCompare(right.path);
    })
    .slice(0, maxMatchedSensitivePaths);

  return {
    prNumber: profile.prNumber,
    touchesSensitiveAreas: matchedSensitivePaths.length > 0,
    matchedSensitivePaths,
    similarPullRequests: buildSimilarPullRequests(profile, allProfiles),
  };
}

export function buildRepoMemorySnapshot(repo: RepoTarget, profiles: BugfixPullRequestProfile[]): RepoMemoryPersistenceRecord[] {
  const { fileMap, directoryMap } = buildSensitivePathMaps(profiles);
  const pullRequestSummaries = profiles.map((profile) => buildPullRequestRepoMemorySummary(profile, profiles, fileMap, directoryMap));
  const repoMemories: RepoMemoryPersistenceRecord[] = [];

  for (const profile of profiles) {
    repoMemories.push({
      repo,
      memoryType: bugfixPullRequestProfileMemoryType,
      subjectKey: `pr/${profile.prNumber}`,
      payloadJson: JSON.stringify(profile),
    });
  }

  for (const memory of fileMap.values()) {
    repoMemories.push({
      repo,
      memoryType: bugfixFileFrequencyMemoryType,
      subjectKey: memory.path,
      payloadJson: JSON.stringify(memory),
    });
  }

  for (const memory of directoryMap.values()) {
    repoMemories.push({
      repo,
      memoryType: bugfixDirectoryFrequencyMemoryType,
      subjectKey: memory.path,
      payloadJson: JSON.stringify(memory),
    });
  }

  for (const summary of pullRequestSummaries) {
    repoMemories.push({
      repo,
      memoryType: pullRequestRepoMemorySummaryType,
      subjectKey: `pr/${summary.prNumber}`,
      payloadJson: JSON.stringify(summary),
    });
  }

  repoMemories.push({
    repo,
    memoryType: repositoryMemoryMetadataType,
    subjectKey: "bugfix-summary",
    payloadJson: JSON.stringify({
      totalProfiles: profiles.length,
      totalBugfixCandidates: profiles.filter((profile) => profile.isBugfixCandidate).length,
      sensitiveFileThreshold,
      sensitiveDirectoryThreshold,
      memoryTypes: [
        bugfixPullRequestProfileMemoryType,
        bugfixFileFrequencyMemoryType,
        bugfixDirectoryFrequencyMemoryType,
        pullRequestRepoMemorySummaryType,
      ],
    }),
  });

  return repoMemories;
}

export const repoMemoryTypes = [
  bugfixPullRequestProfileMemoryType,
  bugfixFileFrequencyMemoryType,
  bugfixDirectoryFrequencyMemoryType,
  pullRequestRepoMemorySummaryType,
  repositoryMemoryMetadataType,
] as const;
