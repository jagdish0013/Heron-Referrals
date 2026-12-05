export interface DependencyStatus {
  status: 'up' | 'down';
  latencyMs: number;
  error?: string;
}

export interface LiveHealthResponse {
  status: 'ok';
  service: string;
  instance: string;
  uptimeSeconds: number;
  timestamp: string;
}

export interface ReadyHealthResponse {
  status: 'ready' | 'not_ready';
  service: string;
  instance: string;
  timestamp: string;
  dependencies: {
    database: DependencyStatus;
    redis: DependencyStatus;
    minio: DependencyStatus;
  };
}
