"use client";

import { useEffect, useState } from "react";

type HealthResponse = {
  ok: boolean;
  service?: string;
  mode?: string;
  target?: string;
  checkedAt?: string;
  database?: {
    repositoryCount: number;
    pullRequestCount: number;
    reportCount: number;
    recentReports: Array<{
      prNumber: number;
      title: string;
      riskBand: string;
      confidence: number;
      analyzedAt: string;
    }>;
  };
  error?: string;
};

export default function HealthPage() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadHealth() {
      try {
        const response = await fetch("/api/health", { cache: "no-store" });
        const payload = (await response.json()) as HealthResponse;

        if (cancelled) {
          return;
        }

        if (!response.ok || !payload.ok) {
          setError(payload.error ?? `Request failed with status ${response.status}`);
          return;
        }

        setHealth(payload);
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : "Unknown health page error");
        }
      }
    }

    void loadHealth();

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <main className="grid" style={{ gap: 24 }}>
      <header className="grid" style={{ gap: 8 }}>
        <div className="kicker">Local runtime health</div>
        <h1 style={{ margin: 0 }}>Cloudflare + D1 check</h1>
        <p className="muted" style={{ margin: 0, maxWidth: 760 }}>
          This page calls <code>/api/health</code> and confirms the local Cloudflare binding can read from D1.
        </p>
      </header>

      <section className="card grid" style={{ gap: 12 }}>
        {!health && !error ? <p className="muted" style={{ margin: 0 }}>Loading local health status...</p> : null}

        {error ? (
          <>
            <h2 style={{ margin: 0 }}>Health check failed</h2>
            <p style={{ margin: 0 }}>{error}</p>
            <p className="muted" style={{ margin: 0 }}>
              Run the local D1 setup command, restart the dev server, and refresh this page.
            </p>
          </>
        ) : null}

        {health ? (
          <>
            <div className="badge">OK: D1 binding connected</div>
            <p className="muted" style={{ margin: 0 }}>
              {health.service} · {health.mode} · {health.target}
            </p>
            <p className="muted" style={{ margin: 0 }}>
              Repositories: {health.database?.repositoryCount ?? 0} · PRs: {health.database?.pullRequestCount ?? 0} ·
              Reports: {health.database?.reportCount ?? 0}
            </p>
            <pre
              style={{
                margin: 0,
                padding: 16,
                borderRadius: 12,
                overflowX: "auto",
                background: "rgba(7, 17, 31, 0.85)",
                border: "1px solid var(--border)",
              }}
            >
              {JSON.stringify(health, null, 2)}
            </pre>
          </>
        ) : null}
      </section>
    </main>
  );
}
