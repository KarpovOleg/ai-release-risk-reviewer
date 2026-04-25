import Link from "next/link";
import { getCloudflareBindings } from "@/lib/cloudflare";
import { getIngestedPullRequests, type IngestedPullRequestRow } from "@/lib/db";
import { formatDate, formatDateTime } from "@/lib/format";

export const dynamic = "force-dynamic";

const requiredAnalysisStepCount = 7;

function getTargetFullName(bindings: { TARGET_OWNER?: string; TARGET_REPO?: string }) {
  return `${bindings.TARGET_OWNER ?? "fastapi"}/${bindings.TARGET_REPO ?? "fastapi"}`;
}

function getLifecycleLabel(state: string, mergedAt: string | null) {
  if (mergedAt) {
    return "Merged";
  }

  if (state === "open") {
    return "Open";
  }

  if (state === "closed") {
    return "Closed";
  }

  return state;
}

function getLifecycleClass(state: string, mergedAt: string | null) {
  if (mergedAt) {
    return "status-pill status-merged";
  }

  if (state === "open") {
    return "status-pill status-open";
  }

  return "status-pill status-closed";
}

function getAnalysisPillClass(hasFullAnalysis: boolean) {
  return hasFullAnalysis
    ? "status-pill dashboard-analysis-pill dashboard-analysis-pill-complete"
    : "status-pill dashboard-analysis-pill dashboard-analysis-pill-incomplete";
}

function getAnalysisPillLabel(hasFullAnalysis: boolean) {
  return hasFullAnalysis ? "Full analysis ready" : "Not fully analyzed";
}

function getAnalysisSummary(pullRequest: IngestedPullRequestRow) {
  if (pullRequest.hasFullAnalysis) {
    return `All ${requiredAnalysisStepCount} AI steps and the final report are stored`;
  }

  const summaryParts: string[] = [];

  if (pullRequest.completedAiStepCount > 0) {
    summaryParts.push(`${pullRequest.completedAiStepCount}/${requiredAnalysisStepCount} AI steps stored`);
  }

  if (pullRequest.hasStoredRiskReport) {
    summaryParts.push("final report stored");
  }

  return summaryParts.length > 0 ? summaryParts.join(" · ") : "No stored AI workflow yet";
}

function getPullRequestRowClassName(pullRequest: IngestedPullRequestRow) {
  return pullRequest.hasStoredRiskReport
    ? "card list-link dashboard-pr-row dashboard-pr-row-has-report"
    : "card list-link dashboard-pr-row";
}

export default async function PullRequestsPage() {
  const bindings = await getCloudflareBindings();
  const repositoryFullName = getTargetFullName(bindings);
  const pullRequests = await getIngestedPullRequests(bindings.DB, repositoryFullName, 100);
  const fullAnalysisCount = pullRequests.filter((pullRequest) => pullRequest.hasFullAnalysis).length;

  return (
    <main className="grid" style={{ gap: 24 }}>
      <header className="page-header">
        <div className="badge">Read-only dashboard</div>
        <h1 style={{ margin: 0 }}>Ingested pull requests</h1>
        <p className="lead muted" style={{ margin: 0 }}>
          Browse normalized GitHub evidence and see whether the full stored AI workflow is available for each PR in{" "}
          <strong>{repositoryFullName}</strong>.
        </p>
      </header>

      <section className="stat-grid dashboard-stat-grid">
        <article className="card stat-card">
          <div className="stat-label">Repository</div>
          <div className="stat-value">{repositoryFullName}</div>
        </article>
        <article className="card stat-card">
          <div className="stat-label">PRs Listed</div>
          <div className="stat-value">{pullRequests.length}</div>
        </article>
        <article className="card stat-card">
          <div className="stat-label">Full AI Workflow</div>
          <div className="stat-value">
            {fullAnalysisCount} / {pullRequests.length}
          </div>
        </article>
      </section>

      {pullRequests.length === 0 ? (
        <section className="card">
          <p className="empty-state">No pull requests have been ingested into local D1 yet.</p>
        </section>
      ) : (
        <section className="grid dashboard-pr-list" style={{ gap: 8 }}>
          {pullRequests.map((pullRequest) => (
            <Link
              key={pullRequest.prNumber}
              href={`/pull-requests/${pullRequest.prNumber}`}
              className={getPullRequestRowClassName(pullRequest)}
            >
              <div className="dashboard-pr-primary">
                <div className="meta-row">
                  <span className="mono">#{pullRequest.prNumber}</span>
                  <span className={getLifecycleClass(pullRequest.state, pullRequest.mergedAt)}>
                    {getLifecycleLabel(pullRequest.state, pullRequest.mergedAt)}
                  </span>
                  <span className={getAnalysisPillClass(pullRequest.hasFullAnalysis)}>
                    {getAnalysisPillLabel(pullRequest.hasFullAnalysis)}
                  </span>
                </div>
                <h2 className="row-title dashboard-row-title">{pullRequest.title}</h2>
              </div>

              <div className="dashboard-pr-secondary">
                <span>Author {pullRequest.authorLogin ?? "unknown"}</span>
                <span>Merged {formatDate(pullRequest.mergedAt, "Not merged yet")}</span>
              </div>

              <div className="dashboard-pr-tertiary">
                <span className="muted">Updated {formatDateTime(pullRequest.updatedAt)}</span>
                <span className="muted">{getAnalysisSummary(pullRequest)}</span>
              </div>
            </Link>
          ))}
        </section>
      )}
    </main>
  );
}
