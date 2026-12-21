import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";

function formatUptime(seconds = 0) {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days) return `${days}d ${hours}h ${minutes}m`;
  if (hours) return `${hours}h ${minutes}m`;
  return `${minutes}m ${seconds % 60}s`;
}

export default function HealthPage() {
  const [health, setHealth] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const loadHealth = useCallback(async (signal) => {
    try {
      const response = await fetch("/api/health", { cache: "no-store", signal });
      if (!response.ok) throw new Error(`Health request failed (${response.status})`);
      const data = await response.json();
      setHealth(data);
      setError("");
    } catch (requestError) {
      if (requestError.name !== "AbortError") {
        setError("The backend is not reachable. Start it with npm run dev.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadHealth(controller.signal);
    const interval = window.setInterval(() => loadHealth(controller.signal), 10000);
    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, [loadHealth]);

  return (
    <main id="main" tabIndex={-1} className="health-page">
      <div className="health-page__glow" aria-hidden="true" />
      <section className="health-card">
        <div className="health-card__header">
          <div>
            <p className="health-card__eyebrow">Backend health</p>
            <h1>System status</h1>
            <p className="health-card__subtitle">Live diagnostics from the Express API.</p>
          </div>
          <Link to="/" className="health-card__back">
            ← Back home
          </Link>
        </div>

        {loading ? (
          <p className="health-card__message">Checking the API…</p>
        ) : error ? (
          <div className="health-card__error" role="alert">
            <strong>Backend unavailable</strong>
            <p>{error}</p>
          </div>
        ) : (
          <>
            <div className="health-grid">
              <article className="health-metric">
                <span>API</span>
                <strong data-status={health.status}>{health.status}</strong>
              </article>
              <article className="health-metric">
                <span>Uptime</span>
                <strong>{formatUptime(health.uptimeSeconds)}</strong>
              </article>
              <article className="health-metric">
                <span>Environment</span>
                <strong>{health.environment}</strong>
              </article>
            </div>

            <dl className="health-details">
              <div>
                <dt>Service</dt>
                <dd>{health.service}</dd>
              </div>
              <div>
                <dt>Version</dt>
                <dd>{health.version}</dd>
              </div>
              <div>
                <dt>Last checked</dt>
                <dd>{new Date(health.timestamp).toLocaleString()}</dd>
              </div>
              <div>
                <dt>Endpoint</dt>
                <dd>/api/health</dd>
              </div>
            </dl>
          </>
        )}

        <button
          type="button"
          className="health-card__refresh"
          onClick={() => {
            setLoading(true);
            loadHealth();
          }}
        >
          Refresh status
        </button>
      </section>
    </main>
  );
}