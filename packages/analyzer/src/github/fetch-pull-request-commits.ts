import type { GitHubClient } from "./client.js";
import { fetchAllPages } from "./paginate.js";
import type { NormalizedPullRequestCommit, RepoTarget } from "../types/domain.js";

function getCommitHeadline(message: string, fallbackSha: string) {
  const [headline] = message.split("\n");
  const trimmed = headline.trim();

  return trimmed || fallbackSha.slice(0, 7);
}

export async function fetchPullRequestCommits(client: GitHubClient, repo: RepoTarget, pullRequestNumber: number) {
  const commits = await fetchAllPages(async (page, perPage) => {
    const response = await client.rest.pulls.listCommits({
      owner: repo.owner,
      repo: repo.repo,
      pull_number: pullRequestNumber,
      per_page: perPage,
      page,
    });

    return response.data;
  });

  return commits.map<NormalizedPullRequestCommit>((commit) => {
    const message = commit.commit.message;

    return {
      githubCommitSha: commit.sha,
      authorLogin: commit.author?.login ?? null,
      commitHeadline: getCommitHeadline(message, commit.sha),
      commitMessageFull: message,
      committedAt: commit.commit.author?.date ?? commit.commit.committer?.date ?? null,
    };
  });
}
