import type { GitHubClient } from "./client.js";
import { fetchAllPages } from "./paginate.js";
import type { PullRequestListItem, RepoTarget } from "../types/domain.js";

export async function fetchPullRequestList(
  client: GitHubClient,
  repo: RepoTarget,
  options?: {
    limit?: number;
    state?: "open" | "closed" | "all";
    sort?: "created" | "updated" | "popularity" | "long-running";
    direction?: "asc" | "desc";
  },
) {
  const pullRequests = await fetchAllPages(
    async (page, perPage) => {
      const response = await client.rest.pulls.list({
        owner: repo.owner,
        repo: repo.repo,
        state: options?.state ?? "all",
        sort: options?.sort ?? "updated",
        direction: options?.direction ?? "desc",
        per_page: perPage,
        page,
      });

      return response.data;
    },
    { limit: options?.limit ?? 20 },
  );

  return pullRequests.map<PullRequestListItem>((pullRequest) => ({
    number: pullRequest.number,
    title: pullRequest.title,
    state: pullRequest.state,
    draft: pullRequest.draft ?? false,
    htmlUrl: pullRequest.html_url,
    updatedAt: pullRequest.updated_at,
  }));
}
