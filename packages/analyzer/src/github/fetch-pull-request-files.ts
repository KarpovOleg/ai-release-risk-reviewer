import type { GitHubClient } from "./client.js";
import { applyPatchStoragePolicy, type PatchStorageOptions } from "../backfill/patch-storage.js";
import { fetchAllPages } from "./paginate.js";
import type { NormalizedPullRequestFile, RepoTarget } from "../types/domain.js";

export async function fetchPullRequestFiles(
  client: GitHubClient,
  repo: RepoTarget,
  pullRequestNumber: number,
  patchStorage: PatchStorageOptions,
) {
  const files = await fetchAllPages(async (page, perPage) => {
    const response = await client.rest.pulls.listFiles({
      owner: repo.owner,
      repo: repo.repo,
      pull_number: pullRequestNumber,
      per_page: perPage,
      page,
    });

    return response.data;
  });

  return files.map<NormalizedPullRequestFile>((file) => ({
    filename: file.filename,
    status: file.status,
    additions: file.additions,
    deletions: file.deletions,
    changes: file.changes,
    patch: applyPatchStoragePolicy(file.patch, patchStorage),
  }));
}
