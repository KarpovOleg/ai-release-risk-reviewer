import type { GitHubClient } from "./client.js";
import type { NormalizedPullRequestCheck, RepoTarget } from "../types/domain.js";

function asErrorWithStatus(error: unknown) {
  if (typeof error === "object" && error !== null && "status" in error) {
    return error as { status?: number; message?: string };
  }

  return null;
}

export async function fetchPullRequestChecks(client: GitHubClient, repo: RepoTarget, headSha: string) {
  const checks: NormalizedPullRequestCheck[] = [];
  let page = 1;
  const perPage = 100;

  try {
    while (true) {
      const response = await client.rest.checks.listForRef({
        owner: repo.owner,
        repo: repo.repo,
        ref: headSha,
        per_page: perPage,
        page,
      });

      checks.push(
        ...response.data.check_runs.map((checkRun) => ({
          name: checkRun.name,
          status: checkRun.status,
          conclusion: checkRun.conclusion,
          detailsUrl: checkRun.details_url ?? null,
          startedAt: checkRun.started_at ?? null,
          completedAt: checkRun.completed_at ?? null,
        })),
      );

      if (response.data.check_runs.length < perPage) {
        break;
      }

      page += 1;
    }
  } catch (error) {
    const statusError = asErrorWithStatus(error);

    if (statusError?.status === 403 || statusError?.status === 404) {
      return [];
    }

    throw error;
  }

  return checks;
}
