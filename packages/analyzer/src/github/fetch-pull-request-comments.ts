import type { GitHubClient } from "./client.js";
import { fetchAllPages } from "./paginate.js";
import type { NormalizedPullRequestComment, RepoTarget } from "../types/domain.js";

/**
 * Fetches the PR conversation thread via the issue comments API.
 *
 * This keeps the first ingestion slice aligned to the current schema, which
 * stores high-level PR discussion comments rather than line-level review comments.
 */
export async function fetchPullRequestComments(client: GitHubClient, repo: RepoTarget, pullRequestNumber: number) {
  const comments = await fetchAllPages(async (page, perPage) => {
    const response = await client.rest.issues.listComments({
      owner: repo.owner,
      repo: repo.repo,
      issue_number: pullRequestNumber,
      per_page: perPage,
      page,
    });

    return response.data;
  });

  return comments.map<NormalizedPullRequestComment>((comment) => ({
    githubCommentId: comment.id,
    authorLogin: comment.user?.login ?? null,
    body: comment.body ?? "",
    createdAt: comment.created_at,
    updatedAt: comment.updated_at,
  }));
}
