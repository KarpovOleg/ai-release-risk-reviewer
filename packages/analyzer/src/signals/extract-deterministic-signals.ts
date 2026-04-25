import type { PullRequestEvidenceSource } from "../persistence/local-d1-read.js";
import type { DeterministicSignal, DeterministicSignalKey } from "../types/domain.js";

const documentationPathPrefixes = ["docs/", "docs_src/"] as const;
const documentationBasenames = new Set([
  "readme.md",
  "readme.rst",
  "readme.txt",
  "contributing.md",
  "contributing.rst",
  "changelog.md",
  "changelog.rst",
  "mkdocs.yml",
  "mkdocs.yaml",
  "license",
  "license.md",
  "license.txt",
]);
const documentationExtensions = new Set([".md", ".mdx", ".rst", ".txt"]);
const sourceCodeExtensions = new Set([".py", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".go", ".rs", ".java", ".kt"]);
const fastApiRiskyPathPrefixes = [
  "fastapi/applications.py",
  "fastapi/background.py",
  "fastapi/datastructures.py",
  "fastapi/dependencies",
  "fastapi/encoders.py",
  "fastapi/exceptions.py",
  "fastapi/middleware",
  "fastapi/openapi",
  "fastapi/params.py",
  "fastapi/routing.py",
  "fastapi/security",
] as const;
const failingConclusions = new Set(["action_required", "cancelled", "failure", "startup_failure", "stale", "timed_out"]);
const passingConclusions = new Set(["neutral", "skipped", "success"]);

function getFileExtension(filename: string) {
  const lastDotIndex = filename.lastIndexOf(".");
  return lastDotIndex === -1 ? "" : filename.slice(lastDotIndex).toLowerCase();
}

function getBasename(filename: string) {
  const segments = filename.split("/");
  return (segments.at(-1) ?? filename).toLowerCase();
}

function normalizePath(filename: string) {
  return filename.replace(/\\/g, "/").toLowerCase();
}

function isDocumentationFile(filename: string) {
  const normalizedPath = normalizePath(filename);
  const basename = getBasename(normalizedPath);

  return (
    documentationPathPrefixes.some((prefix) => normalizedPath.startsWith(prefix)) ||
    documentationBasenames.has(basename) ||
    documentationExtensions.has(getFileExtension(normalizedPath))
  );
}

function isTestFile(filename: string) {
  const normalizedPath = normalizePath(filename);
  const segments = normalizedPath.split("/");
  const basename = getBasename(normalizedPath);

  return (
    segments.some((segment) => segment === "test" || segment === "tests" || segment === "testing" || segment === "spec" || segment === "specs") ||
    /^test[_\-.]/.test(basename) ||
    /[_\-.]test\./.test(basename) ||
    /[_\-.]spec\./.test(basename)
  );
}

function isSourceFile(filename: string) {
  const normalizedPath = normalizePath(filename);

  if (isDocumentationFile(normalizedPath) || isTestFile(normalizedPath)) {
    return false;
  }

  return normalizedPath.startsWith("fastapi/") || sourceCodeExtensions.has(getFileExtension(normalizedPath));
}

function getRiskyPathMatches(repoFullName: string, filenames: string[]) {
  const rules = repoFullName === "fastapi/fastapi" ? [...fastApiRiskyPathPrefixes] : [];
  const matches = filenames.flatMap((filename) => {
    const normalizedPath = normalizePath(filename);
    const matchedRule = rules.find((rule) => normalizedPath.startsWith(rule));

    if (!matchedRule) {
      return [];
    }

    return [
      {
        filename,
        matchedRule,
      },
    ];
  });

  return {
    rules,
    matches,
  };
}

function serializeEvidence(evidence: unknown) {
  return evidence ? JSON.stringify(evidence) : null;
}

function createBooleanSignal(key: DeterministicSignalKey, value: boolean, evidence?: unknown): DeterministicSignal {
  return {
    signalKey: key,
    signalValueString: null,
    signalValueNumber: null,
    signalValueBoolean: value,
    evidenceJson: serializeEvidence(evidence),
  };
}

function createNumberSignal(key: DeterministicSignalKey, value: number, evidence?: unknown): DeterministicSignal {
  return {
    signalKey: key,
    signalValueString: null,
    signalValueNumber: value,
    signalValueBoolean: null,
    evidenceJson: serializeEvidence(evidence),
  };
}

function createStringSignal(key: DeterministicSignalKey, value: string, evidence?: unknown): DeterministicSignal {
  return {
    signalKey: key,
    signalValueString: value,
    signalValueNumber: null,
    signalValueBoolean: null,
    evidenceJson: serializeEvidence(evidence),
  };
}

function determineCiStatus(checks: PullRequestEvidenceSource["checks"]) {
  if (checks.length === 0) {
    return {
      value: "missing",
      evidence: {
        totalChecks: 0,
      },
    };
  }

  const incompleteChecks = checks.filter((check) => check.status !== "completed");

  if (incompleteChecks.length > 0) {
    return {
      value: "pending",
      evidence: {
        totalChecks: checks.length,
        incompleteChecks: incompleteChecks.map((check) => check.name),
      },
    };
  }

  const failingChecks = checks.filter((check) => check.conclusion && failingConclusions.has(check.conclusion));

  if (failingChecks.length > 0) {
    return {
      value: "failing",
      evidence: {
        totalChecks: checks.length,
        failingChecks: failingChecks.map((check) => ({
          name: check.name,
          conclusion: check.conclusion,
        })),
      },
    };
  }

  const allChecksPassing = checks.every((check) => check.conclusion === null || passingConclusions.has(check.conclusion));

  if (allChecksPassing) {
    return {
      value: "passing",
      evidence: {
        totalChecks: checks.length,
        conclusions: checks.map((check) => ({
          name: check.name,
          conclusion: check.conclusion,
        })),
      },
    };
  }

  return {
    value: "unknown",
    evidence: {
      totalChecks: checks.length,
      conclusions: checks.map((check) => ({
        name: check.name,
        conclusion: check.conclusion,
      })),
    },
  };
}

export function extractDeterministicSignals(source: PullRequestEvidenceSource): DeterministicSignal[] {
  const filenames = source.files.map((file) => file.filename);
  const documentationFiles = filenames.filter(isDocumentationFile);
  const testFiles = filenames.filter(isTestFile);
  const sourceFiles = filenames.filter(isSourceFile);
  const riskyPathMatches = getRiskyPathMatches(`${source.repo.owner}/${source.repo.repo}`, filenames);
  const docsOnlyChange = filenames.length > 0 && documentationFiles.length === filenames.length;
  const testsChanged = testFiles.length > 0;
  const sourceChangedWithoutTests = sourceFiles.length > 0 && !testsChanged;
  const ciStatus = determineCiStatus(source.checks);

  return [
    createBooleanSignal("docs_only_change", docsOnlyChange, {
      documentationFiles,
      nonDocumentationFiles: filenames.filter((filename) => !documentationFiles.includes(filename)),
    }),
    createBooleanSignal("tests_changed", testsChanged, {
      testFiles,
    }),
    createBooleanSignal("source_changed_without_tests", sourceChangedWithoutTests, {
      sourceFiles,
      testFiles,
    }),
    createBooleanSignal("risky_path_touched", riskyPathMatches.matches.length > 0, {
      riskyRules: riskyPathMatches.rules,
      matchedFiles: riskyPathMatches.matches,
    }),
    createNumberSignal("total_files_changed", source.pullRequest.changedFilesCount, {
      storedFileRows: source.files.length,
    }),
    createNumberSignal("total_additions", source.pullRequest.additions),
    createNumberSignal("total_deletions", source.pullRequest.deletions),
    createNumberSignal("review_count", source.reviews.length),
    createNumberSignal("issue_comment_count", source.comments.length),
    createNumberSignal("review_comment_count", source.reviewComments.length),
    createStringSignal("ci_status", ciStatus.value, ciStatus.evidence),
  ];
}
