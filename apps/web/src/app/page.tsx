const showcaseSections = [
  {
    title: "Normalized Evidence",
    body: "GitHub PR metadata, files, reviews, thread comments, inline discussion, checks, commits, and labels are stored in D1 before any AI step runs.",
  },
  {
    title: "Multi-Step Investigation",
    body: "The workflow analyzes change intent, discussion, failure modes, rollout posture, and reviewer disagreement before producing a final synthesis.",
  },
  {
    title: "Deterministic Guardrails",
    body: "Signals, repo memory, and a final policy overlay keep the outcome grounded, queryable, and more explainable than a one-shot model summary.",
  },
];

const dashboardSections = [
  "Final AI synthesis and deterministic policy overlay",
  "Agent outputs for change intent, discussion, failure modes, and rollout advice",
  "Deterministic signals and repository memory",
  "Observed evidence from PR metadata, files, reviews, comments, and checks",
];

export default function HomePage() {
  return (
    <main className="grid home-page" style={{ gap: 18 }}>
      <section className="card summary-card grid" style={{ gap: 14 }}>
        <div className="page-header">
          <div className="meta-row">
            <span className="badge">Read-only shadow analysis</span>
            <span className="badge">Target repo: fastapi/fastapi</span>
          </div>
          <div className="grid" style={{ gap: 10 }}>
            <div className="kicker">AI Release Risk Reviewer</div>
            <h1 className="home-hero-title">
              <span className="home-hero-accent">AI drives the investigation.</span> Deterministic logic keeps it grounded.
            </h1>
            <p className="lead muted" style={{ margin: 0, maxWidth: 880 }}>
              This showcase ingests GitHub evidence, derives deterministic signals, runs a multi-step AI investigation,
              and publishes a read-only dashboard with explainable conclusions, repo memory, and policy guardrails.
            </p>
          </div>
        </div>

        <div className="summary-hero">
          <div className="summary-hero-copy">
            <span className="summary-hero-label">Main idea of the showcase</span>
            <p className="body-copy" style={{ margin: 0 }}>
              Not an LLM wrapped around GitHub. The system builds a normalized evidence store first, then uses AI to
              investigate engineering risk over that stored evidence instead of guessing from raw repository pages.
            </p>
            <ul className="summary-bullet-list">
              <li>AI drives interpretation and prioritization.</li>
              <li>Deterministic logic anchors evidence, memory, and policy scoring.</li>
              <li>The deployed dashboard stays read-only and serves precomputed results.</li>
            </ul>
          </div>

          <div className="summary-hero-metrics">
            <div className="summary-metric">
              <span className="meta-label">Workflow shape</span>
              <strong>Evidence -&gt; agents -&gt; synthesis -&gt; policy overlay</strong>
            </div>
            <div className="summary-metric">
              <span className="meta-label">Analysis mode</span>
              <strong>Local Ollama, local D1, public Cloudflare dashboard</strong>
            </div>
            <div className="summary-metric">
              <span className="meta-label">Scope</span>
              <strong>Read-only shadow analysis for release risk</strong>
            </div>
          </div>
        </div>

        <div className="action-row">
          <a href="/pull-requests" className="button-link">
            Open dashboard
          </a>
          <a href="/health" className="button-link button-link-muted">
            Check runtime health
          </a>
        </div>
      </section>

      <section className="stat-grid dashboard-stat-grid">
        <article className="card stat-card">
          <div className="stat-label">Stored evidence</div>
          <div className="stat-value">PR metadata, files, comments, checks, commits</div>
        </article>
        <article className="card stat-card">
          <div className="stat-label">AI workflow</div>
          <div className="stat-value">7 investigator passes plus final synthesis</div>
        </article>
        <article className="card stat-card">
          <div className="stat-label">Final output</div>
          <div className="stat-value">AI conclusion with deterministic policy overlay</div>
        </article>
      </section>

      <section className="grid grid-2">
        {showcaseSections.map((section) => (
          <article key={section.title} className="card stat-card">
            <h2 style={{ margin: 0 }}>{section.title}</h2>
            <p className="muted home-card-copy">{section.body}</p>
          </article>
        ))}
      </section>

      <section className="card grid" style={{ gap: 9 }}>
        <h2 style={{ margin: 0 }}>What the dashboard shows</h2>
        <ul className="muted home-dashboard-list">
          {dashboardSections.map((section) => (
            <li key={section}>{section}</li>
          ))}
        </ul>
      </section>

      <section className="card grid" style={{ gap: 9 }}>
        <h2 style={{ margin: 0 }}>Why this is a strong showcase</h2>
        <p className="muted home-card-copy">
          It demonstrates an AI product that is useful for engineering leaders: evidence-first, explainable,
          operationally realistic, and deployable as a public read-only dashboard instead of a fragile live assistant.
        </p>
      </section>
    </main>
  );
}
