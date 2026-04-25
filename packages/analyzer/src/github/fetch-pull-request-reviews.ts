import type { GitHubClient } from "./client.js";
import { fetchAllPages } from "./paginate.js";
import type { NormalizedPullRequestReview, RepoTarget } from "../types/domain.js";

export async function fetchPullRequestReviews(client: GitHubClient, repo: RepoTarget, pullRequestNumber: number) {
  const reviews = await fetchAllPages(async (page, perPage) => {
    const response = await client.rest.pulls.listReviews({
      owner: repo.owner,
      repo: repo.repo,
      pull_number: pullRequestNumber,
      per_page: perPage,
      page,
    });

    return response.data;
  });

  return reviews.map<NormalizedPullRequestReview>((review) => ({
    githubReviewId: review.id,
    reviewerLogin: review.user?.login ?? null,
    state: review.state ?? "PENDING",
    body: review.body,
    submittedAt: review.submitted_at ?? null,
  }));
}
