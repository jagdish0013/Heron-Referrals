import type { DependencyStatus } from '../types/health';

interface DependencyCardProps {
  name: string;
  dependency: DependencyStatus;
}

export function DependencyCard({ name, dependency }: DependencyCardProps) {
  const isUp = dependency.status === 'up';

  return (
    <div className="dependency-card">
      <div className="dependency-header">
        <span className="dependency-name">{name}</span>
        <span className={`status-pill ${isUp ? 'status-up' : 'status-down'}`}>
          {dependency.status.toUpperCase()}
        </span>
      </div>
      <div className="dependency-meta">Latency: {dependency.latencyMs} ms</div>
      {dependency.error ? <div className="dependency-error">{dependency.error}</div> : null}
    </div>
  );
}
