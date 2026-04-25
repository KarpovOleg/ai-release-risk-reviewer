import type { GitHubClient } from "./client.js";
import { fetchAllPages } from "./paginate.js";
import type { NormalizedPullRequestReviewComment, RepoTarget } from "../types/domain.js";

export async function fetchPullRequestReviewComments(
  client: GitHubClient,
  repo: RepoTarget,
  pullRequestNumber: number,
) {
  const reviewComments = await fetchAllPages(async (page, perPage) => {
    const response = await client.rest.pulls.listReviewComments({
      owner: repo.owner,
      repo: repo.repo,
      pull_number: pullRequestNumber,
      per_page: perPage,
      page,
    });

    return response.data;
  });

  return reviewComments.map<NormalizedPullRequestReviewComment>((comment) => ({
    githubCommentId: comment.id,
    reviewId: comment.pull_request_review_id ?? null,
    inReplyToId: comment.in_reply_to_id ?? null,
    path: comment.path ?? null,
    line: comment.line ?? null,
    originalLine: comment.original_line ?? null,
    side: comment.side ?? null,
    originalPosition: comment.original_position ?? null,
    authorLogin: comment.user?.login ?? null,
    body: comment.body ?? "",
    createdAt: comment.created_at,
    updatedAt: comment.updated_at,
    htmlUrl: comment.html_url ?? null,
  }));
}
