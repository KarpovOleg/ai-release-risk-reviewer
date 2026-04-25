import type { ReactNode } from "react";
import Link from "next/link";
import type {
  InvestigatorStepOutputRow,
  PullRequestCheckRow,
  PullRequestCommentRow,
  PullRequestCommitRow,
  PullRequestDetailRow,
  PullRequestFileRow,
  PullRequestLabelRow,
  RiskReportRow,
  PullRequestReviewCommentRow,
  PullRequestReviewRow,
  PullRequestSignalRow,
} from "@/lib/db";
import { formatDate, formatDateTime } from "@/lib/format";
import type {
  ChangeIntentAnalysis,
  DiscussionAnalysis,
  FinalRiskReport,
  FinalSynthesisAnalysis,
  FailureModeAnalysis,
  RepoMemorySummary,
  ReviewerPerspectiveAnalysis,
  RolloutAdvisorAnalysis,
} from "./stored-analysis";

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

function formatCheckOutcome(status: string, conclusion: string | null) {
  if (conclusion) {
    return `${status} / ${conclusion}`;
  }

  return status;
}

function formatInlineCommentLocation(comment: {
  path: string | null;
  line: number | null;
  originalLine: number | null;
  side: string | null;
  originalPosition: number | null;
}) {
  const parts = [comment.path];

  if (comment.line !== null) {
    parts.push(`line ${comment.line}`);
  } else if (comment.originalLine !== null) {
    parts.push(`original line ${comment.originalLine}`);
  } else if (comment.originalPosition !== null) {
    parts.push(`position ${comment.originalPosition}`);
  }

  if (comment.side) {
    parts.push(comment.side.toLowerCase());
  }

  return parts.filter(Boolean).join(" · ");
}

function formatShortSha(sha: string) {
  return sha.slice(0, 7);
}

function getLabelStyle(labelColor: string | null) {
  if (!labelColor) {
    return undefined;
  }

  return {
    borderColor: `#${labelColor}`,
    background: `#${labelColor}22`,
  };
}

function formatSignalKey(signalKey: string) {
  return signalKey
    .split("_")
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join(" ");
}

function formatSignalValue(signal: {
  signalValueString: string | null;
  signalValueNumber: number | null;
  signalValueBoolean: number | null;
}) {
  if (signal.signalValueString !== null) {
    return signal.signalValueString;
  }

  if (signal.signalValueNumber !== null) {
    return Number.isInteger(signal.signalValueNumber) ? String(signal.signalValueNumber) : signal.signalValueNumber.toFixed(2);
  }

  if (signal.signalValueBoolean !== null) {
    return signal.signalValueBoolean === 1 ? "true" : "false";
  }

  return "null";
}

function parseSignalEvidence(evidenceJson: string | null) {
  if (!evidenceJson) {
    return null;
  }

  try {
    return JSON.parse(evidenceJson) as unknown;
  } catch {
    return evidenceJson;
  }
}

function formatConfidence(value: number) {
  return `${Math.round(value * 100)}%`;
}

function formatSignedDelta(value: number) {
  return value >= 0 ? `+${value}` : String(value);
}

function formatSnakeCaseLabel(value: string) {
  return value
    .split("_")
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join(" ");
}

function trimText(value: string, maxLength: number) {
  if (value.length <= maxLength) {
    return value;
  }

  return `${value.slice(0, maxLength)}...`;
}

function getSignalDisplayValue(signals: PullRequestSignalRow[], signalKey: string) {
  const signal = signals.find((candidate) => candidate.signalKey === signalKey);
  return signal ? formatSignalValue(signal) : null;
}

function summarizeSignalEvidence(evidenceJson: string | null) {
  const parsedEvidence = parseSignalEvidence(evidenceJson);

  if (!parsedEvidence) {
    return null;
  }

  if (typeof parsedEvidence === "string") {
    return trimText(parsedEvidence.replace(/\s+/g, " ").trim(), 140);
  }

  if (typeof parsedEvidence === "number" || typeof parsedEvidence === "boolean") {
    return String(parsedEvidence);
  }

  if (Array.isArray(parsedEvidence)) {
    const preview = parsedEvidence.slice(0, 3).map((entry) => {
      if (typeof entry === "string") {
        return entry;
      }

      return JSON.stringify(entry);
    });

    return trimText(preview.join(" · "), 140);
  }

  const entries = Object.entries(parsedEvidence as Record<string, unknown>).slice(0, 3);

  return trimText(
    entries
      .map(([key, value]) => `${key}: ${typeof value === "string" ? value : JSON.stringify(value)}`)
      .join(" · "),
    160,
  );
}

function SectionCard({
  title,
  badge,
  eyebrow,
  className,
  children,
}: {
  title: string;
  badge?: ReactNode;
  eyebrow?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={["card", "grid", className].filter(Boolean).join(" ")} style={{ gap: 12 }}>
      <div className="grid" style={{ gap: 8 }}>
        {eyebrow ? <span className="section-eyebrow">{eyebrow}</span> : null}
        <div className="section-header">
          <h2 style={{ margin: 0 }}>{title}</h2>
          {badge ?? null}
        </div>
      </div>
      {children}
    </section>
  );
}

export function DetailSectionGroup({
  title,
  description,
  label,
  className,
  children,
}: {
  title: string;
  description: string;
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={["detail-group", className].filter(Boolean).join(" ")}>
      <header className="detail-group-header">
        <span className="detail-group-label">{label}</span>
        <h2 style={{ margin: 0 }}>{title}</h2>
        <p className="detail-group-copy">{description}</p>
      </header>
      {children}
    </section>
  );
}

function EvidenceRefs({ references }: { references: string[] }) {
  return (
    <div className="meta-row">
      {references.map((reference) => (
        <span key={reference} className="status-pill status-neutral mono">
          {reference}
        </span>
      ))}
    </div>
  );
}

function RawModelOutputDetails({ rawOutputText }: { rawOutputText: string | null }) {
  if (!rawOutputText) {
    return null;
  }

  return (
    <article className="evidence-item">
      <details>
        <summary className="muted" style={{ cursor: "pointer" }}>
          Raw model output
        </summary>
        <pre className="body-copy mono" style={{ marginBottom: 0, whiteSpace: "pre-wrap" }}>
          {rawOutputText}
        </pre>
      </details>
    </article>
  );
}

function TextList({
  items,
  emptyMessage,
}: {
  items: string[];
  emptyMessage: string;
}) {
  if (items.length === 0) {
    return <p className="empty-state">{emptyMessage}</p>;
  }

  return (
    <div className="stack-sm">
      {items.map((item) => (
        <p key={item} className="body-copy" style={{ margin: 0 }}>
          {item}
        </p>
      ))}
    </div>
  );
}

function ReviewerPerspectiveMeta({
  title,
  analysis,
}: {
  title: string;
  analysis: ReviewerPerspectiveAnalysis | null;
}) {
  if (!analysis) {
    return null;
  }

  return (
    <div className="summary-meta-card">
      <span className="meta-label">{title}</span>
      <strong>{formatSnakeCaseLabel(analysis.provisional_risk_level)}</strong>
      <span className="muted">{formatConfidence(analysis.confidence)}</span>
    </div>
  );
}

export function PullRequestIntro({ pullRequest }: { pullRequest: PullRequestDetailRow }) {
  return (
    <div className="grid" style={{ gap: 12 }}>
      <Link href="/pull-requests" className="back-link">
        Back to dashboard
      </Link>

      <header className="page-header">
        <div className="meta-row">
          <span className="mono">#{pullRequest.prNumber}</span>
          <span className={getLifecycleClass(pullRequest.state, pullRequest.mergedAt)}>
            {getLifecycleLabel(pullRequest.state, pullRequest.mergedAt)}
          </span>
          {pullRequest.isDraft ? <span className="status-pill status-neutral">Draft</span> : null}
        </div>
        <h1 style={{ margin: 0 }}>{pullRequest.title}</h1>
      </header>
    </div>
  );
}

export function PullRequestStatsSection({
  pullRequest,
  labels,
  commits,
  comments,
  reviewComments,
}: {
  pullRequest: PullRequestDetailRow;
  labels: PullRequestLabelRow[];
  commits: PullRequestCommitRow[];
  comments: PullRequestCommentRow[];
  reviewComments: PullRequestReviewCommentRow[];
}) {
  return (
    <section className="stat-grid">
      <article className="card stat-card">
        <div className="stat-label">Author</div>
        <div className="stat-value">{pullRequest.authorLogin ?? "unknown"}</div>
      </article>
      <article className="card stat-card">
        <div className="stat-label">Merged</div>
        <div className="stat-value">{formatDate(pullRequest.mergedAt, "Not merged yet")}</div>
      </article>
      <article className="card stat-card">
        <div className="stat-label">Diff Size</div>
        <div className="stat-value">
          +{pullRequest.additions} / -{pullRequest.deletions}
        </div>
      </article>
      <article className="card stat-card">
        <div className="stat-label">Labels</div>
        <div className="stat-value">{labels.length}</div>
      </article>
      <article className="card stat-card">
        <div className="stat-label">Commits</div>
        <div className="stat-value">{commits.length}</div>
      </article>
      <article className="card stat-card">
        <div className="stat-label">Discussion</div>
        <div className="stat-value">
          {comments.length} thread / {reviewComments.length} inline
        </div>
      </article>
    </section>
  );
}

export function PullRequestMetadataSection({
  pullRequest,
  labels,
}: {
  pullRequest: PullRequestDetailRow;
  labels: PullRequestLabelRow[];
}) {
  return (
    <SectionCard
      title="Pull request metadata"
      eyebrow="Observed evidence"
      className="supporting-card"
      badge={
        <a href={pullRequest.htmlUrl} target="_blank" rel="noreferrer" className="button-link">
          View on GitHub
        </a>
      }
    >
      <div className="meta-grid">
        <div className="meta-item">
          <span className="meta-label">Created</span>
          <span>{formatDateTime(pullRequest.createdAt)}</span>
        </div>
        <div className="meta-item">
          <span className="meta-label">Updated</span>
          <span>{formatDateTime(pullRequest.updatedAt)}</span>
        </div>
        <div className="meta-item">
          <span className="meta-label">Changed files</span>
          <span>{pullRequest.changedFilesCount}</span>
        </div>
        <div className="meta-item">
          <span className="meta-label">State</span>
          <span>{getLifecycleLabel(pullRequest.state, pullRequest.mergedAt)}</span>
        </div>
      </div>

      <div className="evidence-item">
        <h3 style={{ marginTop: 0 }}>Description</h3>
        <p className="body-copy">{pullRequest.body?.trim() || "No PR description was stored for this pull request."}</p>
      </div>

      <div className="evidence-item">
        <h3 style={{ marginTop: 0 }}>Labels</h3>
        {labels.length === 0 ? (
          <p className="empty-state">No labels were stored for this PR.</p>
        ) : (
          <div className="meta-row">
            {labels.map((label) => (
              <span key={label.id} className="status-pill status-neutral" style={getLabelStyle(label.labelColor)}>
                {label.labelName}
              </span>
            ))}
          </div>
        )}
      </div>
    </SectionCard>
  );
}

export function ChangedFilesSection({ files }: { files: PullRequestFileRow[] }) {
  return (
    <SectionCard
      title="Changed files"
      eyebrow="Observed evidence"
      className="supporting-card"
      badge={<span className="badge">{files.length}</span>}
    >
      {files.length === 0 ? (
        <p className="empty-state">No file records were stored for this PR.</p>
      ) : (
        <div className="stack-sm">
          {files.map((file) => (
            <article key={file.filename} className="evidence-item">
              <div className="row-heading">
                <strong className="file-path">{file.filename}</strong>
                <span className="status-pill status-neutral">{file.status}</span>
              </div>
              <div className="diff-stats">
                <span className="positive">+{file.additions}</span>
                <span className="negative">-{file.deletions}</span>
                <span className="muted">{file.changes} total changes</span>
              </div>
            </article>
          ))}
        </div>
      )}
    </SectionCard>
  );
}

export function AiFinalSynthesisSection({
  latestRiskReport,
  finalRiskReport,
  step,
  analysis,
  signals,
  repoMemorySummary,
  changeIntentAnalysis,
  discussionAnalysis,
  failureModeAnalysis,
  rolloutAdvisorAnalysis,
  conservativeReviewerAnalysis,
  optimisticReviewerAnalysis,
}: {
  latestRiskReport: RiskReportRow | null;
  finalRiskReport: FinalRiskReport | null;
  step: InvestigatorStepOutputRow | null;
  analysis: FinalSynthesisAnalysis | null;
  signals: PullRequestSignalRow[];
  repoMemorySummary: RepoMemorySummary | null;
  changeIntentAnalysis: ChangeIntentAnalysis | null;
  discussionAnalysis: DiscussionAnalysis | null;
  failureModeAnalysis: FailureModeAnalysis | null;
  rolloutAdvisorAnalysis: RolloutAdvisorAnalysis | null;
  conservativeReviewerAnalysis: ReviewerPerspectiveAnalysis | null;
  optimisticReviewerAnalysis: ReviewerPerspectiveAnalysis | null;
}) {
  const ciStatus = getSignalDisplayValue(signals, "ci_status");
  const riskyPathTouched = getSignalDisplayValue(signals, "risky_path_touched");
  const testsChanged = getSignalDisplayValue(signals, "tests_changed");

  return (
    <SectionCard
      title="Final AI synthesis"
      eyebrow="AI synthesis"
      className="summary-card"
      badge={<span className="badge">{analysis ? formatConfidence(analysis.confidence) : "pending"}</span>}
    >
      {!step || !analysis ? (
        <p className="empty-state">No final synthesis result was stored for this PR yet.</p>
      ) : (
        <div className="grid" style={{ gap: 16 }}>
          {latestRiskReport && finalRiskReport ? (
            <article className="evidence-item">
              <div className="row-heading">
                <div className="grid" style={{ gap: 6 }}>
                  <strong>Deterministic policy overlay</strong>
                  <span className="muted">
                    {formatDateTime(latestRiskReport.analyzedAt)} · {latestRiskReport.reportVersion}
                  </span>
                </div>
                <div className="meta-row">
                  <span className="status-pill status-neutral">
                    Band: {formatSnakeCaseLabel(finalRiskReport.deterministic_risk_band)}
                  </span>
                  <span className="status-pill status-neutral">Score: {finalRiskReport.score}/100</span>
                  <span className="status-pill status-neutral">
                    Confidence: {formatConfidence(finalRiskReport.confidence)}
                  </span>
                </div>
              </div>
              <p className="body-copy">{finalRiskReport.summary}</p>

              <div className="grid" style={{ gap: 12 }}>
                <div>
                  <h3 style={{ marginTop: 0 }}>Policy flags</h3>
                  <div className="stack-sm">
                    {finalRiskReport.policy_flags.map((flag) => (
                      <article key={flag.key} className="evidence-item">
                        <div className="row-heading">
                          <strong>{formatSnakeCaseLabel(flag.key)}</strong>
                          <span className={`status-pill ${flag.value ? "status-open" : "status-neutral"}`}>
                            {flag.value ? "true" : "false"}
                          </span>
                        </div>
                        <p className="body-copy" style={{ marginBottom: 8 }}>
                          {flag.reason}
                        </p>
                        {flag.evidence_refs.length > 0 ? <EvidenceRefs references={flag.evidence_refs} /> : null}
                      </article>
                    ))}
                  </div>
                </div>

                <div>
                  <h3 style={{ marginTop: 0 }}>Score breakdown</h3>
                  <div className="stack-sm">
                    {finalRiskReport.score_breakdown.map((item) => (
                      <article key={`${item.label}-${item.delta}`} className="evidence-item">
                        <div className="row-heading">
                          <strong>{item.label}</strong>
                          <span className="status-pill status-neutral">{formatSignedDelta(item.delta)}</span>
                        </div>
                        <p className="body-copy" style={{ marginBottom: 8 }}>
                          {item.reason}
                        </p>
                        <EvidenceRefs references={item.evidence_refs} />
                      </article>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid" style={{ gap: 12 }}>
                <article className="evidence-item">
                  <h3 style={{ marginTop: 0 }}>Overlay reasons</h3>
                  <TextList items={finalRiskReport.top_reasons} emptyMessage="No overlay reasons were stored." />
                </article>

                <article className="evidence-item">
                  <h3 style={{ marginTop: 0 }}>Overlay checks</h3>
                  <TextList
                    items={finalRiskReport.recommended_human_checks}
                    emptyMessage="No deterministic human checks were stored."
                  />
                </article>
              </div>

              <article className="evidence-item">
                <h3 style={{ marginTop: 0 }}>Overlay evidence</h3>
                <EvidenceRefs references={finalRiskReport.evidence_refs} />
              </article>
            </article>
          ) : null}

          <article className="summary-hero">
            <div className="summary-hero-copy">
              <span className="summary-hero-label">AI-generated conclusion</span>
              <div className="grid" style={{ gap: 8 }}>
                <h3 style={{ margin: 0 }}>This summary is synthesized from:</h3>
                <ul className="summary-bullet-list">
                  <li>Stored evidence</li>
                  <li>Deterministic signals</li>
                  <li>Repo memory</li>
                  <li>Prior agent outputs</li>
                </ul>
              </div>
              <div className="meta-row">
                {ciStatus ? <span className="status-pill status-neutral">CI: {ciStatus}</span> : null}
                {testsChanged ? <span className="status-pill status-neutral">Tests changed: {testsChanged}</span> : null}
                {riskyPathTouched ? <span className="status-pill status-neutral">Risky path: {riskyPathTouched}</span> : null}
                {repoMemorySummary ? (
                  <span className="status-pill status-neutral">
                    Sensitive areas: {repoMemorySummary.touchesSensitiveAreas ? "yes" : "no"}
                  </span>
                ) : null}
              </div>
            </div>
            <div className="summary-hero-metrics">
              <div className="summary-metric">
                <span className="meta-label">Final risk level</span>
                <strong>{formatSnakeCaseLabel(analysis.final_risk_level)}</strong>
              </div>
              <div className="summary-metric">
                <span className="meta-label">Confidence</span>
                <strong>{formatConfidence(analysis.confidence)}</strong>
              </div>
              <ReviewerPerspectiveMeta title="Conservative view" analysis={conservativeReviewerAnalysis} />
              <ReviewerPerspectiveMeta title="Optimistic view" analysis={optimisticReviewerAnalysis} />
            </div>
          </article>

          <article className="evidence-item">
            <div className="row-heading">
              <div className="grid" style={{ gap: 6 }}>
                <strong>Main AI synthesis output</strong>
                <span className="muted">
                  {formatDateTime(step.analyzedAt)} · {step.providerName ?? "unknown provider"} · {step.modelName ?? "unknown model"}
                </span>
              </div>
              <div className="meta-row">
                {changeIntentAnalysis ? (
                  <span className="status-pill status-neutral">
                    Intent: {formatSnakeCaseLabel(changeIntentAnalysis.change_type)}
                  </span>
                ) : null}
                {discussionAnalysis ? (
                  <span className="status-pill status-neutral">
                    Discussion: {formatSnakeCaseLabel(discussionAnalysis.concern_level)}
                  </span>
                ) : null}
                {failureModeAnalysis ? (
                  <span className="status-pill status-neutral">
                    Failure risk: {formatSnakeCaseLabel(failureModeAnalysis.overall_failure_risk)}
                  </span>
                ) : null}
                {rolloutAdvisorAnalysis ? (
                  <span className="status-pill status-neutral">
                    Rollout: {formatSnakeCaseLabel(rolloutAdvisorAnalysis.recommended_rollout)}
                  </span>
                ) : null}
              </div>
            </div>
          </article>

          <article className="evidence-item">
            <h3 style={{ marginTop: 0 }}>Top reasons</h3>
            <TextList items={analysis.top_reasons} emptyMessage="No top reasons were stored." />
          </article>

          <article className="evidence-item">
            <h3 style={{ marginTop: 0 }}>Reviewer agreements</h3>
            <TextList items={analysis.agreements} emptyMessage="No strong reviewer agreements were stored." />
          </article>

          <article className="evidence-item">
            <h3 style={{ marginTop: 0 }}>Reviewer disagreements</h3>
            <TextList items={analysis.disagreements} emptyMessage="No meaningful reviewer disagreements were stored." />
          </article>

          <article className="evidence-item">
            <h3 style={{ marginTop: 0 }}>Key uncertainties</h3>
            <TextList items={analysis.key_uncertainties} emptyMessage="No major unresolved uncertainties were stored." />
          </article>

          <article className="evidence-item">
            <h3 style={{ marginTop: 0 }}>Recommended human checks</h3>
            <TextList
              items={analysis.recommended_human_checks}
              emptyMessage="No extra human checks were recommended by the final synthesis."
            />
          </article>

          <article className="evidence-item">
            <h3 style={{ marginTop: 0 }}>Grounding evidence</h3>
            <EvidenceRefs references={analysis.evidence_refs} />
          </article>

          <RawModelOutputDetails rawOutputText={step.rawOutputText} />
        </div>
      )}
    </SectionCard>
  );
}

export function AiChangeIntentSection({
  step,
  analysis,
}: {
  step: InvestigatorStepOutputRow | null;
  analysis: ChangeIntentAnalysis | null;
}) {
  return (
    <SectionCard
      title="Change Intent Analyzer"
      eyebrow="AI agent output"
      className="agent-card"
      badge={<span className="badge">{analysis ? formatConfidence(analysis.confidence) : "pending"}</span>}
    >
      {!step || !analysis ? (
        <p className="empty-state">No Change Intent Analyzer result was stored for this PR yet.</p>
      ) : (
        <div className="grid" style={{ gap: 12 }}>
          <article className="evidence-item">
            <div className="row-heading">
              <div className="grid" style={{ gap: 6 }}>
                <strong>{analysis.change_summary}</strong>
                <span className="muted">
                  {formatDateTime(step.analyzedAt)} · {step.providerName ?? "unknown provider"} · {step.modelName ?? "unknown model"}
                </span>
              </div>
              <div className="meta-row">
                <span className="status-pill status-neutral">{formatSnakeCaseLabel(analysis.change_type)}</span>
                <span className="status-pill status-neutral">
                  Blast radius: {formatSnakeCaseLabel(analysis.likely_blast_radius)}
                </span>
              </div>
            </div>
            <p className="body-copy">{analysis.reasoning}</p>
          </article>

          <article className="evidence-item">
            <h3 style={{ marginTop: 0 }}>Subsystems</h3>
            <div className="meta-row">
              {analysis.subsystems.map((subsystem) => (
                <span key={subsystem} className="status-pill status-neutral">
                  {subsystem}
                </span>
              ))}
            </div>
          </article>

          <article className="evidence-item">
            <h3 style={{ marginTop: 0 }}>Grounding evidence</h3>
            <EvidenceRefs references={analysis.evidence_refs} />
          </article>

          <RawModelOutputDetails rawOutputText={step.rawOutputText} />
        </div>
      )}
    </SectionCard>
  );
}

export function AiDiscussionSection({
  step,
  analysis,
  reviews,
  comments,
  reviewComments,
  signals,
}: {
  step: InvestigatorStepOutputRow | null;
  analysis: DiscussionAnalysis | null;
  reviews: PullRequestReviewRow[];
  comments: PullRequestCommentRow[];
  reviewComments: PullRequestReviewCommentRow[];
  signals: PullRequestSignalRow[];
}) {
  const ciStatus = getSignalDisplayValue(signals, "ci_status");

  return (
    <SectionCard
      title="Discussion Analyzer"
      eyebrow="AI agent output"
      className="agent-card"
      badge={<span className="badge">{analysis ? formatConfidence(analysis.confidence) : "pending"}</span>}
    >
      {!step || !analysis ? (
        <p className="empty-state">No Discussion Analyzer result was stored for this PR yet.</p>
      ) : (
        <div className="grid" style={{ gap: 12 }}>
          <article className="evidence-item">
            <div className="row-heading">
              <div className="grid" style={{ gap: 6 }}>
                <strong>{analysis.reasoning}</strong>
                <span className="muted">
                  {formatDateTime(step.analyzedAt)} · {step.providerName ?? "unknown provider"} · {step.modelName ?? "unknown model"}
                </span>
              </div>
              <div className="meta-row">
                <span className="status-pill status-neutral">Concern: {formatSnakeCaseLabel(analysis.concern_level)}</span>
                <span className="status-pill status-neutral">{reviews.length} reviews</span>
                <span className="status-pill status-neutral">{comments.length} thread</span>
                <span className="status-pill status-neutral">{reviewComments.length} inline</span>
                {ciStatus ? <span className="status-pill status-neutral">CI: {ciStatus}</span> : null}
              </div>
            </div>
          </article>

          <article className="evidence-item">
            <h3 style={{ marginTop: 0 }}>Themes</h3>
            {analysis.themes.length === 0 ? (
              <p className="empty-state">No strong discussion themes were observed in the stored comments.</p>
            ) : (
              <div className="meta-row">
                {analysis.themes.map((theme) => (
                  <span key={theme} className="status-pill status-neutral">
                    {theme}
                  </span>
                ))}
              </div>
            )}
          </article>

          <article className="evidence-item">
            <h3 style={{ marginTop: 0 }}>Unresolved questions</h3>
            <TextList
              items={analysis.unresolved_questions}
              emptyMessage="No unresolved release-risk-relevant questions were identified from the stored discussion."
            />
          </article>

          <article className="evidence-item">
            <h3 style={{ marginTop: 0 }}>Reviewer concerns</h3>
            <TextList
              items={analysis.reviewer_concerns}
              emptyMessage="No explicit reviewer concerns were identified from the stored discussion."
            />
          </article>

          <article className="evidence-item">
            <h3 style={{ marginTop: 0 }}>Requested follow-ups</h3>
            <TextList
              items={analysis.requested_followups}
              emptyMessage="No concrete follow-up actions were called out in the stored discussion."
            />
          </article>

          <article className="evidence-item">
            <h3 style={{ marginTop: 0 }}>Grounding evidence</h3>
            <EvidenceRefs references={analysis.evidence_refs} />
          </article>

          <RawModelOutputDetails rawOutputText={step.rawOutputText} />
        </div>
      )}
    </SectionCard>
  );
}

export function DeterministicSignalsSection({ signals }: { signals: PullRequestSignalRow[] }) {
  return (
    <SectionCard
      title="Deterministic signals"
      eyebrow="Deterministic analysis"
      className="signals-card"
      badge={<span className="badge">{signals.length}</span>}
    >
      {signals.length === 0 ? (
        <p className="empty-state">No deterministic signals were stored for this PR yet.</p>
      ) : (
        <div className="grid" style={{ gap: 12 }}>
          <p className="body-copy muted">
            These values are computed deterministically from stored evidence. They are not model output.
          </p>
          <div className="signals-table-wrap">
            <table className="signals-table">
              <thead>
                <tr>
                  <th>Signal</th>
                  <th>Value</th>
                  <th>Evidence summary</th>
                </tr>
              </thead>
              <tbody>
                {signals.map((signal) => {
                  const parsedEvidence = parseSignalEvidence(signal.evidenceJson);

                  return (
                    <tr key={signal.id}>
                      <td>
                        <div className="grid" style={{ gap: 4 }}>
                          <strong>{formatSignalKey(signal.signalKey)}</strong>
                          <span className="mono muted">{signal.signalKey}</span>
                        </div>
                      </td>
                      <td>
                        <span className="status-pill status-neutral">{formatSignalValue(signal)}</span>
                      </td>
                      <td>
                        <div className="grid" style={{ gap: 8 }}>
                          <span className="muted">{summarizeSignalEvidence(signal.evidenceJson) ?? "No supporting evidence stored."}</span>
                          {parsedEvidence ? (
                            <details>
                              <summary className="muted" style={{ cursor: "pointer" }}>
                                Full evidence
                              </summary>
                              <pre className="body-copy mono" style={{ marginBottom: 0, whiteSpace: "pre-wrap" }}>
                                {typeof parsedEvidence === "string" ? parsedEvidence : JSON.stringify(parsedEvidence, null, 2)}
                              </pre>
                            </details>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </SectionCard>
  );
}

export function AiFailureModesSection({
  step,
  analysis,
  files,
  signals,
  repoMemorySummary,
}: {
  step: InvestigatorStepOutputRow | null;
  analysis: FailureModeAnalysis | null;
  files: PullRequestFileRow[];
  signals: PullRequestSignalRow[];
  repoMemorySummary: RepoMemorySummary | null;
}) {
  const ciStatus = getSignalDisplayValue(signals, "ci_status");
  const testsChanged = getSignalDisplayValue(signals, "tests_changed");
  const sourceChangedWithoutTests = getSignalDisplayValue(signals, "source_changed_without_tests");
  const riskyPathTouched = getSignalDisplayValue(signals, "risky_path_touched");

  return (
    <SectionCard
      title="Failure Mode Generator"
      eyebrow="AI agent output"
      className="agent-card"
      badge={<span className="badge">{analysis ? formatConfidence(analysis.confidence) : "pending"}</span>}
    >
      {!step || !analysis ? (
        <p className="empty-state">No Failure Mode Generator result was stored for this PR yet.</p>
      ) : (
        <div className="grid" style={{ gap: 12 }}>
          <article className="evidence-item">
            <div className="row-heading">
              <div className="grid" style={{ gap: 6 }}>
                <strong>{analysis.reasoning}</strong>
                <span className="muted">
                  {formatDateTime(step.analyzedAt)} · {step.providerName ?? "unknown provider"} · {step.modelName ?? "unknown model"}
                </span>
              </div>
              <span className="status-pill status-neutral">
                Overall risk: {formatSnakeCaseLabel(analysis.overall_failure_risk)}
              </span>
            </div>
            <div className="meta-row">
              <span className="status-pill status-neutral">{files.length} files changed</span>
              {ciStatus ? <span className="status-pill status-neutral">CI: {ciStatus}</span> : null}
              {testsChanged ? <span className="status-pill status-neutral">Tests changed: {testsChanged}</span> : null}
              {sourceChangedWithoutTests ? (
                <span className="status-pill status-neutral">Source w/o tests: {sourceChangedWithoutTests}</span>
              ) : null}
              {riskyPathTouched ? <span className="status-pill status-neutral">Risky path: {riskyPathTouched}</span> : null}
              {repoMemorySummary ? (
                <span className="status-pill status-neutral">
                  Sensitive areas: {repoMemorySummary.touchesSensitiveAreas ? "yes" : "no"}
                </span>
              ) : null}
            </div>
          </article>

          <article className="evidence-item">
            <h3 style={{ marginTop: 0 }}>Grounding evidence</h3>
            <EvidenceRefs references={analysis.evidence_refs} />
          </article>

          <article className="evidence-item">
            <h3 style={{ marginTop: 0 }}>Failure hypotheses</h3>
            {analysis.failure_modes.length === 0 ? (
              <p className="empty-state">No concrete pre-merge failure hypotheses were identified from the stored evidence.</p>
            ) : (
              <div className="stack-sm">
                {analysis.failure_modes.map((failureMode) => (
                  <article key={failureMode.title} className="evidence-item">
                    <div className="row-heading">
                      <div className="grid" style={{ gap: 6 }}>
                        <strong>{failureMode.title}</strong>
                        <span className="muted">
                          Impact {formatSnakeCaseLabel(failureMode.impact)} · Likelihood {formatSnakeCaseLabel(failureMode.likelihood)}
                        </span>
                      </div>
                    </div>
                    <p className="body-copy">{failureMode.description}</p>
                    <p className="body-copy">
                      <strong>Recommended check:</strong> {failureMode.recommended_check}
                    </p>
                    <div className="meta-row">
                      {failureMode.evidence_refs.map((reference) => (
                        <span key={`${failureMode.title}:${reference}`} className="status-pill status-neutral mono">
                          {reference}
                        </span>
                      ))}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </article>

          <RawModelOutputDetails rawOutputText={step.rawOutputText} />
        </div>
      )}
    </SectionCard>
  );
}

export function AiRolloutAdvisorSection({
  step,
  analysis,
  files,
  signals,
  discussionAnalysis,
  failureModeAnalysis,
}: {
  step: InvestigatorStepOutputRow | null;
  analysis: RolloutAdvisorAnalysis | null;
  files: PullRequestFileRow[];
  signals: PullRequestSignalRow[];
  discussionAnalysis: DiscussionAnalysis | null;
  failureModeAnalysis: FailureModeAnalysis | null;
}) {
  const ciStatus = getSignalDisplayValue(signals, "ci_status");
  const testsChanged = getSignalDisplayValue(signals, "tests_changed");
  const sourceChangedWithoutTests = getSignalDisplayValue(signals, "source_changed_without_tests");
  const riskyPathTouched = getSignalDisplayValue(signals, "risky_path_touched");

  return (
    <SectionCard
      title="Rollout Advisor"
      eyebrow="AI agent output"
      className="agent-card"
      badge={<span className="badge">{analysis ? formatConfidence(analysis.confidence) : "pending"}</span>}
    >
      {!step || !analysis ? (
        <p className="empty-state">No Rollout Advisor result was stored for this PR yet.</p>
      ) : (
        <div className="grid" style={{ gap: 12 }}>
          <article className="evidence-item">
            <div className="row-heading">
              <div className="grid" style={{ gap: 6 }}>
                <strong>{analysis.reasoning}</strong>
                <span className="muted">
                  {formatDateTime(step.analyzedAt)} · {step.providerName ?? "unknown provider"} · {step.modelName ?? "unknown model"}
                </span>
              </div>
              <div className="meta-row">
                <span className="status-pill status-neutral">
                  Rollout: {formatSnakeCaseLabel(analysis.recommended_rollout)}
                </span>
                <span className="status-pill status-neutral">
                  Rollback: {formatSnakeCaseLabel(analysis.rollback_complexity)}
                </span>
                <span className="status-pill status-neutral">
                  Extra validation: {analysis.extra_validation_required ? "required" : "not required"}
                </span>
              </div>
            </div>
            <div className="meta-row">
              <span className="status-pill status-neutral">{files.length} files changed</span>
              {ciStatus ? <span className="status-pill status-neutral">CI: {ciStatus}</span> : null}
              {testsChanged ? <span className="status-pill status-neutral">Tests changed: {testsChanged}</span> : null}
              {sourceChangedWithoutTests ? (
                <span className="status-pill status-neutral">Source w/o tests: {sourceChangedWithoutTests}</span>
              ) : null}
              {riskyPathTouched ? <span className="status-pill status-neutral">Risky path: {riskyPathTouched}</span> : null}
              {discussionAnalysis ? (
                <span className="status-pill status-neutral">
                  Discussion: {formatSnakeCaseLabel(discussionAnalysis.concern_level)}
                </span>
              ) : null}
              {failureModeAnalysis ? (
                <span className="status-pill status-neutral">
                  Failure risk: {formatSnakeCaseLabel(failureModeAnalysis.overall_failure_risk)}
                </span>
              ) : null}
            </div>
          </article>

          <article className="evidence-item">
            <h3 style={{ marginTop: 0 }}>Release cautions</h3>
            <TextList
              items={analysis.release_cautions}
              emptyMessage="No extra release cautions were called out from the stored evidence."
            />
          </article>

          <article className="evidence-item">
            <h3 style={{ marginTop: 0 }}>Pre-merge checks</h3>
            <TextList
              items={analysis.pre_merge_checks}
              emptyMessage="No extra pre-merge checks were recommended from the stored evidence."
            />
          </article>

          <article className="evidence-item">
            <h3 style={{ marginTop: 0 }}>Grounding evidence</h3>
            <EvidenceRefs references={analysis.evidence_refs} />
          </article>

          <RawModelOutputDetails rawOutputText={step.rawOutputText} />
        </div>
      )}
    </SectionCard>
  );
}

export function RepoMemorySection({ repoMemorySummary }: { repoMemorySummary: RepoMemorySummary | null }) {
  return (
    <SectionCard
      title="Repo memory"
      eyebrow="Repository-derived context"
      className="repo-memory-card"
      badge={<span className="badge">{repoMemorySummary ? repoMemorySummary.similarPullRequests.length : 0}</span>}
    >
      {!repoMemorySummary ? (
        <p className="empty-state">No repo memory summary was stored for this PR yet.</p>
      ) : (
        <div className="grid" style={{ gap: 16 }}>
          <article className="evidence-item">
            <p className="body-copy">
              This section is built from historical repository patterns and stored PR history. It is repository-derived context, not model inference.
            </p>
          </article>
          <article className="evidence-item">
            <h3 style={{ marginTop: 0 }}>Historically sensitive areas</h3>
            <p className="body-copy">
              {repoMemorySummary.touchesSensitiveAreas
                ? "This PR touches areas that appear repeatedly in likely historical bugfix PRs."
                : "This PR does not currently match any stored historically sensitive paths."}
            </p>
            {repoMemorySummary.matchedSensitivePaths.length === 0 ? (
              <p className="empty-state">No sensitive file or directory matches were found.</p>
            ) : (
              <div className="stack-sm">
                {repoMemorySummary.matchedSensitivePaths.map((pathMemory) => (
                  <article key={`${pathMemory.pathType}:${pathMemory.path}`} className="evidence-item">
                    <div className="row-heading">
                      <div className="grid" style={{ gap: 6 }}>
                        <strong className="file-path">{pathMemory.path}</strong>
                        <span className="muted">
                          {pathMemory.pathType} · seen in {pathMemory.bugfixCount} likely bugfix PRs
                        </span>
                      </div>
                      <span className="status-pill status-neutral">{pathMemory.pathType}</span>
                    </div>
                    {pathMemory.examplePullRequests.length > 0 ? (
                      <p className="body-copy">Examples: {pathMemory.examplePullRequests.join(", ")}</p>
                    ) : null}
                  </article>
                ))}
              </div>
            )}
          </article>

          <article className="evidence-item">
            <h3 style={{ marginTop: 0 }}>Similar historical PRs</h3>
            {repoMemorySummary.similarPullRequests.length === 0 ? (
              <p className="empty-state">No similar historical PRs were stored for this PR.</p>
            ) : (
              <div className="stack-sm">
                {repoMemorySummary.similarPullRequests.map((similarPullRequest) => (
                  <article key={similarPullRequest.prNumber} className="evidence-item">
                    <div className="row-heading">
                      <div className="grid" style={{ gap: 6 }}>
                        <Link href={`/pull-requests/${similarPullRequest.prNumber}`} className="back-link">
                          #{similarPullRequest.prNumber} {similarPullRequest.title}
                        </Link>
                        <span className="muted">Similarity score {similarPullRequest.similarityScore}</span>
                      </div>
                      {similarPullRequest.isBugfixCandidate ? (
                        <span className="status-pill status-neutral">likely bugfix</span>
                      ) : null}
                    </div>
                    <p className="body-copy">{similarPullRequest.reasons.join(" · ")}</p>
                  </article>
                ))}
              </div>
            )}
          </article>
        </div>
      )}
    </SectionCard>
  );
}

export function CommitsSection({ commits }: { commits: PullRequestCommitRow[] }) {
  return (
    <SectionCard
      title="Commits"
      eyebrow="Observed evidence"
      className="supporting-card"
      badge={<span className="badge">{commits.length}</span>}
    >
      {commits.length === 0 ? (
        <p className="empty-state">No commit records were stored for this PR.</p>
      ) : (
        <div className="stack-sm">
          {commits.map((commit) => (
            <article key={commit.id} className="evidence-item">
              <div className="row-heading">
                <div className="grid" style={{ gap: 6 }}>
                  <strong>{commit.commitHeadline}</strong>
                  <div className="meta-row">
                    <span className="mono">{formatShortSha(commit.githubCommitSha)}</span>
                    <span>{commit.authorLogin ?? "unknown author"}</span>
                    <span>{formatDateTime(commit.committedAt, "Commit time unavailable")}</span>
                  </div>
                </div>
              </div>
              {commit.commitMessageFull.trim() !== commit.commitHeadline.trim() ? (
                <p className="body-copy">{commit.commitMessageFull.trim()}</p>
              ) : null}
            </article>
          ))}
        </div>
      )}
    </SectionCard>
  );
}

export function ReviewsSection({ reviews }: { reviews: PullRequestReviewRow[] }) {
  return (
    <SectionCard
      title="Reviews"
      eyebrow="Observed evidence"
      className="supporting-card"
      badge={<span className="badge">{reviews.length}</span>}
    >
      {reviews.length === 0 ? (
        <p className="empty-state">No reviews were stored for this PR.</p>
      ) : (
        <details className="collapsible-block">
          <summary className="collapsible-summary">
            <span>Show stored reviews</span>
            <span className="muted">{reviews.length} items</span>
          </summary>
          <div className="stack-sm collapsible-content">
            {reviews.map((review) => (
              <article key={review.githubReviewId} className="evidence-item">
                <div className="row-heading">
                  <div className="grid" style={{ gap: 6 }}>
                    <strong>{review.reviewerLogin ?? "unknown reviewer"}</strong>
                    <span className="muted">{formatDateTime(review.submittedAt, "Submission time unavailable")}</span>
                  </div>
                  <span className="status-pill status-neutral">{review.state}</span>
                </div>
                <p className="body-copy">{review.body?.trim() || "No review body was stored for this review."}</p>
              </article>
            ))}
          </div>
        </details>
      )}
    </SectionCard>
  );
}

export function InlineReviewCommentsSection({ reviewComments }: { reviewComments: PullRequestReviewCommentRow[] }) {
  return (
    <SectionCard
      title="Inline review comments"
      eyebrow="Observed evidence"
      className="supporting-card"
      badge={<span className="badge">{reviewComments.length}</span>}
    >
      {reviewComments.length === 0 ? (
        <p className="empty-state">No inline review comments were stored for this PR.</p>
      ) : (
        <div className="stack-sm">
          {reviewComments.map((comment) => {
            const commentLocation = formatInlineCommentLocation(comment);

            return (
              <article key={comment.id} className="evidence-item">
                <div className="row-heading">
                  <div className="grid" style={{ gap: 6 }}>
                    <strong>{comment.authorLogin ?? "unknown commenter"}</strong>
                    <div className="meta-row">
                      <span>{formatDateTime(comment.createdAt)}</span>
                      {commentLocation ? <span>{commentLocation}</span> : null}
                      {comment.reviewId !== null ? <span>Review #{comment.reviewId}</span> : null}
                      {comment.inReplyToId !== null ? <span>Reply to #{comment.inReplyToId}</span> : null}
                    </div>
                  </div>
                  <span className="status-pill status-neutral">inline</span>
                </div>
                <p className="body-copy">{comment.body.trim() || "Review comment body was empty."}</p>
                {comment.htmlUrl ? (
                  <a href={comment.htmlUrl} target="_blank" rel="noreferrer" className="button-link">
                    Open on GitHub
                  </a>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </SectionCard>
  );
}

export function ThreadCommentsSection({ comments }: { comments: PullRequestCommentRow[] }) {
  return (
    <SectionCard
      title="Thread comments"
      eyebrow="Observed evidence"
      className="supporting-card"
      badge={<span className="badge">{comments.length}</span>}
    >
      {comments.length === 0 ? (
        <p className="empty-state">No discussion comments were stored for this PR.</p>
      ) : (
        <details className="collapsible-block">
          <summary className="collapsible-summary">
            <span>Show stored thread comments</span>
            <span className="muted">{comments.length} items</span>
          </summary>
          <div className="stack-sm collapsible-content">
            {comments.map((comment) => (
              <article key={comment.githubCommentId} className="evidence-item">
                <div className="row-heading">
                  <strong>{comment.authorLogin ?? "unknown commenter"}</strong>
                  <span className="muted">{formatDateTime(comment.createdAt)}</span>
                </div>
                <p className="body-copy">{comment.body.trim() || "Comment body was empty."}</p>
              </article>
            ))}
          </div>
        </details>
      )}
    </SectionCard>
  );
}

export function ChecksSection({ checks }: { checks: PullRequestCheckRow[] }) {
  return (
    <SectionCard
      title="Checks"
      eyebrow="Observed evidence"
      className="supporting-card"
      badge={<span className="badge">{checks.length}</span>}
    >
      {checks.length === 0 ? (
        <p className="empty-state">No check runs were stored for this PR.</p>
      ) : (
        <details className="collapsible-block">
          <summary className="collapsible-summary">
            <span>Show stored checks</span>
            <span className="muted">{checks.length} items</span>
          </summary>
          <div className="stack-sm collapsible-content">
            {checks.map((check) => (
              <article key={check.id} className="evidence-item">
                <div className="row-heading">
                  <div className="grid" style={{ gap: 6 }}>
                    <strong>{check.name}</strong>
                    <span className="muted">
                      Started {formatDateTime(check.startedAt, "Unknown")} · Completed {formatDateTime(check.completedAt, "Unknown")}
                    </span>
                  </div>
                  <span className="status-pill status-neutral">{formatCheckOutcome(check.status, check.conclusion)}</span>
                </div>
                {check.detailsUrl ? (
                  <a href={check.detailsUrl} target="_blank" rel="noreferrer" className="button-link">
                    Open check details
                  </a>
                ) : null}
              </article>
            ))}
          </div>
        </details>
      )}
    </SectionCard>
  );
}
