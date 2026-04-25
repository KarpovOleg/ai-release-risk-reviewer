import { Octokit } from "@octokit/rest";
import { loadAnalyzerEnv, requireEnv } from "../config/env.js";

export function createGitHubClient() {
  loadAnalyzerEnv();
  const token = requireEnv("GITHUB_TOKEN");

  return new Octokit({
    auth: token,
    userAgent: "ai-release-risk-reviewer",
    request: {
      headers: {
        "X-GitHub-Api-Version": "2022-11-28",
      },
    },
  });
}

export type GitHubClient = ReturnType<typeof createGitHubClient>;
