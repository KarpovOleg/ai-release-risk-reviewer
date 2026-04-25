import type { GitHubClient } from "./client.js";
import type { NormalizedPullRequestLabel, PullRequestDetail, RepoTarget } from "../types/domain.js";

function normalizeLabel(
  label: string | { name?: string | null; description?: string | null; color?: string | null },
): NormalizedPullRequestLabel | null {
  if (typeof label === "string") {
    return {
      labelName: label,
      labelDescription: null,
      labelColor: null,
    };
  }

  if (!label.name) {
    return null;
  }

  return {
    labelName: label.name,
    labelDescription: label.description ?? null,
    labelColor: label.color ?? null,
  };
}

export async function fetchPullRequestDetails(client: GitHubClient, repo: RepoTarget, pullRequestNumber: number) {
  const response = await client.rest.pulls.get({
    owner: repo.owner,
    repo: repo.repo,
    pull_number: pullRequestNumber,
  });

  const pullRequest = response.data;

  return {
    githubId: pullRequest.id,
    number: pullRequest.number,
    title: pullRequest.title,
    body: pullRequest.body,
    state: pullRequest.state,
    draft: pullRequest.draft ?? false,
    authorLogin: pullRequest.user?.login ?? null,
    htmlUrl: pullRequest.html_url,
    createdAt: pullRequest.created_at,
    updatedAt: pullRequest.updated_at,
    mergedAt: pullRequest.merged_at,
    additions: pullRequest.additions,
    deletions: pullRequest.deletions,
    changedFiles: pullRequest.changed_files,
    headSha: pullRequest.head.sha,
    labels: pullRequest.labels.flatMap((label) => {
      const normalized = normalizeLabel(label);
      return normalized ? [normalized] : [];
    }),
  } satisfies PullRequestDetail;
}
