import type { GitHubClient } from "../github/client.js";
import { fetchPullRequestList } from "../github/fetch-pull-request-list.js";
import type { RepoTarget } from "../types/domain.js";

export type BackfillMode = "recent-updated" | "merged-since-date" | "pr-number-range";

export type BackfillPullRequestCandidate = {
  number: number;
  title: string | null;
};

export type BackfillStrategy =
  | {
      mode: "recent-updated";
      limit?: number;
    }
  | {
      mode: "merged-since-date";
      mergedSinceDate: string;
      limit?: number;
    }
  | {
      mode: "pr-number-range";
      prNumberStart: number;
      prNumberEnd: number;
    };

const githubSearchResultLimit = 1000;
const githubSearchPerPage = 100;

function parsePositiveInteger(raw: string, label: string) {
  const parsed = Number(raw);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid ${label}: ${raw}`);
  }

  return parsed;
}

function parseOptionalPositiveInteger(raw: string | undefined, label: string) {
  if (raw === undefined) {
    return undefined;
  }

  return parsePositiveInteger(raw, label);
}

function isIsoDateOnly(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime());
}

export function parseBackfillStrategyOptions(options: {
  mode?: string;
  rawLimit?: string;
  mergedSinceDate?: string;
  prNumberStart?: string;
  prNumberEnd?: string;
  defaultRecentLimit?: number;
}): BackfillStrategy {
  const mode = (options.mode ?? "recent-updated") as BackfillMode;

  switch (mode) {
    case "recent-updated":
      return {
        mode,
        limit: parseOptionalPositiveInteger(options.rawLimit, "limit") ?? options.defaultRecentLimit,
      };
    case "merged-since-date": {
      if (!options.mergedSinceDate || !isIsoDateOnly(options.mergedSinceDate)) {
        throw new Error("merged-since-date mode requires --merged-since-date YYYY-MM-DD");
      }

      return {
        mode,
        mergedSinceDate: options.mergedSinceDate,
        limit: parseOptionalPositiveInteger(options.rawLimit, "limit"),
      };
    }
    case "pr-number-range": {
      if (!options.prNumberStart || !options.prNumberEnd) {
        throw new Error("pr-number-range mode requires --pr-number-start and --pr-number-end");
      }

      const prNumberStart = parsePositiveInteger(options.prNumberStart, "PR number start");
      const prNumberEnd = parsePositiveInteger(options.prNumberEnd, "PR number end");

      if (prNumberStart > prNumberEnd) {
        throw new Error(`PR number start must be <= PR number end (${prNumberStart} > ${prNumberEnd})`);
      }

      return {
        mode,
        prNumberStart,
        prNumberEnd,
      };
    }
    default:
      throw new Error(`Unsupported backfill mode: ${mode}`);
  }
}

function getSearchQuery(repo: RepoTarget, mergedSinceDate: string) {
  return `repo:${repo.owner}/${repo.repo} is:pr is:merged merged:>=${mergedSinceDate}`;
}

async function fetchMergedPullRequestsSinceDate(
  client: GitHubClient,
  repo: RepoTarget,
  strategy: Extract<BackfillStrategy, { mode: "merged-since-date" }>,
) {
  const requestedLimit = strategy.limit ?? githubSearchResultLimit;
  const effectiveLimit = Math.min(requestedLimit, githubSearchResultLimit);
  const maxPageCount = Math.ceil(githubSearchResultLimit / githubSearchPerPage);
  const candidates = new Map<number, BackfillPullRequestCandidate>();
  let page = 1;
  let totalCount = 0;

  while (candidates.size < effectiveLimit && page <= maxPageCount) {
    const response = await client.rest.search.issuesAndPullRequests({
      q: getSearchQuery(repo, strategy.mergedSinceDate),
      sort: "created",
      order: "asc",
      per_page: githubSearchPerPage,
      page,
    });

    if (page === 1) {
      totalCount = response.data.total_count;
    }

    if (response.data.items.length === 0) {
      break;
    }

    for (const item of response.data.items) {
      candidates.set(item.number, {
        number: item.number,
        title: item.title,
      });

      if (candidates.size >= effectiveLimit) {
        break;
      }
    }

    if (response.data.items.length < githubSearchPerPage) {
      break;
    }

    page += 1;
  }

  if (totalCount > githubSearchResultLimit && (strategy.limit === undefined || strategy.limit > githubSearchResultLimit)) {
    console.warn(
      `GitHub search caps merged-since-date selection at ${githubSearchResultLimit} pull requests. Narrow the date window or use pr-number-range for deeper history.`,
    );
  }

  return [...candidates.values()].slice(0, effectiveLimit);
}

function buildPullRequestNumberRange(strategy: Extract<BackfillStrategy, { mode: "pr-number-range" }>) {
  const candidates: BackfillPullRequestCandidate[] = [];

  for (let prNumber = strategy.prNumberStart; prNumber <= strategy.prNumberEnd; prNumber += 1) {
    candidates.push({
      number: prNumber,
      title: null,
    });
  }

  return candidates;
}

export async function resolveBackfillCandidates(client: GitHubClient, repo: RepoTarget, strategy: BackfillStrategy) {
  switch (strategy.mode) {
    case "recent-updated": {
      const pullRequests = await fetchPullRequestList(client, repo, {
        limit: strategy.limit,
        sort: "updated",
        direction: "desc",
      });

      return pullRequests.map<BackfillPullRequestCandidate>((pullRequest) => ({
        number: pullRequest.number,
        title: pullRequest.title,
      }));
    }
    case "merged-since-date":
      return fetchMergedPullRequestsSinceDate(client, repo, strategy);
    case "pr-number-range":
      return buildPullRequestNumberRange(strategy);
  }
}

export function describeBackfillStrategy(strategy: BackfillStrategy) {
  switch (strategy.mode) {
    case "recent-updated":
      return strategy.limit === undefined
        ? "recent-updated (sorted by updated timestamp descending)"
        : `recent-updated (${strategy.limit} PRs sorted by updated timestamp descending)`;
    case "merged-since-date":
      return strategy.limit === undefined
        ? `merged-since-date (all PRs merged since ${strategy.mergedSinceDate})`
        : `merged-since-date (up to ${strategy.limit} merged PRs since ${strategy.mergedSinceDate})`;
    case "pr-number-range":
      return `pr-number-range (#${strategy.prNumberStart} through #${strategy.prNumberEnd}, ascending)`;
  }
}
