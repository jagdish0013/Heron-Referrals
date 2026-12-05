import { DependencyCard } from '../components/DependencyCard';
import { useHealthStatus } from '../features/health/useHealthStatus';

export function HomePage() {
  const { liveQuery, readyQuery } = useHealthStatus();

  const handleRefresh = (): void => {
    void liveQuery.refetch();
    void readyQuery.refetch();
  };

  return (
    <section className="dashboard">
      <div className="dashboard-header">
        <div>
          <h1>Platform Architecture &amp; System Health</h1>
          <p className="subtitle">
            Live verification of stateless API instances, PostgreSQL, Redis, and MinIO storage.
          </p>
        </div>
        <button type="button" className="refresh-button" onClick={handleRefresh}>
          Refresh Checks
        </button>
      </div>

      <div className="summary-grid">
        <div className="summary-card">
          <h2>API Liveness</h2>
          {liveQuery.isLoading ? (
            <p className="muted">Checking API liveness...</p>
          ) : liveQuery.isError ? (
            <p className="error-text">API unreachable</p>
          ) : liveQuery.data ? (
            <dl className="meta-list">
              <div>
                <dt>Status</dt>
                <dd>{liveQuery.data.status.toUpperCase()}</dd>
              </div>
              <div>
                <dt>Instance</dt>
                <dd>{liveQuery.data.instance}</dd>
              </div>
              <div>
                <dt>Uptime</dt>
                <dd>{liveQuery.data.uptimeSeconds} s</dd>
              </div>
            </dl>
          ) : null}
        </div>

        <div className="summary-card">
          <h2>API Readiness</h2>
          {readyQuery.isLoading ? (
            <p className="muted">Checking dependency readiness...</p>
          ) : readyQuery.isError ? (
            <p className="error-text">Readiness endpoint unreachable</p>
          ) : readyQuery.data ? (
            <dl className="meta-list">
              <div>
                <dt>Status</dt>
                <dd>{readyQuery.data.status.toUpperCase()}</dd>
              </div>
              <div>
                <dt>Instance</dt>
                <dd>{readyQuery.data.instance}</dd>
              </div>
              <div>
                <dt>Checked At</dt>
                <dd>{new Date(readyQuery.data.timestamp).toLocaleTimeString()}</dd>
              </div>
            </dl>
          ) : null}
        </div>
      </div>

      {readyQuery.data ? (
        <div className="dependencies-section">
          <h2>Infrastructure Dependencies</h2>
          <div className="dependencies-grid">
            <DependencyCard name="PostgreSQL" dependency={readyQuery.data.dependencies.database} />
            <DependencyCard name="Redis" dependency={readyQuery.data.dependencies.redis} />
            <DependencyCard name="MinIO" dependency={readyQuery.data.dependencies.minio} />
          </div>
        </div>
      ) : null}
    </section>
  );
}
