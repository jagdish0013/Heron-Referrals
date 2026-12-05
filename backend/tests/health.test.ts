import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import type { ReadinessDependencies } from '../src/utils/healthChecks.js';

function createMockDependencies(
  overrides: Partial<ReadinessDependencies> = {},
): ReadinessDependencies {
  return {
    checkDatabase: async () => Promise.resolve({ status: 'up', latencyMs: 4 }),
    checkRedis: async () => Promise.resolve({ status: 'up', latencyMs: 2 }),
    checkMinio: async () => Promise.resolve({ status: 'up', latencyMs: 3 }),
    ...overrides,
  };
}

describe('health and core API routes', () => {
  it('returns 200 on GET /health/live with instance metadata', async () => {
    const app = createApp({ readinessDependencies: createMockDependencies() });
    const response = await request(app).get('/health/live');

    expect(response.status).toBe(200);
    expect(response.headers['x-instance-id']).toBeDefined();
    expect(response.body).toMatchObject({
      status: 'ok',
      service: 'heron-referrals-api',
    });
  });

  it('returns 200 on GET /health/ready when all dependencies are up', async () => {
    const app = createApp({ readinessDependencies: createMockDependencies() });
    const response = await request(app).get('/health/ready');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      status: 'ready',
      dependencies: {
        database: { status: 'up' },
        redis: { status: 'up' },
        minio: { status: 'up' },
      },
    });
  });

  it('returns 503 on GET /health/ready when any dependency is down', async () => {
    const app = createApp({
      readinessDependencies: createMockDependencies({
        checkDatabase: async () =>
          Promise.resolve({ status: 'down', latencyMs: 12, error: 'Connection refused' }),
      }),
    });
    const response = await request(app).get('/health/ready');

    expect(response.status).toBe(503);
    expect(response.body).toMatchObject({
      status: 'not_ready',
      dependencies: {
        database: { status: 'down', error: 'Connection refused' },
        redis: { status: 'up' },
        minio: { status: 'up' },
      },
    });
  });

  it('returns 400 when readiness query parameters fail Zod validation', async () => {
    const app = createApp({ readinessDependencies: createMockDependencies() });
    const response = await request(app).get('/health/ready?verbose=invalid');

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      error: {
        code: 'VALIDATION_ERROR',
      },
    });
  });

  it('returns 200 on GET /api/v1 and 404 on unknown routes', async () => {
    const app = createApp({ readinessDependencies: createMockDependencies() });

    const rootResponse = await request(app).get('/api/v1');
    expect(rootResponse.status).toBe(200);
    expect(rootResponse.body).toMatchObject({
      service: 'heron-referrals-api',
      version: '0.1.0',
    });

    const missingResponse = await request(app).get('/api/v1/does-not-exist');
    expect(missingResponse.status).toBe(404);
    expect(missingResponse.body).toMatchObject({
      error: {
        code: 'NOT_FOUND',
      },
    });
  });
});
